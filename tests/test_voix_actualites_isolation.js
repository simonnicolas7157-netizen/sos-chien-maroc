"use strict";

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const { runInNewContext } = require("node:vm");
const { ROOT, ARTICLES, flush, setup } = require("./voix_actualites_harness.js");

const BASE = "be484017e319dd15f39968abf824808481ed0c39";
const LEGACY = "https://compteur-sos.soschienmaroc.workers.dev";
const ARTICLE_API = "https://sos-voix-actualites.balistoss57.workers.dev";
const WALL_API = "https://sos-mur-voix.balistoss57.workers.dev";
const SPA_IMAGE = "images/actu-spa-maroc-17-dec-2026.jpg";
const normalise = (value) => String(value).replace(/\r\n/g, "\n");
const current = (path) => normalise(readFileSync(join(ROOT, path), "utf8"));
const original = (path) => normalise(execFileSync("git", ["show", BASE + ":" + path], { cwd: ROOT, encoding: "utf8" }));
const snapshot = (node) => ({ text: node.textContent, disabled: node.disabled, attributes: { ...node.attributes }, events: [...node.listeners].map(([key, handlers]) => [key, [...handlers]]) });

test("all frozen paths remain unchanged against the audited Git commit", () => {
  const frozen = ["worker.js", "wrangler.toml", "styles.css", "navigation-bootstrap.js", ".github/workflows/static.yml", "CNAME", "sitemap.xml", "assets", "images", "docs", "tools/process_petition_export.py", `:(exclude,literal)${SPA_IMAGE}`];
  const diff = execFileSync("git", ["diff", "--exit-code", BASE, "--", ...frozen], { cwd: ROOT, encoding: "utf8" });
  assert.equal(diff, "");
  const untracked = execFileSync("git", ["ls-files", "--others", "--exclude-standard", "--", ...frozen], { cwd: ROOT, encoding: "utf8" });
  assert.equal(untracked, "");
  assert.equal(current("robots.txt"), original("robots.txt").replace("Allow: /\n", "Allow: /\nDisallow: /admin-mur-voix\n"));
});

test("the only app.js edit is the new SPA data object before all existing news", () => {
  const before = original("app.js");
  const after = current("app.js");
  const marker = "const ACTUALITES = [\n";
  const dataStart = before.indexOf(marker) + marker.length;
  assert.equal(after.slice(0, dataStart), before.slice(0, dataStart));
  const existingPosts = before.slice(dataStart, before.indexOf("\n];", dataStart));
  const existingStart = after.indexOf(existingPosts, dataStart);
  assert.ok(existingStart > dataStart);
  const inserted = after.slice(dataStart, existingStart);
  const entries = runInNewContext(`[${inserted}]`);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].titre, ARTICLES[0].title);
  assert.equal(entries[0].date, "2026-12-17");
  assert.equal(entries[0].image, `./${SPA_IMAGE}`);
  assert.equal(after.slice(0, dataStart) + after.slice(existingStart), before);
});

test("index changes consist exactly of the dedicated tags, CSP origin and approved script versions", () => {
  const html = current("index.html").replace(/^.*(?:href="\.\/actualites-layout\.css\?v=2"|src="\.\/actualites-layout\.js\?v=2").*\n/gm, "");
  const css = html.match(/^.*<link\b[^>]*href="\.\/voix-actualites\.css[^\"]*"[^>]*>\n/gm) || [];
  const script = html.match(/^.*<script\b[^>]*src="\.\/voix-actualites\.js[^\"]*"[^>]*><\/script>\n/gm) || [];
  assert.equal(css.length, 1);
  assert.equal(script.length, 1);
  assert.match(script[0], /\bdefer\b/);
  assert.match(script[0], /src="\.\/voix-actualites\.js\?v=20261217-spa"/);
  assert.match(html, /src="\.\/app\.js\?v=20261217-spa"/);
  assert.ok(html.indexOf('src="./app.js?') < html.indexOf('src="./voix-actualites.js?'));
  const sources = html.match(/connect-src\s+([^;]+);/)[1].split(/\s+/);
  assert.deepEqual(sources, ["'self'", LEGACY, ARTICLE_API, WALL_API]);
  const wallTags = /^.*(?:href="\.\/mur-voix\.css\?v=1"|src="\.\/mur-voix\.js\?v=1").*\n/gm;
  assert.equal((html.match(wallTags) || []).length, 2);
  const restored = html.replace(wallTags, "").replace(" " + WALL_API + ";", ";")
    .replace(css[0], "").replace(script[0], "").replace(" " + ARTICLE_API + ";", ";")
    .replace('./app.js?v=20261217-spa"', './app.js?v=20261216-1911"');
  assert.equal(restored, original("index.html"));
});

