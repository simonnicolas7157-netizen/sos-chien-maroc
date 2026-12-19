"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");

const source = readFileSync(join(__dirname, "..", "voix-actualites.worker.js"), "utf8");
const worker = import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
const basePath = "/v1/voix-actualites";
const articleIds = ["mobilisation-trocadero", "verifier-appel-aide", "verifier-beneficiaire", "adoption-responsable"];
const origin = "https://sos-chien-maroc.fr";
const wwwOrigin = "https://www.sos-chien-maroc.fr";
const operationId = "1d39c5b9-7ea5-4e27-a612-8847b0cb0629";

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: {
    "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers
  } });
}

function request(path = basePath, method = "GET", options = {}) {
  const headers = { ...(options.origin === null ? {} : { Origin: options.origin || origin }), ...options.headers };
  const init = { method, headers };
  if (options.body !== undefined) init.body = options.body;
  if (options.duplex) init.duplex = options.duplex;
  return new Request(`https://voix-module.example${path}`, init);
}

function setup(reply) {
  const lookups = [];
  const calls = [];
  let historicalBindingReads = 0;
  const env = {
    SOS_VOIX_ACTU_ENABLED: "true",
    SOS_VOIX_ACTU_ENV: "production",
    SOS_VOIX_ACTU_COUNTERS: {
      idFromName(key) { lookups.push(key); return key; },
      get(key) {
        return { async fetch(url, init) {
          const internal = new Request(url, init);
          calls.push({ key, request: internal });
          return reply ? reply(key, internal) : json({ key, total: articleIds.indexOf(key.slice(5)) + 11 });
        } };
      }
    }
  };
  Object.defineProperty(env, "COMPTEUR", { get() {
    historicalBindingReads += 1;
    throw new Error("The historical binding must never be accessed");
  } });
  return { env, lookups, calls, historicalBindingReads: () => historicalBindingReads };
}

async function withoutCache(run) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "caches");
  Object.defineProperty(globalThis, "caches", { configurable: true, writable: true, value: undefined });
  try { return await run(); }
  finally {
    if (previous) Object.defineProperty(globalThis, "caches", previous);
    else delete globalThis.caches;
  }
}

// These tests exercise HTTP admission and binding isolation. SQLite concurrency
// and durable replay are tested separately against wrangler dev --local.
test("batch read uses exactly the four dedicated article identities and preserves CORS", async () => withoutCache(async () => {
  const { default: handler } = await worker;
  const fixture = setup();
  for (const allowedOrigin of [origin, wwwOrigin]) {
    const response = await handler.fetch(request(basePath, "GET", { origin: allowedOrigin }), fixture.env);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("access-control-allow-origin"), allowedOrigin);
    assert.equal(response.headers.get("vary"), "Origin");
    assert.equal(response.headers.get("cache-control"), "public, max-age=60");
    assert.deepEqual(await response.json(), { counts: Object.fromEntries(articleIds.map((id, index) => [`actu:${id}`, index + 11])) });
  }
  assert.deepEqual(fixture.lookups, [...articleIds, ...articleIds].map(id => `actu:${id}`));
  assert.ok(fixture.calls.every(({ key, request: internal }) => internal.method === "GET" && new URL(internal.url).pathname === `${basePath}/${key.slice(5)}`));
  assert.equal(fixture.historicalBindingReads(), 0);
}));

