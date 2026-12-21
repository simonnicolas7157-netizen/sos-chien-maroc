"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = readFileSync(join(__dirname, "..", "app.js"), "utf8")
  .replace(/\ninit\(\);\s*$/, "\n");
const spaTitle = "17 décembre 2026 : la SPA du Maroc en appelle au Roi Mohammed VI et demande la révision de la loi n° 19.25";

function setup() {
  function element(tag) {
    return {
      tag, children: [], events: {}, style: {},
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

test("news without images has no empty media container on existing cards", () => {
  const { context, nodes } = setup();
  vm.runInContext("renderNews()", context);
  assert.equal(nodes["#news-list"].children.length, 5);
  for (const card of nodes["#news-list"].children.slice(2)) {
    assert.deepEqual(card.children.map((child) => child.className), ["news-card__body"]);
  }
});

test("the SPA article opens the news with its own local illustration, caption and date", () => {
  const { context, nodes } = setup();
  vm.runInContext("renderNews()", context);
  const [card] = nodes["#news-list"].children;
  const [figure, meta, title, ...paragraphs] = card.children[0].children;
  const [imageButton, caption] = figure.children;
  const [image] = imageButton.children;
  assert.equal(title.textContent, spaTitle);
  assert.equal(figure.tag, "figure");
  assert.equal(image.src, "./images/actu-spa-maroc-17-dec-2026.jpg");
  assert.match(image.alt, /boucle d’identification/);
  assert.equal(typeof imageButton.events.click, "function");
  assert.equal(caption.tag, "figcaption");
  assert.equal(caption.textContent, "Image d’illustration — selon la SPA du Maroc, des chiens déjà identifiés (boucle à l’oreille) restent exposés aux captures.");
  assert.deepEqual(meta.children.map(({ tag }) => tag), ["time", "span"]);
  assert.equal(meta.children[0].dateTime, "2026-12-17");
  assert.deepEqual(paragraphs.slice(-7, -1).map(({ textContent }) => textContent.slice(0, 2)), ["1.", "2.", "3.", "4.", "5.", "6."]);
  assert.equal(paragraphs.at(-1).textContent, "Source : communiqué de la SPA du Maroc du 17 décembre 2026, relayé par H24info.");
  assert.deepEqual([...readFileSync(join(__dirname, "..", image.src)).subarray(0, 3)], [0xff, 0xd8, 0xff]);
});

test("mobilization article renders its illustration, adjacent caption and supplied copy", () => {
  const { context, nodes } = setup();
  vm.runInContext("renderNews()", context);
  const card = nodes["#news-list"].children[1];
  assert.deepEqual(nodes["#news-list"].children.map((item) => item.children[0].children.find((child) => child.tag === "h3").textContent), [
    spaTitle,
    "Appel à mobilisation du 20 décembre 2026 : unissons nos voix pour les chiens errants au Maroc",
    "Une vidéo virale ne suffit pas à vérifier un appel à l'aide",
    "Avant tout don, vérifiez le bénéficiaire",
    "Une adoption responsable commence par un échange"
  ]);
  const [body] = card.children;
  const [figure, meta, title, ...paragraphs] = body.children;
  const [imageButton, caption] = figure.children;

  assert.equal(card.tag, "article");
  assert.equal(body.className, "news-card__body");
  assert.equal(figure.tag, "figure");
  assert.equal(figure.style.margin, "0 0 1rem");
  assert.deepEqual(meta.children.map((child) => child.tag), ["span"]);
  assert.equal(title.textContent, "Appel à mobilisation du 20 décembre 2026 : unissons nos voix pour les chiens errants au Maroc");
  assert.equal(imageButton.children[0].src, "./images/actualite-mobilisation-trocadero-20261216.png");
  assert.match(imageButton.children[0].alt, /Illustration générée par intelligence artificielle.*Trocadéro/);
  assert.equal(caption.tag, "figcaption");
  assert.equal(caption.textContent, "Illustration générée par IA à des fins éditoriales.");
  assert.equal(paragraphs.length, 5);
  assert.match(paragraphs[0].textContent, /dimanche 20 décembre 2026 à 14 h/);
  assert.match(paragraphs[0].textContent, /Trocadéro et du 11 Novembre à Paris/);
  assert.match(paragraphs[0].textContent, /soumis aux confirmations et consignes des organisateurs/);
  assert.match(paragraphs[1].textContent, /êtres sensibles/);
  assert.match(paragraphs[2].textContent, /stérilisation, la vaccination et l’application de la loi n° 19\.25/);
  assert.match(paragraphs[4].textContent, /approche factuelle et préventive/);
});

test("undated awareness cards omit dates while dated news retains them", () => {
  const { context, nodes } = setup();
  vm.runInContext("renderNews()", context);
  for (const card of nodes["#news-list"].children.slice(2)) {
    assert.deepEqual(card.children[0].children[0].children.map((child) => child.tag), ["span"]);
  }
  vm.runInContext('ACTUALITES[2].date = "2024-01-02"; renderNews();', context);
  const dated = nodes["#news-list"].children[2];
  const date = dated.children[0].children[0].children[0];
  assert.equal(date.tag, "time");
  assert.equal(date.textContent, "2024-01-02");
  assert.equal(date.dateTime, "2024-01-02");
});

test("valid images remain clickable and invalid image paths report an error", () => {
  const { context, nodes } = setup();
  vm.runInContext(`ACTUALITES[2].image = "./images/photo.jpg";
    ACTUALITES[3].image = "https://example.test/photo.jpg";
    renderNews();`, context);
  const [, , valid, invalid] = nodes["#news-list"].children;
  const button = valid.children[0].children[0];
  assert.equal(button.children[0].src, "./images/photo.jpg");
  assert.equal(typeof button.events.click, "function");
  const message = invalid.children[0].children[0];
  assert.equal(message.className, "photo-placeholder");
  assert.match(message.textContent, /Photo indisponible/);
});
