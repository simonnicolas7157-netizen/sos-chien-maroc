"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const { ROOT, ARTICLES, Element, flush, setup } = require("./voix_actualites_harness.js");

// Additional DOM methods used by forms and sibling insertion. Existing test files
// keep their original harness and run in separate Node test processes.
Object.defineProperty(Element.prototype, "nodeType", { get() { return 1; } });
Object.defineProperty(Element.prototype, "value", {
  get() { return this._value || ""; }, set(value) { this._value = String(value); }
});
Object.defineProperty(Element.prototype, "previousElementSibling", {
  get() { return this.parentElement?.children[this.parentElement.children.indexOf(this) - 1] || null; }
});
Element.prototype.after = function (node) {
  const parent = this.parentElement;
  if (node.parentElement) node.remove();
  node.parentElement = parent;
  parent.children.splice(parent.children.indexOf(this) + 1, 0, node);
};
Element.prototype.setCustomValidity = function (message) { this.validationMessage = message; };
Element.prototype.reportValidity = function () {
  return [this, ...this.querySelectorAll("input"), ...this.querySelectorAll("textarea")]
    .every(node => !node.validationMessage && (!node.required || node.value.trim()));
};

const API = "https://sos-mur-voix.balistoss57.workers.dev/api/mur-voix";
const LEGACY = "https://compteur-sos.soschienmaroc.workers.dev";
const COUNT_API = "https://sos-voix-actualites.balistoss57.workers.dev";
const key = "actu:" + ARTICLES[0].id;
const json = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const empty = () => json({ messages: [], count: 0, nextCursor: null });
const counters = () => Object.fromEntries(ARTICLES.map(({ id }, index) => ["actu:" + id, 100 + index]));

function prepare(options = {}) {
  const { murFetch = () => empty(), ...rest } = options;
  const env = setup({
    ...rest,
    fetchImpl: request => {
      if (request.url.startsWith(API)) return murFetch(request);
      if (request.url === LEGACY) return json({ total: request.options.method === "GET" ? 41 : 42 });
      if (request.url.startsWith(COUNT_API) && request.options.method === "POST") {
        return json({ key: "actu:" + request.url.split("/").at(-1), total: 999 });
      }
      return json({ counts: counters() });
    }
  });
  env.installMur = () => vm.runInContext(readFileSync(join(ROOT, "mur-voix.js"), "utf8"), env.context);
  env.wall = (article = key) => env.list.querySelector(`[data-mur-voix="${article}"]`);
  env.murRequests = () => env.requests.filter(({ url }) => url.startsWith(API));
  env.form = () => env.wall().querySelector("form");
  env.field = name => [...env.form().querySelectorAll("input"), ...env.form().querySelectorAll("select"), ...env.form().querySelectorAll("textarea")]
    .find(control => control.name === name);
  env.input = (name, value) => {
    env.field(name).value = value;
    for (const callback of env.form().listeners.get("input") || []) callback({ target: env.field(name) });
  };
  env.fill = (message = "Une gestion respectueuse protège les animaux.") => {
    env.input("pseudo", "Camille");
    env.input("location", "Lyon, France");
    env.input("message", message);
  };
  env.submit = async () => {
    for (const callback of env.form().listeners.get("submit") || []) await callback({ preventDefault() {} });
    await flush();
  };
  env.reveal = async article => {
    env.notifyIntersection([env.wall(article)]);
    await flush();
  };
  return env;
}

test("existing explicit keys mount one wall each and keep traffic lazy and isolated", async () => {
  const env = prepare();
  env.installVoix();
  await env.showNews();
  const originalCount = env.widget(ARTICLES[0].id).querySelector("[data-voix-actu-count]").textContent;
  const vote = env.button(ARTICLES[0].id);
  const supportText = env.support["support-button"].textContent;
  const accessCount = env.storageAccesses.length;
  env.installMur();
  env.installMur();
  env.window.SOS_MUR_VOIX.init();
  assert.equal(env.list.querySelectorAll("[data-mur-voix]").length, ARTICLES.length);
  assert.equal(env.widget(ARTICLES[0].id).getAttribute("data-article-key"), key);
  assert.equal(env.wall().previousElementSibling, env.widget(ARTICLES[0].id));
  assert.equal(env.murRequests().length, 0);
  await env.reveal();
  await env.reveal();
  env.dispatchDocument("visibilitychange", {});
  await env.showNews();
  assert.equal(env.murRequests().length, 1);
  assert.equal(new URL(env.murRequests()[0].url).searchParams.get("articleKey"), key);
  assert.equal(env.wall().querySelector("[data-mur-voix-count]").textContent, "0 messages publiés");
  assert.equal(env.wall().querySelector("[data-mur-voix-empty]").hidden, false);
  assert.equal(env.button(ARTICLES[0].id), vote);
  assert.equal(env.widget(ARTICLES[0].id).querySelector("[data-voix-actu-count]").textContent, originalCount);
  assert.equal(env.support["support-button"].textContent, supportText);
  assert.equal(env.storageAccesses.length, accessCount);
  assert.equal(env.timers.size, 0);
});

