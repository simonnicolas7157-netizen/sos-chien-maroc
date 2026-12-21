"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { ARTICLES, Element, flush, setup } = require("./voix_actualites_harness.js");

const [SPA, A, B] = ARTICLES;
const storageKey = (id) => "SOS_VOIX_ACTU:v1:actu:" + id;
const count = (env, id) => env.widget(id).querySelector("[data-voix-actu-count]").textContent;
const status = (env, id) => env.widget(id).querySelector("[data-voix-actu-status]").textContent;
const posts = (env) => env.requests.filter(({ options }) => options.method === "POST");
const snapshot = () => ({ counts: Object.fromEntries(ARTICLES.map(({ id }, index) => ["actu:" + id, 100 + index])) });
const response = (body, code = 200) => ({ ok: code >= 200 && code < 300, status: code, json: async () => body });
const OPERATION = "824c0d75-bc5e-46c0-a24d-e56dc39b5d49";

test("hidden news causes zero traffic; showing it performs one batch read and never polls", async () => {
  const env = setup();
  env.installVoix();
  const originalBodies = env.list.children.map((card) => card.querySelector(".news-card__body"));
  assert.equal(env.requests.length, 0);
  assert.equal(env.list.querySelectorAll("[data-voix-actu]").length, 5);
  env.window.SOS_VOIX_ACTU.init();
  env.installVoix();
  assert.equal(env.list.querySelectorAll("[data-voix-actu]").length, 5);
  assert.equal(env.requests.length, 0);
  await env.showNews();
  await env.showNews();
  env.window.SOS_VOIX_ACTU.init();
  await flush();
  assert.equal(env.requests.length, 1);
  assert.equal(env.requests[0].url, "https://sos-voix-actualites.balistoss57.workers.dev/v1/voix-actualites");
  assert.equal(env.requests[0].options.method, "GET");
  assert.equal(env.requests[0].options.credentials, "omit");
  assert.equal(env.requests[0].options.referrerPolicy, "no-referrer");
  assert.equal(env.timers.size, 0);
  env.list.children.forEach((card, index) => {
    assert.equal(card.querySelector(".news-card__body"), originalBodies[index]);
    assert.equal(originalBodies[index].children[0].textContent, ARTICLES[index].title);
  });
});

test("without IntersectionObserver the existing news route triggers the sole read", async () => {
  const env = setup({ intersection: false });
  env.installVoix();
  assert.equal(env.requests.length, 0);
  await env.showNews();
  assert.equal(env.requests.length, 1);
  env.news.hidden = true;
  env.dispatch("hashchange", {});
  await env.showNews();
  assert.equal(env.requests.length, 1);
});

test("a background document waits until it becomes visible", async () => {
  const env = setup();
  env.document.visibilityState = "hidden";
  env.installVoix();
  await env.showNews();
  assert.equal(env.requests.length, 0);
  env.document.visibilityState = "visible";
  env.dispatchDocument("visibilitychange", {});
  await flush();
  assert.equal(env.requests.length, 1);
});

test("article A and B have independent counts, operation IDs, storage and locks", async () => {
  const env = setup();
  env.installVoix();
  await env.showNews();
  assert.equal(count(env, A.id), "101 voix");
  assert.equal(count(env, B.id), "102 voix");
  await env.click(env.button(A.id));
  const storedA = env.values.get(storageKey(A.id));
  assert.equal(count(env, A.id), "999 voix");
  assert.equal(count(env, B.id), "102 voix");
  assert.equal(env.values.has(storageKey(B.id)), false);
  assert.equal(env.button(A.id).disabled, true);
  assert.equal(env.button(B.id).disabled, false);
  await env.click(env.button(B.id));
  const a = JSON.parse(storedA);
  const b = JSON.parse(env.values.get(storageKey(B.id)));
  assert.equal(a.status, "confirmed");
  assert.equal(b.status, "confirmed");
  assert.notEqual(a.operationId, b.operationId);
  assert.equal(env.values.get(storageKey(A.id)), storedA);
  assert.deepEqual(env.locks, [storageKey(A.id), storageKey(B.id)]);
  assert.deepEqual(posts(env).map((item) => item.url.split("/").at(-1)), [A.id, B.id]);
  for (const request of posts(env)) {
    assert.equal(request.options.headers["Content-Type"], "text/plain;charset=UTF-8");
    assert.deepEqual(Object.keys(JSON.parse(request.options.body)), ["operationId"]);
    assert.equal(request.options.credentials, "omit");
    assert.equal(request.options.cache, "no-store");
  }
  assert.ok(env.storageAccesses.every(({ key }) => key.startsWith("SOS_VOIX_ACTU:v1:actu:")));
});

