"use strict";

// Données éditoriales modifiables. Publier une association ou une adoption seulement après vérification indépendante.
const SUPPORT_STORAGE_KEY = "sos_chien_maroc_support_v2";
const SUPPORT_COUNTER_URL = "https://compteur-sos.soschienmaroc.workers.dev";

// Les photos doivent être ajoutées dans ./images/ et les liens TikTok pointer vers @alerte.chien.ma.
const ACTUALITES = [
  {
    categorie: "Protection animale",
    titre: "17 décembre 2026 : la SPA du Maroc en appelle au Roi Mohammed VI et demande la révision de la loi n° 19.25",
    date: "2026-12-17",
    image: "./images/actu-spa-maroc-17-dec-2026.jpg",
    imageAlt: "Chiens errants dans une rue au Maroc, dont un chien muni d’une boucle d’identification à l’oreille. Un camion apparaît en arrière-plan.",
    imageCaption: "Image d’illustration — selon la SPA du Maroc, des chiens déjà identifiés (boucle à l’oreille) restent exposés aux captures.",
    paragraphs: [
      "Dans un communiqué diffusé le 17 décembre 2026 et signé par son président fondateur Ali Izddine, la Société protectrice des animaux du Maroc (SPA du Maroc) sollicite l’intervention du Souverain pour mettre fin aux abattages d’animaux errants et aux pressions visant leurs défenseurs.",
      "L’association demande de confier la gestion des populations canines, aujourd’hui sous la responsabilité du ministère de l’Intérieur, à une instance nationale indépendante. Elle souhaite y réunir des spécialistes internationaux, des vétérinaires et des représentants des associations.",
      "La SPA du Maroc affirme que des opérations d’empoisonnement et d’abattage se poursuivent malgré les engagements officiels. Elle juge insuffisante la mise en œuvre du programme TNVR, qui consiste à capturer, stériliser, vacciner puis remettre les animaux en liberté. Elle met en doute la volonté de certains élus et responsables locaux de l’appliquer.",
      "D’après ses enquêtes de terrain, la SPA du Maroc estime que la société de développement local Casa Baïa capturerait plus de 1 000 chiens par jour dans la région de Casablanca. Elle demande que soit précisé le sort des animaux acheminés vers la décharge de Médiouna et indique que ses courriers et demandes d’accès à l’information sont restés sans réponse.",
      "À l’approche de la Coupe du monde 2030, l’association alerte sur les effets que ces pratiques pourraient avoir sur l’attractivité et l’image du Maroc. Elle invoque la Convention relative aux droits de l’enfant et l’observation générale n° 26 du Comité des droits de l’enfant des Nations unies, consacrée aux droits de l’enfant et à l’environnement, à propos de l’exposition des mineurs à la violence envers les animaux. Elle cite aussi les engagements du Maroc en matière de protection animale mentionnés dans le rapport d’évaluation publié par la FIFA en novembre 2024.",
      "Les six revendications prioritaires de la SPA du Maroc",
      "1. Mettre immédiatement fin aux captures violentes et aux abattages.",
      "2. Ouvrir une enquête nationale indépendante sur les pratiques des services communaux, des sociétés délégataires, des fourrières et des centres animaliers.",
      "3. Appliquer effectivement le programme TNVR dans tout le pays.",
      "4. Faire cesser les pressions, les intimidations, les expulsions et les menaces de fermeture visant les bénévoles et les refuges.",
      "5. Suspendre toute opération de démolition menaçant le refuge Jarjeer Mules, près de Marrakech.",
      "6. Réviser en profondeur la loi n° 19.25 en concertation avec les associations et les autres acteurs de terrain.",
      "Source : communiqué de la SPA du Maroc du 17 décembre 2026, relayé par H24info."
    ],
    tiktok: ""
  },
  {
    categorie: "Mobilisation citoyenne",
    titre: "Appel à mobilisation du 20 décembre 2026 : unissons nos voix pour les chiens errants au Maroc",
    image: "./images/actualite-mobilisation-trocadero-20261216.png",
    imageAlt: "Illustration générée par intelligence artificielle d’un chien errant sur l’esplanade du Trocadéro, avec la tour Eiffel en arrière-plan ; elle ne représente pas l’événement annoncé.",
    imageCaption: "Illustration générée par IA à des fins éditoriales.",
    paragraphs: [
      "Un appel à la mobilisation est relayé pour le dimanche 20 décembre 2026 à 14 h, place du Trocadéro et du 11 Novembre à Paris, avec l’évocation d’un rassemblement le même jour au Maroc. L’événement, ses lieux et ses modalités restent soumis aux confirmations et consignes des organisateurs.",
      "Les chiens errants sont des êtres sensibles, exposés à la faim, à la peur et au manque de soins. Une réponse durable passe par la prévention, l’identification et un accompagnement adapté.",
      "Les organisateurs mettent en avant une gestion éthique fondée notamment sur la stérilisation, la vaccination et l’application de la loi n° 19.25. Ses modalités concrètes de mise en œuvre sur le terrain continuent de susciter des débats.",
      "S’informer et agir avec discernement permet de soutenir des solutions humaines et préventives, dans le respect de la sensibilité des chiens.",
      "Nous relayons cet appel citoyen et invitons chacun à vérifier les informations pratiques auprès des organisateurs. SOS Chien Maroc défend une approche factuelle et préventive en faveur des chiens."
    ],
    tiktok: ""
  },
  {
    categorie: "Sensibilisation",
    titre: "Une vidéo virale ne suffit pas à vérifier un appel à l'aide",
    texte: "Avant de partager une image de détresse, vérifiez qui l'a publiée, quand et où elle a été prise, puis cherchez une source indépendante. Si l'origine n'est pas claire, ne relayez pas de demande d'argent.",
    image: "",
    tiktok: ""
  },
  {
    categorie: "Alerte Arnaque",
    titre: "Avant tout don, vérifiez le bénéficiaire",
    texte: "Une collecte sérieuse doit expliquer qui la porte, à quoi les fonds serviront et comment les dépenses seront justifiées. Évitez les virements vers des comptes privés anonymes et prenez le temps de contacter la structure par son canal officiel.",
    image: "",
    tiktok: ""
  },
  {
    categorie: "Adoption responsable",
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

let isSupportSubmitting = false;
let supportLocked = false;
let supportConfirmed = false;
let supportCounterRevision = 0;
let supportCounterAvailable = false;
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
    const body = make("div", "news-card__body");

    if (post.imageCaption) {
      const figure = make("figure", "news-card__photo");
      figure.style.margin = "0 0 1rem";
      if (addPhoto(figure, post.image, post.imageAlt || post.titre, photoDialog, lightboxImage)) {
        figure.append(make("figcaption", "", post.imageCaption));
        body.append(figure);
      }
    } else {
      const photo = make("div", "news-card__photo");
      if (addPhoto(photo, post.image, post.imageAlt || post.titre, photoDialog, lightboxImage)) card.append(photo);
    }

    const meta = make("div", "news-card__meta");
    if (post.date) {
      const date = make("time", "", post.date);
      date.dateTime = post.date;
      meta.append(date);
    }
    meta.append(make("span", "news-category", post.categorie));
    const paragraphs = post.paragraphs || [post.texte];
    body.append(meta, make("h3", "", post.titre), ...paragraphs.map((text) => make("p", "news-card__text", text)));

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

function readStoredSupport() {
  try {
    const stored = window.localStorage.getItem(SUPPORT_STORAGE_KEY);
    const record = stored ? JSON.parse(stored) : null;
    return record?.supported === true ? record : null;
  } catch {
    return null;
  }
}

function storedSupportMessage(record) {
  if (record.counterStatus === "pending") return "Votre soutien ne peut pas être confirmé pour le moment.";
  if (record.counterStatus === "confirmed") return "Votre soutien a déjà été pris en compte. Merci pour votre engagement.";
  return "Votre soutien ne peut pas être confirmé pour le moment.";
}

function createSupportToken() {
  const cryptoApi = window.crypto;
  if (!cryptoApi) throw new Error("Secure random values are unavailable.");
  if (typeof cryptoApi.randomUUID === "function") return cryptoApi.randomUUID();

  const bytes = new Uint8Array(16);
  cryptoApi.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function setSupportLocked(message = "", confirmed = supportConfirmed) {
  supportLocked = true;
  supportConfirmed = confirmed;
  const button = $("#support-button");
  button.disabled = true;
  button.setAttribute("aria-pressed", "true");
  button.textContent = confirmed ? "Votre voix est enregistrée" : "Confirmation en attente";
  if (message) $("#support-status").textContent = message;
}

function setSupportCounter(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("Invalid support counter value.");
  $("#support-count").textContent = new Intl.NumberFormat("fr-FR").format(value);
}

async function requestSupportCounter(method) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(SUPPORT_COUNTER_URL, {
      method,
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      signal: controller.signal
    });
    if (!response.ok) throw new Error("Counter request failed");
    const result = await response.json();
    if (!Number.isSafeInteger(result.total) || result.total < 0) throw new Error("Invalid counter value");
    return result.total;
  } finally {
    window.clearTimeout(timeout);
  }
}

async function refreshSupportCounter() {
  const revision = supportCounterRevision;
  try {
    const total = await requestSupportCounter("GET");
    if (revision === supportCounterRevision) {
      setSupportCounter(total);
      supportCounterAvailable = true;
    }
  } catch {
    if (revision === supportCounterRevision) {
      supportCounterAvailable = false;
      $("#support-count").textContent = "Indisponible";
    }
  }
}

function persistLocalSupport() {
  supportLocked = true;
  const button = $("#support-button");
  button.disabled = true;
  button.setAttribute("aria-pressed", "true");
  try {
    const record = {
      supported: true,
      token: createSupportToken(),
      timestamp: Date.now(),
      counterStatus: "pending"
    };
    window.localStorage.setItem(SUPPORT_STORAGE_KEY, JSON.stringify(record));
    return record;
  } catch {
    return null;
  }
}

async function registerSupport() {
  const existing = readStoredSupport();
  if (existing) {
    setSupportLocked(storedSupportMessage(existing), existing.counterStatus === "confirmed");
    return;
  }

  if (!supportCounterAvailable) {
    await refreshSupportCounter();
    if (!supportCounterAvailable) {
      $("#support-status").textContent = "Le compteur est indisponible. Veuillez réessayer.";
      return;
    }
  }

  supportCounterRevision += 1;
  const stored = persistLocalSupport();
  $("#support-status").textContent = "Enregistrement de votre soutien…";
  try {
    const total = await requestSupportCounter("POST");
    setSupportCounter(total);
    supportConfirmed = true;
    if (stored) {
      try {
        window.localStorage.setItem(SUPPORT_STORAGE_KEY, JSON.stringify({ ...stored, counterStatus: "confirmed" }));
      } catch {
        $("#support-status").textContent = "Merci pour votre soutien. La confirmation ne peut pas être conservée pour une prochaine visite.";
        return;
      }
    }
    $("#support-status").textContent = stored
      ? "Merci pour votre soutien. Votre participation a bien été prise en compte."
      : "Merci pour votre soutien. Votre participation a bien été prise en compte pour cette visite.";
  } catch {
    supportCounterAvailable = false;
    $("#support-count").textContent = "Indisponible";
    $("#support-status").textContent = "Votre soutien ne peut pas être confirmé pour le moment.";
  }
}

async function handleSupportClick() {
  if (isSupportSubmitting || supportLocked) return;
  isSupportSubmitting = true;
  const button = $("#support-button");
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  button.textContent = "Enregistrement…";

  try {
    if (navigator.locks?.request) {
      await navigator.locks.request(SUPPORT_STORAGE_KEY, { mode: "exclusive" }, registerSupport);
    } else {
      await registerSupport();
    }
  } catch {
    $("#support-status").textContent = supportLocked
      ? "Votre soutien a déjà été pris en compte."
      : "Le soutien n'a pas pu être enregistré. Veuillez réessayer.";
  } finally {
    isSupportSubmitting = false;
    button.removeAttribute("aria-busy");
    if (supportLocked) setSupportLocked();
    else {
      button.disabled = false;
      button.textContent = "J'ajoute ma voix au mouvement";
    }
  }
}

function initSupportWidget() {
  const button = $("#support-button");
  button.addEventListener("click", handleSupportClick);
  window.addEventListener("storage", (event) => {
    if (event.key !== SUPPORT_STORAGE_KEY || !event.newValue) return;
    try {
      const record = JSON.parse(event.newValue);
      if (record?.supported === true) {
        setSupportLocked(storedSupportMessage(record), record.counterStatus === "confirmed");
        refreshSupportCounter();
      }
    } catch {
      return;
    }
  });

  const alreadySupported = readStoredSupport();
  if (alreadySupported) setSupportLocked(storedSupportMessage(alreadySupported), alreadySupported.counterStatus === "confirmed");
  return refreshSupportCounter();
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
  initSupportWidget();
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
