"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = readFileSync(join(__dirname, "..", "app.js"), "utf8")
  .replace(/\ninit\(\);\s*$/, "\n");

async function submit(signature, nom = "Munsch", prenom = "Nicolas") {
  const fields = {
    nom, prenom, signature, email: "test@example.test",
    date_naissance: "1990-01-01", engagement: "on"
  };
  const status = { classList: { toggle() {} }, scrollIntoView() {} };
  const error = { scrollIntoView() {} };
  const button = {};
  const signatureField = { focus() {} };
  const form = {
    fields,
    checkValidity: () => true,
    elements: { namedItem: () => signatureField },
    querySelector: () => null,
    reset() { this.wasReset = true; }
  };
  const document = {
    querySelector(selector) {
      return { "#petition-status": status, "#petition-error": error }[selector];
    }
  };
  form.querySelector = (selector) => selector === 'button[type="submit"]' ? button : null;
  class FormDataMock {
    constructor(formElement) { this.fields = formElement ? { ...formElement.fields } : {}; }
    entries() { return Object.entries(this.fields)[Symbol.iterator](); }
    append(name, value) { this.fields[name] = value; }
  }
  let sent;
  const context = vm.createContext({
    document, FormData: FormDataMock, AbortController,
    window: { clearTimeout() {}, setTimeout() { return 1; } },
    fetch: async (_url, options) => { sent = options.body.fields; return { ok: true }; }
  });
  vm.runInContext(source, context);
  context.event = { currentTarget: form, preventDefault() {} };
  await vm.runInContext("submitPetition(event)", context);
  return { sent, error, form };
}

test("accepts either complete name order with normalized spaces and case", async () => {
  for (const signature of ["Nicolas Munsch", "Munsch Nicolas", "  MUNSCH   nicolas  ", "Munsch\tNicolas"]) {
    const result = await submit(signature);
    assert.ok(result.sent, signature);
    assert.equal(result.form.wasReset, true);
  }
});

test("accepts canonically equivalent accents and compound names", async () => {
  const result = await submit("  DUPONT DURAND  jose\u0301-marie ", "Dupont Durand", "José-Marie");
  assert.ok(result.sent);
});

test("rejects empty, incomplete, reordered or different identities", async () => {
  for (const signature of ["", "  ", "Nicolas", "Munsch", "Nicolas Autre", "Munsch Nicolas Autre", "Marie Dupont José"]) {
    const result = signature === "Marie Dupont José"
      ? await submit(signature, "Dupont", "José Marie")
      : await submit(signature);
    assert.equal(result.sent, undefined, signature);
    assert.match(result.error.textContent, /prénom et votre nom/);
  }
});
