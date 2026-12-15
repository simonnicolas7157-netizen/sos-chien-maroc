"use strict";

// Données éditoriales modifiables. Publier une association ou une adoption seulement après vérification indépendante.
const PETITION_ENDPOINT = "https://formspree.io/f/xzeggvrr";
const PETITION_TIMEOUT_MS = 25000;
const PETITION_SUCCESS_DISPLAY_MS = 3000;

// Exemples pédagogiques, à remplacer par des nouvelles datées, sourcées et autorisées.
// Les photos doivent être ajoutées dans ./images/ et les liens TikTok pointer vers @alerte.chien.ma.
const ACTUALITES = [
  {
    date: "2026-12-14",
    categorie: "Sensibilisation",
    titre: "Une vidéo virale ne suffit pas à vérifier un appel à l'aide",
    texte: "Avant de partager une image de détresse, vérifiez qui l'a publiée, quand et où elle a été prise, puis cherchez une source indépendante. Si l'origine n'est pas claire, ne relayez pas de demande d'argent.",
    image: "",
    tiktok: ""
  },
  {
    date: "2026-12-14",
    categorie: "Alerte Arnaque",
    titre: "Avant tout don, vérifiez le bénéficiaire",
    texte: "Une collecte sérieuse doit expliquer qui la porte, à quoi les fonds serviront et comment les dépenses seront justifiées. Évitez les virements vers des comptes privés anonymes et prenez le temps de contacter la structure par son canal officiel.",
    image: "",
    tiktok: ""
  },
  {
    date: "2026-12-14",
    categorie: "Nouvelles des refuges",
    titre: "Une adoption responsable commence par un échange",
    texte: "Demandez à la structure quelles sont les habitudes et les besoins du chien, son suivi vétérinaire et les conditions d'accueil. Une décision réfléchie protège autant l'animal que sa future famille.",
    image: "",
    tiktok: ""
  }
];

// Hôtes approuvés pour les fiches fournies. Ajouter un hôte uniquement après vérification de sa page officielle.
const ASSOCIATION_DOMAIN_ALLOWLIST = new Set([
  "nosamispourlavie.org",
  "www.sftmorocco.org",
  "www.saramorocco.com",
  "www.adanmaroc.org",
  "adantetouanweb.wordpress.com",
  "livannah.ma"
]);