test("future explicit widgets work without a title registry and mismatched keys fail closed", async () => {
  const env = prepare();
  env.installVoix();
  env.installMur();
  const article = env.document.createElement("article");
  const future = env.document.createElement("section");
  future.setAttribute("data-voix-actu", "actu:future-publication");
  article.append(future);
  env.list.prepend(article);
  for (const observer of env.cardsObservers) observer.callback([{ type: "childList", target: env.list, addedNodes: [article] }]);
  assert.equal(future.getAttribute("data-article-key"), "actu:future-publication");
  assert.ok(env.wall("actu:future-publication"));
  assert.equal(env.list.querySelectorAll("[data-mur-voix]").length, ARTICLES.length + 1);
  const wrong = env.document.createElement("article");
  wrong.setAttribute("data-article-key", "actu:wrong-key");
  const other = env.document.createElement("section");
  other.setAttribute("data-voix-actu", "actu:another-key");
  wrong.append(other);
  env.list.append(wrong);
  assert.equal(env.window.SOS_MUR_VOIX.mount(wrong), null);
  env.window.SOS_MUR_VOIX.init();
  assert.equal(env.wall("actu:another-key"), null);
  assert.equal(env.wall("actu:wrong-key"), null);
});

test("approved output is rendered as literal text with the correct article and French date", async () => {
  const env = prepare({ murFetch: () => json({
    count: 1, nextCursor: null,
    messages: [{ id: "known-message", articleKey: key, pseudo: "<b>Camille</b>", location: "Lyon, France",
      reason: "Pour le TNVR", message: "<script>alert(1)</script>", createdAt: "2026-12-21T11:00:00.000Z" }]
  }) });
  env.installVoix(); env.installMur(); await env.showNews(); await env.reveal();
  const wall = env.wall();
  assert.ok(wall.textContent.includes("<b>Camille</b>"));
  assert.ok(wall.textContent.includes("<script>alert(1)</script>"));
  assert.equal(wall.querySelector("script"), null);
  assert.equal(wall.querySelector("b"), null);
  assert.equal(wall.querySelector("time").textContent, "21/12/2026");
  assert.equal(wall.querySelector("[data-mur-voix-count]").textContent, "1 message publié");
});

test("more messages load only after an explicit click and deduplicate pagination overlap", async () => {
  const first = { id: "first-message", articleKey: key, pseudo: "Camille", location: "Lyon, France",
    reason: "", message: "Une gestion respectueuse protège les animaux.", createdAt: "2026-12-21T11:00:00.000Z" };
  const second = { ...first, id: "second-message", pseudo: "Nora" };
  const env = prepare({ murFetch: request => new URL(request.url).searchParams.has("cursor")
    ? json({ messages: [first, second], count: 2, nextCursor: null })
    : json({ messages: [first], count: 2, nextCursor: "9" }) });
  env.installVoix(); env.installMur(); await env.showNews(); await env.reveal();
  const more = env.wall().querySelector("[data-mur-voix-more]");
  assert.equal(more.hidden, false);
  assert.equal(env.murRequests().length, 1);
  await env.click(more);
  assert.equal(env.murRequests().length, 2);
  assert.equal(new URL(env.murRequests()[1].url).searchParams.get("cursor"), "9");
  assert.equal(env.wall().querySelectorAll("[data-mur-voix-message]").length, 2);
  assert.equal(more.hidden, true);
});

test("a wrongly routed article response never renders another article's messages", async () => {
  const env = prepare({ murFetch: () => json({ count: 1, nextCursor: null, messages: [
    { id: "wrong-article", articleKey: "actu:another-article", pseudo: "Camille", location: "Lyon, France",
      reason: "", message: "Une gestion respectueuse protège les animaux.", createdAt: "2026-12-21T11:00:00.000Z" }
  ] }) });
  env.installVoix(); env.installMur(); await env.showNews(); await env.reveal();
  assert.equal(env.wall().querySelectorAll("[data-mur-voix-message]").length, 0);
  assert.match(env.wall().querySelector("[data-mur-voix-list-status]").textContent, /indisponibles/);
});

