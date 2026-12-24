"use strict";

const assert = require("node:assert/strict");
const { randomBytes, randomUUID, timingSafeEqual } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const test = require("node:test");

// Cloudflare supplies this native Web Crypto extension. Node uses the same
// timing-safe primitive for local request-entry tests.
Object.defineProperty(crypto.subtle, "timingSafeEqual", { configurable: true, value: (a, b) => timingSafeEqual(a, b) });
const source = readFileSync(join(__dirname, "..", "mur-voix.worker.js"), "utf8")
  .replace(/^import .* from "\.\/mur-voix-admin\.js";\r?\n/, 'const ADMIN_HTML = "Admin"; const ADMIN_JS = "Admin JS"; const ADMIN_CSS = "Admin CSS";\n');
const modulePromise = import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
const API = "/api/mur-voix";
const ORIGIN = "https://sos-chien-maroc.fr";
const SERVER = "https://mur-worker.example";
const A = "actu:appel-spa-maroc-17-dec-2026";
const B = "actu:mobilisation-trocadero";

function submission(overrides = {}) {
  return { articleKey: A, pseudo: "Mina", location: "Lyon, France", reason: "Pour le TNVR",
    message: "Je soutiens une prise en charge respectueuse des animaux.", website: "", submissionId: randomUUID(), ...overrides };
}

async function fixture(t, options = {}) {
  const { default: worker, MurVoixStore } = await modulePromise;
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const storage = {
    sql: {
      exec(query, ...values) {
        const statement = db.prepare(query);
        const rows = statement.columns().length ? statement.all(...values) : (statement.run(...values), []);
        return { toArray: () => rows };
      }
    },
    transactionSync(callback) {
      db.exec("BEGIN IMMEDIATE");
      try { const result = callback(); db.exec("COMMIT"); return result; }
      catch (error) { db.exec("ROLLBACK"); throw error; }
    },
    alarm: null,
    async getAlarm() { return this.alarm; },
    async setAlarm(time) { this.alarm = time; }
  };
  const token = randomBytes(32).toString("base64url");
  const keys = [];
  let forbiddenAccesses = 0;
  const env = { MUR_VOIX_ENABLED: "true", MUR_VOIX_ENV: "production", MUR_VOIX_ADMIN_TOKEN: token, ...options };
  for (const binding of ["COMPTEUR", "SOS_VOIX_ACTU_COUNTERS"]) Object.defineProperty(env, binding, { get() {
    forbiddenAccesses += 1;
    throw new Error("An existing service must never be reached");
  } });
  const instance = new MurVoixStore({ storage }, env);
  env.MUR_VOIX_STORE = {
    idFromName(name) { keys.push(name); return name; },
    get(name) { assert.equal(name, "mur_voix:moderation:v1"); return { fetch: (url, init) => instance.fetch(new Request(url, init)) }; }
  };
  async function call(path, options = {}) {
    const admin = path.startsWith(`${API}/admin/`);
    const headers = { ...(options.origin === null ? {} : { Origin: options.origin ?? (admin ? SERVER : ORIGIN) }), ...options.headers };
    if (admin && options.token !== null) headers.Authorization = "Bearer " + (options.token ?? token);
    const method = options.method ?? (options.body === undefined ? "GET" : "POST");
    if (options.body !== undefined) headers["Content-Type"] ??= "application/json";
    return worker.fetch(new Request(SERVER + path, { method, headers,
      ...(options.body === undefined ? {} : { body: typeof options.body === "string" ? options.body : JSON.stringify(options.body) }),
      ...(options.duplex ? { duplex: options.duplex } : {}) }), env);
  }
  const submit = value => call(`${API}/submit`, { body: value });
  const list = (article = A) => call(`${API}/list?articleKey=${encodeURIComponent(article)}`);
  const approve = id => call(`${API}/admin/approve`, { body: { id } });
  const remove = id => call(`${API}/admin/delete`, { body: { id } });
  return { db, storage, env, token, instance, keys, call, submit, list, approve, remove, forbiddenAccesses: () => forbiddenAccesses };
}