// Actions sert aux filtres; specialties contient les libellés complets affichés et recherchés.
const ASSOCIATIONS = [
  {
    name: "Nos Amis Pour La Vie (NAPLV)",
    city: "Marrakech Menara",
    actions: ["sauvetage", "soins", "sterilisation", "adoption"],
    specialties: ["Sauvetage d'urgence", "Soins vétérinaires", "Programme TNVR (stérilisation/vaccination)", "Adoption"],
    description: "Sanctuaire privé de 7 hectares créé en 2020, recueillant plus de 110 chiens sauvés de la rue et de la maltraitance. Fonctionne exclusivement grâce aux dons privés et au bénévolat, sans subvention publique.",
    website: "https://nosamispourlavie.org/",
    adoptionUrl: "https://nosamispourlavie.org/all-chiens/",
    domain: "nosamispourlavie.org"
  },
  {
    name: "SFT Animal Sanctuary (Le Sanctuaire de la Faune de Tanger)",
    city: "Tanger",
    region: "Tanger-Tétouan-Al Hoceïma",
    actions: ["sauvetage", "soins", "sterilisation", "adoption"],
    specialties: ["Refuge permanent", "Soins lourds", "Campagne TNVR", "Lutte contre la rage", "Adoption"],
    description: "Sanctuaire citoyen abritant plus de 1 000 animaux à Tanger, financé uniquement par les dons privés et fonctionnant sans aide gouvernementale.",
    website: "https://www.sftmorocco.org/",
    adoptionUrl: "https://www.sftmorocco.org/adopt/",
    domain: "www.sftmorocco.org"
  },
  {
    name: "SARA Morocco (Sunshine Animal Refuge Agadir)",
    city: "Agadir",
    region: "Souss-Massa",
    actions: ["sauvetage", "sterilisation", "adoption"],
    specialties: ["Refuge", "Programme TNVR", "Parrainage", "Adoption internationale"],
    description: "Refuge associatif indépendant fondé en 2018 pour sauver des centaines de chiens errants d'Agadir, géré par une équipe dédiée et soutenu par des dons internationaux.",
    website: "https://www.saramorocco.com/",
    adoptionUrl: "https://www.saramorocco.com/adopt",
    domain: "www.saramorocco.com"
  },
  {
    name: "ADAN (Association de Défense des Animaux et de la Nature)",
    city: "Rabat",
    region: "Rabat-Salé-Kénitra",
    actions: ["soins", "sterilisation"],
    specialties: ["Dispensaire pour chiens", "Soins", "Stérilisation", "Sensibilisation"],
    description: "Association citoyenne active depuis plus de 15 ans à Rabat, gérant un refuge dédié aux chiens (« Le Dispensaire des Chiens ») et des actions de terrain indépendantes.",
    website: "https://www.adanmaroc.org/",
    domain: "www.adanmaroc.org"
  },
  {
    name: "ADAN Tétouan",
    city: "Tétouan",
    region: "Tanger-Tétouan-Al Hoceïma",
    actions: ["sauvetage", "sterilisation", "adoption"],
    specialties: ["Sauvetage d'urgence", "Stérilisation", "Vaccination", "Adoption"],
    description: "Association locale indépendante créée en 2017 dans le nord du Maroc, reposant uniquement sur des bénévoles et des dons citoyens pour secourir et stériliser les chiens des rues.",
    website: "https://adantetouanweb.wordpress.com/",
    domain: "adantetouanweb.wordpress.com"
  },
  {
    name: "Livannah",
    city: "Marrakech",
    actions: ["sauvetage", "adoption"],
    specialties: ["Sauvetage", "Adoption"],
    description: "Association indépendante de protection des animaux à Marrakech, accueillant des chiens et proposant leur adoption.",
    website: "https://livannah.ma/",
    adoptionUrl: "https://livannah.ma/",
    domain: "livannah.ma"
  }
];

let petitionInFlight = false;
const $ = (selector, root = document) => root.querySelector(selector);
const make = (tag, className, text) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
};

function localImagePath(path) {
  if (typeof path !== "string" || !/^\.\/images\/[a-zA-Z0-9._/-]+\.(?:avif|gif|jpe?g|png|webp)$/i.test(path)) return "";
  const segments = path.slice("./images/".length).split("/");
  return segments.every((segment) => segment && segment !== "." && segment !== "..") ? path : "";
}

function safeExternalUrl(value, kind, expectedDomain = "") {
  if (typeof value !== "string" || !value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;

    if (kind === "association") {
      const domain = expectedDomain.toLowerCase().replace(/\.$/, "");
      const host = url.hostname.toLowerCase().replace(/\.$/, "");
      if (!ASSOCIATION_DOMAIN_ALLOWLIST.has(domain) || host !== domain) return null;
      return url;
    }

    if (kind === "tiktok-home") {
      return url.href === "https://www.tiktok.com/@alerte.chiens.ma" ? url : null;
    }

    if (kind === "tiktok") {
      const host = url.hostname.toLowerCase();
      const officialHost = host === "tiktok.com" || host.endsWith(".tiktok.com");
      const accountPath = url.pathname === "/@alerte.chien.ma" || url.pathname.startsWith("/@alerte.chien.ma/");
      return officialHost && accountPath ? url : null;
    }
  } catch {
    return null;
  }
  return null;
}

function externalLink(label, url, kind, domain = "") {
  const checked = safeExternalUrl(url, kind, domain);
  if (!checked) return null;
  const link = make("a", "button button--outline", label);
  link.href = checked.href;
  link.target = "_blank";
  link.rel = "noopener noreferrer nofollow";
  link.dataset.externalKind = kind;
  if (kind === "association") link.dataset.allowedDomain = domain;
  return link;
}

