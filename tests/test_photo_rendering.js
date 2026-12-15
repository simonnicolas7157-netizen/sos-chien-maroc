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
    "#adoption-city": { value: "" },
    "#adoption-profile": { value: "" },
    "#adoption-list": element("div"),
    "#adoption-empty": element("p")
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

test("adoption without an image has no empty media container", () => {
  const { context, nodes } = setup();
  vm.runInContext(`CHIENS_ADOPTION.push({
    name: "Chien", age: "Adulte", city: "Rabat", story: "Histoire",
    associationName: "Association", image: ""
  }); renderAdoptions();`, context);
  const card = nodes["#adoption-list"].children[0];
  assert.equal(card.children.some((child) => child.className === "dog-card__photo"), false);
  assert.equal(card.children[0].tag, "h3");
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
