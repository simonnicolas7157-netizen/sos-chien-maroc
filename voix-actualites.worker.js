"use strict";

const BASE_PATH = "/v1/voix-actualites";
const ARTICLE_IDS = Object.freeze([
  "appel-spa-maroc-17-dec-2026",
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
const ARTICLE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_ARTICLE_ID_LENGTH = 64;
const MAX_BATCH_ARTICLES = 8;
const MAX_BATCH_QUERY_LENGTH = 1600;
const CATALOG_URL = "https://sos-chien-maroc.fr/actualites-voix.json";
const LOCAL_CATALOG_URL = "http://127.0.0.1:8080/actualites-voix.json";
const MAX_CATALOG_BYTES = 256 * 1024;
const MAX_CATALOG_ARTICLES = 250;
const CATALOG_CACHE_MS = 60_000;
const CATALOG_FAILURE_CACHE_MS = 5_000;
const CATALOG_TIMEOUT_MS = 3_000;
const ARTICLE_FIELDS = new Set(["id", "title", "paragraphs", "category", "date"]);
let catalogCache;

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
  return validArticleId(id) ? id : null;
}

function validArticleId(id) {
  return typeof id === "string" && id.length <= MAX_ARTICLE_ID_LENGTH && ARTICLE_ID.test(id);
}

function batchFromQuery(url) {
  if (url.search.length > MAX_BATCH_QUERY_LENGTH) return null;
  const entries = Array.from(url.searchParams);
  if (entries.length !== 1 || entries[0][0] !== "articles") return null;
  const ids = entries[0][1].split(",");
  return ids.length <= MAX_BATCH_ARTICLES && ids.every(validArticleId) &&
    new Set(ids).size === ids.length ? ids : null;
}

function validText(value, maxLength) {
  return typeof value === "string" && value.length <= maxLength && value.trim().length > 0;
}

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function catalogIds(catalog) {
  if (!catalog || typeof catalog !== "object" || Array.isArray(catalog) ||
      Object.keys(catalog).length !== 1 || !Array.isArray(catalog.articles) ||
      catalog.articles.length > MAX_CATALOG_ARTICLES) {
    throw new Error("invalid_catalog");
  }
  const ids = new Set();
  for (const article of catalog.articles) {
    if (!article || typeof article !== "object" || Array.isArray(article) ||
        Object.keys(article).some(field => !ARTICLE_FIELDS.has(field)) ||
        !validArticleId(article.id) || ARTICLE_ALLOWLIST.has(article.id) || ids.has(article.id) ||
        !validText(article.title, 250) || !Array.isArray(article.paragraphs) ||
        article.paragraphs.length < 1 || article.paragraphs.length > 30 ||
        !article.paragraphs.every(paragraph => validText(paragraph, MAX_CATALOG_BYTES)) ||
        (Object.hasOwn(article, "category") && !validText(article.category, 80)) ||
        (Object.hasOwn(article, "date") && !validDate(article.date))) {
      throw new Error("invalid_catalog");
    }
    ids.add(article.id);
  }
  return ids;
}

async function fetchCatalog(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CATALOG_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      redirect: "manual", cache: "no-store", signal: controller.signal
    });
    const type = (response.headers.get("Content-Type") || "").split(";", 1)[0].trim().toLowerCase();
    const length = response.headers.get("Content-Length");
    if (!response.ok || response.redirected || !response.body || type !== "application/json" ||
        (length !== null && (!/^\d+$/.test(length) || Number(length) > MAX_CATALOG_BYTES))) {
      controller.abort();
      throw new Error("invalid_catalog_response");
    }

    const reader = response.body.getReader();
    const bytes = new Uint8Array(MAX_CATALOG_BYTES);
    let used = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (used + value.byteLength > MAX_CATALOG_BYTES) {
          controller.abort();
          throw new Error("catalog_too_large");
        }
        bytes.set(value, used);
        used += value.byteLength;
      }
    } finally {
      reader.releaseLock();
    }
    const body = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, used));
    return catalogIds(JSON.parse(body));
  } finally {
    clearTimeout(timer);
  }
}

