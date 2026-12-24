import { ADMIN_HTML, ADMIN_CSS, ADMIN_JS } from "./mur-voix-admin.js";

const API = "/api/mur-voix";
const ARTICLE_KEY = /^actu:[a-z0-9]+(?:-[a-z0-9]+)*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const REASONS = new Set(["", "Soutien aux refuges", "Pour le TNVR", "Contre les abattages", "Pour la transparence"]);
const SUBMISSION_FIELDS = new Set(["articleKey", "pseudo", "location", "reason", "message", "website", "submissionId"]);
const ORIGINS = new Set(["https://sos-chien-maroc.fr", "https://www.sos-chien-maroc.fr"]);
const MAX_BODY_BYTES = 2048;
const PAGE_SIZE = 20;
const DAY = 86400000;
const PENDING_RETENTION = 30 * DAY;
const ADMIN_HEADERS = {
  "X-Robots-Tag": "noindex, nofollow",
  "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
};

class RequestError extends Error {
  constructor(status, message, headers = {}) {
    super(message);
    this.status = status;
    this.headers = headers;
  }
}

function response(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: {
    "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow", ...headers
  } });
}

function unavailable() {
  return response({ error: "Le Mur des Voix est momentanément indisponible." }, 503);
}

function publicOrigin(origin, env) {
  return ORIGINS.has(origin) || (env.MUR_VOIX_ENV === "local" && origin === "http://127.0.0.1:8080");
}

function cors(reply, origin, env) {
  const headers = new Headers(reply.headers);
  headers.set("Vary", "Origin");
  if (publicOrigin(origin, env)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Content-Type");
  }
  return new Response(reply.body, { status: reply.status, headers });
}

function authorized(request, env) {
  const secret = env.MUR_VOIX_ADMIN_TOKEN;
  const header = request.headers.get("Authorization") || "";
  if (typeof secret !== "string" || secret.length < 24 || header.length > 300) return false;
  const supplied = new TextEncoder().encode(header);
  const expected = new TextEncoder().encode("Bearer " + secret);
  // Cloudflare's native Web Crypto extension compares the bytes in constant time.
  if (supplied.byteLength !== expected.byteLength) return !crypto.subtle.timingSafeEqual(supplied, supplied);
  return crypto.subtle.timingSafeEqual(supplied, expected);
}

function validArticleKey(value) {
  return typeof value === "string" && value.length <= 69 && ARTICLE_KEY.test(value);
}

function plainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function text(value, minimum, maximum, label) {
  if (typeof value !== "string" || /[<>\p{Cf}\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(value)) {
    throw new RequestError(400, `${label} doit contenir uniquement du texte brut.`);
  }
  const cleaned = value.normalize("NFC").trim().replace(/\s+/gu, " ");
  const length = Array.from(cleaned).length;
  if (length < minimum || length > maximum) {
    throw new RequestError(400, `${label} doit comporter de ${minimum} à ${maximum} caractères.`);
  }
  return cleaned;
}

function prohibited(value) {
  const folded = value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  const compact = folded.replace(/\s*([.@:/])\s*/g, "$1");
  const funding = /\b(?:dons?|cagnottes?|paypal|gofundme|leetchi|helloasso|rib|iban|bic|virements?|collectes?|argent|soutien\s+financier|western\s+union|moneygram|cryptos?|usdt|btc)\b/i;
  const links = /(?:https?:|www\.|\.(?:com|fr|org|ma|net|me|io)\b|[\p{L}\p{N}][\p{L}\p{N}-]*\.[\p{L}]{2,63}(?![\p{L}\p{N}-])|(?:\d{1,3}\.){3}\d{1,3})/iu;
  const email = /[\p{L}\p{N}._%+-]+\s*@\s*[\p{L}\p{N}.-]+/u;
  const telephone = /(?:\+|\b)\d(?:[\s()./-]*\d){6,14}\b/;
  return funding.test(folded) || links.test(compact) || email.test(folded) || telephone.test(folded);
}

export function validateSubmission(payload) {
  if (!plainObject(payload) || Object.keys(payload).some(key => !SUBMISSION_FIELDS.has(key)) ||
      !validArticleKey(payload.articleKey) || typeof payload.submissionId !== "string" || !UUID.test(payload.submissionId)) {
    throw new RequestError(400, "La participation ou la clé de l’article est invalide.");
  }
  if ((payload.website !== undefined && typeof payload.website !== "string") || payload.website) {
    throw new RequestError(400, "La participation a été refusée par le filtre anti-spam.");
  }
  const pseudo = text(payload.pseudo, 2, 30, "Le pseudo");
  const location = text(payload.location, 2, 40, "La ville et le pays");
  const message = text(payload.message, 10, 180, "Le message");
  const reason = payload.reason ?? "";
  if (!REASONS.has(reason)) throw new RequestError(400, "Le motif choisi est invalide.");
  if ([pseudo, location, message].some(prohibited)) {
    throw new RequestError(400, "Les liens, les demandes d’argent et les coordonnées personnelles ne sont pas autorisés.");
  }
  return { articleKey: payload.articleKey, pseudo, location, reason, message, submissionId: payload.submissionId.toLowerCase(), website: "" };
}

async function jsonBody(request) {
  const type = (request.headers.get("Content-Type") || "").split(";", 1)[0].trim().toLowerCase();
  if (type !== "application/json") throw new RequestError(415, "Un corps JSON est requis.");
  const length = request.headers.get("Content-Length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > MAX_BODY_BYTES)) {
    throw new RequestError(413, "Le message envoyé est trop volumineux.");
  }
  if (!request.body) throw new RequestError(400, "Le corps de la requête est vide.");
  const reader = request.body.getReader();
  const bytes = new Uint8Array(MAX_BODY_BYTES);
  let used = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (used + value.byteLength > MAX_BODY_BYTES) {
        await reader.cancel().catch(() => {});
        throw new RequestError(413, "Le message envoyé est trop volumineux.");
      }
      bytes.set(value, used);
      used += value.byteLength;
    }
  } finally { reader.releaseLock(); }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, used)));
  } catch { throw new RequestError(400, "Le corps JSON est invalide."); }
}

