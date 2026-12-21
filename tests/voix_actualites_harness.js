"use strict";

const { webcrypto } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");

const ROOT = join(__dirname, "..");
const ARTICLES = Object.freeze([
  { id: "appel-spa-maroc-17-dec-2026", title: "17 décembre 2026 : la SPA du Maroc en appelle au Roi Mohammed VI et demande la révision de la loi n° 19.25" },
  { id: "mobilisation-trocadero", title: "Appel à mobilisation du 20 décembre 2026 : unissons nos voix pour les chiens errants au Maroc" },
  { id: "verifier-appel-aide", title: "Une vidéo virale ne suffit pas à vérifier un appel à l'aide" },
  { id: "verifier-beneficiaire", title: "Avant tout don, vérifiez le bénéficiaire" },
  { id: "adoption-responsable", title: "Une adoption responsable commence par un échange" }
]);

function matches(element, selector) {
  const tag = selector.match(/^[a-z][\w-]*/i)?.[0];
  if (tag && element.tagName !== tag.toUpperCase()) return false;
  for (const match of selector.matchAll(/([.#])([\w-]+)/g)) {
    if (match[1] === "#" ? element.id !== match[2] : !element.classList.contains(match[2])) return false;
  }
  for (const match of selector.matchAll(/\[([^\]=]+)(?:=["']?([^\]"']*)["']?)?\]/g)) {
    if (!element.hasAttribute(match[1])) return false;
    if (match[2] !== undefined && element.getAttribute(match[1]) !== match[2]) return false;
  }
  return true;
}

class Element {
  constructor(tagName) {
    this.tagName = tagName.toUpperCase();
    this.children = [];
    this.attributes = {};
    this.listeners = new Map();
    this.style = {};
    this.hidden = false;
    this.disabled = false;
    this._text = "";
    this.className = "";
    this.classList = {
      contains: (name) => this.className.split(/\s+/).includes(name),
      add: (...names) => { this.className = [...new Set([...this.className.split(/\s+/).filter(Boolean), ...names])].join(" "); },
      remove: (...names) => { this.className = this.className.split(/\s+/).filter((name) => !names.includes(name)).join(" "); }
    };
    this.dataset = new Proxy({}, {
      get: (_target, key) => this.getAttribute("data-" + String(key).replace(/[A-Z]/g, (value) => "-" + value.toLowerCase())) ?? undefined,
      set: (_target, key, value) => { this.setAttribute("data-" + String(key).replace(/[A-Z]/g, (part) => "-" + part.toLowerCase()), value); return true; }
    });
  }
  get id() { return this.attributes.id || ""; }
  set id(value) { this.attributes.id = String(value); }
  get parentNode() { return this.parentElement; }
  get isConnected() { return this.tagName === "HTML" || Boolean(this.parentElement?.isConnected); }
  get textContent() { return this._text + this.children.map((node) => node.textContent).join(""); }
  set textContent(value) { this._text = String(value); this.children = []; }
  append(...nodes) {
    for (const node of nodes) {
      if (node.parentElement) node.remove();
      node.parentElement = this;
      this.children.push(node);
    }
  }
  appendChild(node) { this.append(node); return node; }
  prepend(...nodes) {
    for (const node of nodes) {
      if (node.parentElement) node.remove();
      node.parentElement = this;
    }
    this.children.unshift(...nodes);
  }
  remove() {
    if (this.parentElement) this.parentElement.children = this.parentElement.children.filter((node) => node !== this);
    this.parentElement = null;
  }
  replaceChildren(...nodes) { for (const child of [...this.children]) child.remove(); this._text = ""; this.append(...nodes); }
  contains(node) { return this === node || this.children.some((child) => child.contains(node)); }
  setAttribute(name, value) {
    if (name === "class") this.className = String(value);
    else this.attributes[name] = String(value);
  }
  getAttribute(name) { return name === "class" ? this.className : this.attributes[name] ?? null; }
  hasAttribute(name) { return name === "class" ? Boolean(this.className) : Object.hasOwn(this.attributes, name); }
  removeAttribute(name) { delete this.attributes[name]; }
  addEventListener(type, callback) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(callback);
  }
  matches(selector) { return matches(this, selector); }
  closest(selector) { return this.matches(selector) ? this : this.parentElement?.closest(selector) || null; }
  querySelectorAll(selector) {
    const parts = selector.trim().replace(/:scope\s*>\s*/g, "").split(/\s+>\s+|\s+/);
    const found = [];
    const visit = (node) => {
      for (const child of node.children) {
        if (matches(child, parts.at(-1))) {
          let parent = child.parentElement;
          let part = parts.length - 2;
          while (part >= 0 && parent) { if (matches(parent, parts[part])) part -= 1; parent = parent.parentElement; }
          if (part < 0) found.push(child);
        }
        visit(child);
      }
    };
    visit(this);
    return found;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
}

async function flush() { await new Promise((resolve) => setImmediate(resolve)); }

function setup({ hidden = true, hash = "#accueil", origin = "https://sos-chien-maroc.fr", fetchImpl, stored = [], storageBlocked = false, intersection = true, titles = ARTICLES.map((item) => item.title), catalog = { articles: [] }, catalogFetch } = {}) {
  const html = new Element("html");
  const body = new Element("body");
  html.append(body);
  const news = new Element("section"); news.id = "actualites"; news.hidden = hidden;
  const list = new Element("div"); list.id = "news-list"; list.className = "news-grid";
  news.append(list); body.append(news);
  for (const title of titles) {
    const card = new Element("article"); card.className = "news-card";
    const cardBody = new Element("div"); cardBody.className = "news-card__body";
    const heading = new Element("h3"); heading.textContent = title;
    const paragraph = new Element("p"); paragraph.textContent = "Le contenu éditorial existant reste en place.";
    cardBody.append(heading, paragraph); card.append(cardBody); list.append(card);
  }
  const support = {};
  for (const id of ["support-button", "support-count", "support-status"]) {
    const node = new Element(id === "support-button" ? "button" : "p"); node.id = id; support[id] = node; body.append(node);
  }
  support["support-button"].textContent = "J'ajoute ma voix au mouvement";
  const documentListeners = new Map();
  const document = {
    documentElement: html, body, readyState: "complete",
    visibilityState: "visible",
    createElement: (tag) => new Element(tag),
    querySelector: (selector) => html.querySelector(selector),
    querySelectorAll: (selector) => html.querySelectorAll(selector),
    getElementById: (id) => html.querySelector("#" + id),
    addEventListener(type, callback) { if (!documentListeners.has(type)) documentListeners.set(type, []); documentListeners.get(type).push(callback); }
  };
  const values = new Map(stored);
  const storageAccesses = [];
  const localStorage = {
    getItem(key) { storageAccesses.push({ method: "get", key }); if (storageBlocked) throw new Error("storage unavailable"); return values.get(key) ?? null; },
    setItem(key, value) { storageAccesses.push({ method: "set", key }); if (storageBlocked) throw new Error("storage unavailable"); values.set(key, String(value)); }
  };
  const timers = new Map(); let timerId = 0;
  const listeners = new Map();
  const observers = [];
  const cardsObservers = [];
  const locks = [];
  class IntersectionObserver {
    constructor(callback) { this.callback = callback; this.targets = new Set(); observers.push(this); }
    observe(target) { this.targets.add(target); }
    disconnect() { this.targets.clear(); }
    unobserve(target) { this.targets.delete(target); }
  }
  class MutationObserver {
    constructor(callback) { this.callback = callback; cardsObservers.push(this); }
    observe(target, options) { this.target = target; this.options = options; }
    disconnect() {}
  }
  const window = {
    document, location: new URL(origin + "/" + hash), localStorage, crypto: webcrypto,
    addEventListener(type, callback) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(callback); },
    setTimeout(callback, delay) { const id = ++timerId; timers.set(id, { callback, delay }); return id; },
    clearTimeout(id) { timers.delete(id); },
    setInterval() { throw new Error("Polling is forbidden."); },
    MutationObserver,
    ...(intersection ? { IntersectionObserver } : {})
  };
  const requests = [];
  const catalogRequests = [];
  const defaultCounts = Object.fromEntries(ARTICLES.map(({ id }, index) => ["actu:" + id, 100 + index]));
  const publishedCounts = Object.fromEntries((Array.isArray(catalog?.articles) ? catalog.articles : [])
    .map((article, index) => ["actu:" + article?.id, 200 + index]));
  const context = vm.createContext({
    window, document, navigator: { locks: { request: async (key, _options, callback) => { locks.push(key); return callback(); } } },
    URL, Intl, Date, Uint8Array, TextDecoder, AbortController,
    MutationObserver, ...(intersection ? { IntersectionObserver } : {}),
    setTimeout: window.setTimeout, clearTimeout: window.clearTimeout,
    fetch: async (url, options = {}) => {
      const request = { url: String(url), options };
      const requestedUrl = new URL(request.url, origin);
      if (requestedUrl.href === origin + "/actualites-voix.json") {
        catalogRequests.push(request);
        if (catalogFetch) return catalogFetch(request);
        return new Response(JSON.stringify(catalog), { headers: { "content-type": "application/json" } });
      }
      requests.push(request);
      if (fetchImpl) return fetchImpl(request, { values, storageAccesses });
      if (String(url) === "https://compteur-sos.soschienmaroc.workers.dev") {
        return { ok: true, status: 200, json: async () => ({ total: options.method === "GET" ? 41 : 42 }) };
      }
      const requestedIds = requestedUrl.searchParams.get("articles");
      const counts = requestedIds ? Object.fromEntries(requestedIds.split(",").map((id) => ["actu:" + id, publishedCounts["actu:" + id]])) : defaultCounts;
      return { ok: true, status: 200, json: async () => options.method === "POST"
        ? { key: "actu:" + String(url).split("/").at(-1), total: 999 }
        : { counts } };
    }
  });
  function installVoix() { vm.runInContext(readFileSync(join(ROOT, "voix-actualites.js"), "utf8"), context); }
  function installSupport() {
    vm.runInContext(readFileSync(join(ROOT, "app.js"), "utf8").replace(/\ninit\(\);\s*$/, "\n"), context);
    return context.initSupportWidget();
  }
  async function showNews() {
    news.hidden = false; window.location.hash = "actualites";
    notifyIntersection([news]);
    for (const callback of listeners.get("hashchange") || []) callback({ type: "hashchange" });
    await flush();
  }
  function notifyIntersection(targets, isIntersecting = true) {
    for (const observer of observers) {
      const entries = targets.filter((target) => observer.targets.has(target)).map((target) => ({ target, isIntersecting }));
      if (entries.length) observer.callback(entries, observer);
    }
  }
  async function click(node) {
    if (!node.disabled) for (const callback of node.listeners.get("click") || []) callback({ type: "click", target: node, currentTarget: node, preventDefault() {} });
    await flush();
  }
  function widget(id) { return list.querySelector('[data-voix-actu="actu:' + id + '"]'); }
  function button(id) { return widget(id)?.querySelector("[data-voix-actu-button]"); }
  function article(id) { return list.querySelector('[data-voix-actu-article="' + id + '"]'); }
  function expireTimers() { for (const [id, timer] of [...timers]) { timers.delete(id); timer.callback(); } }
  function dispatch(type, data) { for (const callback of listeners.get(type) || []) callback(data); }
  function dispatchDocument(type, data) { for (const callback of documentListeners.get(type) || []) callback(data); }
  function notifyCardsChanged() { for (const observer of cardsObservers) observer.callback([{ type: "childList", target: list }], observer); }
  return { context, document, window, list, news, support, values, storageAccesses, requests, catalogRequests, timers, observers, cardsObservers, locks, defaultCounts, installVoix, installSupport, showNews, click, widget, button, article, expireTimers, dispatch, dispatchDocument, notifyCardsChanged, notifyIntersection };
}

module.exports = { ROOT, ARTICLES, Element, flush, setup };
