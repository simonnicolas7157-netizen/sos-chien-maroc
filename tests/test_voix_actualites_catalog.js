"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { ARTICLES, flush, setup } = require("./voix_actualites_harness.js");

const publication = {
  id: "suivi-des-adoptions-2026",
  title: "Suivi des adoptions en 2026",
  paragraphs: ["Voici le bilan des adoptions de l’année.", "Les nouvelles familles donnent des nouvelles des chiens."],
  category: "Adoption",
  date: "2026-12-17"
};

function catalogReads(env) {
  return env.requests.flatMap(({ url, options }) => {
    const articles = new URL(url).searchParams.get("articles");
    return options.method === "GET" && articles ? [articles.split(",")] : [];
  });
}

function postRequests(env) {
  return env.requests.filter(({ options }) => options.method === "POST");
}

test("the news view loads its publication catalog once and adds a vote to each new card", async () => {
  const env = setup({ catalog: { articles: [publication] } });
  env.document.visibilityState = "hidden";
  const historicalCards = [...env.list.children];
  env.installVoix();
  await env.showNews();

  assert.equal(env.catalogRequests.length, 0);
  assert.equal(env.requests.length, 0);
  assert.equal(env.article(publication.id), null);

  env.document.visibilityState = "visible";
  env.dispatchDocument("visibilitychange", {});
  await flush();
  await env.showNews();
  env.window.SOS_VOIX_ACTU.init();
  await flush();

  assert.equal(env.catalogRequests.length, 1);
  assert.equal(env.catalogRequests[0].url, "https://sos-chien-maroc.fr/actualites-voix.json");
  assert.equal(env.catalogRequests[0].options.method, "GET");
  const card = env.article(publication.id);
  assert.equal(env.list.children[0], card);
  assert.equal(card.querySelector("h3").textContent, publication.title);
  assert.ok(card.textContent.includes(publication.category));
  for (const paragraph of publication.paragraphs) assert.ok(card.textContent.includes(paragraph));
  assert.ok(card.contains(env.button(publication.id)));
  assert.equal(env.button(publication.id).textContent, "Je porte ma voix");
  assert.deepEqual(env.list.children.slice(1), historicalCards);
  assert.deepEqual(catalogReads(env), []);
  assert.equal(env.requests.length, 1);
});

test("new counter reads are limited to intersecting articles, grouped and never repeated", async () => {
  const articles = Array.from({ length: 10 }, (_, index) => ({
    ...publication, id: "publication-" + (index + 1), title: "Actualité " + (index + 1)
  }));
  const env = setup({ catalog: { articles } });
  env.installVoix();
  await env.showNews();

  const widgets = articles.map(({ id }) => env.widget(id));
  env.notifyIntersection(widgets, false);
  await flush();
  assert.deepEqual(catalogReads(env), []);

  env.notifyIntersection(widgets.slice(0, 9));
  await flush();
  assert.deepEqual(catalogReads(env).map((batch) => batch.length), [8, 1]);
  assert.deepEqual(catalogReads(env).flat().sort(), articles.slice(0, 9).map(({ id }) => id).sort());
  assert.equal(env.button(articles[0].id).disabled, false);
  assert.equal(env.button(articles[9].id).disabled, true);

  env.notifyIntersection(widgets);
  await flush();
  env.notifyIntersection(widgets);
  await env.showNews();
  assert.deepEqual(catalogReads(env).map((batch) => batch.length), [8, 1, 1]);
  assert.deepEqual(catalogReads(env).flat().sort(), articles.map(({ id }) => id).sort());
  assert.equal(env.catalogRequests.length, 1);
  assert.equal(env.timers.size, 0);
});

