"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");

const source = readFileSync(join(__dirname, "..", "voix-actualites.worker.js"), "utf8");
const worker = import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
const basePath = "/v1/voix-actualites";
const spaId = "appel-spa-maroc-17-dec-2026";
const historicalArticleIds = ["mobilisation-trocadero", "verifier-appel-aide", "verifier-beneficiaire", "adoption-responsable"];
const articleIds = [spaId, ...historicalArticleIds];
const origin = "https://sos-chien-maroc.fr";
const wwwOrigin = "https://www.sos-chien-maroc.fr";
const catalogUrl = `${origin}/actualites-voix.json`;
const localOrigin = "http://127.0.0.1:8080";
const operationId = "1d39c5b9-7ea5-4e27-a612-8847b0cb0629";
let workerInstances = 0;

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

function article(id, fields = {}) {
  return { id, title: "Une nouvelle actualité", paragraphs: ["Contenu de l’article."], ...fields };
}

function vote(id, options = {}) {
  return request(`${basePath}/${id}`, "POST", {
    headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ operationId }), ...options
  });
}

async function withCatalog(reply, run) {
  const instance = `${source}\n// Test instance ${++workerInstances}`;
  const { default: handler } = await import(`data:text/javascript;base64,${Buffer.from(instance).toString("base64")}`);
  const previous = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push(url);
    assert.equal(init.redirect, "manual");
    assert.equal(init.cache, "no-store");
    assert.ok(init.signal instanceof AbortSignal);
    return reply(url, init);
  };
  try { return await run(handler, calls); }
  finally { globalThis.fetch = previous; }
}

