# SOS Chien Maroc

Site statique de sensibilisation, pétition et annuaire indépendant. Le site ne collecte ni ne reverse de fonds.

## Déploiement GitHub Pages

Le site est servi depuis `index.html` à la racine. `.github/workflows/static.yml` publie le contenu du dépôt sur GitHub Pages à chaque push vers `main` et via lancement manuel. Dans **Settings → Pages**, conservez **GitHub Actions** comme source de build/déploiement.

Le domaine personnalisé est `sos-chien-maroc.fr` (déclaré dans `CNAME`). Chez le fournisseur DNS du domaine, configurez l'apex avec les enregistrements A `185.199.108.153`, `185.199.109.153`, `185.199.110.153` et `185.199.111.153`. Configurez `www` comme CNAME vers `simonnicolas7157-netizen.github.io`. Les changements DNS peuvent prendre du temps à se propager. Une fois le site publié et le DNS correctement configuré, activez **Enforce HTTPS** dans **Settings → Pages**.

## Données, associations et photos

Les constantes éditoriales sont au début de `app.js` : `PETITION_FORM_ID` (identifiant FormSubmit), `ACTUALITES`, `ASSOCIATIONS` et `CHIENS_ADOPTION`. Les tableaux d'associations et d'adoptions sont volontairement vides : aucune fiche ne doit être publiée sans confirmation indépendante du statut, de l'activité, de l'indépendance vis-à-vis de l'État et d'une URL officielle HTTPS. Conserver les sources de vérification et leur date de contrôle avec chaque future fiche ; ne jamais déduire le statut d'une structure à partir d'une publication non officielle seule.

Pour ajouter une actualité, modifiez un objet de `ACTUALITES`. Pour sa photo, ajoutez une image dont vous avez les droits dans `images/` et indiquez son chemin local, par exemple `./images/actu-1.jpg`. Vérifiez le contexte, le consentement et les droits d'utilisation avant publication. Le site ne charge pas de photos distantes.

Pour référencer une association, renseignez son nom officiel, sa ville, les actions canoniques (`sauvetage`, `soins`, `sterilisation`, `adoption`), les spécialités affichées, une présentation factuelle, le domaine exact et l'URL HTTPS dans `ASSOCIATIONS`. Ajoutez ce domaine à `ASSOCIATION_DOMAIN_ALLOWLIST` après vérification : les liens sont limités à une correspondance exacte du nom d'hôte. Conservez des éléments de vérification avant publication. Une adoption doit avoir une page dédiée officielle sur le site de l'association responsable.

## Pétition et données personnelles

Le formulaire envoie les informations saisies au service tiers FormSubmit (POST encodé en formulaire vers son endpoint AJAX), sans nouvelle tentative automatique. Ce format évite la requête CORS préalable liée au JSON, mais nécessite toujours que le service autorise la lecture de sa réponse. Le site affiche pendant trois secondes une confirmation uniquement si le service confirme l'acceptation ; cela ne garantit pas la livraison en boîte mail. Après 25 secondes sans réponse, ou en cas d'erreur réseau, le résultat est inconnu : la signature a pu être transmise et une nouvelle tentative peut créer un doublon. Le site statique ne conserve pas les signatures. Vérifiez l'activation du formulaire et faites un test réel de bout en bout avec le consentement du signataire, notamment sur mobile. FormSubmit traite les données selon ses propres conditions : consultez-les, confirmez les modalités de conservation et de suppression dans la boîte destinataire, et vérifiez les obligations applicables avant la mise en production. La date de naissance est une donnée personnelle ; ne la demandez que si elle est réellement nécessaire. Le formulaire est limité aux personnes majeures, sans vérification d'identité. En cas de résultat incertain, le formulaire reste rempli.

Un diagnostic depuis GitHub Actions a reçu un contrôle HTTP 403 du prestataire ; cela ne démontre pas que tous les navigateurs sont affectés. Le navigateur n'expose ce code au site que si la réponse respecte CORS. Sinon, le résultat apparaît comme une erreur réseau. Formspree et Web3Forms sont des alternatives possibles pour un site statique, mais nécessitent respectivement un identifiant de formulaire ou une clé publique obtenue après vérification de l'adresse destinataire. Avant toute migration, vérifier leur politique de traitement des données, configurer le compte, adapter la CSP et tester l'acceptation ainsi que la réception réelle.

## Sécurité

Les scripts et styles sont hébergés localement. Une CSP et une politique de référent sont présentes dans `index.html`; les liens externes sont validés en HTTPS et limités aux domaines renseignés dans les fiches ou au compte TikTok attendu.

`X-Content-Type-Options` est un en-tête HTTP, pas une balise HTML prise en charge. GitHub Pages ne permet pas de définir des en-têtes arbitraires avec un fichier HTML ; vérifiez les en-têtes réellement servis après déploiement. N'ajoutez pas une balise meta qui prétendrait les configurer.
