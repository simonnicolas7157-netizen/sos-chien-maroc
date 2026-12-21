"use strict";

const assert = require("node:assert/strict");
const { createServer } = require("node:http");
const { performance } = require("node:perf_hooks");
const test = require("node:test");

// Opt-in integration tests. These refuse any non-loopback target, even when an
// environment variable is accidentally set to a deployed service.
const target = process.env.SOS_VOIX_ACTU_TEST_URL;
const quotaTarget = process.env.SOS_VOIX_ACTU_QUOTA_TEST_URL;
const catalogTest = process.env.SOS_VOIX_ACTU_TEST_CATALOG === "true";
const restart = process.env.SOS_VOIX_ACTU_TEST_RESTART === "true";
const origin = "http://127.0.0.1:8080";
const basePath = "/v1/voix-actualites";
const spaId = "appel-spa-maroc-17-dec-2026";
const ids = ["mobilisation-trocadero", "verifier-appel-aide", "verifier-beneficiaire", "adoption-responsable"];

function localUrl(value) {
  const parsed = new URL(value);
  assert.equal(parsed.protocol, "http:");
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname), "integration tests never contact a deployed Worker");
  assert.equal(parsed.pathname, "/");
  assert.equal(parsed.username + parsed.password + parsed.search + parsed.hash, "");
  return parsed.origin;
}

function operation(index) {
  return `00000000-0000-4000-8000-${index.toString(16).padStart(12, "0")}`;
}

async function post(server, article, operationId) {
  const started = performance.now();
  const response = await fetch(localUrl(server) + basePath + "/" + article, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "text/plain;charset=UTF-8" },
    body: JSON.stringify({ operationId }),
    signal: AbortSignal.timeout(15000)
  });
  return { status: response.status, receipt: await response.json(), elapsed: performance.now() - started, retryAfter: response.headers.get("Retry-After") };
}

test("real local SQLite: article isolation, concurrent idempotence and paced bursts", { skip: !target || restart }, async (t) => {
  const response = await fetch(localUrl(target) + basePath, { headers: { Origin: origin }, signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).counts, Object.fromEntries([spaId, ...ids].map(id => [`actu:${id}`, 0])), "use a fresh local persistence directory for the initial run");

  await t.test("A and B remain independent, including the same operation ID", async () => {
    const first = await post(target, ids[0], operation(1));
    assert.deepEqual(first.receipt, { key: `actu:${ids[0]}`, total: 1 });
    assert.equal(first.status, 200);
    const duplicateBurst = await Promise.all(Array.from({ length: 50 }, () => post(target, ids[0], operation(1))));
    for (const result of duplicateBurst) {
      assert.equal(result.status, 200);
      assert.deepEqual(result.receipt, first.receipt);
    }
    const other = await post(target, ids[1], operation(1));
    assert.equal(other.status, 200);
    assert.deepEqual(other.receipt, { key: `actu:${ids[1]}`, total: 1 });
  });

  let nextOperation = 100;
  let expected = 0;
  for (const rps of [50, 100, 200]) {
    await t.test(`${rps} requests/s: no lost or duplicate increments`, async () => {
      const start = performance.now();
      const results = await Promise.all(Array.from({ length: rps }, (_, index) => {
        const operationId = operation(nextOperation++);
        return new Promise(resolve => setTimeout(resolve, Math.round(index * 1000 / rps)))
          .then(() => post(target, ids[2], operationId));
      }));
      for (const result of results) {
        assert.equal(result.status, 200);
        assert.equal(result.receipt.key, `actu:${ids[2]}`);
      }
      assert.deepEqual(results.map(result => result.receipt.total).sort((a, b) => a - b), Array.from({ length: rps }, (_, index) => expected + index + 1));
      expected += rps;
      const durations = results.map(result => result.elapsed).sort((a, b) => a - b);
      t.diagnostic(JSON.stringify({ requestedRps: rps, accepted: results.length, elapsedMs: Math.round(performance.now() - start), p95ResponseMs: Math.round(durations[Math.ceil(durations.length * .95) - 1]) }));
    });
  }
  const replay = await post(target, ids[2], operation(100));
  assert.equal(replay.status, 200);
  assert.equal(replay.receipt.total, 350);
});