function addPhoto(container, path, alt, photoDialog, lightboxImage) {
  if (path === "" || path == null) return false;
  const verifiedLocalPath = localImagePath(path);
  if (!verifiedLocalPath) {
    container.append(make("span", "photo-placeholder", "Photo indisponible — vérifier le fichier local."));
    return true;
  }

  const button = make("button", "photo-open");
  button.type = "button";
  button.setAttribute("aria-label", `Agrandir la photo : ${alt}`);
  const image = make("img");
  image.src = verifiedLocalPath;
  image.alt = alt;
  image.loading = "lazy";
  image.addEventListener("error", () => {
    button.replaceWith(make("span", "photo-placeholder", "Photo indisponible — vérifier le fichier local."));
  }, { once: true });
  button.append(image);
  button.addEventListener("click", () => {
    lightboxImage.src = verifiedLocalPath;
    lightboxImage.alt = alt;
    photoDialog.showModal();
  });
  container.append(button);
  return true;
}

function renderNews() {
  const list = $("#news-list");
  const photoDialog = $("#photo-dialog");
  const lightboxImage = $("#lightbox-image");
  const fragment = document.createDocumentFragment();

  ACTUALITES.forEach((post) => {
    const card = make("article", "news-card");
    const photo = make("div", "news-card__photo");
    if (addPhoto(photo, post.image, post.titre, photoDialog, lightboxImage)) card.append(photo);

    const body = make("div", "news-card__body");
    const meta = make("div", "news-card__meta");
    const date = make("time", "", post.date);
    date.dateTime = post.date;
    meta.append(date, make("span", "news-category", post.categorie));
    body.append(meta, make("h3", "", post.titre), make("p", "news-card__text", post.texte));

    const tiktokLink = externalLink("Voir la vidéo / le post sur TikTok @alerte.chien.ma ↗", post.tiktok, "tiktok");
    if (tiktokLink) {
      tiktokLink.className = "news-card__link";
      body.append(tiktokLink);
    }

    card.append(body);
    fragment.append(card);
  });
  list.replaceChildren(fragment);
}

function renderAssociations() {
  const city = $("#association-city").value;
  const specialty = $("#association-specialty").value;
  const query = normalizeSearch($("#association-search").value);
  const matches = ASSOCIATIONS.filter((association) => {
    const searchable = normalizeSearch([
      association.name,
      association.city,
      association.region,
      association.description,
      ...(association.actions || []),
      ...(association.specialties || [])
    ].filter(Boolean).join(" "));
    const actions = (association.actions || []).map(normalizeSearch);
    return (!city || association.city === city)
      && (!specialty || actions.includes(specialty))
      && (!query || searchable.includes(query));
  });
  const list = $("#association-list");
  const fragment = document.createDocumentFragment();
  const count = matches.length;
  $("#association-count").textContent = `${count} association${count === 1 ? "" : "s"} indépendante${count === 1 ? "" : "s"} vérifiée${count === 1 ? "" : "s"}`;

  matches.forEach((association) => {
    const card = make("article", "directory-card");
    card.append(
      make("span", "verified-badge", "✓ Association indépendante vérifiée (hors État)"),
      make("h3", "", association.name),
      make("p", "directory-card__city", [association.city, association.region].filter(Boolean).join(" · "))
    );
    const tags = make("div", "tag-list");
    (association.specialties || association.actions || [])
      .forEach((specialty) => tags.append(make("span", "tag", actionLabel(specialty))));
    card.append(tags, make("p", "directory-card__description", association.description));
    const link = externalLink("Visiter le site officiel ↗", association.website, "association", association.domain);
    if (link) {
      card.append(link, make("p", "card-note", "Redirection directe et sécurisée vers l'association."));
    } else {
      card.append(make("p", "form-error", "Lien suspendu : l'adresse officielle n'a pas passé le contrôle HTTPS."));
    }
    fragment.append(card);
  });

  list.replaceChildren(fragment);
  $("#association-empty").hidden = matches.length > 0;
  if (!matches.length && (query || city || specialty)) {
    $("#association-empty").textContent = "Aucune association ne correspond à votre recherche. Modifiez ou effacez vos filtres.";
  } else {
    $("#association-empty").textContent = "Aucune association indépendante n'est publiée pour le moment : les sources disponibles n'ont pas pu être vérifiées.";
  }
}

