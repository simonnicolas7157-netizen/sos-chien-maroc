"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = readFileSync(join(__dirname, "..", "navigation-bootstrap.js"), "utf8");

function start(fragment) {
  const location = new URL(`https://example.test/?source=mobile${fragment}`);
  const history = {
    state: { existing: true },
    scrollRestoration: "auto",
    replacements: 0,
    replaceState(state, title, url) {
      assert.equal(state, this.state);
      this.replacements += 1;
      location.href = url;
    }
  };
  const document = { documentElement: { dataset: {} } };
  const listeners = {};
  const scrolls = [];
  const window = {
    location, history,
    addEventListener(name, callback) { listeners[name] = callback; },
    scrollTo(x, y) { scrolls.push([x, y]); }
  };
  vm.runInNewContext(source, { window, document, URL });
  return { location, history, document, listeners, scrolls };
}

test("absent or invalid fragments open accueil without adding history", () => {
  for (const fragment of ["", "#inconnue", "#toString"]) {
    const { location, history, document, scrolls } = start(fragment);
    assert.equal(location.hash, "#accueil");
    assert.equal(location.search, "?source=mobile");
    assert.equal(history.replacements, 1);
    assert.equal(history.scrollRestoration, "manual");
    assert.equal(document.documentElement.dataset.pendingView, "accueil");
    assert.deepEqual(scrolls, [[0, 0]]);
  }
});

test("view follows hash changes before the deferred app is ready", () => {
  const { location, document, listeners, scrolls } = start("#associations");
  location.hash = "#accueil";
  listeners.hashchange();
  assert.equal(document.documentElement.dataset.pendingView, "accueil");
  assert.deepEqual(scrolls, [[0, 0], [0, 0]]);

  location.hash = "#inconnue";
  listeners.hashchange();
  assert.equal(location.hash, "#accueil");
  assert.equal(document.documentElement.dataset.pendingView, "accueil");

  delete document.documentElement.dataset.pendingView;
  location.hash = "#adoption";
  listeners.hashchange();
  assert.equal(document.documentElement.dataset.pendingView, undefined);
  assert.equal(location.hash, "#adoption");
});

test("direct links and legacy aliases preserve their URL and selected view", () => {
  for (const [fragment, route] of [
    ["#accueil", "accueil"], ["#associations", "associations"],
    ["#association", "associations"], ["#adoption", "adoption"],
    ["#actualites", "actualites"], ["#petition", "petition"],
    ["#petition-form", "petition"], ["#transparence", "transparence"]
  ]) {
    const { location, history, document } = start(fragment);
    assert.equal(location.hash, fragment);
    assert.equal(history.replacements, 0);
    assert.equal(document.documentElement.dataset.pendingView, route);
  }
});
