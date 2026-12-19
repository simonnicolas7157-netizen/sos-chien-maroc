"use strict";

const BASE_PATH = "/v1/voix-actualites";
const ARTICLE_IDS = Object.freeze([
  "mobilisation-trocadero",
  "verifier-appel-aide",
  "verifier-beneficiaire",
  "adoption-responsable"
]);
const ARTICLE_ALLOWLIST = new Set(ARTICLE_IDS);
const PUBLIC_ORIGINS = new Set([
  "https://sos-chien-maroc.fr",
  "https://www.sos-chien-maroc.fr"
]);
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_BODY_BYTES = 512;
const READ_CACHE_SECONDS = 60;
const MAX_DAILY_ARTICLE_VOICES = 5000;

function enabled(env) {
  return env?.SOS_VOIX_ACTU_ENABLED === "true";
}

function originAllowed(origin, env) {
  return PUBLIC_ORIGINS.has(origin) ||
    (env?.SOS_VOIX_ACTU_ENV === "local" && origin === "http://127.0.0.1:8080");
}

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders
    }
  });
}

function corsResponse(response, origin, env) {
  const headers = new Headers(response.headers);
  headers.set("Vary", "Origin");
  if (originAllowed(origin, env)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Content-Type");
  }
  return new Response(response.body, { status: response.status, headers });
}

function articleFromPath(pathname) {
  if (!pathname.startsWith(`${BASE_PATH}/`)) return null;
  const id = pathname.slice(BASE_PATH.length + 1);
  return ARTICLE_ALLOWLIST.has(id) ? id : null;
}

class RequestError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}

async function operationFromRequest(request) {
  const type = (request.headers.get("Content-Type") || "").split(";", 1)[0].trim().toLowerCase();
  if (type !== "text/plain" && type !== "application/json") {
    throw new RequestError(415, "unsupported_content_type");
  }
  const length = request.headers.get("Content-Length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > MAX_BODY_BYTES)) {
    throw new RequestError(413, "request_too_large");
  }
  if (!request.body) throw new RequestError(400, "invalid_operation");

  // Content-Length is not trusted: chunked bodies are bounded as well.
  const reader = request.body.getReader();
  const bytes = new Uint8Array(MAX_BODY_BYTES);
  let used = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (used + value.byteLength > MAX_BODY_BYTES) {
        await reader.cancel().catch(() => {});
        throw new RequestError(413, "request_too_large");
      }
      bytes.set(value, used);
      used += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }

  let operation;
  try {
    operation = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, used)));
  } catch {
    throw new RequestError(400, "invalid_operation");
  }
  if (!operation || typeof operation !== "object" || Array.isArray(operation) ||
      Object.keys(operation).length !== 1 || typeof operation.operationId !== "string" ||
      !UUID_V4.test(operation.operationId)) {
    throw new RequestError(400, "invalid_operation");
  }
  return { operationId: operation.operationId.toLowerCase() };
}

function unavailable() {
  return jsonResponse({ error: "unavailable" }, 503, { "Retry-After": "3600" });
}

function articleStub(env, id) {
  const namespace = env.SOS_VOIX_ACTU_COUNTERS;
  return namespace.get(namespace.idFromName(`actu:${id}`));
}

async function readBatch(request, env, context) {
  // One browser read for all four cards. Cache payloads without CORS headers,
  // then attach the requesting origin at the edge; POSTs are never cached.
  const cache = globalThis.caches?.default;
  const cacheKey = new Request(`${new URL(request.url).origin}${BASE_PATH}`);
  if (cache) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached) return cached;
    } catch { /* A cache failure must not invalidate an otherwise available read. */ }
  }
  const entries = await Promise.all(ARTICLE_IDS.map(async (id) => {
    const response = await articleStub(env, id).fetch(`https://voix-actualites.internal${BASE_PATH}/${id}`);
    if (!response.ok) throw new Error("article_unavailable");
    const result = await response.json();
    if (result.key !== `actu:${id}` || !Number.isSafeInteger(result.total) || result.total < 0) {
      throw new Error("invalid_article_count");
    }
    return [result.key, result.total];
  }));
  const response = jsonResponse({ counts: Object.fromEntries(entries) }, 200, {
    "Cache-Control": `public, max-age=${READ_CACHE_SECONDS}`
  });
  if (cache) {
    const store = Promise.resolve().then(() => cache.put(cacheKey, response.clone())).catch(() => {});
    if (typeof context?.waitUntil === "function") context.waitUntil(store);
    else await store;
  }
  return response;
}