test("a successful submission stays pending and never appears in the public wall", async () => {
  const env = prepare({ murFetch: ({ options }) => options.method === "POST"
    ? json({ status: "pending", id: JSON.parse(options.body).submissionId }, 202) : empty() });
  env.installVoix(); env.installMur(); await env.showNews(); await env.reveal();
  env.fill();
  await env.submit();
  const posts = env.murRequests().filter(({ options }) => options.method === "POST");
  assert.equal(posts.length, 1);
  const request = posts[0];
  assert.equal(request.url, API + "/submit");
  assert.equal(request.options.credentials, "omit");
  assert.equal(JSON.parse(request.options.body).articleKey, key);
  assert.match(JSON.parse(request.options.body).submissionId, /^[0-9a-f-]{36}$/);
  assert.equal(env.wall().querySelectorAll("[data-mur-voix-message]").length, 0);
  assert.equal(env.wall().querySelector("[data-mur-voix-count]").textContent, "0 messages publiés");
  assert.match(env.wall().querySelector("[data-mur-voix-form-status]").textContent, /après validation/);
  assert.equal(env.field("message").value, "");
});

test("character limits count Unicode code points and invalid forms never submit", async () => {
  const env = prepare();
  env.installVoix(); env.installMur();
  env.fill("🐕".repeat(180));
  assert.equal(env.wall().querySelector("[data-mur-voix-characters]").textContent, "180 / 180 caractères");
  assert.equal(env.field("message").validationMessage, "");
  env.input("message", "🐕".repeat(181));
  await env.submit();
  assert.equal(env.murRequests().length, 0);
  assert.match(env.field("message").validationMessage, /10 et 180/);
  env.input("message", "Court");
  await env.submit();
  assert.equal(env.murRequests().length, 0);
});

test("manual retry reuses an uncertain submission ID while edits use a new ID", async () => {
  const env = prepare({ murFetch: () => { throw new Error("network unavailable"); } });
  env.installVoix(); env.installMur(); env.fill();
  await env.submit(); await env.submit();
  let posts = env.murRequests().filter(({ options }) => options.method === "POST");
  assert.equal(posts.length, 2);
  assert.equal(JSON.parse(posts[0].options.body).submissionId, JSON.parse(posts[1].options.body).submissionId);
  env.input("message", "Un autre message respectueux pour les animaux.");
  await env.submit();
  posts = env.murRequests().filter(({ options }) => options.method === "POST");
  assert.notEqual(JSON.parse(posts[0].options.body).submissionId, JSON.parse(posts[2].options.body).submissionId);
  assert.equal(env.wall().querySelectorAll("[data-mur-voix-message]").length, 0);
});

test("a Mur API failure preserves both existing voting flows without automatic retry", async () => {
  const env = prepare({ murFetch: () => json({ error: "Service indisponible." }, 503) });
  await env.installSupport();
  env.installVoix(); await env.showNews();
  const support = env.support["support-button"];
  const before = { text: support.textContent, disabled: support.disabled, listeners: [...support.listeners] };
  env.installMur(); await env.reveal();
  assert.deepEqual({ text: support.textContent, disabled: support.disabled, listeners: [...support.listeners] }, before);
  assert.equal(env.button(ARTICLES[0].id).disabled, false);
  await env.reveal(); await env.showNews();
  assert.equal(env.murRequests().length, 1);
  assert.equal(env.wall().querySelector("[data-mur-voix-list-status]").textContent, "Service indisponible.");
  await env.click(env.button(ARTICLES[0].id));
  assert.equal(env.widget(ARTICLES[0].id).querySelector("[data-voix-actu-count]").textContent, "999 voix");
  await env.click(support);
  assert.equal(env.support["support-count"].textContent, "42");
  assert.equal(env.murRequests().length, 1);
});

test("a timed-out submit aborts once and leaves the message available for a manual retry", async () => {
  let signal;
  const env = prepare({ murFetch: request => {
    signal = request.options.signal;
    return new Promise(() => {});
  } });
  env.installVoix(); env.installMur(); env.fill();
  const pending = env.submit();
  await flush();
  env.expireTimers();
  await pending;
  assert.equal(signal.aborted, true);
  assert.equal(env.field("message").value, "Une gestion respectueuse protège les animaux.");
  assert.match(env.wall().querySelector("[data-mur-voix-form-status]").textContent, /n’a pas pu être confirmé/);
  assert.equal(env.wall().querySelector("[data-mur-voix-submit]").disabled, false);
  assert.equal(env.murRequests().length, 1);
});

test("unsupported origins never mount or contact the wall API", () => {
  const env = prepare({ origin: "https://example.org" });
  env.installVoix(); env.installMur();
  assert.equal(env.list.querySelectorAll("[data-mur-voix]").length, 0);
  assert.equal(env.murRequests().length, 0);
});
