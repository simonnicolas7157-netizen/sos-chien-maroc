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
      tag, children: [], dataset: {},
      append(...nodes) { this.children.push(...nodes); },
      replaceChildren(fragment) { this.children = fragment.children; }
    };
  }
  const nodes = {
    "#adoption-city": { value: "", children: [], append(node) { this.children.push(node); } },
    "#adoption-list": element("div"),
    "#adoption-empty": element("p"),
    "#association-city": { value: "" },
    "#association-specialty": { value: "" },
    "#association-search": { value: "" },
    "#association-list": element("div"),
    "#association-count": element("p"),
    "#association-empty": element("p")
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

test("adoption cards and city options derive from eligible associations", () => {
  const { context, nodes } = setup();
  vm.runInContext("initAdoptionCities(); renderAdoptions()", context);
  assert.deepEqual(nodes["#adoption-city"].children.map((option) => option.value), [
    "Agadir", "Marrakech", "Marrakech Menara", "Tanger"
  ]);
  const cards = nodes["#adoption-list"].children;
  assert.equal(cards.length, 4);
  assert.deepEqual(cards.map((card) => card.children[0].textContent), [
    "Nos Amis Pour La Vie (NAPLV)",
    "SFT Animal Sanctuary (Le Sanctuaire de la Faune de Tanger)",
    "SARA Morocco (Sunshine Animal Refuge Agadir)",
    "Livannah"
  ]);
  for (const card of cards) {
    const link = card.children.find((child) => child.tag === "a");
    assert.ok(link);
    assert.match(link.textContent, /J'adopte/);
    assert.equal(link.target, "_blank");
    assert.equal(link.rel, "noopener noreferrer nofollow");
    assert.equal(new URL(link.href).hostname, link.dataset.allowedDomain);
  }
  assert.equal(nodes["#adoption-empty"].hidden, true);
});

test("Livannah appears in both directories with its official link and Marrakech filter", () => {
  const { context, nodes } = setup();
  nodes["#association-city"].value = "Marrakech";
  nodes["#adoption-city"].value = "Marrakech";
  vm.runInContext("renderAssociations(); renderAdoptions()", context);
  for (const selector of ["#association-list", "#adoption-list"]) {
    const cards = nodes[selector].children;
    assert.equal(cards.length, 1);
    assert.ok(cards[0].children.some((child) => child.textContent === "Livannah"));
    const link = cards[0].children.find((child) => child.tag === "a");
    assert.equal(link.href, "https://livannah.ma/");
    assert.equal(link.target, "_blank");
    assert.equal(link.rel, "noopener noreferrer nofollow");
  }
});

test("city filter updates cards and shows a meaningful empty state", () => {
  const { context, nodes } = setup();
  nodes["#adoption-city"].value = "Marrakech Menara";
  vm.runInContext("renderAdoptions()", context);
  assert.equal(nodes["#adoption-list"].children.length, 1);
  assert.match(nodes["#adoption-list"].children[0].children[0].textContent, /Nos Amis/);
  nodes["#adoption-city"].value = "Rabat";
  vm.runInContext("renderAdoptions()", context);
  assert.equal(nodes["#adoption-list"].children.length, 0);
  assert.equal(nodes["#adoption-empty"].hidden, false);
  assert.match(nodes["#adoption-empty"].textContent, /cette ville/);
});

test("new eligible associations add their city and untrusted links are suspended", () => {
  const { context, nodes } = setup();
  vm.runInContext(`ASSOCIATIONS.push(
    { name: "Eligible", city: "Oujda", actions: ["adoption"], adoptionUrl: "https://evil.example/", domain: "nosamispourlavie.org" },
    { name: "Non eligible", city: "Fès", actions: ["soins"], adoptionUrl: "https://nosamispourlavie.org/" }
  ); initAdoptionCities();`, context);
  assert.ok(nodes["#adoption-city"].children.some((option) => option.value === "Oujda"));
  assert.ok(!nodes["#adoption-city"].children.some((option) => option.value === "Fès"));
  nodes["#adoption-city"].value = "Oujda";
  vm.runInContext("renderAdoptions()", context);
  const card = nodes["#adoption-list"].children[0];
  assert.equal(card.children.some((child) => child.tag === "a"), false);
  assert.match(card.children.at(-1).textContent, /suspendu/);
});
