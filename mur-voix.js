/* Independent, moderated messages. Existing article votes keep their own lifecycle. */
(function () {
  "use strict";
  if (window.SOS_MUR_VOIX) return;

  const articleKeyPattern = /^actu:[a-z0-9]+(?:-[a-z0-9]+)*$/;
  const reasons = Object.freeze(["Soutien aux refuges", "Pour le TNVR", "Contre les abattages", "Pour la transparence"]);
  const notice = "Espace modéré avant publication. Aucun lien externe, aucune collecte de dons ni appel à l’argent (cagnottes, RIB, PayPal, etc.) n’est autorisé. Merci de rester factuel et respectueux.";
  const mounted = new WeakMap();
  const states = new Set();
  const dateFormat = new Intl.DateTimeFormat("fr-FR");
  let visibilityObserver;
  let cardsObserver;
  let initialized = false;
  let fieldNumber = 0;

  function endpoint() {
    const origin = window.location.origin;
    if (origin === "https://sos-chien-maroc.fr" || origin === "https://www.sos-chien-maroc.fr") {
      return "https://sos-mur-voix.balistoss57.workers.dev/api/mur-voix";
    }
    return origin === "http://127.0.0.1:8080" ? "http://127.0.0.1:8791/api/mur-voix" : "";
  }

  function validKey(key) {
    return typeof key === "string" && key.length <= 69 && articleKeyPattern.test(key);
  }

  function length(value) {
    return Array.from(value).length;
  }

  function validText(value, minimum, maximum) {
    return typeof value === "string" && length(value.trim()) >= minimum && length(value) <= maximum;
  }

  function element(tag, attribute, text) {
    const node = document.createElement(tag);
    if (attribute) node.setAttribute(attribute, "");
    if (text !== undefined) node.textContent = text;
    return node;
  }

  async function request(path, options = {}) {
    const controller = new AbortController();
    let timer;
    try {
      return await Promise.race([
        (async () => {
          const response = await fetch(endpoint() + path, {
            credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store",
            ...options, signal: controller.signal
          }).catch(() => { throw new Error("Le service ne répond pas pour le moment. Vous pouvez réessayer."); });
          const body = await response.json().catch(() => { throw new Error("La réponse du service n’a pas pu être confirmée."); });
          if (!response.ok) {
            const message = typeof body?.error === "string" && body.error.length <= 250
              ? body.error : "Le service est momentanément indisponible.";
            throw new Error(message);
          }
          return body;
        })(),
        new Promise((_resolve, reject) => {
          timer = window.setTimeout(() => {
            controller.abort();
            reject(new Error("Le service ne répond pas pour le moment. Votre message n’a pas pu être confirmé."));
          }, 8000);
        })
      ]);
    } finally { window.clearTimeout(timer); }
  }

  function visible(state) {
    return document.visibilityState !== "hidden" && !state.anchor.closest("#actualites")?.hidden &&
      (visibilityObserver ? state.intersects : window.location.hash === "#actualites");
  }

  function validMessage(message, key) {
    return message && typeof message.id === "string" && message.id.length <= 80 && message.articleKey === key &&
      validText(message.pseudo, 2, 30) && validText(message.location, 2, 40) && validText(message.message, 10, 180) &&
      (message.reason === "" || reasons.includes(message.reason)) &&
      typeof message.createdAt === "string" && Number.isFinite(Date.parse(message.createdAt));
  }

  function messageCard(message) {
    const card = element("li", "data-mur-voix-message");
    const identity = element("p", "data-mur-voix-identity");
    identity.append(element("strong", "", message.pseudo), element("span", "", message.location));
    const date = element("time", "", dateFormat.format(new Date(message.createdAt)));
    date.setAttribute("datetime", message.createdAt);
    identity.append(date);
    card.append(identity);
    if (message.reason) card.append(element("span", "data-mur-voix-reason", message.reason));
    card.append(element("p", "data-mur-voix-text", message.message));
    return card;
  }

  async function load(state, more = false) {
    if (state.reading || (state.readStarted && !more)) return;
    state.readStarted = true;
    state.reading = true;
    visibilityObserver?.unobserve(state.root);
    state.more.disabled = true;
    state.listStatus.textContent = "Chargement des messages…";
    try {
      const path = "/list?articleKey=" + encodeURIComponent(state.key) +
        (more && state.cursor ? "&cursor=" + encodeURIComponent(state.cursor) : "");
      const result = await request(path);
      if (!Array.isArray(result?.messages) || result.messages.length > 20 ||
          !Number.isSafeInteger(result.count) || result.count < result.messages.length ||
          !result.messages.every(message => validMessage(message, state.key)) ||
          !(result.nextCursor === null || (typeof result.nextCursor === "string" && /^\d{1,16}$/.test(result.nextCursor)))) {
        throw new Error("Les messages sont momentanément indisponibles.");
      }
      for (const message of result.messages) {
        if (!state.ids.has(message.id)) {
          state.ids.add(message.id);
          state.list.append(messageCard(message));
        }
      }
      state.counter.textContent = result.count === 1 ? "1 message publié" : `${result.count} messages publiés`;
      state.cursor = result.nextCursor;
      state.more.hidden = !state.cursor;
      state.empty.hidden = result.count !== 0;
      state.listStatus.textContent = "";
    } catch (error) {
      state.listStatus.textContent = error.message || "Les messages sont momentanément indisponibles.";
      state.empty.hidden = true;
    } finally {
      state.reading = false;
      state.more.disabled = false;
    }
  }

  function maybeLoad() {
    for (const state of states) if (state.root.isConnected && visible(state)) void load(state);
  }

  function input(labelText, name, maximum, multiline = false) {
    const label = element("label", "data-mur-voix-field");
    label.append(element("span", "", labelText));
    const control = element(multiline ? "textarea" : "input", "data-mur-voix-input");
    control.name = name;
    if (!multiline) control.type = "text";
    control.required = true;
    // UTF-16 native bounds allow the complete Unicode-codepoint range validated below.
    control.maxLength = maximum * 2;
    if (multiline) control.rows = 4;
    label.append(control);
    return { label, control };
  }

  function createForm(state) {
    const details = element("details", "data-mur-voix-composer");
    details.append(element("summary", "", "Laisser un message"));
    const form = element("form", "data-mur-voix-form");
    const instruction = element("p", "data-mur-voix-notice", notice);
    const fields = element("div", "data-mur-voix-fields");
    const pseudo = input("Pseudo", "pseudo", 30);
    const location = input("Ville / Pays", "location", 40);
    fields.append(pseudo.label, location.label);
    const reasonLabel = element("label", "data-mur-voix-field");
    reasonLabel.append(element("span", "", "Motif (facultatif)"));
    const reason = element("select", "data-mur-voix-input");
    reason.name = "reason";
    const emptyReason = element("option", "", "Choisir un motif");
    emptyReason.value = "";
    reason.append(emptyReason);
    for (const item of reasons) {
      const option = element("option", "", item);
      option.value = item;
      reason.append(option);
    }
    reasonLabel.append(reason);
    const message = input("Message court", "message", 180, true);
    const characters = element("span", "data-mur-voix-characters", "0 / 180 caractères");
    characters.id = "mur-voix-characters-" + (++fieldNumber);
    message.control.setAttribute("aria-describedby", characters.id);
    message.label.append(characters);
    const trap = element("label", "data-mur-voix-trap", "Site internet");
    trap.setAttribute("aria-hidden", "true");
    const website = element("input");
    website.name = "website";
    website.type = "text";
    website.tabIndex = -1;
    website.setAttribute("autocomplete", "off");
    trap.append(website);
    const submit = element("button", "data-mur-voix-submit", "Envoyer pour modération");
    submit.type = "submit";
    const status = element("p", "data-mur-voix-form-status");
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    form.append(instruction, fields, reasonLabel, message.label, trap, submit, status);
    details.append(form);
    state.root.append(details);
    const controls = [pseudo.control, location.control, reason, message.control, website];

    function validate() {
      const bounds = [[pseudo.control, 2, 30], [location.control, 2, 40], [message.control, 10, 180]];
      for (const [control, minimum, maximum] of bounds) {
        control.setCustomValidity(validText(control.value, minimum, maximum) ? "" :
          `Veuillez saisir entre ${minimum} et ${maximum} caractères.`);
      }
      const size = length(message.control.value);
      characters.textContent = `${size} / 180 caractères`;
      characters.setAttribute("data-mur-voix-over-limit", String(size > 180));
    }

    form.addEventListener("input", validate);
    form.addEventListener("submit", async event => {
      event.preventDefault();
      if (state.submitting) return;
      validate();
      if (!form.reportValidity()) return;
      const values = { articleKey: state.key, pseudo: pseudo.control.value.trim(), location: location.control.value.trim(),
        reason: reason.value, message: message.control.value.trim(), website: website.value };
      const fingerprint = JSON.stringify(values);
      if (!state.pending || state.pending.fingerprint !== fingerprint) {
        if (typeof window.crypto?.randomUUID !== "function") {
          status.textContent = "Votre navigateur ne permet pas de confirmer cet envoi. Veuillez le mettre à jour.";
          return;
        }
        state.pending = { fingerprint, submissionId: window.crypto.randomUUID() };
      }
      state.submitting = true;
      submit.disabled = true;
      controls.forEach(control => { control.disabled = true; });
      status.textContent = "Envoi pour modération…";
      try {
        const result = await request("/submit", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...values, submissionId: state.pending.submissionId })
        });
        if (result?.status !== "pending" || result.id !== state.pending.submissionId) {
          throw new Error("L’envoi de votre message n’a pas pu être confirmé.");
        }
        state.pending = null;
        controls.forEach(control => { control.value = ""; });
        characters.textContent = "0 / 180 caractères";
        status.textContent = "Votre message a été reçu. Il sera visible après validation par la modération.";
      } catch (error) {
        status.textContent = error.message || "Votre message n’a pas pu être confirmé. Vous pouvez réessayer.";
      } finally {
        state.submitting = false;
        submit.disabled = false;
        controls.forEach(control => { control.disabled = false; });
      }
    });
  }

  function mount(container) {
    if (!endpoint() || !container?.getAttribute) return null;
    const key = container.getAttribute("data-article-key");
    if (!validKey(key)) return null;
    const candidates = container.hasAttribute("data-voix-actu") ? [container] :
      Array.from(container.querySelectorAll("[data-voix-actu]"));
    if (candidates.length !== 1) return null;
    const anchor = candidates[0];
    if (anchor.getAttribute("data-voix-actu") !== key) return null;
    const previous = mounted.get(anchor);
    if (previous) return previous.root;
    if (!anchor.parentNode) return null;
    const root = element("section", "data-mur-voix");
    root.setAttribute("data-mur-voix", key);
    root.setAttribute("aria-label", "Mur des Voix de cette publication");
    root.append(element("h4", "", "Mur des Voix"));
    const counter = element("p", "data-mur-voix-count", "Messages publiés");
    const listStatus = element("p", "data-mur-voix-list-status");
    listStatus.setAttribute("role", "status");
    const empty = element("p", "data-mur-voix-empty", "Soyez le premier à laisser un mot de soutien sur cet article.");
    empty.hidden = true;
    const list = element("ol", "data-mur-voix-list");
    const more = element("button", "data-mur-voix-more", "Voir plus de messages");
    more.type = "button";
    more.hidden = true;
    root.append(counter, listStatus, empty, list, more);
    const state = { key, anchor, root, counter, listStatus, empty, list, more, ids: new Set(), cursor: null,
      readStarted: false, reading: false, intersects: false, submitting: false, pending: null };
    mounted.set(anchor, state);
    states.add(state);
    createForm(state);
    more.addEventListener("click", () => { if (state.cursor) void load(state, true); });
    anchor.after(root);
    if (visibilityObserver) visibilityObserver.observe(root);
    else maybeLoad();
    return root;
  }

  function scan(root) {
    const anchors = root.matches?.("[data-voix-actu]") ? [root] : [];
    anchors.push(...Array.from(root.querySelectorAll("[data-voix-actu]")));
    for (const anchor of anchors) {
      const key = anchor.getAttribute("data-voix-actu");
      if (!validKey(key)) continue;
      let container = anchor.closest("[data-article-key]");
      if (!container) {
        // The existing widget already carries this permanent, explicit key.
        anchor.setAttribute("data-article-key", key);
        container = anchor;
      }
      mount(container);
    }
  }

  function init() {
    if (!endpoint()) return;
    if (!initialized) {
      initialized = true;
      if (typeof window.IntersectionObserver === "function") {
        visibilityObserver = new window.IntersectionObserver(entries => {
          for (const entry of entries) {
            const anchor = entry.target.previousElementSibling;
            const state = anchor && mounted.get(anchor);
            if (state?.root !== entry.target) continue;
            state.intersects = entry.isIntersecting;
          }
          maybeLoad();
        });
      }
      if (typeof window.MutationObserver === "function") {
        cardsObserver = new window.MutationObserver(records => {
          for (const record of records) for (const node of record.addedNodes || []) {
            if (node.nodeType === 1 && (node.matches("[data-voix-actu]") || node.querySelector("[data-voix-actu]"))) scan(node);
          }
        });
        cardsObserver.observe(document.querySelector("#news-list") || document.body, { childList: true, subtree: true });
      }
      window.addEventListener("hashchange", maybeLoad);
      document.addEventListener("visibilitychange", maybeLoad);
    }
    scan(document);
    maybeLoad();
  }

  Object.defineProperty(window, "SOS_MUR_VOIX", {
    value: Object.freeze({ version: 1, init, mount }), writable: false, configurable: false
  });
  init();
})();
