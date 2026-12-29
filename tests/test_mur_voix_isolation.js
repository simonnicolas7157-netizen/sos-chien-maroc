"use strict";

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");

const ROOT = join(__dirname, "..");
const BASE = "413143cc3410a7a8f93a7376178554b600e964dc";
const read = path => readFileSync(join(ROOT, path), "utf8").replace(/\r\n/g, "\n");
const original = path => execFileSync("git", ["show", `${BASE}:${path}`], { cwd: ROOT, encoding: "utf8" }).replace(/\r\n/g, "\n");

test("the wall preserves every existing production module, article and image", () => {
  const protectedPaths = ["app.js", "worker.js", "wrangler.toml", "styles.css", "navigation-bootstrap.js", ".github", "assets", "images", "docs", "CNAME", "sitemap.xml", "voix-actualites.js", "voix-actualites.css", "voix-actualites.worker.js", "wrangler.voix-actualites.toml", "actualites-voix.json"];
  assert.equal(execFileSync("git", ["diff", "--exit-code", BASE, "--", ...protectedPaths], { cwd: ROOT, encoding: "utf8" }), "");
});

test("public integration adds only two dedicated tags, a CSP origin and the admin robots rule", () => {
  const html = read("index.html").replace(/^.*(?:href="\.\/actualites-layout\.css\?v=2"|src="\.\/actualites-layout\.js\?v=2").*\n/gm, "");
  const tags = /^.*(?:href="\.\/mur-voix\.css\?v=1"|src="\.\/mur-voix\.js\?v=1").*\n/gm;
  assert.equal((html.match(tags) || []).length, 2);
  assert.equal(html.replace(tags, "").replace(" https://sos-mur-voix.balistoss57.workers.dev;", ";"), original("index.html"));
  assert.equal(read("robots.txt"), original("robots.txt").replace("Allow: /\n", "Allow: /\nDisallow: /admin-mur-voix\n"));
  assert.doesNotMatch(html, /href=["'][^"']*admin-mur-voix/);
});

test("new styles are scoped and the moderation configuration has only its dedicated binding", () => {
  const css = read("mur-voix.css");
  const selectors = Array.from(css.matchAll(/([^{}]+)\{/g), match => match[1].trim()).filter(group => !group.startsWith("@"));
  for (const group of selectors) for (const selector of group.split(",")) assert.ok(selector.trim().startsWith("[data-mur-voix"), selector);
  const config = read("wrangler.mur-voix.toml");
  assert.match(config, /class_name = "MurVoixStore"/);
  assert.doesNotMatch(config, /COMPTEUR|SOS_VOIX_ACTU_COUNTERS|6158ade5330cdce40109547d13bd38f1/);
  assert.doesNotMatch(config, /^MUR_VOIX_ADMIN_TOKEN\s*=/m);
});
