"use strict";
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { execFileSync } = require("node:child_process");
const { join } = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const { ROOT, Element, ARTICLES, setup } = require("./voix_actualites_harness.js");

Element.prototype.after = function (...nodes) {
  const parent = this.parentElement;
  if (!parent) return;
  for (const node of nodes) node.remove();
  parent.children.splice(parent.children.indexOf(this) + 1, 0, ...nodes);
  for (const node of nodes) node.parentElement = parent;
};
Element.prototype.before = function (...nodes) {
  const parent = this.parentElement;
  if (!parent) return;
  for (const node of nodes) node.remove();
  parent.children.splice(parent.children.indexOf(this), 0, ...nodes);
  for (const node of nodes) node.parentElement = parent;
};
Element.prototype.insertBefore = function (node, reference) {
  node.remove();
  const index = reference ? this.children.indexOf(reference) : this.children.length;
  this.children.splice(index, 0, node); node.parentElement = this;
};
Element.prototype.showModal = function () { this.open = true; };
Element.prototype.close = function () {
  this.open = false;
  for (const listener of this.listeners.get("close") || []) listener();
};
Element.prototype.focus = function () { this.focused = true; };
const source = readFileSync(join(ROOT, "actualites-layout.js"), "utf8");

test("layout preserves original content, image events and vote nodes across repeated refreshes", async () => {
  const env = setup();
  const card = env.list.children[0];
  const body = card.querySelector(".news-card__body");
  body.querySelector("p").className = "news-card__text";
  const photo = new Element("figure"); photo.className = "news-card__photo";
  const image = new Element("img"); image.setAttribute("src", "./images/actu-spa-maroc-17-dec-2026.jpg");
  const enlarge = () => {};
  image.addEventListener("click", enlarge); photo.append(image); body.prepend(photo);
  for (let i = 0; i < 4; i++) { const p = new Element("p"); p.className = "news-card__text"; p.textContent = "Paragraphe original " + i; body.append(p); }
  const paragraphs = Array.from(body.children).filter(node => node.classList.contains("news-card__text"));
  const text = paragraphs.map(node => node.textContent);
  env.installVoix(); await env.showNews();
  const vote = env.widget(ARTICLES[0].id);
  const originalButton = env.button(ARTICLES[0].id);
  const listeners = [...originalButton.listeners.get("click")];
  const wall = new Element("section"); wall.setAttribute("data-mur-voix", "actu:" + ARTICLES[0].id); body.append(wall);
  const requests = env.requests.length;
  vm.runInContext(source, env.context);
  env.window.SOS_ACTUALITES_LAYOUT.refresh();
  assert.equal(card.querySelectorAll("[data-actu-layout-hero]").length, 1);
  const reading = card.querySelector("[data-actu-layout-copy]");
  assert.ok(reading);
  assert.deepEqual(reading.querySelectorAll(".news-card__text"), paragraphs);
  assert.deepEqual(paragraphs.map(node => node.textContent), text);
  assert.equal(card.querySelector("img"), image);
  assert.equal(image.listeners.get("click")[0], enlarge);
  assert.equal(env.widget(ARTICLES[0].id), vote);
  assert.equal(env.button(ARTICLES[0].id), originalButton);
  assert.deepEqual(originalButton.listeners.get("click"), listeners);
  const participation = card.querySelector("[data-actu-layout-participation]");
  assert.deepEqual(participation.children, [vote, wall]);
  assert.equal(env.requests.length, requests);
  assert.equal(env.list.children[0], card);
});

test("short cards stay complete and late participation joins the same article", () => {
  const env = setup();
  vm.runInContext(source, env.context);
  assert.equal(env.list.querySelectorAll("[data-actu-layout-dialog]").length, 5);
  const body = env.list.children[1].querySelector(".news-card__body");
  const vote = new Element("section"); vote.setAttribute("data-voix-actu", "actu:" + ARTICLES[1].id); body.append(vote);
  env.window.SOS_ACTUALITES_LAYOUT.refresh();
  assert.equal(body.querySelector("[data-actu-layout-participation]").children[0], vote);
  assert.equal(env.requests.length, 0);
});

test("only publications show participation and advice retains its content without visible controls", () => {
  const env = setup();
  env.installVoix();
  const cards = [...env.list.children];
  const paragraphs = cards.map(card => card.querySelector("p"));
  vm.runInContext(source, env.context);
  env.window.SOS_ACTUALITES_LAYOUT.refresh();
  assert.equal(env.list.querySelectorAll("[data-actu-layout-guidance]").length, 1);
  for (let index = 0; index < cards.length; index++) {
    const participation = cards[index].querySelector("[data-actu-layout-participation]");
    assert.equal(participation.hidden, true);
    assert.equal(cards[index].querySelector("[data-actu-layout-participate]").hidden, index >= 2);
    assert.ok(cards[index].contains(paragraphs[index]));
    assert.equal(cards[index].querySelector("h3").textContent, ARTICLES[index].title);
  }
  assert.equal(env.requests.length, 0);
});