test("server rejects links, fundraising, contact details, HTML and invalid fields before storage", async t => {
  const f = await fixture(t);
  const invalid = [
    "Voici https://example.com", "Consultez www.exemple.fr", "Contactez bit.ly/test", "Écrivez via t.me/test",
    "Le site exemple . org", "Une annonce .com ici", "adresse 127.0.0.1", "Un site exemple.рф",
    "Une cagnotte est disponible", "Je propose un DÔN", "Voici mes dons", "PayPal pour aider",
    "Mon IBAN est ici", "Une COLLECTE est prévue", "Un virement est possible", "Du soutien financier ici",
    "Contactez moi@example.org", "Appelez le +33 6 12 34 56 78", "<img src=x onerror=alert(1)>"
  ];
  for (const field of ["pseudo", "location", "message"]) for (const value of invalid) {
    assert.equal((await f.submit(submission({ [field]: value }))).status, 400, `${field}: ${value}`);
  }
  for (const overrides of [
    { pseudo: " " }, { pseudo: "A" }, { pseudo: "x".repeat(31) }, { location: "P" }, { location: "x".repeat(41) },
    { message: "Court" }, { message: "x".repeat(181) }, { website: "robot" }, { reason: "Autre motif" },
    { articleKey: "total" }, { articleKey: "actu:../article" }, { submissionId: "123" }, { unknown: "value" }
  ]) assert.equal((await f.submit(submission(overrides))).status, 400, JSON.stringify(overrides));
  assert.deepEqual(f.keys, []);
  assert.equal(f.forbiddenAccesses(), 0);
});

test("Unicode lengths and harmless words are accepted as plain text", async t => {
  const f = await fixture(t);
  const value = submission({ pseudo: "Élodie", message: "L’abandon doit reculer et les refuges être soutenus." });
  assert.equal((await f.submit(value)).status, 202);
  assert.equal((await f.submit(submission({ message: "🐶".repeat(180) }))).status, 202);
  assert.equal((await f.submit(submission({ message: "🐶".repeat(181) }))).status, 400);
});

test("pending never appears publicly; approval is idempotent and isolated per article", async t => {
  const f = await fixture(t);
  const value = submission();
  const receipt = await f.submit(value);
  assert.equal(receipt.status, 202);
  assert.deepEqual(await receipt.json(), { id: value.submissionId, status: "pending" });
  assert.deepEqual(await (await f.list()).json(), { messages: [], count: 0, nextCursor: null });
  const pending = await (await f.call(`${API}/admin/pending`)).json();
  assert.equal(pending.count, 1);
  assert.equal(pending.messages[0].id, value.submissionId);
  assert.equal(pending.messages[0].reason, value.reason);
  assert.ok(Number.isFinite(Date.parse(pending.messages[0].createdAt)));
  assert.equal((await f.approve(value.submissionId)).status, 200);
  assert.equal((await f.approve(value.submissionId)).status, 200);
  const publicPage = await (await f.list()).json();
  assert.equal(publicPage.count, 1);
  assert.equal(publicPage.messages[0].message, value.message);
  assert.deepEqual(await (await f.list(B)).json(), { messages: [], count: 0, nextCursor: null });
  assert.equal((await (await f.call(`${API}/admin/pending`)).json()).count, 0);
  assert.equal((await (await f.call(`${API}/admin/approved`)).json()).count, 1);
  assert.ok(f.keys.every(key => key === "mur_voix:moderation:v1"));
  assert.equal(f.forbiddenAccesses(), 0);
});

test("concurrent retries retain one pending message and a changed replay conflicts", async t => {
  const f = await fixture(t);
  const value = submission();
  const replies = await Promise.all(Array.from({ length: 20 }, () => f.submit(value)));
  assert.ok(replies.every(reply => reply.status === 202));
  assert.equal(f.db.prepare("SELECT COUNT(*) AS count FROM mur_voix_messages").get().count, 1);
  assert.equal((await f.submit({ ...value, message: "Un texte différent envoyé avec le même identifiant." })).status, 409);
  assert.equal(f.db.prepare("SELECT COUNT(*) AS count FROM mur_voix_messages").get().count, 1);
});

