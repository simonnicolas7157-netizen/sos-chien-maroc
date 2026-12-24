"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { Element, flush } = require("./voix_actualites_harness.js");

const source = readFileSync(join(__dirname, "..", "mur-voix-admin.js"), "utf8");
const admin = import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
const storageKey = "MUR_VOIX_ADMIN_TOKEN";
const message = {
  id: "4413ff21-874f-46a9-947d-7804d286feaf",
  articleKey: "actu:appel-spa-maroc-17-dec-2026",
  pseudo: "Mina",
  location: "Casablanca, Maroc",
  reason: "Pour le TNVR",
  message: "Je soutiens une prise en charge respectueuse des animaux.",
  createdAt: "2026-12-21T12:00:00.000Z"
};
const page = (messages, count = messages.length, nextCursor = null) => ({ messages, count, nextCursor });
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function setup({ stored = "", fetchImpl = () => json(page([])), confirm = true, controlledTimeout = false } = {}) {
  const { ADMIN_JS } = await admin;
  const ids = ["login-panel", "login", "token", "connect", "dashboard", "pending", "approved", "refresh", "logout", "messages", "count", "more", "status"];
  const nodes = Object.fromEntries(ids.map((id) => [id, new Element(id === "login" ? "form" : "div")]));
  nodes.token.value = "";
  nodes.dashboard.hidden = true;
  const values = new Map(stored ? [[storageKey, stored]] : []);
  const requests = [];
  const timers = new Map();
  let nextTimer = 0;
  const context = vm.createContext({
    document: {
      getElementById(id) { return nodes[id.slice("mur-admin-".length)]; },
      createElement(tag) { return new Element(tag); }
    },
    window: {
      sessionStorage: {
        getItem(key) { return values.get(key) || null; },
        setItem(key, value) { values.set(key, value); },
        removeItem(key) { values.delete(key); }
      },
      confirm() { return confirm; },
      setTimeout: controlledTimeout ? (callback) => { const id = ++nextTimer; timers.set(id, callback); return id; } : setTimeout,
      clearTimeout: controlledTimeout ? (id) => timers.delete(id) : clearTimeout
    },
    AbortController, Date, Intl,
    fetch(url, options) {
      const request = { url, options };
      requests.push(request);
      return fetchImpl(request);
    }
  });
  vm.runInContext(ADMIN_JS, context);
  async function settle() { for (let index = 0; index < 5; index++) await flush(); }
  async function fire(node, type = "click") {
    for (const callback of node.listeners.get(type) || []) void callback({ preventDefault() {} });
    await settle();
  }
  await settle();
  return { nodes, values, requests, timers, fire, settle };
}

test("the admin document is noindex, uses same-origin external assets and contains no credentials", async () => {
  const { ADMIN_HTML, ADMIN_CSS, ADMIN_JS } = await admin;
  assert.match(ADMIN_HTML, /<meta name="robots" content="noindex, nofollow">/);
  assert.match(ADMIN_HTML, /<script src="\/mur-voix-admin\.js" defer><\/script>/);
  assert.match(ADMIN_HTML, /href="\/mur-voix-admin\.css"/);
  assert.doesNotMatch(ADMIN_HTML, /<style|https?:|onclick=|value="[^"]+"/i);
  assert.doesNotMatch(ADMIN_JS, /localStorage|innerHTML|setInterval|console\.|location\.search/);
  assert.ok(ADMIN_CSS.includes("focus-visible"));
  new vm.Script(ADMIN_JS);
});

