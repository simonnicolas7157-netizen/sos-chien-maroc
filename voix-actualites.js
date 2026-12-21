/* Isolated article support. No polling, automatic retry, or legacy counter access. */
(function () {
  "use strict";
  if (window.SOS_VOIX_ACTU) return;

  // These editorial IDs are permanent. A changed title needs an explicit match update,
  // never a new ID derived from text, a date, or the position of a card.
  const registry = Object.freeze([
    Object.freeze({ id: "appel-spa-maroc-17-dec-2026", key: "actu:appel-spa-maroc-17-dec-2026", title: "17 décembre 2026 : la SPA du Maroc en appelle au Roi Mohammed VI et demande la révision de la loi n° 19.25" }),
    Object.freeze({ id: "mobilisation-trocadero", key: "actu:mobilisation-trocadero", title: "Appel à mobilisation du 20 décembre 2026 : unissons nos voix pour les chiens errants au Maroc" }),
    Object.freeze({ id: "verifier-appel-aide", key: "actu:verifier-appel-aide", title: "Une vidéo virale ne suffit pas à vérifier un appel à l'aide" }),
    Object.freeze({ id: "verifier-beneficiaire", key: "actu:verifier-beneficiaire", title: "Avant tout don, vérifiez le bénéficiaire" }),
    Object.freeze({ id: "adoption-responsable", key: "actu:adoption-responsable", title: "Une adoption responsable commence par un échange" })
  ]);
  const storagePrefix = "SOS_VOIX_ACTU:v1:";
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const articleIdPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
  const catalogPath = "/actualites-voix.json";
  const catalogMaxBytes = 256 * 1024;
  const catalogMaxArticles = 250;
  const catalogFields = new Set(["id", "title", "paragraphs", "category", "date"]);
  const readBatchSize = 8;
  const widgets = new Map();
  const records = new Map();
  const counts = new Map();
  const busy = new Set();
  const catalogCards = [];
  const catalogReady = new Set();
  const catalogReads = new Set();
  const visibleCatalogWidgets = new Set();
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
  let catalogObserver;
  let catalogStarted = false;
  let catalogReading = false;

  function endpoint() {
    const origin = window.location.origin;
    if (origin === "https://sos-chien-maroc.fr" || origin === "https://www.sos-chien-maroc.fr") {
      return "https://sos-voix-actualites.balistoss57.workers.dev";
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

  function canVote(entry) {
    return entry.fromCatalog ? !catalogObserver || catalogReady.has(entry.key) : available;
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
      : circuitOpen ? "Indisponible" : widget.entry.fromCatalog && !catalogObserver ? "" : "Chargement…";
    const confirmed = record?.status === "confirmed";
    widget.button.disabled = circuitOpen || !canVote(widget.entry) || confirmed || busy.has(key);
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
    catalogObserver?.disconnect();
    visibleCatalogWidgets.clear();
    widgets.forEach((_widget, key) => render(key));
  }

  async function requestJSON(url, options, decode = response => response.json()) {
    const controller = new AbortController();
    let timer;
    try {
      // The timeout is one-shot. It also bounds a non-cooperative response body.
      return await Promise.race([
        (async () => {
          const response = await fetch(url, {
            credentials: "omit", referrerPolicy: "no-referrer", ...options, signal: controller.signal
          });
          if (!response.ok) throw new Error("Article service unavailable");
          return decode(response);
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

  async function request(path, method = "GET", body) {
    const base = endpoint();
    if (!base) throw new Error("Article counter unavailable");
    return requestJSON(base + "/v1/voix-actualites" + path, {
      method,
      cache: method === "GET" ? "default" : "no-store",
      ...(body === undefined ? {} : {
        headers: { "Content-Type": "text/plain;charset=UTF-8" },
        body: JSON.stringify(body)
      })
    });
  }

  function acceptsText(value, maxLength) {
    return typeof value === "string" && value.trim().length > 0 && value.length <= maxLength;
  }

  function acceptsDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + "T00:00:00Z");
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  function validateCatalog(payload) {
    if (!Array.isArray(payload?.articles) || Object.keys(payload).length !== 1 ||
        payload.articles.length > catalogMaxArticles) {
      throw new Error("Invalid article catalog");
    }
    const ids = new Set(registry.map(entry => entry.id));
    return payload.articles.map(article => {
      if (!article || typeof article !== "object" || Object.keys(article).some(field => !catalogFields.has(field)) ||
          typeof article.id !== "string" || article.id.length > 64 || !articleIdPattern.test(article.id) ||
          ids.has(article.id) || !acceptsText(article.title, 250) ||
          !Array.isArray(article.paragraphs) || article.paragraphs.length < 1 || article.paragraphs.length > 30 ||
          !article.paragraphs.every(paragraph => acceptsText(paragraph, catalogMaxBytes)) ||
          (article.category !== undefined && !acceptsText(article.category, 80)) ||
          (article.date !== undefined && !acceptsDate(article.date))) {
        throw new Error("Invalid catalog entry");
      }
      ids.add(article.id);
      return { id: article.id, key: "actu:" + article.id, fromCatalog: true,
        title: article.title, paragraphs: article.paragraphs, category: article.category, date: article.date };
    });
  }

  async function decodeCatalog(response) {
    const type = (response.headers.get("Content-Type") || "").split(";", 1)[0].trim().toLowerCase();
    const length = response.headers.get("Content-Length");
    if (response.redirected || !response.body || type !== "application/json" ||
        (length !== null && (!/^\d+$/.test(length) || Number(length) > catalogMaxBytes))) {
      void response.body?.cancel().catch(() => {});
      throw new Error("Article catalog unavailable");
    }
    const bytes = new Uint8Array(catalogMaxBytes);
    const reader = response.body.getReader();
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value.byteLength > catalogMaxBytes - size) {
          void reader.cancel().catch(() => {});
          throw new Error("Article catalog too large");
        }
        bytes.set(value, size);
        size += value.byteLength;
      }
    } finally { reader.releaseLock(); }
    return validateCatalog(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, size))));
  }

  async function loadCatalog() {
    if (catalogStarted) return;
    catalogStarted = true;
    try {
      const entries = await requestJSON(window.location.origin + catalogPath,
        { method: "GET", mode: "same-origin", redirect: "error" }, decodeCatalog);
      catalogCards.push(...entries.map(createCatalogCard));
      mountCatalogCards();
    } catch { /* The historical Actualités can still be read when the optional catalog is unavailable. */ }
  }

  async function readVisibleCatalog() {
    if (catalogReading || circuitOpen || document.visibilityState === "hidden" || section.hidden) return;
    catalogReading = true;
    try {
      while (!circuitOpen && document.visibilityState !== "hidden" && !section.hidden) {
        const entries = Array.from(visibleCatalogWidgets).filter(key => !catalogReads.has(key))
          .slice(0, readBatchSize).map(key => widgets.get(key)?.entry).filter(Boolean);
        if (!entries.length) return;
        for (const entry of entries) {
          catalogReads.add(entry.key);
          visibleCatalogWidgets.delete(entry.key);
          catalogObserver.unobserve(widgets.get(entry.key).root);
        }
        const snapshot = await request("?articles=" + entries.map(entry => entry.id).join(","));
        if (circuitOpen) return;
        if (!snapshot?.counts || entries.some(entry => !validCount(snapshot.counts[entry.key]))) {
          throw new Error("Invalid article counters");
        }
        for (const entry of entries) {
          counts.set(entry.key, Math.max(counts.get(entry.key) || 0, snapshot.counts[entry.key]));
          catalogReady.add(entry.key);
          render(entry.key);
        }
      }
    } catch { stopRequests(); }
    finally { catalogReading = false; }
  }

  async function readOnce() {
    if (readStarted || circuitOpen || !registry.some(entry => widgets.has(entry.key)) || section.hidden) return;
    readStarted = true;
    try {
      const snapshot = await request("");
      if (circuitOpen) return;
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
    if (visibilityObserver ? intersects : window.location.hash === "#actualites") {
      void loadCatalog();
      void readOnce();
      void readVisibleCatalog();
    }
  }

  async function submit(entry) {
    if (!canVote(entry) || circuitOpen || busy.has(entry.key)) return;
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
    widgets.set(entry.key, { root, count, button, status, body, entry });
    render(entry.key);
    if (entry.fromCatalog && !circuitOpen) catalogObserver?.observe(root);
  }

  function createCatalogCard(entry) {
    const card = element("article", "data-voix-actu-article");
    card.setAttribute("data-voix-actu-article", entry.id);
    card.className = "news-card";
    const body = document.createElement("div");
    body.className = "news-card__body";
    if (entry.category || entry.date) {
      const meta = document.createElement("div");
      meta.className = "news-card__meta";
      if (entry.date) {
        const time = document.createElement("time");
        time.setAttribute("datetime", entry.date);
        time.textContent = entry.date;
        meta.append(time);
      }
      if (entry.category) {
        const category = document.createElement("span");
        category.className = "news-category";
        category.textContent = entry.category;
        meta.append(category);
      }
      body.append(meta);
    }
    const title = document.createElement("h3");
    title.textContent = entry.title;
    body.append(title);
    for (const text of entry.paragraphs) {
      const paragraph = document.createElement("p");
      paragraph.className = "news-card__text";
      paragraph.textContent = text;
      body.append(paragraph);
    }
    mount(entry, body);
    card.append(body);
    return card;
  }

  function mountCatalogCards() {
    if (catalogCards.some(card => card.parentElement !== list)) list.prepend(...catalogCards);
  }

  function mountCards() {
    const matches = new Map(registry.map(entry => [entry.key, []]));
    for (const card of Array.from(list.children)) {
      if (card.tagName !== "ARTICLE" || !card.classList.contains("news-card") ||
          card.getAttribute("data-voix-actu-article") !== null) continue;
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
    mountCatalogCards();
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
        catalogObserver = new window.IntersectionObserver(entries => {
          for (const entry of entries) {
            const key = entry.target.getAttribute("data-voix-actu");
            if (widgets.get(key)?.root !== entry.target || catalogReads.has(key)) continue;
            if (entry.isIntersecting) visibleCatalogWidgets.add(key);
            else visibleCatalogWidgets.delete(key);
          }
          maybeRead();
        });
      }
      if (typeof window.MutationObserver === "function") {
        cardsObserver = new window.MutationObserver(mountCards);
        // Only replacement of top-level cards is observed, never our own subtrees.
        cardsObserver.observe(list, { childList: true });
      }
      window.addEventListener("hashchange", maybeRead);
      document.addEventListener("visibilitychange", maybeRead);
      window.addEventListener("storage", event => {
        if (typeof event.key !== "string" || !event.key.startsWith(storagePrefix) || !event.newValue) return;
        const key = event.key.slice(storagePrefix.length);
        if (!widgets.has(key)) return;
        try {
          const record = JSON.parse(event.newValue);
          if (validRecord(record)) {
            if (records.get(key)?.status !== "confirmed") records.set(key, record);
            render(key);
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
