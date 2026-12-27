/* Presentation only. Editorial nodes and participation controls retain their identity. */
(function () {
  "use strict";
  if (window.SOS_ACTUALITES_LAYOUT) return;
  const list = document.querySelector("#actualites #news-list");
  if (!list) return;
  const layouts = new WeakMap();
  // These permanent keys identify advice cards, independently of their wording or position.
  const guidanceKeys = new Set([
    "actu:verifier-appel-aide",
    "actu:verifier-beneficiaire",
    "actu:adoption-responsable"
  ]);
  let guidanceLabel;

  function block(tag, attribute) {
    const node = document.createElement(tag);
    node.setAttribute(attribute, "");
    return node;
  }

  function arrangeParticipation(body, state) {
    const vote = body.querySelector("[data-voix-actu]");
    const wall = body.querySelector("[data-mur-voix]");
    // Both modules use these original nodes and their relative order.
    if (vote && vote.parentNode !== state.participation) state.participation.append(vote);
    if (wall && wall.parentNode !== state.participation) state.participation.append(wall);
    const guidance = vote && guidanceKeys.has(vote.getAttribute("data-voix-actu"));
    state.participation.hidden = Boolean(guidance) || (!vote && !wall);
    if (guidance) state.card.setAttribute("data-actu-layout-guidance-card", "");
    else state.card.removeAttribute("data-actu-layout-guidance-card");
  }

  function arrange(card) {
    const body = card.querySelector(".news-card__body");
    if (!body) return;
    const existing = layouts.get(card);
    if (existing?.body === body) {
      arrangeParticipation(body, existing);
      return;
    }
    const children = Array.from(body.children);
    const heading = children.find(node => node.tagName === "H3");
    if (!heading) return;
    const meta = children.find(node => node.classList.contains("news-card__meta"));
    const photo = children.find(node => node.classList.contains("news-card__photo")) ||
      Array.from(card.children).find(node => node.classList.contains("news-card__photo"));
    const paragraphs = children.filter(node => node.classList.contains("news-card__text"));
    const hero = block("div", "data-actu-layout-hero");
    const story = block("header", "data-actu-layout-story");
    if (meta) story.append(meta);
    story.append(heading);
    const longArticle = paragraphs.length > 2;
    const lead = longArticle ? paragraphs.slice(0, 1) : paragraphs;
    for (const paragraph of lead) story.append(paragraph);
    hero.append(story);
    if (photo) {
      hero.append(photo);
      card.setAttribute("data-actu-layout-illustrated", "");
    }
    body.prepend(hero);
    if (longArticle) {
      const reading = block("details", "data-actu-layout-reading");
      const summary = document.createElement("summary");
      summary.textContent = "Lire l’article complet";
      const copy = block("div", "data-actu-layout-copy");
      for (const paragraph of paragraphs.slice(1)) copy.append(paragraph);
      reading.append(summary, copy);
      hero.after(reading);
    }
    const participation = block("div", "data-actu-layout-participation");
    body.append(participation);
    const state = { card, body, participation };
    layouts.set(card, state);
    body.setAttribute("data-actu-layout-body", "");
    arrangeParticipation(body, state);
  }

  function refresh() {
    let firstGuidance;
    for (const card of Array.from(list.children)) {
      if (card.tagName !== "ARTICLE" || !card.classList.contains("news-card")) continue;
      arrange(card);
      if (!firstGuidance && card.hasAttribute("data-actu-layout-guidance-card")) firstGuidance = card;
    }
    if (firstGuidance) {
      if (!guidanceLabel) {
        guidanceLabel = block("div", "data-actu-layout-guidance");
        guidanceLabel.textContent = "Conseils et vigilance";
      }
      const children = Array.from(list.children);
      if (children.indexOf(guidanceLabel) !== children.indexOf(firstGuidance) - 1) firstGuidance.before(guidanceLabel);
    } else if (guidanceLabel?.parentNode === list) {
      guidanceLabel.remove();
    }
  }
  // Observing changes handles future articles and modules mounted after this script.
  if (typeof window.MutationObserver === "function") {
    const observer = new window.MutationObserver(refresh);
    observer.observe(list, { childList: true, subtree: true });
  }
  Object.defineProperty(window, "SOS_ACTUALITES_LAYOUT", {
    value: Object.freeze({ refresh }), configurable: false, writable: false
  });
  refresh();
})();
