"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");

const source = readFileSync(join(__dirname, "..", "worker.js"), "utf8");
const worker = import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
const origin = "https://sos-chien-maroc.fr";

test("Worker reads and increments with CORS for both approved origins", async () => {
  const { default: handler } = await worker;
  const store = new Map();
  const env = { COMPTEUR: {
    async get(key) { return store.get(key) ?? null; },
    async put(key, value) { store.set(key, value); }
  } };
  const request = (method, requestOrigin = origin) => new Request("https://example.test/", {
    method,
    headers: { Origin: requestOrigin, "Access-Control-Request-Headers": "content-type" }
  });
  let response = await handler.fetch(request("GET"), env);
  assert.equal(response.headers.get("access-control-allow-origin"), origin);
  assert.equal(response.headers.get("access-control-allow-methods"), "GET, POST, OPTIONS");
  assert.equal(response.headers.get("access-control-allow-headers"), "Content-Type");
  assert.equal(response.headers.get("content-type"), "application/json; charset=utf-8");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("vary"), "Origin");
  assert.deepEqual(await response.json(), { total: 0 });
  response = await handler.fetch(request("POST"), env);
  assert.deepEqual(await response.json(), { total: 1 });
  assert.equal(store.get("total"), "1");
  response = await handler.fetch(request("OPTIONS"), env);
  assert.equal(response.status, 204);
  assert.match(response.headers.get("access-control-allow-methods"), /POST/);
  assert.equal(response.headers.get("access-control-allow-headers"), "Content-Type");
  response = await handler.fetch(request("GET", "https://www.sos-chien-maroc.fr"), env);
  assert.equal(response.headers.get("access-control-allow-origin"), "https://www.sos-chien-maroc.fr");
  assert.deepEqual(await response.json(), { total: 1 });
  assert.equal((await handler.fetch(request("DELETE"), env)).status, 405);
  assert.equal((await handler.fetch(request("GET", "https://evil.example"), env)).status, 403);
});

test("Worker reports invalid values and unavailable KV without fabricating counts", async () => {
  const { default: handler } = await worker;
  const missing = await handler.fetch(new Request("https://example.test/"), {});
  assert.equal(missing.status, 503);
  assert.deepEqual(await missing.json(), { error: "KV binding COMPTEUR is not configured correctly" });

  for (const get of [async () => "invalid", async () => { throw new Error("KV unavailable"); }]) {
    const response = await handler.fetch(new Request("https://example.test/"), { COMPTEUR: { get } });
    assert.ok(response.status === 500 || response.status === 503);
  }
});