function selection(url, isPublic) {
  const allowed = new Set(isPublic ? ["articleKey", "cursor"] : ["cursor"]);
  const entries = Array.from(url.searchParams);
  if (url.search.length > 250 || entries.some(([key]) => !allowed.has(key)) ||
      new Set(entries.map(([key]) => key)).size !== entries.length) throw new RequestError(400, "Les paramètres sont invalides.");
  const articleKey = url.searchParams.get("articleKey");
  if (isPublic && !validArticleKey(articleKey)) throw new RequestError(400, "La clé de l’article est invalide.");
  const cursor = url.searchParams.get("cursor");
  if (cursor !== null && (!/^[1-9]\d{0,15}$/.test(cursor) || !Number.isSafeInteger(Number(cursor)))) {
    throw new RequestError(400, "La page demandée est invalide.");
  }
  return { articleKey, before: cursor === null ? Number.MAX_SAFE_INTEGER : Number(cursor) };
}

function staticResponse(body, type) {
  return new Response(body, { headers: {
    ...ADMIN_HEADERS, "Content-Type": type, "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer"
  } });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");
    const admin = url.pathname.startsWith(`${API}/admin/`);
    const isPublic = url.pathname === `${API}/list` || url.pathname === `${API}/submit`;
    const finish = reply => isPublic ? cors(reply, origin, env) : reply;
    try {
      if (request.method === "GET" && !url.search) {
        if (url.pathname === "/admin-mur-voix" || url.pathname === "/admin-mur-voix/") return staticResponse(ADMIN_HTML, "text/html; charset=utf-8");
        if (url.pathname === "/mur-voix-admin.js") return staticResponse(ADMIN_JS, "text/javascript; charset=utf-8");
        if (url.pathname === "/mur-voix-admin.css") return staticResponse(ADMIN_CSS, "text/css; charset=utf-8");
        if (url.pathname === "/robots.txt") return staticResponse("User-agent: *\nDisallow: /admin-mur-voix\nDisallow: /api/mur-voix/admin/\n", "text/plain; charset=utf-8");
      }
      if (!admin && !isPublic) return response({ error: "Ressource introuvable." }, 404);
      if (admin && !authorized(request, env)) return response({ error: "Authentification requise." }, 401);
      if (isPublic && ((origin && !publicOrigin(origin, env)) ||
          (request.method !== "GET" && !publicOrigin(origin, env)))) {
        return finish(response({ error: "Origine non autorisée." }, 403));
      }
      if (admin && origin && origin !== url.origin) return response({ error: "Origine non autorisée." }, 403);
      if (isPublic && request.method === "OPTIONS") return finish(new Response(null, { status: 204 }));
      const route = url.pathname;
      const get = route === `${API}/list` || route === `${API}/admin/pending` || route === `${API}/admin/approved`;
      const post = route === `${API}/submit` || route === `${API}/admin/approve` || route === `${API}/admin/delete`;
      if (!get && !post) return response({ error: "Ressource introuvable." }, 404);
      if ((get && request.method !== "GET") || (post && request.method !== "POST")) {
        return finish(response({ error: "Méthode non autorisée." }, 405, { Allow: get ? "GET" : "POST" }));
      }
      if (env.MUR_VOIX_ENABLED !== "true" || typeof env.MUR_VOIX_STORE?.idFromName !== "function" ||
          typeof env.MUR_VOIX_STORE?.get !== "function") return finish(unavailable());

      let body;
      if (get) selection(url, isPublic);
      else {
        if (url.search) throw new RequestError(400, "Les paramètres sont invalides.");
        body = await jsonBody(request);
        if (isPublic) body = validateSubmission(body);
        else if (!plainObject(body) || Object.keys(body).length !== 1 || typeof body.id !== "string" || !UUID.test(body.id)) {
          throw new RequestError(400, "L’identifiant du message est invalide.");
        } else body.id = body.id.toLowerCase();
      }
      const namespace = env.MUR_VOIX_STORE;
      const stub = namespace.get(namespace.idFromName("mur_voix:moderation:v1"));
      const internal = new URL(request.url);
      internal.hostname = "mur-voix.internal";
      const headers = new Headers();
      if (admin) headers.set("Authorization", request.headers.get("Authorization"));
      if (post) headers.set("Content-Type", "application/json");
      const reply = await stub.fetch(internal.href, { method: request.method, headers, ...(post ? { body: JSON.stringify(body) } : {}) });
      return finish(reply);
    } catch (error) {
      if (error instanceof RequestError) return finish(response({ error: error.message }, error.status, error.headers));
      return finish(unavailable());
    }
  }
};

