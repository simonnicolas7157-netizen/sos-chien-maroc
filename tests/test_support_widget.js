"use strict";

const assert = require("node:assert/strict");
const { webcrypto } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = readFileSync(join(__dirname, "..", "app.js"), "utf8")
  .replace(/\ninit\(\);\s*$/, "\n");

function setup({ stored, legacyStored, storageBlocked = false, fetchImpl } = {}) {
  const listeners = {};
  const elements = {};
  const requests = [];
  for (const selector of ["#support-button", "#support-count", "#support-status"]) {
    elements[selector] = {
      textContent: "", disabled: false, attributes: {},
      addEventListener() {},
      setAttribute(name, value) { this.attributes[name] = value; },
      removeAttribute(name) { delete this.attributes[name]; }
    };
  }
  const values = new Map(stored ? [["sos_chien_maroc_support_v2", JSON.stringify(stored)]] : []);
  if (legacyStored) values.set("sos_chien_maroc_support_v1", JSON.stringify(legacyStored));
  const localStorage = {
    getItem(key) {
      if (storageBlocked) throw new Error("storage blocked");
      return values.get(key) || null;
    },
    setItem(key, value) {
      if (storageBlocked) throw new Error("storage blocked");
      values.set(key, value);
    }
  };
  const document = { querySelector(selector) { return elements[selector]; } };
  const window = {
    crypto: webcrypto, localStorage, setTimeout, clearTimeout,
    addEventListener(name, callback) { listeners[name] = callback; }
  };
  const context = vm.createContext({
    document, window, navigator: { locks: { request: async (_name, _options, callback) => callback() } },
    fetch: async (url, options) => {
      requests.push({ url, options });
      return fetchImpl ? fetchImpl(url, options) : { ok: true, json: async () => ({ total: options.method === "GET" ? 41 : 42 }) };
    },
    AbortController, URL, Intl, Date, Uint8Array
  });
  vm.runInContext(source, context);
  return { context, elements, listeners, requests, values };
}