function normalizeSearch(value) {
  return String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLocaleLowerCase("fr");
}

function actionLabel(action) {
  const labels = {
    sauvetage: "Sauvetage",
    soins: "Soins vétérinaires",
    adoption: "Adoption",
    sterilisation: "Stérilisation"
  };
  return labels[action] || action;
}

function adoptionAssociations() {
  return ASSOCIATIONS.filter((association) =>
    association.actions.includes("adoption") && association.adoptionUrl
  );
}

function initAdoptionCities() {
  const select = $("#adoption-city");
  const cities = [...new Set(adoptionAssociations().map((association) => association.city))]
    .sort((a, b) => a.localeCompare(b, "fr"));
  cities.forEach((city) => {
    const option = make("option", "", city);
    option.value = city;
    select.append(option);
  });
}

function renderAdoptions() {
  const city = $("#adoption-city").value;
  const matches = adoptionAssociations().filter((association) => !city || association.city === city);
  const list = $("#adoption-list");
  const fragment = document.createDocumentFragment();

  matches.forEach((association) => {
    const card = make("article", "dog-card");
    card.append(
      make("h3", "", association.name),
      make("p", "dog-card__meta", [association.city, association.region].filter(Boolean).join(" · ")),
      make("p", "dog-card__story", "Cette association propose l'adoption de chiens. Consultez directement son site officiel pour les disponibilités et les conditions.")
    );
    const link = externalLink("J'adopte ↗", association.adoptionUrl, "association", association.domain);
    if (link) card.append(link);
    else card.append(make("p", "form-error", "Lien d'adoption suspendu : la page officielle n'a pas pu être vérifiée."));
    fragment.append(card);
  });

  list.replaceChildren(fragment);
  $("#adoption-empty").hidden = matches.length > 0;
  if (city && !matches.length) {
    $("#adoption-empty").textContent = "Aucune association d'adoption ne correspond à cette ville.";
  } else {
    $("#adoption-empty").textContent = "Aucune association proposant l'adoption de chiens n'est disponible pour l'instant.";
  }
}

function normalizeField(value) {
  return value.trim().replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ");
}

function normalizeMessage(value) {
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .trim();
}

function validPersonName(value) {
  return /^[\p{L}\p{M}][\p{L}\p{M}\s'’.-]{0,79}$/u.test(value);
}

function validEmail(value) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
}

function isValidDateOfBirth(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const birth = new Date(Date.UTC(year, month - 1, day));
  if (birth.getUTCFullYear() !== year || birth.getUTCMonth() !== month - 1 || birth.getUTCDate() !== day) return false;

  const now = new Date();
  let age = now.getUTCFullYear() - year;
  const birthdayHasPassed = now.getUTCMonth() + 1 > month || (now.getUTCMonth() + 1 === month && now.getUTCDate() >= day);
  if (!birthdayHasPassed) age -= 1;
  return birth.getTime() <= Date.now() && age >= 18;
}

let petitionMessageTimer;

function setFormMessage(message, isError = false, field = null, isPending = false) {
  window.clearTimeout(petitionMessageTimer);
  const status = $("#petition-status");
  const error = $("#petition-error");
  status.textContent = isError ? "" : message;
  status.hidden = isError || !message;
  status.classList.toggle("form-status--pending", isPending);
  error.textContent = isError ? message : "";
  error.hidden = !isError || !message;
  if (!message) return;
  if (field && typeof field.focus === "function") field.focus({ preventScroll: true });
  const box = isError ? error : status;
  box.scrollIntoView({ behavior: "smooth", block: "center" });
}