test("the historical widget tests have only their explicitly authorised CSP assertion changed", () => {
  const before = original("tests/test_support_widget.js").split("\n");
  const after = current("tests/test_support_widget.js").split("\n");
  assert.equal(before.length, after.length);
  const changed = before.map((line, index) => line === after[index] ? -1 : index).filter((index) => index >= 0);
  assert.deepEqual(changed, [184]);
  assert.match(before[184], /assert\.match\(html, \/connect-src/);
  assert.match(after[184], /compteur-sos/);
  assert.match(after[184], /sos-voix-actualites/);
});

test("the new module preserves the live legacy button, state, listeners and storage", async () => {
  const env = setup();
  await env.installSupport();
  const button = env.support["support-button"];
  const oldBefore = Object.fromEntries(Object.entries(env.support).map(([id, node]) => [id, snapshot(node)]));
  const firstModuleAccess = env.storageAccesses.length;
  env.installVoix(); await env.showNews();
  await env.click(env.button(ARTICLES[0].id));
  assert.equal(env.document.querySelector("#support-button"), button);
  for (const [id, node] of Object.entries(env.support)) assert.deepEqual(snapshot(node), oldBefore[id]);
  assert.ok(env.storageAccesses.slice(firstModuleAccess).every(({ key }) => key.startsWith("SOS_VOIX_ACTU:v1:actu:")));
  assert.equal(env.values.has("sos_chien_maroc_support_v2"), false);
  const articleReceipt = env.values.get("SOS_VOIX_ACTU:v1:actu:" + ARTICLES[0].id);
  await env.click(button);
  await flush();
  assert.equal(env.support["support-count"].textContent, "42");
  assert.equal(button.textContent, "Votre voix est enregistrée");
  assert.equal(JSON.parse(env.values.get("sos_chien_maroc_support_v2")).counterStatus, "confirmed");
  assert.equal(env.values.get("SOS_VOIX_ACTU:v1:actu:" + ARTICLES[0].id), articleReceipt);
  const legacyRequests = env.requests.filter(({ url }) => url === LEGACY);
  const newRequests = env.requests.filter(({ url }) => url.startsWith(ARTICLE_API + "/v1/voix-actualites"));
  assert.deepEqual(legacyRequests.map(({ options }) => options.method), ["GET", "POST"]);
  assert.deepEqual(newRequests.map(({ options }) => options.method), ["GET", "POST"]);
  assert.ok(legacyRequests.every(({ options }) => options.body === undefined));
});

test("a failed article service leaves the legacy support flow functional", async () => {
  const env = setup({ fetchImpl: ({ url, options }) => url === LEGACY
    ? { ok: true, json: async () => ({ total: options.method === "GET" ? 41 : 42 }) }
    : { ok: false, status: 503, json: async () => ({ error: "unavailable" }) } });
  await env.installSupport(); env.installVoix(); await env.showNews();
  assert.equal(env.button(ARTICLES[0].id).disabled, true);
  assert.equal(env.support["support-button"].disabled, false);
  await env.click(env.support["support-button"]);
  assert.equal(env.support["support-count"].textContent, "42");
  assert.equal(env.support["support-button"].disabled, true);
  assert.equal(env.requests.filter(({ url }) => url.startsWith(ARTICLE_API)).length, 1);
});

test("front registry matches the backend allowlist and contains permanent distinct keys", async () => {
  const env = setup(); env.installVoix();
  const registry = env.window.SOS_VOIX_ACTU.registry;
  const workerSource = current("voix-actualites.worker.js") + "\nexport { ARTICLE_IDS };\n";
  const backend = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
  assert.deepEqual(Array.from(registry, ({ id }) => id), Array.from(backend.ARTICLE_IDS));
  assert.equal(new Set(Array.from(registry, ({ key }) => key)).size, 5);
  assert.ok(Object.isFrozen(registry));
  for (const entry of registry) {
    assert.equal(entry.key, "actu:" + entry.id);
    assert.ok(Object.isFrozen(entry));
  }
  assert.equal(Object.getOwnPropertyDescriptor(env.window, "SOS_VOIX_ACTU").writable, false);
});

test("every stylesheet selector is scoped to the article module", () => {
  const css = current("voix-actualites.css");
  const selectors = Array.from(css.matchAll(/([^{}]+)\{/g), (match) => match[1].trim()).filter((value) => !value.startsWith("@"));
  assert.ok(selectors.length > 0);
  for (const group of selectors) for (const selector of group.split(",")) assert.ok(selector.trim().startsWith("[data-voix-actu]"), selector);
  assert.doesNotMatch(css, /\.support-widget|#support-|\b:root\b/);
});