// These tests exercise HTTP admission and binding isolation. SQLite concurrency
// and durable replay are tested separately against wrangler dev --local.
test("batch read uses exactly the five dedicated article identities and preserves CORS", async () => withoutCache(async () => {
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

test("a SPA vote routes only to its Durable Object and preserves each historical count", async () => withoutCache(async () => {
  const { default: handler } = await worker;
  const spaKey = `actu:${spaId}`;
  const totals = new Map([[spaKey, 0], ...historicalArticleIds.map((id, index) => [`actu:${id}`, (index + 1) * 10])]);
  const fixture = setup((key, internal) => {
    if (internal.method === "POST") totals.set(key, totals.get(key) + 1);
    return json({ key, total: totals.get(key) });
  });
  const before = await (await handler.fetch(request(), fixture.env)).json();

  const result = await handler.fetch(vote(spaId), fixture.env);
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { key: spaKey, total: 1 });
  assert.deepEqual(fixture.calls.filter(({ request: internal }) => internal.method === "POST").map(({ key }) => key), [spaKey]);
  assert.deepEqual(await (await handler.fetch(request(), fixture.env)).json(), { counts: { ...before.counts, [spaKey]: 1 } });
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
  const oldSnapshot = `https://voix-module.example${basePath}`;
  const releaseSnapshot = `${oldSnapshot}?snapshot=20261217`;
  const oldCounts = Object.fromEntries(historicalArticleIds.map(id => [`actu:${id}`, 11]));
  const entries = new Map([[oldSnapshot, json({ counts: oldCounts })]]);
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
    assert.deepEqual(await first.json(), { counts: Object.fromEntries(articleIds.map((id, index) => [`actu:${id}`, index + 11])) });
    await Promise.all(pending);
    assert.deepEqual([...entries.keys()], [oldSnapshot, releaseSnapshot]);
    assert.equal(entries.get(releaseSnapshot).headers.get("access-control-allow-origin"), null);
    const second = await handler.fetch(request(basePath, "GET", { origin: wwwOrigin }), fixture.env);
    assert.equal(second.headers.get("access-control-allow-origin"), wwwOrigin);
    assert.equal(fixture.lookups.length, 5);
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
      assert.equal(fixture.lookups.length, 5);
    }
  } finally {
    if (previous) Object.defineProperty(globalThis, "caches", previous);
    else delete globalThis.caches;
  }
});

test("filtered reads and votes use pinned registered article identities across stable title changes", async () => {
  const first = "bientot-adopte";
  const second = "autre-nouvelle";
  let published = [];
  await withCatalog(url => {
    assert.equal(url, `${localOrigin}/actualites-voix.json`);
    return json({ articles: published });
  }, (handler, fetches) => withoutCache(async () => {
    const fixture = setup((key, internal) => json({ key, total: internal.method === "POST" ? 12 : 11 }));
    fixture.env.SOS_VOIX_ACTU_ENV = "local";
    assert.equal((await handler.fetch(vote(first, { origin: localOrigin }), fixture.env)).status, 404);
    assert.deepEqual(fixture.lookups, []);

    published = [article(first), article(second, { category: "Adoption", date: "2028-02-29" })];
    const voteResponse = await handler.fetch(vote(first, { origin: localOrigin }), fixture.env);
    assert.equal(voteResponse.status, 200);
    assert.deepEqual(await voteResponse.json(), { key: `actu:${first}`, total: 12 });
    const batch = await handler.fetch(request(`${basePath}?articles=${second}%2C${first}`), fixture.env);
    assert.equal(batch.status, 200);
    assert.deepEqual(await batch.json(), { counts: { [`actu:${second}`]: 11, [`actu:${first}`]: 11 } });

    published[0].title = "Le titre a changé";
    assert.equal((await handler.fetch(vote(first, { origin: localOrigin }), fixture.env)).status, 200);
    assert.deepEqual(fixture.lookups, [first, second, first, first].map(id => `actu:${id}`));
    assert.equal(fetches.length, 4);
    assert.equal(fixture.historicalBindingReads(), 0);
  }));
});

test("reuses recognized per-article cache keys across queries and never caches POSTs", async () => {
  const first = "premiere-nouvelle";
  const second = "seconde-nouvelle";
  await withCatalog(url => {
    assert.equal(url, catalogUrl);
    return json({ articles: [article(first), article(second)] });
  }, async (handler, fetches) => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, "caches");
    const entries = new Map();
    const pending = [];
    Object.defineProperty(globalThis, "caches", { configurable: true, value: { default: {
      async match(key) { return entries.get(key.url)?.clone(); },
      async put(key, value) { entries.set(key.url, value); }
    } } });
    try {
      const fixture = setup();
      const context = { waitUntil(task) { pending.push(task); } };
      for (const [ids, currentOrigin] of [[`${first},${second}`, origin], [`${second},${first}`, wwwOrigin], [second, origin]]) {
        const response = await handler.fetch(request(`${basePath}?articles=${ids}`, "GET", { origin: currentOrigin }), fixture.env, context);
        assert.equal(response.status, 200);
        assert.equal(response.headers.get("access-control-allow-origin"), currentOrigin);
        await Promise.all(pending);
      }
      assert.deepEqual(fixture.lookups, [`actu:${first}`, `actu:${second}`]);
      assert.equal((await handler.fetch(vote(first), fixture.env, context)).status, 200);
      assert.equal(fixture.lookups.length, 3);
      assert.deepEqual([...entries.keys()].sort(), [first, second].map(id => `https://voix-module.example${basePath}/${id}`).sort());
      assert.ok([...entries.values()].every(value => !value.headers.has("access-control-allow-origin")));
      assert.deepEqual(fetches, [catalogUrl]);
      assert.equal(fixture.historicalBindingReads(), 0);
    } finally {
      if (previous) Object.defineProperty(globalThis, "caches", previous);
      else delete globalThis.caches;
    }
  });
});

test("rejects malformed, oversized and unknown selections before Durable Object admission", async () => {
  await withCatalog(() => json({ articles: [article("dans-le-catalogue")] }), async (handler, fetches) => {
    const fixture = setup();
    for (const query of [
      "articles=", "articles=Uppercase", "articles=double--tiret", "articles=a,a",
      "articles=a&articles=b", "articles=a&url=https://example.com", "articles=a%2Fetc",
      "articles=a,b,c,d,e,f,g,h,i", `articles=${"a".repeat(65)}`, "articles=a,"
    ]) {
      const response = await handler.fetch(request(`${basePath}?${query}`), fixture.env);
      assert.equal(response.status, 404, query);
    }
    assert.equal((await handler.fetch(vote("inconnu", { body: "{}" }), fixture.env)).status, 400);
    assert.equal((await handler.fetch(vote("inconnu", { origin: "https://example.com" }), fixture.env)).status, 403);
    assert.deepEqual(fetches, []);
    assert.equal((await handler.fetch(vote("inconnu"), fixture.env)).status, 404);
    assert.equal((await handler.fetch(request(`${basePath}?articles=dans-le-catalogue,inconnu`), fixture.env)).status, 404);
    assert.deepEqual(fetches, [catalogUrl]);
    assert.deepEqual(fixture.lookups, []);
  });
});