test("deletion removes pending and approved content atomically without count underflow", async t => {
  const f = await fixture(t);
  const first = submission();
  const second = submission({ articleKey: B });
  await f.submit(first); await f.submit(second);
  await f.approve(first.submissionId);
  assert.equal((await f.remove(first.submissionId)).status, 200);
  assert.equal((await f.remove(first.submissionId)).status, 200);
  assert.equal((await f.remove(second.submissionId)).status, 200);
  assert.deepEqual(await (await f.list()).json(), { messages: [], count: 0, nextCursor: null });
  assert.equal(f.db.prepare("SELECT COUNT(*) AS count FROM mur_voix_messages").get().count, 0);
  assert.equal((await f.approve(first.submissionId)).status, 404);
});

test("all admin endpoints return 401 before binding lookup when token or secret is absent", async t => {
  const f = await fixture(t);
  for (const endpoint of ["pending", "approved", "approve", "delete"]) {
    const options = ["approve", "delete"].includes(endpoint) ? { body: { id: randomUUID() } } : {};
    for (const token of [null, "invalid", randomBytes(32).toString("base64url")]) {
      const reply = await f.call(`${API}/admin/${endpoint}`, { ...options, token });
      assert.equal(reply.status, 401);
      assert.equal(reply.headers.get("Cache-Control"), "no-store");
      assert.equal(reply.headers.get("Access-Control-Allow-Origin"), null);
    }
  }
  delete f.env.MUR_VOIX_ADMIN_TOKEN;
  f.env.MUR_VOIX_ENABLED = "false";
  assert.equal((await f.call(`${API}/admin/pending`)).status, 401);
  assert.deepEqual(f.keys, []);
});

test("origin, method and query guards reject requests before object lookup", async t => {
  const f = await fixture(t);
  for (const origin of [null, "https://example.org"]) assert.equal((await f.call(`${API}/submit`, { body: submission(), origin })).status, 403);
  assert.equal((await f.call(`${API}/list?articleKey=${A}`, { origin: "https://example.org" })).status, 403);
  assert.equal((await f.call(`${API}/admin/pending`, { origin: ORIGIN })).status, 403);
  for (const query of ["", "articleKey=total", `articleKey=${A}&articleKey=${B}`, `articleKey=${A}&cursor=0`, `articleKey=${A}&cursor=9007199254740992`, `articleKey=${A}&x=1`]) {
    assert.equal((await f.call(`${API}/list?${query}`)).status, 400, query);
  }
  assert.equal((await f.call(`${API}/submit?x=1`, { body: submission() })).status, 400);
  assert.equal((await f.call(`${API}/list?articleKey=${A}`, { method: "POST", body: {} })).status, 405);
  assert.equal((await f.call("/elsewhere")).status, 404);
  assert.deepEqual(f.keys, []);
});

test("CORS reflects only approved public origins and local is explicitly opt-in", async t => {
  const f = await fixture(t);
  for (const origin of [ORIGIN, "https://www.sos-chien-maroc.fr"]) {
    const reply = await f.call(`${API}/list?articleKey=${A}`, { origin });
    assert.equal(reply.status, 200);
    assert.equal(reply.headers.get("Access-Control-Allow-Origin"), origin);
    assert.equal(reply.headers.get("Cache-Control"), "no-store");
  }
  assert.equal((await f.call(`${API}/list?articleKey=${A}`, { origin: "http://127.0.0.1:8080" })).status, 403);
  f.env.MUR_VOIX_ENV = "local";
  assert.equal((await f.call(`${API}/list?articleKey=${A}`, { origin: "http://127.0.0.1:8080" })).status, 200);
  const preflight = await f.call(`${API}/submit`, { method: "OPTIONS" });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("Access-Control-Allow-Headers"), "Content-Type");
});

test("strict JSON transport bounds both declared and chunked request bodies", async t => {
  const f = await fixture(t);
  assert.equal((await f.call(`${API}/submit`, { body: "{", headers: { "Content-Type": "application/json" } })).status, 400);
  assert.equal((await f.call(`${API}/submit`, { body: JSON.stringify(submission()), headers: { "Content-Type": "text/plain" } })).status, 415);
  assert.equal((await f.call(`${API}/submit`, { body: "{}", headers: { "Content-Length": "5000" } })).status, 413);
  const body = new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode(" ".repeat(2049))); controller.close(); } });
  const request = new Request(SERVER + API + "/submit", { method: "POST", duplex: "half", body,
    headers: { Origin: ORIGIN, "Content-Type": "application/json", "Content-Length": "1" } });
  const worker = (await modulePromise).default;
  assert.equal((await worker.fetch(request, f.env)).status, 413);
  assert.deepEqual(f.keys, []);
});