test("a corrected title preserves a vote under the permanent article ID", async () => {
  const { id } = publication;
  const first = setup({ catalog: { articles: [publication] } });
  first.installVoix();
  await first.showNews();
  first.notifyIntersection([first.widget(id)]);
  await flush();
  await first.click(first.button(id));

  const storageKey = "SOS_VOIX_ACTU:v1:actu:" + id;
  const receipt = JSON.parse(first.values.get(storageKey));
  assert.equal(receipt.status, "confirmed");
  const posts = postRequests(first);
  assert.equal(posts.length, 1);
  assert.equal(new URL(posts[0].url).pathname, "/v1/voix-actualites/" + id);
  assert.equal(JSON.parse(posts[0].options.body).operationId, receipt.operationId);

  const edited = { ...publication, title: "Bilan des adoptions au 17 décembre" };
  const second = setup({ catalog: { articles: [edited] }, stored: [...first.values] });
  second.installVoix();
  await second.showNews();
  second.notifyIntersection([second.widget(id)]);
  await flush();
  await second.click(second.button(id));

  assert.equal(second.article(id).querySelector("h3").textContent, edited.title);
  assert.deepEqual(catalogReads(second), [[id]]);
  assert.equal(second.button(id).getAttribute("aria-pressed"), "true");
  assert.equal(second.values.get(storageKey), first.values.get(storageKey));
  assert.equal(postRequests(second).length, 0);
});

test("without an intersection observer, a new publication can accept a vote without a speculative read", async () => {
  const env = setup({ intersection: false, catalog: { articles: [publication] } });
  env.installVoix();
  await env.showNews();
  assert.equal(env.button(publication.id).disabled, false);
  await env.click(env.button(publication.id));
  assert.equal(env.button(publication.id).getAttribute("aria-pressed"), "true");
  assert.deepEqual(catalogReads(env), []);
  assert.equal(postRequests(env).length, 1);
});

test("invalid catalogs leave historical articles and their existing counters available", async (t) => {
  const headers = { "content-type": "application/json" };
  const scenarios = {
    "duplicate ID": { catalog: { articles: [publication, { ...publication, title: "Doublon" }] } },
    "reserved ID": { catalog: { articles: [publication, { ...publication, id: ARTICLES[0].id }] } },
    "invalid date": { catalog: { articles: [publication, { ...publication, id: "date-invalide", date: "2026-02-31" }] } },
    "invalid JSON": { catalogFetch: () => new Response('{"articles":[', { headers }) },
    "oversized body": { catalogFetch: () => new Response(" ".repeat(256 * 1024 + 1), { headers }) }
  };

  for (const [label, options] of Object.entries(scenarios)) await t.test(label, async () => {
    const env = setup(options);
    env.installVoix();
    await env.showNews();
    await env.showNews();

    assert.equal(env.catalogRequests.length, 1);
    assert.equal(env.list.querySelectorAll("[data-voix-actu-article]").length, 0);
    assert.equal(env.list.querySelectorAll("[data-voix-actu]").length, ARTICLES.length);
    assert.equal(env.requests.length, 1);
    assert.equal(env.button(ARTICLES[0].id).disabled, false);
    assert.equal(env.widget(ARTICLES[0].id).querySelector("[data-voix-actu-count]").textContent, "100 voix");
  });
});

test("an unavailable counter leaves new publication content readable as literal text", async () => {
  const article = {
    ...publication,
    title: '<img src=x onerror="window.injected=true">',
    paragraphs: ["</p><script>window.injected=true</script>"]
  };
  const env = setup({
    catalog: { articles: [article] },
    fetchImpl: () => ({ ok: false, status: 503 })
  });
  env.installVoix();
  await env.showNews();
  env.notifyIntersection([env.widget(article.id)]);
  await flush();

  const card = env.article(article.id);
  assert.equal(card.querySelector("h3").textContent, article.title);
  assert.ok(card.textContent.includes(article.paragraphs[0]));
  assert.equal(card.querySelector("img"), null);
  assert.equal(card.querySelector("script"), null);
  assert.equal(env.button(article.id).disabled, true);
  assert.deepEqual(catalogReads(env), []);
  assert.equal(env.requests.length, 1);
});