test("catalog transport or schema failures leave historical endpoints available", async () => {
  for (const badReply of [
    () => { throw new Error("network unavailable"); },
    () => Response.redirect("https://example.com/false-catalog"),
    () => new Response("{}", { status: 200, headers: { "Content-Type": "text/html" } }),
    () => json({ articles: [] }, 200, { "Content-Length": String(256 * 1024 + 1) }),
    () => new Response(new Uint8Array(256 * 1024 + 1), { headers: { "Content-Type": "application/json" } }),
    () => json({ articles: Array.from({ length: 251 }, (_, index) => article(`post-${index}`)) }),
    ...[
      [article("same-id"), article("same-id")],
      [article(articleIds[0])],
      [article("bad-title", { title: " " })],
      [article("bad-content", { paragraphs: [" "] })],
      [article("bad-date", { date: "2027-02-29" })],
      [article("bad-category", { category: "x".repeat(81) })],
      [article("extra-field", { unexpected: "value" })]
    ].map(articles => () => json({ articles }))
  ]) {
    await withCatalog(badReply, (handler, fetches) => withoutCache(async () => {
      const fixture = setup();
      const unavailable = await handler.fetch(vote("nouvelle"), fixture.env);
      assert.equal(unavailable.status, 503);
      assert.deepEqual(await unavailable.json(), { error: "unavailable" });
      assert.equal((await handler.fetch(request(`${basePath}?articles=nouvelle`), fixture.env)).status, 503);
      assert.deepEqual(fixture.lookups, []);
      assert.equal((await handler.fetch(request(), fixture.env)).status, 200);
      assert.equal((await handler.fetch(request(`${basePath}?articles=${articleIds[0]}`), fixture.env)).status, 200);
      assert.equal((await handler.fetch(vote(articleIds[0]), fixture.env)).status, 200);
      assert.deepEqual(fetches, [catalogUrl]);
      assert.deepEqual(fixture.lookups, [...articleIds, articleIds[0], articleIds[0]].map(id => `actu:${id}`));
      assert.equal(fixture.historicalBindingReads(), 0);
    }));
  }
});

test("dedicated configuration enables only named release endpoints on its isolated account", () => {
  const config = readFileSync(join(__dirname, "..", "wrangler.voix-actualites.toml"), "utf8");
  for (const [section, enabled, dailyLimit] of [
    ["vars", "false", 5000],
    ["env.staging.vars", "true", 5000],
    ["env.production.vars", "true", 5000],
    ["env.local.vars", "true", 5]
  ]) {
    const escaped = section.replace(/\./g, "\\.");
    const body = config.match(new RegExp(`^\\[${escaped}\\]\\s*\\n([\\s\\S]*?)(?=^\\[|(?![\\s\\S]))`, "m"))?.[1];
    assert.ok(body, section);
    assert.match(body, new RegExp(`^SOS_VOIX_ACTU_ENABLED = "${enabled}"$`, "m"));
    assert.match(body, new RegExp(`^SOS_VOIX_ACTU_DAILY_ARTICLE_LIMIT = "${dailyLimit}"$`, "m"));
  }
  const entrypoints = config.split(/^\[env\.(?:staging|production|local)\]$/m);
  const endpoints = entrypoints.map(section => section.match(/^workers_dev = (true|false)$/m)?.[1]);
  assert.deepEqual(endpoints, ["false", "true", "true", "false"]);
  assert.doesNotMatch(config, /^preview_urls = true$/m);
  assert.match(config, /^account_id = "2545455adc31ce1f8b654d421201ecc6"$/m);
  assert.match(config, /\[exports\.VoixActualitesCounter\][\s\S]*?storage\s*=\s*"sqlite"/);
  assert.doesNotMatch(config, /^\s*(script_name|remote)\s*=|^\[\[?(?:kv_namespaces|d1_databases|services|queues|triggers|migrations)\b/m);
});