test("reads and increments the shared total while retaining the local lock", async () => {
  const { context, elements, requests, values } = setup();
  await context.initSupportWidget();
  assert.equal(elements["#support-count"].textContent, "41");
  await context.handleSupportClick();
  assert.equal(elements["#support-count"].textContent, "42");
  const record = JSON.parse(values.get("sos_chien_maroc_support_v2"));
  assert.equal(record.supported, true);
  assert.equal(record.counterStatus, "confirmed");
  assert.match(record.token, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.equal(elements["#support-button"].disabled, true);
  assert.equal(elements["#support-button"].attributes["aria-pressed"], "true");
  assert.equal(elements["#support-button"].textContent, "Votre voix est enregistrée");
  const reload = setup({ stored: record });
  await reload.context.initSupportWidget();
  assert.equal(reload.elements["#support-button"].textContent, "Votre voix est enregistrée");
  assert.deepEqual(requests.map(({ options }) => options.method), ["GET", "POST"]);
  for (const { url, options } of requests) {
    assert.equal(url, "https://compteur-sos.soschienmaroc.workers.dev");
    assert.equal(options.credentials, "omit");
    assert.equal(options.referrerPolicy, "no-referrer");
    assert.equal(options.body, undefined);
  }
});

test("previous local-only supporters can explicitly support the new global counter", async () => {
  const { context, elements, requests, values } = setup({ legacyStored: { supported: true, token: "old", timestamp: 1 } });
  await context.initSupportWidget();
  assert.equal(elements["#support-button"].disabled, false);
  await context.handleSupportClick();
  assert.equal(elements["#support-count"].textContent, "42");
  assert.equal(elements["#support-button"].disabled, true);
  assert.equal(JSON.parse(values.get("sos_chien_maroc_support_v2")).counterStatus, "confirmed");
  assert.deepEqual(requests.map(({ options }) => options.method), ["GET", "POST"]);
});

test("rapid repeat clicks produce a single POST", async () => {
  let resolvePost;
  const { context, elements, requests } = setup({
    fetchImpl: (_url, options) => options.method === "GET"
      ? { ok: true, json: async () => ({ total: 3 }) }
      : new Promise((resolve) => { resolvePost = resolve; })
  });
  await context.initSupportWidget();
  const first = context.handleSupportClick();
  await Promise.resolve();
  await context.handleSupportClick();
  assert.equal(requests.filter(({ options }) => options.method === "POST").length, 1);
  resolvePost({ ok: true, json: async () => ({ total: 4 }) });
  await first;
  assert.equal(elements["#support-count"].textContent, "4");
});

test("storage events synchronize the lock without replacing the global count with one", async () => {
  const { context, elements, listeners } = setup();
  await context.initSupportWidget();
  listeners.storage({ key: "sos_chien_maroc_support_v2", newValue: JSON.stringify({ supported: true, counterStatus: "pending" }) });
  assert.equal(elements["#support-button"].disabled, true);
  assert.equal(elements["#support-button"].textContent, "Confirmation en attente");
  assert.match(elements["#support-status"].textContent, /ne peut pas être confirmé/);
  listeners.storage({ key: "sos_chien_maroc_support_v2", newValue: JSON.stringify({ supported: true, counterStatus: "confirmed" }) });
  assert.equal(elements["#support-button"].textContent, "Votre voix est enregistrée");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(elements["#support-count"].textContent, "41");
});

test("a failed counter read leaves the button available for retry", async () => {
  const { context, elements, values, requests } = setup({ fetchImpl: async () => { throw new Error("network"); } });
  await context.initSupportWidget();
  assert.equal(elements["#support-count"].textContent, "Indisponible");
  await context.handleSupportClick();
  assert.equal(elements["#support-button"].disabled, false);
  assert.equal(elements["#support-button"].textContent, "J'ajoute ma voix au mouvement");
  assert.match(elements["#support-status"].textContent, /Veuillez réessayer/);
  assert.equal(values.size, 0);
  assert.equal(requests.filter(({ options }) => options.method === "POST").length, 0);
});

test("an uncertain POST remains locked and does not claim successful counting", async () => {
  const { context, elements, values } = setup({
    fetchImpl: async (_url, options) => {
      if (options.method === "POST") throw new Error("network");
      return { ok: true, json: async () => ({ total: 3 }) };
    }
  });
  await context.initSupportWidget();
  await context.handleSupportClick();
  assert.equal(elements["#support-button"].disabled, true);
  assert.equal(elements["#support-button"].textContent, "Confirmation en attente");
  assert.match(elements["#support-status"].textContent, /ne peut pas être confirmé/);
  const record = JSON.parse(values.get("sos_chien_maroc_support_v2"));
  assert.equal(record.counterStatus, "pending");
  const reload = setup({ stored: record });
  await reload.context.initSupportWidget();
  assert.equal(reload.elements["#support-button"].textContent, "Confirmation en attente");
  assert.match(reload.elements["#support-status"].textContent, /ne peut pas être confirmé/);
});

test("blocked storage keeps a session-only lock", async () => {
  const { context, elements, requests } = setup({ storageBlocked: true });
  await context.initSupportWidget();
  await context.handleSupportClick();
  await context.handleSupportClick();
  assert.equal(elements["#support-button"].disabled, true);
  assert.equal(elements["#support-button"].textContent, "Votre voix est enregistrée");
  assert.match(elements["#support-status"].textContent, /pour cette visite/);
  assert.equal(requests.filter(({ options }) => options.method === "POST").length, 1);
});

test("a slow initial GET cannot overwrite a completed POST", async () => {
  let resolveGet;
  let getCount = 0;
  const { context, elements } = setup({
    fetchImpl: (_url, options) => {
      if (options.method === "POST") return { ok: true, json: async () => ({ total: 11 }) };
      getCount += 1;
      return getCount === 1
        ? new Promise((resolve) => { resolveGet = resolve; })
        : { ok: true, json: async () => ({ total: 10 }) };
    }
  });
  const initial = context.initSupportWidget();
  await context.handleSupportClick();
  resolveGet({ ok: true, json: async () => ({ total: 10 }) });
  await initial;
  assert.equal(elements["#support-count"].textContent, "11");
});

test("petition markup permits only the chosen counter endpoint", () => {
  const html = readFileSync(join(__dirname, "..", "index.html"), "utf8");
  assert.doesNotMatch(html, /id="petition-form"|petition-nom|petition-email|formspree\.io/);
  assert.match(html, /connect-src 'self' https:\/\/compteur-sos\.soschienmaroc\.workers\.dev https:\/\/sos-voix-actualites\.balistoss57\.workers\.dev https:\/\/sos-mur-voix\.balistoss57\.workers\.dev;/);
  assert.match(html, /id="support-button"[^>]*>J'ajoute ma voix au mouvement<\/button>/);
});

test("citizen mobilization copy is structured and contains no em dash", () => {
  const html = readFileSync(join(__dirname, "..", "index.html"), "utf8");
  const section = html.match(/<section\b[^>]*id="petition"[\s\S]*?<\/section>/)?.[0];
  assert.ok(section);
  assert.match(section, /<h2 id="petition-title">Mobilisation citoyenne : soutien anonyme pour une gestion humaine des chiens<\/h2>/);
  assert.doesNotMatch(section, /—/);
  assert.match(section, /méthodes d’élimination/);
  assert.match(section, /stérilisation, vaccination et identification/);
  assert.match(section, /refuges adaptés/);
  assert.match(section, /associations de protection animale/);
  assert.match(section, /cadre légal applicable/);
  assert.match(section, /ne représente aucune autorité publique et ne parle pas au nom des associations/);
});