async function postPetition(fields, signal) {
  const body = new FormData();
  Object.entries(fields).forEach(([name, value]) => body.append(name, value));
  const response = await fetch(PETITION_ENDPOINT, {
    method: "POST",
    headers: { Accept: "application/json" },
    body,
    credentials: "omit",
    redirect: "error",
    signal
  });
  return response;
}

async function submitPetition(event) {
  event.preventDefault();
  if (petitionInFlight) return;
  const form = event.currentTarget;
  const submitButton = $('button[type="submit"]', form);
  const values = Object.fromEntries(new FormData(form).entries());

  setFormMessage("");
  if (!form.checkValidity()) {
    const firstInvalid = form.querySelector(":invalid");
    setFormMessage("Veuillez compléter les champs obligatoires et corriger les valeurs signalées.", true, firstInvalid);
    return;
  }
  if (normalizeField(String(values._gotcha || ""))) {
    setFormMessage("Envoi refusé par le contrôle anti-spam. Vérifiez le formulaire.", true);
    return;
  }

  const nom = normalizeField(String(values.nom || ""));
  const prenom = normalizeField(String(values.prenom || ""));
  const email = normalizeField(String(values.email || ""));
  const signature = normalizeField(String(values.signature || "").replace(/\s+/g, " "));
  if (!validPersonName(nom) || !validPersonName(prenom)) {
    setFormMessage("Veuillez saisir un nom et un prénom valides (lettres, espaces, apostrophes, points ou traits d'union).", true, form.elements.namedItem(validPersonName(nom) ? "prenom" : "nom"));
    return;
  }
  if (!validEmail(email)) {
    setFormMessage("Veuillez saisir une adresse e-mail valide.", true, form.elements.namedItem("email"));
    return;
  }
  if (!isValidDateOfBirth(String(values.date_naissance || ""))) {
    setFormMessage("La date de naissance doit être une date réelle et correspondre à une personne majeure (18 ans ou plus).", true, form.elements.namedItem("date_naissance"));
    return;
  }
  const normalizeSignature = (value) => value.normalize("NFC").toLocaleLowerCase("fr");
  if (![`${prenom} ${nom}`, `${nom} ${prenom}`].some((identity) => normalizeSignature(identity) === normalizeSignature(signature))) {
    setFormMessage("Veuillez saisir votre prénom et votre nom dans la signature, dans l'ordre de votre choix.", true, form.elements.namedItem("signature"));
    return;
  }
  const villePays = normalizeField(String(values.ville_pays || "")).replace(/[<>]/g, "");
  const message = normalizeMessage(String(values.message || "")).replace(/[<>]/g, "");
  if (villePays.length > 120 || message.length > 1500) {
    setFormMessage("La ville/pays ou le message dépasse la longueur autorisée.", true, form.elements.namedItem("ville_pays"));
    return;
  }

  petitionInFlight = true;
  submitButton.disabled = true;
  submitButton.textContent = "Envoi en cours…";
  let timeoutId;
  try {
    const controller = new AbortController();
    timeoutId = window.setTimeout(() => controller.abort(), PETITION_TIMEOUT_MS);
    const fields = {
      subject: "Signature de la pétition STOP AU MASSACRE",
      _gotcha: "",
      nom, prenom, email,
      date_naissance: String(values.date_naissance),
      signature, ville_pays: villePays, message,
      engagement: "Oui",
      date_heure_signature: new Date().toISOString()
    };
    const response = await postPetition(fields, controller.signal);
    if (response.ok) {
      form.reset();
      setFormMessage("Votre signature a été acceptée pour transmission. Merci pour votre engagement.");
      petitionMessageTimer = window.setTimeout(() => setFormMessage(""), PETITION_SUCCESS_DISPLAY_MS);
    } else {
      const reason = response.status === 403
        ? "Le service a refusé la requête (code 403)."
        : `Le service a répondu par une erreur (code ${response.status}).`;
      setFormMessage(`${reason} La réception n'est pas confirmée ; contactez-nous avant de réessayer pour éviter un doublon.`, true);
    }
  } catch (error) {
    const reason = error?.name === "AbortError"
      ? "Le délai de réponse est dépassé."
      : "La réponse du service est indisponible ou illisible.";
    setFormMessage(`${reason} Votre signature a peut-être déjà été transmise : contactez-nous avant de réessayer pour éviter un doublon.`, false, null, true);
  } finally {
    window.clearTimeout(timeoutId);
    petitionInFlight = false;
    submitButton.disabled = false;
    submitButton.textContent = "Signer et transmettre →";
  }
}