test("voting for the SPA article leaves each of the four previous widgets independent", async () => {
  const env = setup();
  env.installVoix();
  await env.showNews();
  const historical = ARTICLES.slice(1).map(({ id }) => ({ id, widget: env.widget(id), total: count(env, id) }));
  assert.equal(count(env, SPA.id), "100 voix");
  assert.equal(env.list.children[0].querySelector("h3").textContent, SPA.title);

  await env.click(env.button(SPA.id));

  assert.equal(count(env, SPA.id), "999 voix");
  assert.equal(env.button(SPA.id).getAttribute("aria-pressed"), "true");
  assert.deepEqual(posts(env).map(({ url }) => new URL(url).pathname), [`/v1/voix-actualites/${SPA.id}`]);
  assert.deepEqual([...env.values.keys()], [storageKey(SPA.id)]);
  assert.deepEqual(env.locks, [storageKey(SPA.id)]);
  for (const { id, widget, total } of historical) {
    assert.equal(env.widget(id), widget);
    assert.equal(count(env, id), total);
    assert.equal(env.button(id).disabled, false);
    assert.equal(env.button(id).getAttribute("aria-pressed"), "false");
  }
});

test("pending is persisted before POST, and rapid repeat clicks issue a single operation", async () => {
  let release;
  const env = setup({ fetchImpl: (request, { values }) => {
    if (request.options.method === "GET") return response(snapshot());
    const body = JSON.parse(request.options.body);
    const record = JSON.parse(values.get(storageKey(A.id)));
    assert.equal(record.status, "pending");
    assert.equal(record.operationId, body.operationId);
    return new Promise((resolve) => { release = resolve; });
  } });
  env.installVoix();
  await env.showNews();
  await env.click(env.button(A.id));
  await env.click(env.button(A.id));
  assert.equal(posts(env).length, 1);
  assert.equal(env.button(A.id).getAttribute("aria-busy"), "true");
  release(response({ key: "actu:" + A.id, total: 102 }));
  await flush();
  assert.equal(JSON.parse(env.values.get(storageKey(A.id))).status, "confirmed");
  assert.equal(env.button(A.id).getAttribute("aria-busy"), null);
  assert.equal(env.button(A.id).getAttribute("aria-pressed"), "true");
  assert.equal(env.timers.size, 0);
});

test("batch quota, service and network failures open a page circuit with no retry", async (t) => {
  for (const mode of ["quota", "unavailable", "network", "malformed"]) await t.test(mode, async () => {
    const env = setup({ fetchImpl: async () => {
      if (mode === "network") throw new Error("offline");
      if (mode === "malformed") return response({ counts: { ["actu:" + A.id]: -1 } });
      return response({ error: "unavailable" }, mode === "quota" ? 429 : 503);
    } });
    env.installVoix();
    await env.showNews();
    for (const { id } of ARTICLES) {
      assert.equal(env.button(id).disabled, true);
      assert.equal(count(env, id), "Indisponible");
      await env.click(env.button(id));
    }
    await env.showNews();
    env.window.SOS_VOIX_ACTU.init();
    env.expireTimers();
    await flush();
    assert.equal(env.requests.length, 1);
    assert.equal(posts(env).length, 0);
    assert.equal(env.timers.size, 0);
  });
});

