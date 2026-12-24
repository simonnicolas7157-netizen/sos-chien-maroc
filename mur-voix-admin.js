export const ADMIN_HTML = `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>Modération du Mur des Voix</title>
  <link rel="stylesheet" href="/mur-voix-admin.css">
  <script src="/mur-voix-admin.js" defer></script>
</head>
<body>
  <main data-mur-admin>
    <header>
      <h1>Modération du Mur des Voix</h1>
      <p>Vérifiez chaque message et son article avant de le publier.</p>
    </header>
    <section id="mur-admin-login-panel" aria-labelledby="mur-admin-login-title">
      <h2 id="mur-admin-login-title">Connexion</h2>
      <form id="mur-admin-login" method="post" action="/admin-mur-voix">
        <label for="mur-admin-token">Jeton d’administration</label>
        <input id="mur-admin-token" name="token" type="password" required maxlength="1024" autocomplete="off" autocapitalize="none" spellcheck="false">
        <button id="mur-admin-connect" type="submit">Ouvrir la modération</button>
      </form>
      <p>Le jeton est conservé dans le stockage de session de ce navigateur.</p>
    </section>
    <section id="mur-admin-dashboard" aria-label="Messages à modérer" hidden>
      <div class="mur-admin-toolbar">
        <div class="mur-admin-views" role="group" aria-label="État des messages">
          <button id="mur-admin-pending" type="button" aria-pressed="true">En attente</button>
          <button id="mur-admin-approved" type="button" aria-pressed="false">Publiés</button>
        </div>
        <button id="mur-admin-refresh" type="button">Actualiser</button>
        <button id="mur-admin-logout" type="button">Se déconnecter</button>
      </div>
      <p id="mur-admin-count" aria-live="polite"></p>
      <div id="mur-admin-messages" aria-busy="false"></div>
      <button id="mur-admin-more" type="button" hidden>Charger les messages suivants</button>
    </section>
    <p id="mur-admin-status" role="status" aria-live="polite"></p>
  </main>
</body>
</html>`;

export const ADMIN_CSS = `
:root { color-scheme: dark; font-family: system-ui, sans-serif; background: #101216; color: #eef0f4; }
* { box-sizing: border-box; }
body { margin: 0; }
[hidden] { display: none !important; }
main { max-width: 860px; padding: 2rem 1rem 4rem; margin: auto; }
h1 { font-size: clamp(1.5rem, 5vw, 2rem); margin: 0 0 .75rem; }
h2 { font-size: 1.15rem; }
p { line-height: 1.6; overflow-wrap: anywhere; }
header > p, #mur-admin-login-panel > p { color: #bbc1cd; }
label { display: block; margin-bottom: .5rem; }
input, button { font: inherit; border: 1px solid #576174; border-radius: .45rem; }
input { display: block; width: 100%; padding: .8rem; color: inherit; background: #181c24; margin-bottom: 1rem; }
button { cursor: pointer; min-height: 44px; padding: .65rem 1rem; color: inherit; background: #252c39; }
button:hover:enabled, button[aria-pressed="true"] { background: #35435b; border-color: #9cadca; }
button:disabled { opacity: .6; cursor: default; }
button:focus-visible, input:focus-visible { outline: 3px solid #93b7f4; outline-offset: 3px; }
.mur-admin-toolbar, .mur-admin-views, .mur-admin-actions { display: flex; flex-wrap: wrap; gap: .6rem; }
.mur-admin-toolbar { align-items: center; padding-bottom: .5rem; }
.mur-admin-toolbar > button:last-child { margin-left: auto; }
.mur-admin-message { border: 1px solid #394150; border-radius: .65rem; padding: 1rem; margin: 1rem 0; background: #171b23; }
.mur-admin-message h2 { margin: 0 0 .25rem; overflow-wrap: anywhere; }
.mur-admin-meta { margin: .25rem 0; color: #bbc1cd; font-size: .9rem; }
.mur-admin-message code { display: block; overflow-wrap: anywhere; color: #c5d8ff; margin: .5rem 0; }
.mur-admin-reason { display: inline-block; font-size: .85rem; border: 1px solid #586276; border-radius: 1rem; padding: .15rem .65rem; }
.mur-admin-delete { border-color: #b5747d; }
#mur-admin-status { min-height: 1.5rem; color: #c5d8ff; }
@media (max-width: 480px) { .mur-admin-toolbar > button:last-child { margin-left: 0; } .mur-admin-actions button { flex: 1; } }
`;

