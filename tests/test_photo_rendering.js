"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = readFileSync(join(__dirname, "..", "app.js"), "utf8")
  .replace(/\ninit\(\);\s*$/, "\n");

function setup() {
  function element(tag) {
    return {
      tag, children: [], events: {},
      append(...nodes) { this.children.push(...nodes); },
      replaceChildren(fragment) { this.children = fragment.children; },
      setAttribute(name, value) { this[name] = value; },
      addEventListener(name, callback) { this.events[name] = callback; }
    };
  }
  const nodes = {
    "#news-list": element("div"),
    "#photo-dialog": element("dialog"),
    "#lightbox-image": element("img"),
    "#association-city": { value: "" },
  };
  const document = {
    createElement: element,
    createDocumentFragment: () => element("fragment"),
    querySelector: (selector) => nodes[selector]
  };
  const context = vm.createContext({ document, URL });
  vm.runInContext(source, context);
  return { context, nodes };
}

test("news without images has no empty media container", () => {
  const { context, nodes } = setup();
  vm.runInContext("renderNews()", context);
  assert.equal(nodes["#news-list"].children.length, 3);
  for (const card of nodes["#news-list"].children) {
    assert.deepEqual(card.children.map((child) => child.className), ["news-card__body"]);
  }
});

test("undated awareness cards omit dates while dated news retains them", () => {
  const { context, nodes } = setup();
  vm.runInContext("renderNews()", context);
  for (const card of nodes["#news-list"].children) {
    assert.deepEqual(card.children[0].children[0].children.map((child) => child.tag), ["span"]);
  }
  vm.runInContext('ACTUALITES[0].date = "2024-01-02"; renderNews();', context);
  const [dated] = nodes["#news-list"].children;
  const date = dated.children[0].children[0].children[0];
  assert.equal(date.tag, "time");
  assert.equal(date.textContent, "2024-01-02");
  assert.equal(date.dateTime, "2024-01-02");
});

test("valid images remain clickable and invalid image paths report an error", () => {
  const { context, nodes } = setup();
  vm.runInContext(`ACTUALITES[0].image = "./images/photo.jpg";
    ACTUALITES[1].image = "https://example.test/photo.jpg";
    renderNews();`, context);
  const [valid, invalid] = nodes["#news-list"].children;
  const button = valid.children[0].children[0];
  assert.equal(button.children[0].src, "./images/photo.jpg");
  assert.equal(typeof button.events.click, "function");
  const message = invalid.children[0].children[0];
  assert.equal(message.className, "photo-placeholder");
  assert.match(message.textContent, /Photo indisponible/);
});