function showDialog(dialog) {
  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.setAttribute("open", "");
}

function closeDialog(dialog) {
  if (typeof dialog.close === "function") dialog.close();
  else dialog.removeAttribute("open");
}

function initNavigation() {
  const views = document.querySelectorAll("[data-view]");
  const links = document.querySelectorAll(".main-nav a");
  const main = $("#contenu");
  const routes = new Set(Array.from(views, (view) => view.dataset.view));
  let activeView = "";

  function showView(moveFocus) {
    const selected = currentNavigationView();
    views.forEach((view) => { view.hidden = view.dataset.view !== selected; });
    delete document.documentElement.dataset.pendingView;
    links.forEach((link) => {
      if (link.getAttribute("href") === `#${selected}`) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
    if (moveFocus && selected !== activeView) main.focus({ preventScroll: true });
    activeView = selected;
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  showView(false);
  window.addEventListener("load", () => {
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "instant" })));
  }, { once: true });
  window.addEventListener("hashchange", () => showView(true));
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) showView(false);
  });
  document.addEventListener("click", (event) => {
    const link = event.target.closest("a");
    if (!link) return;
    if (link.classList.contains("skip-link")) {
      event.preventDefault();
      main.focus();
    } else if (!link.hasAttribute("data-go-to-form") && link.getAttribute("href") === window.location.hash && routes.has(window.location.hash.slice(1))) {
      event.preventDefault();
      main.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  });
}

function initDialogs() {
  const petitionDialog = $("#petition-info");
  const legalDialog = $("#legal-info");
  const photoDialog = $("#photo-dialog");
  document.addEventListener("click", (event) => {
    if (event.target.closest("[data-open-petition]")) showDialog(petitionDialog);
    if (event.target.closest("[data-open-legal]")) showDialog(legalDialog);
    const closeButton = event.target.closest("[data-close-dialog]");
    if (closeButton) closeDialog(closeButton.closest("dialog"));
    if (event.target === petitionDialog || event.target === legalDialog || event.target === photoDialog) {
      closeDialog(event.target);
    }
    if (event.target.closest("[data-go-to-form]")) {
      event.preventDefault();
      closeDialog(petitionDialog);
      setTimeout(() => $("#petition-form [name=nom]").focus(), 0);
    }
  });
}

function initOutboundLinkGuard() {
  document.addEventListener("click", (event) => {
    const link = event.target.closest('a[target="_blank"]');
    if (!link) return;
    const kind = link.dataset.externalKind;
    const checked = safeExternalUrl(link.href, kind, link.dataset.allowedDomain || "");
    if (!checked || link.rel !== "noopener noreferrer nofollow") {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);
}

function init() {
  initNavigation();
  const petitionForm = $("#petition-form");
  petitionForm.noValidate = true;
  petitionForm.addEventListener("submit", submitPetition);
  $("#current-year").textContent = String(new Date().getFullYear());
  renderNews();
  renderAssociations();
  initAdoptionCities();
  renderAdoptions();
  $("#association-city").addEventListener("change", renderAssociations);
  $("#association-specialty").addEventListener("change", renderAssociations);
  $("#association-search").addEventListener("input", renderAssociations);
  $("#adoption-city").addEventListener("change", renderAdoptions);
  initDialogs();
  initOutboundLinkGuard();
}

init();