export default {
  async fetch(request, env, context) {
    const origin = request.headers.get("Origin");
    const respond = (response) => corsResponse(response, origin, env);
    const url = new URL(request.url);
    const article = articleFromPath(url.pathname);
    const batch = url.pathname === BASE_PATH;

    // Unknown paths/IDs are rejected before looking up an object. This also
    // prevents arbitrary names from creating an unbounded number of DOs.
    if ((!batch && !article) || url.search) return respond(jsonResponse({ error: "not_found" }, 404));
    if ((origin && !originAllowed(origin, env)) ||
        (request.method !== "GET" && !originAllowed(origin, env))) {
      return respond(jsonResponse({ error: "origin_not_allowed" }, 403));
    }
    if (request.method === "OPTIONS") return respond(new Response(null, { status: 204 }));
    if ((batch && request.method !== "GET") || (article && request.method !== "POST")) {
      return respond(jsonResponse({ error: "method_not_allowed" }, 405, {
        Allow: batch ? "GET, OPTIONS" : "POST, OPTIONS"
      }));
    }
    if (!enabled(env) || typeof env.SOS_VOIX_ACTU_COUNTERS?.idFromName !== "function" ||
        typeof env.SOS_VOIX_ACTU_COUNTERS?.get !== "function") return respond(unavailable());

    try {
      if (batch) return respond(await readBatch(request, env, context));
      const operation = await operationFromRequest(request);
      const response = await articleStub(env, article).fetch(`https://voix-actualites.internal${BASE_PATH}/${article}`, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=UTF-8" },
        body: JSON.stringify(operation)
      });
      return respond(response);
    } catch (error) {
      if (error instanceof RequestError) return respond(jsonResponse({ error: error.message }, error.status));
      return respond(unavailable());
    }
  }
};

// SQLite is private to this dedicated class/namespace. No binding, key, route,
// or storage API from the site's existing counter is referenced here.
export class VoixActualitesCounter {
  constructor(ctx, env) {
    this.storage = ctx.storage;
    this.sql = ctx.storage.sql;
    this.env = env;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS voix_counter (
      singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
      article TEXT NOT NULL,
      voices INTEGER NOT NULL CHECK (voices >= 0),
      day TEXT NOT NULL,
      votes_today INTEGER NOT NULL CHECK (votes_today >= 0)
    )`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS voix_operations (
      operation_id TEXT PRIMARY KEY NOT NULL,
      accepted_at INTEGER NOT NULL
    ) WITHOUT ROWID`);
  }

  async fetch(request) {
    const url = new URL(request.url);
    const id = articleFromPath(url.pathname);
    if (!id || url.search) return jsonResponse({ error: "not_found" }, 404);
    if (request.method !== "GET" && request.method !== "POST") {
      return jsonResponse({ error: "method_not_allowed" }, 405, { Allow: "GET, POST" });
    }
    if (!enabled(this.env)) return unavailable();
    const key = `actu:${id}`;
    try {
      if (request.method === "GET") {
        const row = this.sql.exec("SELECT article, voices FROM voix_counter WHERE singleton = 1").toArray()[0];
        if (row && (row.article !== key || !Number.isSafeInteger(row.voices) || row.voices < 0)) throw new Error("invalid_counter");
        return jsonResponse({ key, total: row?.voices ?? 0 });
      }
      const { operationId } = await operationFromRequest(request);
      const configuredLimit = String(this.env.SOS_VOIX_ACTU_DAILY_ARTICLE_LIMIT ?? MAX_DAILY_ARTICLE_VOICES);
      const limit = Number(configuredLimit);
      if (!/^[1-9]\d*$/.test(configuredLimit) || !Number.isSafeInteger(limit) || limit > MAX_DAILY_ARTICLE_VOICES) {
        return unavailable();
      }
      const now = Date.now();
      const today = new Date(now).toISOString().slice(0, 10);
      const result = this.storage.transactionSync(() => {
        const row = this.sql.exec("SELECT article, voices, day, votes_today FROM voix_counter WHERE singleton = 1").toArray()[0];
        if (row && (row.article !== key || !Number.isSafeInteger(row.voices) || row.voices < 0 ||
            !Number.isSafeInteger(row.votes_today) || row.votes_today < 0)) throw new Error("invalid_counter");
        const duplicate = this.sql.exec("SELECT operation_id FROM voix_operations WHERE operation_id = ?", operationId).toArray()[0];
        if (duplicate) {
          if (!row) throw new Error("invalid_counter");
          return { total: row.voices };
        }
        const daily = row?.day === today ? row.votes_today : 0;
        if (daily >= limit) return { limited: true };
        const voices = row?.voices ?? 0;
        if (voices === Number.MAX_SAFE_INTEGER) throw new Error("counter_limit");

        // Both writes commit together. Retrying an uncertain operation cannot
        // increment twice, even after eviction/restart or a UTC day boundary.
        this.sql.exec("INSERT INTO voix_operations (operation_id, accepted_at) VALUES (?, ?)", operationId, now);
        if (row) this.sql.exec("UPDATE voix_counter SET voices = ?, day = ?, votes_today = ? WHERE singleton = 1", voices + 1, today, daily + 1);
        else this.sql.exec("INSERT INTO voix_counter (singleton, article, voices, day, votes_today) VALUES (1, ?, ?, ?, 1)", key, voices + 1, today);
        return { total: voices + 1 };
      });
      if (result.limited) {
        const untilTomorrow = Math.max(1, Math.ceil((Date.parse(`${today}T00:00:00Z`) + 86400000 - now) / 1000));
        return jsonResponse({ error: "daily_article_limit" }, 429, { "Retry-After": String(untilTomorrow) });
      }
      return jsonResponse({ key, total: result.total });
    } catch (error) {
      if (error instanceof RequestError) return jsonResponse({ error: error.message }, error.status);
      return unavailable();
    }
  }
}