test("unknown routes, article IDs and query strings never look up a Durable Object", async () => {
  const { default: handler } = await worker;
  const fixture = setup();
  for (const path of ["/", "/total", `${basePath}/unknown`, `${basePath}/`, `${basePath}/mobilisation-trocadero/extra`, `${basePath}?article=other`, `${basePath}/mobilisation-trocadero?x=1`]) {
    const response = await handler.fetch(request(path), fixture.env);
    assert.equal(response.status, 404, path);
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
  assert.equal(fixture.lookups.length, 0);
  assert.equal(fixture.historicalBindingReads(), 0);
});

test("origin and method guards reject writes before any storage access", async () => {
  const { default: handler } = await worker;
  const fixture = setup();
  const articlePath = `${basePath}/${articleIds[0]}`;
  for (const badOrigin of [null, "https://evil.example", "null", "http://127.0.0.1:8080"]) {
    const response = await handler.fetch(request(articlePath, "POST", { origin: badOrigin }), fixture.env);
    assert.equal(response.status, 403);
    assert.equal(response.headers.get("access-control-allow-origin"), null);
  }
  assert.equal((await handler.fetch(request(basePath, "GET", { origin: "https://evil.example" }), fixture.env)).status, 403);
  assert.equal((await handler.fetch(request(basePath, "POST"), fixture.env)).status, 405);
  assert.equal((await handler.fetch(request(articlePath, "GET"), fixture.env)).status, 405);
  assert.equal((await handler.fetch(request(basePath, "DELETE"), fixture.env)).status, 405);
  const preflight = await handler.fetch(request(articlePath, "OPTIONS"), fixture.env);
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-headers"), "Content-Type");
  assert.equal(preflight.headers.get("access-control-allow-methods"), "GET, POST, OPTIONS");
  assert.equal(preflight.headers.get("access-control-allow-credentials"), null);
  assert.equal(fixture.lookups.length, 0);
});

test("local CORS is allowed only by the explicit local environment", async () => {
  const { default: handler } = await worker;
  const fixture = setup(() => json({ key: `actu:${articleIds[0]}`, total: 1 }));
  fixture.env.SOS_VOIX_ACTU_ENV = "local";
  const response = await handler.fetch(request(`${basePath}/${articleIds[0]}`, "POST", {
    origin: "http://127.0.0.1:8080", headers: { "Content-Type": "text/plain;charset=UTF-8" }, body: JSON.stringify({ operationId })
  }), fixture.env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "http://127.0.0.1:8080");
  assert.equal((await handler.fetch(request(basePath, "GET", { origin: "http://localhost:8080" }), fixture.env)).status, 403);
});

test("disabled or missing dedicated bindings fail closed without reading historical KV", async () => {
  const { default: handler } = await worker;
  for (const value of ["false", undefined, true]) {
    const fixture = setup();
    fixture.env.SOS_VOIX_ACTU_ENABLED = value;
    const response = await handler.fetch(request(), fixture.env);
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: "unavailable" });
    assert.equal(fixture.lookups.length, 0);
    assert.equal(fixture.historicalBindingReads(), 0);
  }
  for (const binding of [undefined, {}, { get() {} }, { idFromName() {} }]) {
    const fixture = setup();
    fixture.env.SOS_VOIX_ACTU_COUNTERS = binding;
    assert.equal((await handler.fetch(request(), fixture.env)).status, 503);
    assert.equal(fixture.historicalBindingReads(), 0);
  }
});

test("POST forwards a normalized operation only to the selected article and is never cached", async () => {
  const { default: handler } = await worker;
  const fixture = setup(async (key, internal) => {
    assert.equal(internal.method, "POST");
    assert.equal(internal.headers.get("content-type"), "text/plain;charset=UTF-8");
    assert.deepEqual(await internal.json(), { operationId });
    return json({ key, total: 42 });
  });
  const response = await handler.fetch(request(`${basePath}/${articleIds[1]}`, "POST", {
    headers: { "Content-Type": "text/plain;charset=UTF-8" }, body: JSON.stringify({ operationId: operationId.toUpperCase() })
  }), fixture.env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { key: `actu:${articleIds[1]}`, total: 42 });
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(fixture.lookups, [`actu:${articleIds[1]}`]);
  assert.equal(fixture.historicalBindingReads(), 0);
});

test("malformed operations and unsupported bodies are rejected before object lookup", async () => {
  const { default: handler } = await worker;
  const fixture = setup();
  for (const body of ["not-json", "null", "[]", "{}", JSON.stringify({ operationId: "invalid" }), JSON.stringify({ operationId: [operationId] }), JSON.stringify({ operationId, amount: 1000000 })]) {
    const response = await handler.fetch(request(`${basePath}/${articleIds[0]}`, "POST", {
      headers: { "Content-Type": "text/plain" }, body
    }), fixture.env);
    assert.equal(response.status, 400, body);
  }
  assert.equal((await handler.fetch(request(`${basePath}/${articleIds[0]}`, "POST", {
    headers: { "Content-Type": "application/octet-stream" }, body: JSON.stringify({ operationId })
  }), fixture.env)).status, 415);
  assert.equal(fixture.lookups.length, 0);
});

test("Content-Length cannot bypass the 512-byte streaming body limit", async () => {
  const { default: handler } = await worker;
  const fixture = setup();
  const declared = await handler.fetch(request(`${basePath}/${articleIds[0]}`, "POST", {
    headers: { "Content-Type": "text/plain", "Content-Length": "513" }, body: "{}"
  }), fixture.env);
  assert.equal(declared.status, 413);
  const chunks = new ReadableStream({ start(controller) {
    controller.enqueue(new Uint8Array(300));
    controller.enqueue(new Uint8Array(300));
    controller.close();
  } });
  const chunked = await handler.fetch(request(`${basePath}/${articleIds[0]}`, "POST", {
    headers: { "Content-Type": "text/plain", "Content-Length": "1" }, body: chunks, duplex: "half"
  }), fixture.env);
  assert.equal(chunked.status, 413);
  assert.equal(fixture.lookups.length, 0);
});