async function registeredArticles(ids, env) {
  const dynamicIds = ids.filter(id => !ARTICLE_ALLOWLIST.has(id));
  if (!dynamicIds.length) return true;

  // Only local development can use a separate, fixed loopback source.
  const startedAt = Date.now();
  const local = env.SOS_VOIX_ACTU_ENV === "local";
  if (local) {
    const catalog = await fetchCatalog(LOCAL_CATALOG_URL);
    return dynamicIds.every(id => catalog.has(id));
  }

  if (!catalogCache || catalogCache.expiresAt <= startedAt) {
    let catalog;
    try {
      catalog = await fetchCatalog(CATALOG_URL);
    } finally {
      // Cache settled results only. I/O promises belong to their own request.
      if (!catalogCache || catalogCache.startedAt <= startedAt) {
        const ttl = catalog ? CATALOG_CACHE_MS : CATALOG_FAILURE_CACHE_MS;
        catalogCache = { catalog, startedAt, expiresAt: Date.now() + ttl };
      }
    }
    return dynamicIds.every(id => catalog.has(id));
  }
  if (!catalogCache.catalog) throw new Error("catalog_unavailable");
  return dynamicIds.every(id => catalogCache.catalog.has(id));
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

async function readCached(cache, cacheKey) {
  if (cache) {
    try {
      return await cache.match(cacheKey);
    } catch { /* A cache failure must not invalidate an otherwise available read. */ }
  }
}

async function cacheRead(cache, cacheKey, response, context) {
  if (cache) {
    const store = Promise.resolve().then(() => cache.put(cacheKey, response.clone())).catch(() => {});
    if (typeof context?.waitUntil === "function") context.waitUntil(store);
    else await store;
  }
}

function publicRead(body) {
  return jsonResponse(body, 200, { "Cache-Control": `public, max-age=${READ_CACHE_SECONDS}` });
}

function validArticleCount(result, id) {
  return result?.key === `actu:${id}` && Number.isSafeInteger(result.total) && result.total >= 0;
}

async function readArticle(env, id) {
  const response = await articleStub(env, id).fetch(`https://voix-actualites.internal${BASE_PATH}/${id}`);
  if (!response.ok) throw new Error("article_unavailable");
  const result = await response.json();
  if (!validArticleCount(result, id)) throw new Error("invalid_article_count");
  return result;
}

async function readBatch(url, env, context, ids) {
  const cache = globalThis.caches?.default;
  if (!ids) {
    // Version the public snapshot when the permanent allowlist changes.
    const cacheKey = new Request(`${url.origin}${BASE_PATH}?snapshot=20261217`);
    const cached = await readCached(cache, cacheKey);
    if (cached) return cached;
    const entries = await Promise.all(ARTICLE_IDS.map(id => readArticle(env, id)));
    const response = publicRead({ counts: Object.fromEntries(entries.map(({ key, total }) => [key, total])) });
    await cacheRead(cache, cacheKey, response, context);
    return response;
  }

  // Cache only registered article identities, independent of query grouping.
  const entries = await Promise.all(ids.map(async id => {
    const cacheKey = new Request(`${url.origin}${BASE_PATH}/${id}`);
    const cached = await readCached(cache, cacheKey);
    if (cached) {
      const result = await cached.json().catch(() => null);
      if (validArticleCount(result, id)) return result;
    }
    const result = await readArticle(env, id);
    await cacheRead(cache, cacheKey, publicRead(result), context);
    return result;
  }));
  return jsonResponse({ counts: Object.fromEntries(entries.map(({ key, total }) => [key, total])) });
}

export default {
  async fetch(request, env, context) {
    const origin = request.headers.get("Origin");
    const respond = (response) => corsResponse(response, origin, env);
    const url = new URL(request.url);
    const batch = url.pathname === BASE_PATH;
    const ids = batch && url.search ? batchFromQuery(url) : null;
    const article = articleFromPath(url.pathname);

    // Unknown paths/IDs are rejected before looking up an object. This also
    // prevents arbitrary names from creating an unbounded number of DOs.
    if ((!batch && (!article || (request.method !== "POST" && request.method !== "OPTIONS" &&
        !ARTICLE_ALLOWLIST.has(article)))) || (url.search && !ids)) {
      return respond(jsonResponse({ error: "not_found" }, 404));
    }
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
      if (batch) {
        if (ids && !await registeredArticles(ids, env)) throw new RequestError(404, "not_found");
        return respond(await readBatch(url, env, context, ids));
      }
      const operation = await operationFromRequest(request);
      if (!await registeredArticles([article], env)) throw new RequestError(404, "not_found");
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