test("uncertain POST never reports success and disables further requests on this page", async (t) => {
  for (const mode of ["network", "quota", "unavailable", "invalid-receipt", "zero-receipt"]) await t.test(mode, async () => {
    const env = setup({ fetchImpl: async ({ options }) => {
      if (options.method === "GET") return response(snapshot());
      if (mode === "network") throw new Error("offline");
      if (mode === "invalid-receipt") return response({ key: "actu:" + B.id, total: 101 });
      if (mode === "zero-receipt") return response({ key: "actu:" + A.id, total: 0 });
      return response({}, mode === "quota" ? 429 : 503);
    } });
    env.installVoix();
    await env.showNews();
    await env.click(env.button(A.id));
    assert.equal(JSON.parse(env.values.get(storageKey(A.id))).status, "pending");
    assert.match(status(env, A.id), /ne peut pas être confirmée/);
    assert.equal(env.button(A.id).getAttribute("aria-pressed"), "false");
    assert.equal(count(env, A.id), "101 voix");
    assert.equal(env.button(B.id).disabled, true);
    env.window.SOS_VOIX_ACTU.init();
    await env.showNews();
    await env.click(env.button(A.id));
    await env.click(env.button(B.id));
    assert.equal(env.requests.length, 2);
    assert.equal(posts(env).length, 1);
  });
});

test("timeout aborts both unresponsive fetch and unresponsive JSON bodies without retry", async (t) => {
  for (const bodyStalls of [false, true]) await t.test(bodyStalls ? "JSON body" : "fetch", async () => {
    const env = setup({ fetchImpl: async () => bodyStalls
      ? { ok: true, status: 200, json: () => new Promise(() => {}) }
      : new Promise(() => {}) });
    env.installVoix();
    await env.showNews();
    assert.equal(env.timers.size, 1);
    assert.equal([...env.timers.values()][0].delay, 8000);
    const signal = env.requests[0].options.signal;
    assert.equal(signal.aborted, false);
    env.expireTimers();
    await flush();
    assert.equal(signal.aborted, true);
    assert.equal(env.timers.size, 0);
    assert.equal(count(env, A.id), "Indisponible");
    await env.showNews();
    assert.equal(env.requests.length, 1);
  });
});

test("POST timeout retains a pending operation and never counts a speculative success", async () => {
  const env = setup({ fetchImpl: ({ options }) => options.method === "GET" ? response(snapshot()) : new Promise(() => {}) });
  env.installVoix();
  await env.showNews();
  await env.click(env.button(A.id));
  const pending = env.values.get(storageKey(A.id));
  assert.equal(JSON.parse(pending).status, "pending");
  env.expireTimers();
  await flush();
  assert.equal(posts(env)[0].options.signal.aborted, true);
  assert.equal(env.values.get(storageKey(A.id)), pending);
  assert.equal(env.button(A.id).disabled, true);
  assert.equal(count(env, A.id), "101 voix");
  assert.equal(env.timers.size, 0);
});

test("reload of pending operation waits for an explicit click and reuses the same UUID", async () => {
  const env = setup({ stored: [[storageKey(A.id), JSON.stringify({ operationId: OPERATION, status: "pending" })]] });
  env.installVoix();
  await env.showNews();
  assert.equal(posts(env).length, 0);
  assert.equal(env.button(A.id).textContent, "Réessayer ma voix");
  assert.equal(env.button(A.id).disabled, false);
  await env.click(env.button(A.id));
  assert.equal(JSON.parse(posts(env)[0].options.body).operationId, OPERATION);
  assert.equal(JSON.parse(env.values.get(storageKey(A.id))).status, "confirmed");
});

test("a stored confirmed receipt locks only that article and resists a stale batch count", async () => {
  const env = setup({ stored: [[storageKey(A.id), JSON.stringify({ operationId: OPERATION, status: "confirmed", total: 1200 })]] });
  env.installVoix();
  await env.showNews();
  assert.equal(count(env, A.id), "1 200 voix");
  assert.equal(env.button(A.id).disabled, true);
  assert.equal(env.button(B.id).disabled, false);
  await env.click(env.button(A.id));
  assert.equal(posts(env).length, 0);
});