test("storage failures never fabricate an empty batch or successful voice", async () => withoutCache(async () => {
  const { default: handler } = await worker;
  for (const reply of [() => { throw new Error("storage unavailable"); }, () => json({ error: "storage failed" }, 503), () => json({ key: "actu:other", total: 0 }), key => json({ key, total: -1 }), key => json({ key, total: "3" })]) {
    const fixture = setup(reply);
    const response = await handler.fetch(request(), fixture.env);
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: "unavailable" });
  }
  const fixture = setup(() => { throw new Error("storage unavailable"); });
  const response = await handler.fetch(request(`${basePath}/${articleIds[0]}`, "POST", {
    headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ operationId })
  }), fixture.env);
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("retry-after"), "3600");
}));

test("the article quota response remains an uncached 429 with Retry-After", async () => {
  const { default: handler } = await worker;
  const fixture = setup(() => json({ error: "daily_article_limit" }, 429, { "Retry-After": "120" }));
  const response = await handler.fetch(request(`${basePath}/${articleIds[0]}`, "POST", {
    headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ operationId })
  }), fixture.env);
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("retry-after"), "120");
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("edge cache stores no CORS origin and each response uses its requesting origin", async () => {
  const { default: handler } = await worker;
  const previous = Object.getOwnPropertyDescriptor(globalThis, "caches");
  const entries = new Map();
  const pending = [];
  const cache = {
    async match(key) { return entries.get(key.url)?.clone(); },
    async put(key, value) { entries.set(key.url, value); }
  };
  Object.defineProperty(globalThis, "caches", { configurable: true, writable: true, value: { default: cache } });
  try {
    const fixture = setup();
    const first = await handler.fetch(request(), fixture.env, { waitUntil(task) { pending.push(task); } });
    assert.equal(first.status, 200);
    await Promise.all(pending);
    assert.equal(entries.size, 1);
    assert.equal([...entries.values()][0].headers.get("access-control-allow-origin"), null);
    const second = await handler.fetch(request(basePath, "GET", { origin: wwwOrigin }), fixture.env);
    assert.equal(second.headers.get("access-control-allow-origin"), wwwOrigin);
    assert.equal(fixture.lookups.length, 4);
    fixture.env.SOS_VOIX_ACTU_ENABLED = "false";
    assert.equal((await handler.fetch(request(), fixture.env)).status, 503);
  } finally {
    if (previous) Object.defineProperty(globalThis, "caches", previous);
    else delete globalThis.caches;
  }
});

test("optional cache failures do not turn an available read into an outage", async () => {
  const { default: handler } = await worker;
  const previous = Object.getOwnPropertyDescriptor(globalThis, "caches");
  try {
    for (const cache of [
      { match() { throw new Error("cache unavailable"); }, put() { throw new Error("cache unavailable"); } },
      { async match() { return undefined; }, async put() { throw new Error("cache unavailable"); } }
    ]) {
      Object.defineProperty(globalThis, "caches", { configurable: true, writable: true, value: { default: cache } });
      const fixture = setup();
      assert.equal((await handler.fetch(request(), fixture.env)).status, 200);
      assert.equal(fixture.lookups.length, 4);
    }
  } finally {
    if (previous) Object.defineProperty(globalThis, "caches", previous);
    else delete globalThis.caches;
  }
});

test("dedicated configuration defaults to OFF remotely and declares only its own SQLite binding", () => {
  const config = readFileSync(join(__dirname, "..", "wrangler.voix-actualites.toml"), "utf8");
  for (const section of ["vars", "env.staging.vars", "env.production.vars"]) {
    const escaped = section.replace(/\./g, "\\.");
    const body = config.match(new RegExp(`^\\[${escaped}\\]\\s*\\n([\\s\\S]*?)(?=^\\[|(?![\\s\\S]))`, "m"))?.[1];
    assert.ok(body, section);
    assert.match(body, /SOS_VOIX_ACTU_ENABLED\s*=\s*"false"/);
    assert.match(body, /SOS_VOIX_ACTU_DAILY_ARTICLE_LIMIT\s*=\s*"5000"/);
  }
  assert.match(config, /account_id\s*=\s*"6158ade5330cdce40109547d13bd38f1"/);
  assert.match(config, /\[exports\.VoixActualitesCounter\][\s\S]*?storage\s*=\s*"sqlite"/);
  assert.doesNotMatch(config, /^\s*(script_name|remote)\s*=|^\[\[?(?:kv_namespaces|d1_databases|services|queues|triggers|migrations)\b/m);
});