function publicMessage(row) {
  return { id: row.id, articleKey: row.article_key, pseudo: row.pseudo, location: row.location,
    reason: row.reason, message: row.message, createdAt: new Date(row.created_at).toISOString() };
}

function limit(value, fallback) {
  const candidate = String(value ?? fallback);
  if (!/^[1-9]\d*$/.test(candidate) || Number(candidate) > fallback) throw new Error("invalid_limit");
  return Number(candidate);
}

export class MurVoixStore {
  constructor(ctx, env) {
    this.storage = ctx.storage;
    this.sql = ctx.storage.sql;
    this.env = env;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS mur_voix_messages (
      sequence INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
      article_key TEXT NOT NULL, pseudo TEXT NOT NULL, location TEXT NOT NULL,
      reason TEXT NOT NULL, message TEXT NOT NULL, created_at INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'approved'))
    )`);
    this.sql.exec("CREATE INDEX IF NOT EXISTS mur_voix_public ON mur_voix_messages (status, article_key, sequence)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS mur_voix_moderation ON mur_voix_messages (status, sequence)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS mur_voix_expiration ON mur_voix_messages (status, created_at)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS mur_voix_counts (article_key TEXT PRIMARY KEY, total INTEGER NOT NULL CHECK (total >= 0))");
    this.sql.exec("CREATE TABLE IF NOT EXISTS mur_voix_budget (bucket TEXT PRIMARY KEY, used INTEGER NOT NULL, expires_at INTEGER NOT NULL)");
  }

  cleanup(now) {
    this.sql.exec("DELETE FROM mur_voix_messages WHERE status = 'pending' AND created_at <= ?", now - PENDING_RETENTION);
    this.sql.exec("DELETE FROM mur_voix_budget WHERE expires_at <= ?", now);
  }

  async ensureAlarm(now) {
    if (await this.storage.getAlarm() === null) await this.storage.setAlarm(now + DAY);
  }

  async alarm() {
    const now = Date.now();
    this.cleanup(now);
    const pending = this.sql.exec("SELECT 1 FROM mur_voix_messages WHERE status = 'pending' LIMIT 1").toArray();
    if (pending.length) await this.storage.setAlarm(now + DAY);
  }

  list(url, status, isPublic) {
    const { articleKey, before } = selection(url, isPublic);
    const rows = isPublic
      ? this.sql.exec("SELECT * FROM mur_voix_messages WHERE status = 'approved' AND article_key = ? AND sequence < ? ORDER BY sequence DESC LIMIT ?", articleKey, before, PAGE_SIZE + 1).toArray()
      : this.sql.exec("SELECT * FROM mur_voix_messages WHERE status = ? AND sequence < ? ORDER BY sequence DESC LIMIT ?", status, before, PAGE_SIZE + 1).toArray();
    const page = rows.slice(0, PAGE_SIZE);
    const count = isPublic
      ? this.sql.exec("SELECT total FROM mur_voix_counts WHERE article_key = ?", articleKey).toArray()[0]?.total ?? 0
      : this.sql.exec("SELECT COUNT(*) AS count FROM mur_voix_messages WHERE status = ?", status).toArray()[0].count;
    return response({ messages: page.map(publicMessage), count, nextCursor: rows.length > PAGE_SIZE ? String(page.at(-1).sequence) : null });
  }

  async submit(payload, now) {
    const value = validateSubmission(payload);
    const daily = limit(this.env.MUR_VOIX_DAILY_LIMIT, 2000);
    const minutely = limit(this.env.MUR_VOIX_MINUTE_LIMIT, 120);
    this.storage.transactionSync(() => {
      const previous = this.sql.exec("SELECT * FROM mur_voix_messages WHERE id = ?", value.submissionId).toArray()[0];
      if (previous) {
        if (previous.article_key !== value.articleKey || previous.pseudo !== value.pseudo || previous.location !== value.location ||
            previous.reason !== value.reason || previous.message !== value.message) {
          throw new RequestError(409, "Cet envoi correspond déjà à un autre message. Rechargez le formulaire.");
        }
        return;
      }
      const buckets = [
        { key: `day:${Math.floor(now / DAY)}`, maximum: daily, resets: Math.floor(now / DAY) * DAY + DAY, expires: Math.floor(now / DAY) * DAY + 2 * DAY },
        { key: `minute:${Math.floor(now / 60000)}`, maximum: minutely, resets: Math.floor(now / 60000) * 60000 + 60000, expires: Math.floor(now / 60000) * 60000 + 120000 }
      ];
      for (const bucket of buckets) {
        const used = this.sql.exec("SELECT used FROM mur_voix_budget WHERE bucket = ?", bucket.key).toArray()[0]?.used ?? 0;
        if (used >= bucket.maximum) throw new RequestError(429, "Trop de participations sont en cours. Merci de réessayer plus tard.", { "Retry-After": String(Math.max(1, Math.ceil((bucket.resets - now) / 1000))) });
      }
      for (const bucket of buckets) {
        this.sql.exec("INSERT INTO mur_voix_budget (bucket, used, expires_at) VALUES (?, 1, ?) ON CONFLICT(bucket) DO UPDATE SET used = used + 1", bucket.key, bucket.expires);
      }
      this.sql.exec("INSERT INTO mur_voix_messages (id, article_key, pseudo, location, reason, message, created_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')", value.submissionId, value.articleKey, value.pseudo, value.location, value.reason, value.message, now);
    });
    await this.ensureAlarm(now);
    return response({ id: value.submissionId, status: "pending" }, 202);
  }

  moderate(id, action) {
    return this.storage.transactionSync(() => {
      const row = this.sql.exec("SELECT * FROM mur_voix_messages WHERE id = ?", id).toArray()[0];
      if (action === "delete") {
        if (row?.status === "approved") this.sql.exec("UPDATE mur_voix_counts SET total = total - 1 WHERE article_key = ? AND total > 0", row.article_key);
        this.sql.exec("DELETE FROM mur_voix_messages WHERE id = ?", id);
        return response({ id, status: "deleted" });
      }
      if (!row) throw new RequestError(404, "Ce message n’existe plus.");
      if (row.status === "pending") {
        this.sql.exec("UPDATE mur_voix_messages SET status = 'approved' WHERE id = ? AND status = 'pending'", id);
        this.sql.exec("INSERT INTO mur_voix_counts (article_key, total) VALUES (?, 1) ON CONFLICT(article_key) DO UPDATE SET total = total + 1", row.article_key);
      }
      return response({ id, status: "approved" });
    });
  }

  async fetch(request) {
    const url = new URL(request.url);
    const admin = url.pathname.startsWith(`${API}/admin/`);
    try {
      if (admin && !authorized(request, this.env)) return response({ error: "Authentification requise." }, 401);
      if (this.env.MUR_VOIX_ENABLED !== "true") return unavailable();
      const now = Date.now();
      if (request.method === "GET" && url.pathname === `${API}/list`) return this.list(url, "approved", true);
      if (request.method === "GET" && (url.pathname === `${API}/admin/pending` || url.pathname === `${API}/admin/approved`)) {
        this.cleanup(now);
        return this.list(url, url.pathname.endsWith("/pending") ? "pending" : "approved", false);
      }
      if (request.method === "POST" && !url.search) {
        const payload = await jsonBody(request);
        if (url.pathname === `${API}/submit`) {
          this.cleanup(now);
          return await this.submit(payload, now);
        }
        if (url.pathname === `${API}/admin/approve` || url.pathname === `${API}/admin/delete`) {
          if (!plainObject(payload) || Object.keys(payload).length !== 1 || typeof payload.id !== "string" || !UUID.test(payload.id)) throw new RequestError(400, "L’identifiant du message est invalide.");
          this.cleanup(now);
          return this.moderate(payload.id.toLowerCase(), url.pathname.endsWith("/approve") ? "approve" : "delete");
        }
      }
      return response({ error: "Ressource introuvable." }, 404);
    } catch (error) {
      if (error instanceof RequestError) return response({ error: error.message }, error.status, error.headers);
      return unavailable();
    }
  }
}