export const ADMIN_JS = String.raw`
(function () {
  "use strict";

  const storageKey = "MUR_VOIX_ADMIN_TOKEN";
  const api = "/api/mur-voix/admin/";
  const loginPanel = document.getElementById("mur-admin-login-panel");
  const login = document.getElementById("mur-admin-login");
  const tokenInput = document.getElementById("mur-admin-token");
  const connect = document.getElementById("mur-admin-connect");
  const dashboard = document.getElementById("mur-admin-dashboard");
  const pending = document.getElementById("mur-admin-pending");
  const approved = document.getElementById("mur-admin-approved");
  const refresh = document.getElementById("mur-admin-refresh");
  const logout = document.getElementById("mur-admin-logout");
  const list = document.getElementById("mur-admin-messages");
  const count = document.getElementById("mur-admin-count");
  const more = document.getElementById("mur-admin-more");
  const status = document.getElementById("mur-admin-status");
  const formatDate = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short" });
  const acting = new Set();
  let token = "";
  let generation = 0;
  let view = "pending";
  let loading = false;
  let messages = [];
  let total = 0;
  let nextCursor = null;

  function remember(value) {
    try {
      if (value) window.sessionStorage.setItem(storageKey, value);
      else window.sessionStorage.removeItem(storageKey);
    } catch { /* The authenticated page can still be used until it is closed. */ }
  }

  function endSession(message) {
    generation += 1;
    token = "";
    remember("");
    tokenInput.value = "";
    messages = [];
    total = 0;
    nextCursor = null;
    list.replaceChildren();
    count.textContent = "";
    loginPanel.hidden = false;
    dashboard.hidden = true;
    loading = false;
    acting.clear();
    updateControls();
    status.textContent = message;
  }

  function updateControls() {
    const busy = loading || acting.size > 0;
    connect.disabled = busy;
    pending.disabled = busy;
    approved.disabled = busy;
    refresh.disabled = busy;
    more.disabled = busy;
    more.hidden = nextCursor === null;
    list.setAttribute("aria-busy", String(busy));
    pending.setAttribute("aria-pressed", String(view === "pending"));
    approved.setAttribute("aria-pressed", String(view === "approved"));
    for (const button of list.querySelectorAll("button")) button.disabled = busy;
  }

  async function request(path, options, credential) {
    const controller = new AbortController();
    let timer;
    try {
      return await Promise.race([
        (async function () {
          const response = await fetch(api + path, {
            method: "GET", cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer",
            ...options,
            headers: { Authorization: "Bearer " + credential, ...(options && options.headers) },
            signal: controller.signal
          });
          if (response.status === 401) throw new Error("unauthorized");
          if (!response.ok) throw new Error("service_unavailable");
          return await response.json();
        })(),
        new Promise(function (_resolve, reject) {
          timer = window.setTimeout(function () {
            controller.abort();
            reject(new Error("request_timeout"));
          }, 8000);
        })
      ]);
    } finally { window.clearTimeout(timer); }
  }

  function checkedPage(page) {
    if (!page || !Array.isArray(page.messages) || page.messages.length > 20 ||
        !Number.isSafeInteger(page.count) || page.count < 0 ||
        (page.nextCursor !== null && page.nextCursor !== undefined &&
          !/^[1-9][0-9]{0,15}$/.test(String(page.nextCursor)))) {
      throw new Error("invalid_response");
    }
    for (const message of page.messages) {
      if (!message || typeof message.id !== "string" || message.id.length > 80 ||
          typeof message.articleKey !== "string" || !/^actu:[a-z0-9]+(?:-[a-z0-9]+)*$/.test(message.articleKey) ||
          typeof message.pseudo !== "string" || typeof message.location !== "string" ||
          typeof message.message !== "string" || typeof message.reason !== "string" ||
          !Number.isFinite(new Date(message.createdAt).getTime())) {
        throw new Error("invalid_response");
      }
    }
    return page;
  }

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function render() {
    list.replaceChildren();
    const plural = total > 1;
    const noun = plural ? " messages" : " message";
    count.textContent = total + noun + (view === "pending" ? " en attente" : plural ? " publiés" : " publié");
    if (!messages.length) list.append(element("p", view === "pending" ? "Aucun message en attente." : "Aucun message publié."));
    for (const message of messages) {
      const card = element("article", undefined, "mur-admin-message");
      card.append(element("h2", message.pseudo));
      card.append(element("p", message.location + " · " + formatDate.format(new Date(message.createdAt)), "mur-admin-meta"));
      card.append(element("code", message.articleKey));
      if (message.reason) card.append(element("span", message.reason, "mur-admin-reason"));
      card.append(element("p", message.message));
      const actions = element("div", undefined, "mur-admin-actions");
      if (view === "pending") {
        const publish = element("button", "Approuver");
        publish.type = "button";
        publish.addEventListener("click", function () { void moderate("approve", message.id); });
        actions.append(publish);
      }
      const remove = element("button", view === "pending" ? "Supprimer" : "Retirer", "mur-admin-delete");
      remove.type = "button";
      remove.addEventListener("click", function () { void moderate("delete", message.id); });
      actions.append(remove);
      card.append(actions);
      list.append(card);
    }
    updateControls();
  }

  function failed(error, expectedGeneration) {
    if (generation !== expectedGeneration) return;
    if (error.message === "unauthorized") endSession("Jeton absent, invalide ou expiré. Reconnectez-vous.");
    else status.textContent = "La modération est momentanément indisponible. Réessayez avec le bouton Actualiser.";
  }

  async function loadPage(append) {
    if (!token || loading || acting.size) return;
    const expectedGeneration = generation;
    const path = view + (append && nextCursor ? "?cursor=" + encodeURIComponent(nextCursor) : "");
    loading = true;
    updateControls();
    status.textContent = "Chargement des messages…";
    try {
      const page = checkedPage(await request(path, undefined, token));
      if (generation !== expectedGeneration) return;
      if (!append) messages = [];
      const existing = new Set(messages.map(function (message) { return message.id; }));
      messages.push(...page.messages.filter(function (message) { return !existing.has(message.id); }));
      total = page.count;
      nextCursor = page.nextCursor == null ? null : String(page.nextCursor);
      render();
      status.textContent = "";
    } catch (error) { failed(error, expectedGeneration); }
    finally {
      if (generation === expectedGeneration) {
        loading = false;
        updateControls();
      }
    }
  }

  async function moderate(action, id) {
    if (!token || loading || acting.size) return;
    if (action === "delete" && !window.confirm("Supprimer définitivement ce message ?")) return;
    const expectedGeneration = generation;
    acting.add(id);
    updateControls();
    status.textContent = "Enregistrement…";
    try {
      await request(action, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: id }) }, token);
      if (generation !== expectedGeneration) return;
      messages = messages.filter(function (message) { return message.id !== id; });
      total = Math.max(0, total - 1);
      acting.delete(id);
      render();
      await loadPage(false);
    } catch (error) { failed(error, expectedGeneration); }
    finally {
      if (generation === expectedGeneration) {
        acting.delete(id);
        updateControls();
      }
    }
  }

  login.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (loading) return;
    const candidate = tokenInput.value.trim();
    if (!candidate) {
      status.textContent = "Saisissez le jeton d’administration.";
      return;
    }
    const expectedGeneration = ++generation;
    loading = true;
    updateControls();
    status.textContent = "Vérification de la session…";
    try {
      const page = checkedPage(await request("pending", undefined, candidate));
      if (generation !== expectedGeneration) return;
      token = candidate;
      remember(token);
      tokenInput.value = "";
      view = "pending";
      messages = page.messages;
      total = page.count;
      nextCursor = page.nextCursor == null ? null : String(page.nextCursor);
      loginPanel.hidden = true;
      dashboard.hidden = false;
      render();
      status.textContent = "";
    } catch (error) { failed(error, expectedGeneration); }
    finally {
      if (generation === expectedGeneration) {
        loading = false;
        updateControls();
      }
    }
  });

  pending.addEventListener("click", function () { view = "pending"; void loadPage(false); });
  approved.addEventListener("click", function () { view = "approved"; void loadPage(false); });
  refresh.addEventListener("click", function () { void loadPage(false); });
  more.addEventListener("click", function () { void loadPage(true); });
  logout.addEventListener("click", function () { endSession("Session fermée."); });

  try { token = window.sessionStorage.getItem(storageKey) || ""; } catch { /* Start with the login form. */ }
  if (token) {
    loginPanel.hidden = true;
    dashboard.hidden = false;
    void loadPage(false);
  }
})();
`;
