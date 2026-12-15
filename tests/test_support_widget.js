"use strict";

const assert = require("node:assert/strict");
const { webcrypto } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = readFileSync(join(__dirname, "..", "app.js"), "utf8")
  .replace(/\ninit\(\);\s*$/, "\n");

function setup({ stored, storageBlocked = false } = {}) {
  const listeners = {};
  const elements = {};
  const requests = [];
  for (const selector of ["#support-button", "#support-count", "#support-status"]) {
    elements[selector] = {
      textContent: "",
      disabled: false,
      attributes: {},
      events: {},
      addEventListener(name, callback) { this.events[name] = callback; },
      setAttribute(name, value) { this.attributes[name] = value; },
      removeAttribute(name) { delete this.attributes[name]; }
    };
  }
  const values = new Map(stored ? [["sos_chien_maroc_support_v1", JSON.stringify(stored)]] : []);
  const localStorage = storageBlocked ? {
    getItem() { throw new Error("storage blocked"); },
    setItem() { throw new Error("storage blocked"); }
  } : {
    getItem(key) { return values.get(key) || null; },
    setItem(key, value) { values.set(key, value); }
  };
  const document = {
    hidden: false,
    querySelector(selector) { return elements[selector]; },
    addEventListener(name, callback) { listeners[`document:${name}`] = callback; }
  };
  const window = {
    crypto: webcrypto,
    localStorage,
    addEventListener(name, callback) { listeners[name] = callback; },
    setTimeout,
    clearTimeout,
    setInterval() { return 1; }
  };
  const context = vm.createContext({
    document,
    window,
    navigator: { locks: { request: async (_name, _options, callback) => callback() } },
    fetch(...args) {
      requests.push(args);
      throw new Error("The local support widget must not make network requests.");
    },
    AbortController,
    URL,
    Intl,
    Date,
    Uint8Array
  });
  vm.runInContext(source, context);
  return { context, elements, listeners, requests, values };
}

test("initializes a local count and persists a random support record without network requests", async () => {
  const { context, elements, requests, values } = setup();
  await context.initSupportWidget();
  assert.equal(elements["#support-count"].textContent, "0");
  await context.handleSupportClick();

  assert.equal(elements["#support-count"].textContent, "1");
  const record = JSON.parse(values.get("sos_chien_maroc_support_v1"));
  assert.equal(record.supported, true);
  assert.match(record.token, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.ok(Number.isSafeInteger(record.timestamp));
  assert.equal(elements["#support-button"].textContent, "Soutien enregistré ✓");
  assert.equal(elements["#support-button"].disabled, true);
  assert.equal(elements["#support-button"].attributes["aria-pressed"], "true");
  assert.match(elements["#support-status"].textContent, /Merci pour votre soutien/);
  assert.equal(requests.length, 0);
});

test("an existing record locks immediately and displays the local count", async () => {
  const { context, elements, requests } = setup({
    stored: { supported: true, token: "local", timestamp: Date.now() }
  });
  await context.initSupportWidget();
  assert.equal(elements["#support-button"].disabled, true);
  assert.equal(elements["#support-count"].textContent, "1");
  await context.handleSupportClick();
  assert.equal(requests.length, 0);
});

test("blocks rapid repeat clicks without issuing requests", async () => {
  const { context, elements, requests } = setup();
  await context.initSupportWidget();
  const attempts = [context.handleSupportClick(), context.handleSupportClick()];
  await Promise.all(attempts);
  assert.equal(elements["#support-count"].textContent, "1");
  await context.handleSupportClick();
  assert.equal(requests.length, 0);
});

test("storage events synchronize the lock across tabs", async () => {
  const { context, elements, listeners } = setup();
  await context.initSupportWidget();
  listeners.storage({
    key: "sos_chien_maroc_support_v1",
    newValue: JSON.stringify({ supported: true, token: "other-tab", timestamp: Date.now() })
  });
  assert.equal(elements["#support-button"].disabled, true);
  assert.equal(elements["#support-button"].attributes["aria-pressed"], "true");
  assert.match(elements["#support-status"].textContent, /déjà été pris en compte/);
});

test("works with memory-only locking and clearly reports session-only persistence", async () => {
  const { context, elements, requests } = setup({ storageBlocked: true });
  await context.initSupportWidget();
  await context.handleSupportClick();
  assert.equal(elements["#support-button"].disabled, true);
  assert.equal(elements["#support-button"].textContent, "Soutien enregistré ✓");
  assert.equal(elements["#support-count"].textContent, "1");
  assert.match(elements["#support-status"].textContent, /prise en compte pour cette visite/);
  assert.equal(requests.length, 0);
});

test("reports a retryable failure if the browser lock cannot be acquired", async () => {
  const { context, elements, values } = setup();
  await context.initSupportWidget();
  context.navigator.locks.request = async () => { throw new Error("lock unavailable"); };
  await context.handleSupportClick();
  assert.equal(elements["#support-button"].disabled, false);
  assert.equal(elements["#support-button"].textContent, "Soutenir la cause");
  assert.match(elements["#support-status"].textContent, /Veuillez réessayer/);
  assert.equal(values.size, 0);
});

test("petition markup has no personal-data form or external counter endpoint", () => {
  const html = readFileSync(join(__dirname, "..", "index.html"), "utf8");
  const widget = html.match(/<div class="support-widget"[\s\S]*?<\/div>/)?.[0] || "";
  assert.doesNotMatch(html, /id="petition-form"|petition-nom|petition-prenom|petition-email|petition-date-naissance/);
  assert.match(widget, /Votre soutien compte/);
  assert.match(widget, /Soutenir la cause/);
  assert.match(widget, /Une participation par appareil/);
  assert.doesNotMatch(widget, /dans ce navigateur|en local|jeton aléatoire|heure du soutien|stockage|e-mail n'est demandé/);
  assert.doesNotMatch(html, /abacus\.jasoncameron\.dev/);
  assert.match(html, /connect-src 'self'; form-action 'self' mailto:/);
  assert.doesNotMatch(html, /formspree\.io/);
});
