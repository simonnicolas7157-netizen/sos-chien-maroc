/* Isolated article support. No polling, automatic retry, or legacy counter access. */
(function () {
  "use strict";
  if (window.SOS_VOIX_ACTU) return;

  // These editorial IDs are permanent. A changed title needs an explicit match update,
  // never a new ID derived from text, a date, or the position of a card.
  const registry = Object.freeze([
    Object.freeze({ id: "mobilisation-trocadero", key: "actu:mobilisation-trocadero", title: "Appel à mobilisation du 20 décembre 2026 : unissons nos voix pour les chiens errants au Maroc" }),
    Object.freeze({ id: "verifier-appel-aide", key: "actu:verifier-appel-aide", title: "Une vidéo virale ne suffit pas à vérifier un appel à l'aide" }),
    Object.freeze({ id: "verifier-beneficiaire", key: "actu:verifier-beneficiaire", title: "Avant tout don, vérifiez le bénéficiaire" }),
    Object.freeze({ id: "adoption-responsable", key: "actu:adoption-responsable", title: "Une adoption responsable commence par un échange" })
  ]);
  const storagePrefix = "SOS_VOIX_ACTU:v1:";
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const widgets = new Map();
  const records = new Map();
  const counts = new Map();
  const busy = new Set();
  const format = new Intl.NumberFormat("fr-FR");
  let list;
  let section;
  let initialized = false;
  let readStarted = false;
  let available = false;
  let circuitOpen = false;
  let intersects = false;
  let visibilityObserver;
  let cardsObserver;

  function endpoint() {
    const origin = window.location.origin;
    if (origin === "https://sos-chien-maroc.fr" || origin === "https://www.sos-chien-maroc.fr") {
      return "https://sos-voix-actualites.soschienmaroc.workers.dev";
    }
    if (origin === "http://127.0.0.1:8080") {
      return "http://127.0.0.1:8787";
    }
    return "";
  }

  function validCount(value) {
    return Number.isSafeInteger(value) && value >= 0;
  }

  function validRecord(record) {
    return record && typeof record.operationId === "string" && uuidPattern.test(record.operationId) &&
      (record.status === "pending" || (record.status === "confirmed" && validCount(record.total) && record.total > 0));
  }

  function readRecord(key) {
    const remembered = records.get(key);
    if (remembered?.status === "confirmed") return remembered;
    try {
      const value = window.localStorage.getItem(storagePrefix + key);
      const stored = value ? JSON.parse(value) : null;
      if (validRecord(stored)) {
        records.set(key, stored);
        return stored;
      }
    } catch { /* Storage is optional; the current page still retains its own lock. */ }
    return remembered || null;
  }

  function saveRecord(key, record) {
    records.set(key, record);
    try { window.localStorage.setItem(storagePrefix + key, JSON.stringify(record)); }
    catch { /* Never retry the POST just because persistence in the browser failed. */ }
  }

  function render(key) {
    const widget = widgets.get(key);
    if (!widget) return;
    const record = readRecord(key);
    if (record?.status === "confirmed") {
      counts.set(key, Math.max(counts.get(key) || 0, record.total));
    }
    widget.count.textContent = counts.has(key)
      ? `${format.format(counts.get(key))} voix`
      : circuitOpen ? "Indisponible" : "Chargement…";
    const confirmed = record?.status === "confirmed";
    widget.button.disabled = circuitOpen || !available || confirmed || busy.has(key);
    widget.button.setAttribute("aria-pressed", String(confirmed));
    if (busy.has(key)) {
      widget.button.setAttribute("aria-busy", "true");
      widget.button.textContent = "Enregistrement…";
      widget.status.textContent = "Enregistrement de votre voix…";
    } else {
      widget.button.removeAttribute("aria-busy");
      widget.button.textContent = confirmed ? "Votre voix est enregistrée"
        : record?.status === "pending" ? "Réessayer ma voix" : "Je porte ma voix";
      widget.status.textContent = confirmed ? "Merci pour votre soutien à cette publication."
        : record?.status === "pending" ? "Votre voix ne peut pas être confirmée pour le moment."
          : circuitOpen ? "Participation momentanément indisponible." : "";
    }
  }

  function stopRequests() {
    circuitOpen = true;
    available = false;
    visibilityObserver?.disconnect();
    widgets.forEach((_widget, key) => render(key));
  }

  async function request(path, method = "GET", body) {
    const base = endpoint();
    if (!base) throw new Error("Unavailable article endpoint");
    const controller = new AbortController();
    let timer;
    try {
      // The timeout is one-shot. It also bounds a non-cooperative response body.
      return await Promise.race([
        (async () => {
          const response = await fetch(base + "/v1/voix-actualites" + path, {
            method, credentials: "omit", referrerPolicy: "no-referrer",
            cache: method === "GET" ? "default" : "no-store", signal: controller.signal,
            ...(body === undefined ? {} : {
              headers: { "Content-Type": "text/plain;charset=UTF-8" },
              body: JSON.stringify(body)
            })
          });
          if (!response.ok) throw new Error("Article service unavailable");
          return response.json();
        })(),
        new Promise((_resolve, reject) => {
          timer = window.setTimeout(() => {
            controller.abort();
            reject(new Error("Article service timed out"));
          }, 8000);
        })
      ]);
    } finally { window.clearTimeout(timer); }
  }

  async function readOnce() {
    if (readStarted || circuitOpen || !widgets.size || section.hidden) return;
    readStarted = true;
    visibilityObserver?.disconnect();
    try {
      const snapshot = await request("");
      if (!snapshot?.counts || registry.some(entry => !validCount(snapshot.counts[entry.key]))) {
        throw new Error("Invalid article counters");
      }
      registry.forEach(entry => counts.set(entry.key, Math.max(counts.get(entry.key) || 0, snapshot.counts[entry.key])));
      available = true;
      widgets.forEach((_widget, key) => render(key));
    } catch { stopRequests(); }
  }

  function maybeRead() {
    if (document.visibilityState === "hidden" || !section || section.hidden) return;
    if (visibilityObserver ? intersects : window.location.hash === "#actualites") void readOnce();
  }

  async function submit(entry) {
    if (!available || circuitOpen || busy.has(entry.key)) return;
    busy.add(entry.key);
    render(entry.key);
    async function register() {
      if (circuitOpen) return;
      let record = readRecord(entry.key);
      if (record?.status === "confirmed") return;
      if (!record) {
        const operationId = window.crypto.randomUUID();
        if (!uuidPattern.test(operationId)) throw new Error("Secure operation ID unavailable");
        record = { operationId, status: "pending" };
        saveRecord(entry.key, record);
      }
      const result = await request("/" + entry.id, "POST", { operationId: record.operationId });
      if (result?.key !== entry.key || !validCount(result.total) || result.total < 1) throw new Error("Invalid article receipt");
      counts.set(entry.key, Math.max(counts.get(entry.key) || 0, result.total));
      saveRecord(entry.key, { operationId: record.operationId, status: "confirmed", total: result.total });
    }
    try {
      // This lock has only the new module's key; the existing support lock is never used.
      if (typeof navigator !== "undefined" && navigator.locks?.request) {
        await navigator.locks.request(storagePrefix + entry.key, { mode: "exclusive" }, register);
      } else {
        await register();
      }
    } catch { stopRequests(); }
    finally {
      busy.delete(entry.key);
      render(entry.key);
    }
  }

  function element(tag, attribute, text) {
    const node = document.createElement(tag);
    node.setAttribute(attribute, "");
    if (text) node.textContent = text;
    return node;
  }

  function mount(entry, body) {
    const root = element("section", "data-voix-actu");
    root.setAttribute("data-voix-actu", entry.key);
    root.setAttribute("aria-label", "Soutenir cette publication");
    const count = element("p", "data-voix-actu-count", "Chargement…");
    count.setAttribute("aria-live", "polite");
    count.setAttribute("aria-atomic", "true");
    const button = element("button", "data-voix-actu-button", "Je porte ma voix");
    button.type = "button";
    button.disabled = true;
    button.addEventListener("click", () => { void submit(entry); });
    const status = element("p", "data-voix-actu-status");
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    const notice = element("p", "data-voix-actu-notice", "Compteur indicatif propre à cette publication.");
    root.append(count, button, status, notice);
    body.append(root);
    widgets.set(entry.key, { root, count, button, status, body });
    render(entry.key);
  }

  function mountCards() {
    const matches = new Map(registry.map(entry => [entry.key, []]));
    for (const card of Array.from(list.children)) {
      if (card.tagName !== "ARTICLE" || !card.classList.contains("news-card")) continue;
      const body = card.querySelector(".news-card__body");
      const title = body?.querySelector("h3");
      const entry = registry.find(item => item.title === title?.textContent?.trim());
      if (entry) matches.get(entry.key).push(body);
    }
    registry.forEach(entry => {
      const bodies = matches.get(entry.key);
      const previous = widgets.get(entry.key);
      if (previous && (bodies.length !== 1 || previous.body !== bodies[0])) {
        previous.root.remove();
        widgets.delete(entry.key);
      }
      if (bodies.length === 1 && !widgets.has(entry.key)) mount(entry, bodies[0]);
    });
    maybeRead();
  }

  function init() {
    if (!endpoint()) return;
    list = document.querySelector("#news-list");
    section = document.querySelector("#actualites");
    if (!list || !section) return;
    if (!initialized) {
      initialized = true;
      if (typeof window.IntersectionObserver === "function") {
        visibilityObserver = new window.IntersectionObserver(entries => {
          intersects = entries.some(entry => entry.isIntersecting);
          maybeRead();
        });
        visibilityObserver.observe(section);
      }
      if (typeof window.MutationObserver === "function") {
        cardsObserver = new window.MutationObserver(mountCards);
        // Only replacement of top-level cards is observed, never our own subtrees.
        cardsObserver.observe(list, { childList: true });
      }
      window.addEventListener("hashchange", maybeRead);
      document.addEventListener("visibilitychange", maybeRead);
      window.addEventListener("storage", event => {
        const entry = registry.find(item => storagePrefix + item.key === event.key);
        if (!entry || !event.newValue) return;
        try {
          const record = JSON.parse(event.newValue);
          if (validRecord(record)) {
            if (records.get(entry.key)?.status !== "confirmed") records.set(entry.key, record);
            render(entry.key);
          }
        } catch { /* Ignore malformed events; they never cause a request. */ }
      });
    }
    mountCards();
  }

  Object.defineProperty(window, "SOS_VOIX_ACTU", {
    value: Object.freeze({ version: 1, registry, init }), writable: false, configurable: false
  });
  init();
})();