test("reading and participation open the right article, with keyboard tabs and focus restoration", async () => {
  const env = setup(); env.installVoix();
  vm.runInContext(source, env.context);
  const card = env.list.children[0];
  const dialog = card.querySelector("dialog");
  const read = card.querySelector("[data-actu-layout-read]");
  const participate = card.querySelector("[data-actu-layout-participate]");
  const tabs = card.querySelectorAll("[data-actu-layout-tab]");
  await env.click(read);
  assert.equal(dialog.open, true);
  assert.equal(card.querySelector("[data-actu-layout-copy]").hidden, false);
  await env.click(tabs[1]);
  assert.equal(card.querySelector("[data-actu-layout-participation]").hidden, false);
  const key = tabs[1].listeners.get("keydown")[0];
  key({ key: "Home", preventDefault() {} });
  assert.equal(tabs[0].getAttribute("aria-selected"), "true");
  assert.equal(tabs[0].tabIndex, 0);
  assert.equal(tabs[1].tabIndex, -1);
  await env.click(card.querySelector("[data-actu-layout-close]"));
  assert.equal(dialog.open, false); assert.equal(read.focused, true);
  await env.click(participate);
  assert.equal(tabs[1].getAttribute("aria-selected"), "true");
  env.dispatch("hashchange", {});
  assert.equal(dialog.open, false);
  assert.equal(env.requests.length, 0);
});

test("advice has no participation entry point, including inside its reading dialog", async () => {
  const env = setup(); env.installVoix();
  vm.runInContext(source, env.context);
  for (const card of env.list.children.filter(node => node.hasAttribute("data-actu-layout-guidance-card"))) {
    await env.click(card.querySelector("[data-actu-layout-read]"));
    assert.equal(card.querySelector("[data-actu-layout-participate]").hidden, true);
    assert.equal(card.querySelectorAll("[data-actu-layout-tab]")[1].hidden, true);
    assert.equal(card.querySelector("[data-actu-layout-participation]").hidden, true);
    assert.equal(card.querySelector("[data-actu-layout-read]").textContent, "Lire le conseil");
    card.querySelector("dialog").close();
  }
});

test("future publications are grouped before advice, with original vote identity and no duplicate layout", async () => {
  const env = setup(); env.installVoix();
  vm.runInContext(source, env.context);
  const card = new Element("article"); card.className = "news-card";
  const body = new Element("div"); body.className = "news-card__body";
  const heading = new Element("h3"); heading.textContent = "Publication future";
  const paragraph = new Element("p"); paragraph.className = "news-card__text"; paragraph.textContent = "Texte futur.";
  const wall = new Element("section"); wall.setAttribute("data-mur-voix", "actu:future");
  body.append(heading, paragraph, wall); card.append(body); env.list.append(card);
  env.window.SOS_ACTUALITES_LAYOUT.refresh();
  const vote = new Element("section"); vote.setAttribute("data-voix-actu", "actu:future"); body.append(vote);
  for (let i = 0; i < 5; i++) env.window.SOS_ACTUALITES_LAYOUT.refresh();
  assert.equal(env.list.children[2], card);
  assert.deepEqual(card.querySelector("[data-actu-layout-participation]").children, [vote, wall]);
  assert.equal(card.querySelectorAll("dialog").length, 1);
  assert.equal(env.list.querySelectorAll("[data-actu-layout-guidance]").length, 1);
  assert.equal(card.querySelector("[data-actu-layout-participate]").hidden, false);
});

test("presentation changes preserve every existing production source and remain scoped to Actualités", () => {
  const base = "6870337017515670a03ac0391038e92e291a949a";
  const frozen = ["app.js", "styles.css", "navigation-bootstrap.js", "worker.js", "wrangler.toml", ".github", "assets", "images", "robots.txt", "CNAME", "voix-actualites.js", "voix-actualites.css", "voix-actualites.worker.js", "wrangler.voix-actualites.toml", "mur-voix.js", "mur-voix.css", "mur-voix.worker.js", "mur-voix-admin.js", "wrangler.mur-voix.toml"];
  assert.equal(execFileSync("git", ["diff", "--exit-code", base, "--", ...frozen], { cwd: ROOT, encoding: "utf8" }), "");
  const normalise = value => value.replace(/\r\n/g, "\n");
  const html = normalise(readFileSync(join(ROOT, "index.html"), "utf8"));
  const tags = /^.*(?:href="\.\/actualites-layout\.css\?v=2"|src="\.\/actualites-layout\.js\?v=2").*\n/gm;
  assert.equal((html.match(tags) || []).length, 2);
  const before = normalise(execFileSync("git", ["show", base + ":index.html"], { cwd: ROOT, encoding: "utf8" }));
  assert.equal(html.replace(tags, ""), before);
  const css = readFileSync(join(ROOT, "actualites-layout.css"), "utf8");
  for (const match of css.matchAll(/([^{}]+)\{/g)) {
    const group = match[1].trim();
    if (!group.startsWith("@")) for (const selector of group.split(",")) assert.ok(selector.trim().startsWith("#actualites"), selector);
  }
});
