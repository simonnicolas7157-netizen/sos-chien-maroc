"use strict";

const NAVIGATION_ROUTES = new Set(["accueil", "associations", "adoption", "actualites", "petition", "transparence"]);
const NAVIGATION_ALIASES = new Map([["association", "associations"], ["petition-form", "petition"]]);

function currentNavigationView() {
  const fragment = window.location.hash.slice(1);
  const route = NAVIGATION_ALIASES.get(fragment) || fragment;
  if (NAVIGATION_ROUTES.has(route)) return route;
  const url = new URL(window.location.href);
  url.hash = "accueil";
  window.history.replaceState(window.history.state, "", url.href);
  return "accueil";
}

if ("scrollRestoration" in window.history) window.history.scrollRestoration = "manual";
document.documentElement.dataset.pendingView = currentNavigationView();
window.scrollTo(0, 0);
window.addEventListener("hashchange", () => {
  if (!("pendingView" in document.documentElement.dataset)) return;
  document.documentElement.dataset.pendingView = currentNavigationView();
  window.scrollTo(0, 0);
});