test("admission limits bound new messages while allowing acknowledged retries", async t => {
  for (const limits of [{ MUR_VOIX_DAILY_LIMIT: "2" }, { MUR_VOIX_MINUTE_LIMIT: "2" }]) {
    const f = await fixture(t, limits);
    const first = submission();
    assert.equal((await f.submit(first)).status, 202);
    assert.equal((await f.submit(submission())).status, 202);
    const denied = await f.submit(submission());
    assert.equal(denied.status, 429);
    assert.ok(Number(denied.headers.get("Retry-After")) > 0);
    assert.equal((await f.submit(first)).status, 202);
    assert.equal(f.db.prepare("SELECT COUNT(*) AS count FROM mur_voix_messages").get().count, 2);
  }
});

test("pagination preserves total count and separates articles", async t => {
  const f = await fixture(t);
  for (let i = 0; i < 23; i++) {
    const value = submission();
    assert.equal((await f.submit(value)).status, 202);
    assert.equal((await f.approve(value.submissionId)).status, 200);
  }
  const first = await (await f.list()).json();
  assert.equal(first.count, 23); assert.equal(first.messages.length, 20);
  assert.match(first.nextCursor, /^[1-9]\d*$/);
  const second = await (await f.call(`${API}/list?articleKey=${A}&cursor=${first.nextCursor}`)).json();
  assert.equal(second.count, 23); assert.equal(second.messages.length, 3); assert.equal(second.nextCursor, null);
  assert.equal(new Set([...first.messages, ...second.messages].map(item => item.id)).size, 23);
  assert.equal((await (await f.list(B)).json()).count, 0);
});

test("SQLite failures roll back approval and do not expose pending messages", async t => {
  const f = await fixture(t);
  const value = submission();
  await f.submit(value);
  const exec = f.storage.sql.exec;
  f.storage.sql.exec = (query, ...values) => {
    if (query.startsWith("INSERT INTO mur_voix_counts")) throw new Error("simulated storage failure");
    return exec(query, ...values);
  };
  assert.equal((await f.approve(value.submissionId)).status, 503);
  assert.equal(f.db.prepare("SELECT status FROM mur_voix_messages WHERE id = ?").get(value.submissionId).status, "pending");
  assert.equal((await (await f.list()).json()).count, 0);
});

test("expired pending messages are removed without deleting approved messages", async t => {
  const f = await fixture(t);
  const first = submission(); const second = submission();
  await f.submit(first); await f.submit(second); await f.approve(second.submissionId);
  f.db.prepare("UPDATE mur_voix_messages SET created_at = ?").run(Date.now() - 31 * 86400000);
  await f.instance.alarm();
  assert.equal(f.db.prepare("SELECT COUNT(*) AS count FROM mur_voix_messages WHERE status = 'pending'").get().count, 0);
  assert.equal((await (await f.list()).json()).count, 1);
});

test("admin page and assets carry noindex and a restrictive self-only policy", async t => {
  const f = await fixture(t);
  for (const path of ["/admin-mur-voix", "/admin-mur-voix/", "/mur-voix-admin.js", "/mur-voix-admin.css", "/robots.txt"]) {
    const reply = await f.call(path);
    assert.equal(reply.status, 200);
    assert.equal(reply.headers.get("X-Robots-Tag"), "noindex, nofollow");
    assert.match(reply.headers.get("Content-Security-Policy"), /frame-ancestors 'none'/);
    assert.equal(reply.headers.get("Cache-Control"), "no-store");
  }
  assert.deepEqual(f.keys, []);
  f.env.MUR_VOIX_ENABLED = "false";
  assert.equal((await f.list()).status, 503);
  assert.equal(f.forbiddenAccesses(), 0);
});
