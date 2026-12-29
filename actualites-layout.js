/* Presentation only: original editorial, vote and message nodes keep their identity. */
(function () {
  "use strict";
  if (window.SOS_ACTUALITES_LAYOUT) return;
  const list = document.querySelector("#actualites #news-list");
  // Unsupported browsers retain the original, fully readable page.
  if (!list || typeof document.createElement("dialog").showModal !== "function") return;
  const layouts = new WeakMap();
  const guidanceKeys = new Set(["actu:verifier-appel-aide", "actu:verifier-beneficiaire", "actu:adoption-responsable"]);
  let sequence = 0, guidanceLabel, active;
  function block(tag, attribute, text) {
    const node = document.createElement(tag);
    if (attribute) node.setAttribute(attribute, "");
    if (text) node.textContent = text;
    return node;
  }
  function button(attribute, text) {
    const node = block("button", attribute, text);
    node.type = "button";
    return node;
  }
  function select(state, view, focus = false) {
    const participating = view === "participation" && !state.participate.hidden;
    state.copy.hidden = participating;
    state.participation.hidden = !participating;
    state.readTab.setAttribute("aria-selected", String(!participating));
    state.voiceTab.setAttribute("aria-selected", String(participating));
    state.readTab.tabIndex = participating ? -1 : 0;
    state.voiceTab.tabIndex = participating ? 0 : -1;
    state.viewport.scrollTop = 0;
    if (focus) (participating ? state.voiceTab : state.readTab).focus();
  }
  function open(state, view, trigger) {
    if (active && active !== state) active.dialog.close();
    state.trigger = trigger;
    select(state, view);
    if (!state.dialog.open) state.dialog.showModal();
    active = state;
  }
  function arrangeParticipation(body, state) {
    const vote = body.querySelector("[data-voix-actu]");
    const wall = body.querySelector("[data-mur-voix]");
    // The existing wall observer requires the same original vote immediately before it.
    if (vote && vote.parentNode !== state.participation) state.participation.prepend(vote);
    if (wall && (wall.parentNode !== state.participation || state.participation.children[1] !== wall)) state.participation.append(wall);
    const guidance = Boolean(vote && guidanceKeys.has(vote.getAttribute("data-voix-actu")));
    const available = !guidance && Boolean(vote);
    state.participate.hidden = !available;
    state.voiceTab.hidden = !available;
    if (!available && state.copy.hidden) select(state, "article");
    if (guidance) state.card.setAttribute("data-actu-layout-guidance-card", "");
    else state.card.removeAttribute("data-actu-layout-guidance-card");
    const label = guidance ? "Lire le conseil" : "Lire l’article";
    if (state.read.textContent !== label) state.read.textContent = label;
    const kind = guidance ? "Conseil pratique" : "Actualité";
    if (state.kind.textContent !== kind) state.kind.textContent = kind;
  }
  function arrange(card) {
    const body = card.querySelector(".news-card__body");
    if (!body) return;
    const previous = layouts.get(card);
    if (previous?.body === body) { arrangeParticipation(body, previous); return; }
    const children = Array.from(body.children);
    const heading = children.find(node => node.tagName === "H3");
    if (!heading) return;
    const meta = children.find(node => node.classList.contains("news-card__meta"));
    const photo = children.find(node => node.classList.contains("news-card__photo")) || Array.from(card.children).find(node => node.classList.contains("news-card__photo"));
    const paragraphs = children.filter(node => node.classList.contains("news-card__text"));
    const links = children.filter(node => node.classList.contains("news-card__link"));
    const hero = block("div", "data-actu-layout-hero");
    const story = block("header", "data-actu-layout-story");
    if (meta) story.append(meta);
    story.append(heading, block("p", "data-actu-layout-preview", paragraphs[0]?.textContent));
    if (photo) hero.append(photo);
    hero.append(story);
    const actions = block("div", "data-actu-layout-actions");
    const read = button("data-actu-layout-read", "Lire l’article");
    const participate = button("data-actu-layout-participate", "Voix et messages");
    participate.hidden = true;
    actions.append(read, participate);
    const id = "actu-layout-" + (++sequence);
    const dialog = block("dialog", "data-actu-layout-dialog");
    dialog.id = id;
    dialog.setAttribute("aria-labelledby", id + "-title");
    const top = block("div", "data-actu-layout-top");
    const kind = block("span", "data-actu-layout-kind", "Actualité");
    const close = button("data-actu-layout-close", "Fermer ×");
    top.append(kind, close);
    const title = block("h2", "data-actu-layout-title", heading.textContent);
    title.id = id + "-title";
    const tabs = block("div", "data-actu-layout-tabs");
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", "Contenu de la publication");
    const readTab = button("data-actu-layout-tab", "Lecture");
    const voiceTab = button("data-actu-layout-tab", "Voix et messages");
    const viewport = block("div", "data-actu-layout-viewport");
    const copy = block("div", "data-actu-layout-copy");
    const participation = block("div", "data-actu-layout-participation");
    participation.hidden = true;
    for (const [tab, panel, suffix] of [[readTab, copy, "article"], [voiceTab, participation, "participation"]]) {
      tab.id = id + "-tab-" + suffix;
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-controls", id + "-" + suffix);
      panel.id = id + "-" + suffix;
      panel.setAttribute("role", "tabpanel");
      panel.setAttribute("aria-labelledby", tab.id);
      panel.tabIndex = 0;
      tabs.append(tab);
    }
    for (const paragraph of paragraphs) copy.append(paragraph);
    for (const link of links) copy.append(link);
    viewport.append(copy, participation);
    dialog.append(top, title, tabs, viewport);
    for (const trigger of [read, participate]) {
      trigger.setAttribute("aria-haspopup", "dialog");
      trigger.setAttribute("aria-controls", id);
    }
    body.prepend(hero);
    body.append(actions, dialog);
    const state = { card, body, participation, dialog, viewport, copy, read, participate, readTab, voiceTab, kind };
    layouts.set(card, state);
    body.setAttribute("data-actu-layout-body", "");
    read.addEventListener("click", () => open(state, "article", read));
    participate.addEventListener("click", () => open(state, "participation", participate));
    close.addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => {
      if (active === state) active = null;
      if (state.trigger?.isConnected) state.trigger.focus({ preventScroll: true });
    });
    for (const [tab, view] of [[readTab, "article"], [voiceTab, "participation"]]) {
      tab.addEventListener("click", () => select(state, view));
      tab.addEventListener("keydown", event => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const voice = event.key === "End" || ((event.key === "ArrowLeft" || event.key === "ArrowRight") && tab === readTab);
        select(state, voice ? "participation" : "article", true);
      });
    }
    arrangeParticipation(body, state);
    select(state, "article");
  }
  function refresh() {
    const cards = Array.from(list.children).filter(card => card.tagName === "ARTICLE" && card.classList.contains("news-card"));
    if (active && !list.contains(active.card)) active.dialog.close();
    for (const card of cards) arrange(card);
    const guidance = cards.filter(card => card.hasAttribute("data-actu-layout-guidance-card"));
    const ordered = cards.filter(card => !card.hasAttribute("data-actu-layout-guidance-card"));
    // Direct article children are required by the existing publication/catalogue modules.
    if (guidance.length) {
      if (!guidanceLabel) guidanceLabel = block("h3", "data-actu-layout-guidance", "Conseils et vigilance");
      ordered.push(guidanceLabel, ...guidance);
    } else guidanceLabel?.remove();
    ordered.forEach((node, index) => {
      if (list.children[index] !== node) list.insertBefore(node, list.children[index] || null);
    });
  }
  if (typeof window.MutationObserver === "function") {
    const observer = new window.MutationObserver(refresh);
    observer.observe(list, { childList: true, subtree: true });
  }
  window.addEventListener("hashchange", () => { if (active) active.dialog.close(); });
  Object.defineProperty(window, "SOS_ACTUALITES_LAYOUT", { value: Object.freeze({ refresh }), configurable: false, writable: false });
  refresh();
})();