test("a restored session renders untrusted message text without HTML and sends its token only in headers", async () => {
  const dangerous = { ...message, pseudo: "<img src=x>", message: "<script>alert(1)</script>" };
  const env = await setup({ stored: "admin-token", fetchImpl: () => json(page([dangerous])) });
  assert.equal(env.nodes.dashboard.hidden, false);
  assert.equal(env.nodes["login-panel"].hidden, true);
  assert.equal(env.requests.length, 1);
  assert.equal(env.requests[0].url, "/api/mur-voix/admin/pending");
  assert.equal(env.requests[0].options.headers.Authorization, "Bearer admin-token");
  assert.equal(env.requests[0].options.credentials, "omit");
  assert.equal(env.requests[0].options.referrerPolicy, "no-referrer");
  assert.ok(env.nodes.messages.textContent.includes(dangerous.pseudo));
  assert.ok(env.nodes.messages.textContent.includes(dangerous.message));
  assert.ok(env.nodes.messages.textContent.includes(message.articleKey));
  assert.equal(env.nodes.messages.querySelector("img"), null);
  assert.equal(env.nodes.messages.querySelector("script"), null);
  await env.fire(env.nodes.logout);
  assert.equal(env.values.has(storageKey), false);
  assert.equal(env.nodes.dashboard.hidden, true);
  assert.equal(env.nodes.messages.textContent, "");
});

test("login verifies the token before retaining it, and an unauthorized session is cleared", async () => {
  const env = await setup({ fetchImpl: () => json(page([])) });
  assert.equal(env.requests.length, 0);
  env.nodes.token.value = "new-token";
  await env.fire(env.nodes.login, "submit");
  assert.equal(env.requests.length, 1);
  assert.equal(env.values.get(storageKey), "new-token");
  assert.equal(env.nodes.token.value, "");
  assert.equal(env.nodes.dashboard.hidden, false);

  const expired = await setup({ stored: "expired-token", fetchImpl: () => json({ error: "unauthorized" }, 401) });
  assert.equal(expired.values.has(storageKey), false);
  assert.equal(expired.nodes.dashboard.hidden, true);
  assert.equal(expired.nodes["login-panel"].hidden, false);
  assert.match(expired.nodes.status.textContent, /invalide ou expiré/);
  assert.equal(expired.requests.length, 1);
});

test("approval is followed by an authoritative refresh, and approved messages can be withdrawn", async () => {
  let accepted = false;
  let removed = false;
  const env = await setup({ stored: "test-token", fetchImpl: ({ url, options }) => {
    if (options.method === "POST") {
      assert.deepEqual(JSON.parse(options.body), { id: message.id });
      if (url.endsWith("/approve")) accepted = true;
      else if (url.endsWith("/delete")) removed = true;
      else assert.fail("unexpected moderation route");
      return json({ success: true });
    }
    if (url.endsWith("/pending")) return json(page(accepted ? [] : [message]));
    if (url.endsWith("/approved")) return json(page(accepted && !removed ? [message] : []));
    assert.fail("unexpected list route");
  } });
  const approve = env.nodes.messages.querySelectorAll("button")[0];
  await env.fire(approve);
  assert.equal(accepted, true);
  assert.equal(env.requests.filter(({ options }) => options.method === "POST").length, 1);
  assert.match(env.nodes.messages.textContent, /Aucun message en attente/);
  await env.fire(env.nodes.approved);
  assert.ok(env.nodes.messages.textContent.includes(message.message));
  assert.equal(env.nodes.messages.querySelectorAll("button").length, 1);
  await env.fire(env.nodes.messages.querySelector("button"));
  assert.equal(removed, true);
  assert.match(env.nodes.messages.textContent, /Aucun message publié/);
  assert.equal(env.requests.at(-1).url, "/api/mur-voix/admin/approved");
});

test("a stalled API request times out with a usable refresh control and no automatic retry", async () => {
  const env = await setup({ stored: "test-token", controlledTimeout: true, fetchImpl: () => new Promise(() => {}) });
  assert.equal(env.requests.length, 1);
  assert.equal(env.nodes.refresh.disabled, true);
  for (const callback of [...env.timers.values()]) callback();
  await env.settle();
  assert.match(env.nodes.status.textContent, /momentanément indisponible/);
  assert.equal(env.nodes.refresh.disabled, false);
  assert.equal(env.requests.length, 1);
  assert.equal(env.timers.size, 0);
});