test("blocked storage retains a page-only lock while other articles remain usable", async () => {
  const env = setup({ storageBlocked: true });
  env.installVoix();
  await env.showNews();
  await env.click(env.button(A.id));
  await env.click(env.button(A.id));
  assert.equal(posts(env).length, 1);
  assert.equal(env.button(A.id).disabled, true);
  assert.equal(env.button(A.id).getAttribute("aria-pressed"), "true");
  assert.equal(env.button(B.id).disabled, false);
  assert.equal(env.values.size, 0);
});

test("storage events update the selected article and never trigger network traffic", async () => {
  const env = setup(); env.installVoix(); await env.showNews();
  const requests = env.requests.length;
  env.dispatch("storage", { key: storageKey(A.id), newValue: JSON.stringify({ operationId: OPERATION, status: "confirmed", total: 150 }) });
  assert.equal(env.button(A.id).disabled, true);
  assert.equal(count(env, A.id), "150 voix");
  assert.equal(env.button(B.id).disabled, false);
  env.dispatch("storage", { key: "sos_chien_maroc_support_v2", newValue: JSON.stringify({ supported: true }) });
  env.dispatch("storage", { key: storageKey(B.id), newValue: "not-json" });
  await flush();
  assert.equal(env.requests.length, requests);
  assert.equal(env.button(B.id).disabled, false);
});

test("unknown and ambiguously matched cards fail closed rather than inventing an ID", async () => {
  const unknown = setup({ titles: ["Une nouvelle publication non enregistrée"] });
  unknown.installVoix(); await unknown.showNews();
  assert.equal(unknown.list.querySelectorAll("[data-voix-actu]").length, 0);
  assert.equal(unknown.requests.length, 0);
  const duplicate = setup({ titles: [A.title, A.title, B.title] });
  duplicate.installVoix(); await duplicate.showNews();
  assert.equal(duplicate.widget(A.id), null);
  assert.ok(duplicate.widget(B.id));
  assert.equal(duplicate.list.querySelectorAll("[data-voix-actu]").length, 1);
});

test("replacement cards are remounted once without extra reads or editorial mutation", async () => {
  const env = setup(); env.installVoix(); await env.showNews();
  const oldRoots = ARTICLES.map(({ id }) => env.widget(id));
  const cards = ARTICLES.map(({ title }) => {
    const card = new Element("article"); card.className = "news-card";
    const body = new Element("div"); body.className = "news-card__body";
    const heading = new Element("h3"); heading.textContent = title;
    body.append(heading); card.append(body); return card;
  });
  env.list.replaceChildren(...cards);
  env.notifyCardsChanged(); env.notifyCardsChanged();
  await flush();
  assert.equal(env.list.querySelectorAll("[data-voix-actu]").length, 5);
  assert.equal(env.requests.length, 1);
  ARTICLES.forEach(({ id, title }, index) => {
    assert.notEqual(env.widget(id), oldRoots[index]);
    assert.equal(cards[index].querySelector("h3").textContent, title);
  });
  assert.equal(env.cardsObservers.length, 1);
  assert.deepEqual(Object.keys(env.cardsObservers[0].options), ["childList"]);
});

test("unrecognised site origins never mount a widget or contact an API", async () => {
  for (const origin of ["https://example.test", "http://localhost:8080"]) {
    const env = setup({ origin });
    env.installVoix(); await env.showNews();
    assert.equal(env.list.querySelectorAll("[data-voix-actu]").length, 0);
    assert.equal(env.requests.length, 0);
  }
});

test("the explicit local preview origin targets only the local Worker", async () => {
  const env = setup({ origin: "http://127.0.0.1:8080" });
  env.installVoix(); await env.showNews();
  await env.click(env.button(A.id));
  assert.equal(env.requests.length, 2);
  assert.ok(env.requests.every(({ url }) => url.startsWith("http://127.0.0.1:8787/v1/voix-actualites")));
});