test("real local SQLite: admission cap rejects writes and preserves accepted replays", { skip: !quotaTarget || restart }, async () => {
  const results = await Promise.all(Array.from({ length: 25 }, (_, index) => post(quotaTarget, ids[0], operation(index + 1000))));
  const accepted = results.filter(result => result.status === 200);
  const limited = results.filter(result => result.status === 429);
  assert.equal(accepted.length, 5, "quota test server must use a five-voice article cap");
  assert.equal(limited.length, 20);
  assert.deepEqual(accepted.map(result => result.receipt.total).sort((a, b) => a - b), [1, 2, 3, 4, 5]);
  for (const result of limited) {
    assert.deepEqual(result.receipt, { error: "daily_article_limit" });
    assert.ok(Number(result.retryAfter) > 0);
  }
  const acceptedIndex = results.findIndex(result => result.status === 200);
  const replay = await post(quotaTarget, ids[0], operation(acceptedIndex + 1000));
  assert.equal(replay.status, 200);
  assert.equal(replay.receipt.total, 5);
  const other = await post(quotaTarget, ids[1], operation(9999));
  assert.equal(other.status, 200);
  assert.equal(other.receipt.total, 1);
});

test("real local SQLite: new publications are admitted without a Worker restart", { skip: !target || !catalogTest || restart }, async (t) => {
  const first = "integration-actualite-a";
  const second = "integration-actualite-b";
  const catalog = { articles: [] };
  const fixture = createServer((request, response) => {
    if (request.method !== "GET" || request.url !== "/actualites-voix.json") {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    response.end(JSON.stringify(catalog));
  });
  await new Promise((resolve, reject) => {
    fixture.once("error", reject);
    fixture.listen(8080, "127.0.0.1", resolve);
  });
  t.after(() => new Promise(resolve => fixture.close(resolve)));

  const read = async (...articles) => {
    const response = await fetch(localUrl(target) + basePath + "?articles=" + articles.join(","), {
      headers: { Origin: origin },
      signal: AbortSignal.timeout(15000)
    });
    return { status: response.status, receipt: await response.json() };
  };

  assert.equal((await read(first)).status, 404);
  assert.equal((await post(target, first, operation(21000))).status, 404);
  catalog.articles.push({ id: first, title: "Première publication", paragraphs: ["Texte publié"] });
  const vote = await post(target, first, operation(21000));
  assert.equal(vote.status, 200);
  assert.deepEqual(vote.receipt, { key: `actu:${first}`, total: 1 });

  catalog.articles[0].title = "Titre corrigé";
  catalog.articles.push({ id: second, title: "Autre publication", paragraphs: ["Un autre texte"] });
  assert.deepEqual(await read(first, second), {
    status: 200, receipt: { counts: { [`actu:${first}`]: 1, [`actu:${second}`]: 0 } }
  });
  const duplicate = await post(target, first, operation(21000));
  assert.equal(duplicate.status, 200);
  assert.deepEqual(duplicate.receipt, vote.receipt);
  const independentVote = await post(target, second, operation(21000));
  assert.equal(independentVote.status, 200);
  assert.deepEqual(independentVote.receipt, { key: `actu:${second}`, total: 1 });
});

test("real local SQLite: receipts and deduplication survive runtime restart", { skip: !target || !restart }, async () => {
  for (const [article, operationId, total] of [[ids[0], operation(1), 1], [ids[1], operation(1), 1], [ids[2], operation(100), 350]]) {
    const replay = await post(target, article, operationId);
    assert.equal(replay.status, 200);
    assert.deepEqual(replay.receipt, { key: `actu:${article}`, total });
  }
});
