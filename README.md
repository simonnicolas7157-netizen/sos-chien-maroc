# SOS Chien Maroc

Site statique de sensibilisation, pétition et annuaire indépendant. Le site ne collecte ni ne reverse de fonds.

## Déploiement GitHub Pages

Le site est servi depuis `index.html` à la racine. `.github/workflows/static.yml` publie le contenu du dépôt sur GitHub Pages à chaque push vers `main` et via lancement manuel. Dans **Settings → Pages**, conservez **GitHub Actions** comme source de build/déploiement.

Le domaine personnalisé est `sos-chien-maroc.fr` (déclaré dans `CNAME`). Chez le fournisseur DNS du domaine, configurez l'apex avec les enregistrements A `185.199.108.153`, `185.199.109.153`, `185.199.110.153` et `185.199.111.153`. Configurez `www` comme CNAME vers `simonnicolas7157-netizen.github.io`. Les changements DNS peuvent prendre du temps à se propager. Une fois le site publié et le DNS correctement configuré, activez **Enforce HTTPS** dans **Settings → Pages**.

## Navigation

Les rubriques se sélectionnent depuis le menu principal. Ce sont des vues exclusives pilotées par le fragment d'URL : `#accueil`, `#associations` (ou `#association`), `#adoption`, `#actualites`, `#petition` et `#transparence`. Sans fragment reconnu, l'URL est remplacée par `#accueil` sans ajouter d'entrée à l'historique. Une initialisation avant affichage masque les autres vues et suit les changements de fragment jusqu'au chargement de l'application ; les liens directs et l'historique restent utilisables. Sans JavaScript, toutes les rubriques restent accessibles comme sections de la page.

Vérifier l'initialisation des vues avec `node --test tests/test_navigation_bootstrap.js`.

## Données, associations et photos

Les constantes éditoriales sont au début de `app.js` : `PETITION_ENDPOINT`, `ACTUALITES`, `ASSOCIATIONS` et `CHIENS_ADOPTION`. Aucune fiche ne doit être publiée sans confirmation indépendante du statut, de l'activité, de l'indépendance vis-à-vis de l'État et d'une URL officielle HTTPS. Conserver les sources de vérification et leur date de contrôle avec chaque future fiche ; ne jamais déduire le statut d'une structure à partir d'une publication non officielle seule.

Pour ajouter une actualité, modifiez un objet de `ACTUALITES`. Pour sa photo, ajoutez une image dont vous avez les droits dans `images/` et indiquez son chemin local, par exemple `./images/actu-1.jpg`. Vérifiez le contexte, le consentement et les droits d'utilisation avant publication. Le site ne charge pas de photos distantes.

Pour référencer une association, renseignez son nom officiel, sa ville, les actions canoniques (`sauvetage`, `soins`, `sterilisation`, `adoption`), les spécialités affichées, une présentation factuelle, le domaine exact et l'URL HTTPS dans `ASSOCIATIONS`. Ajoutez ce domaine à `ASSOCIATION_DOMAIN_ALLOWLIST` après vérification : les liens sont limités à une correspondance exacte du nom d'hôte. Conservez des éléments de vérification avant publication. Une adoption doit avoir une page dédiée officielle sur le site de l'association responsable.

## Pétition et données personnelles

Le formulaire envoie les informations saisies au service de formulaire configuré par POST, sans nouvelle tentative automatique. Le site affiche une confirmation pendant trois secondes après une réponse HTTP positive ; l'acceptation par le service ne garantit pas la livraison en boîte mail. Après 25 secondes sans réponse, ou en cas d'erreur réseau, le résultat est inconnu : la signature a pu être transmise et une nouvelle tentative peut créer un doublon. Le site ne conserve pas les signatures. Vérifiez que le formulaire et sa destination sont configurés, puis faites un test réel de bout en bout avec le consentement du signataire, notamment sur mobile. Consultez les conditions du prestataire, définissez la conservation et la suppression des données et vérifiez les obligations applicables. La date de naissance est une donnée personnelle ; ne la demandez que si elle est réellement nécessaire. Le formulaire est limité aux personnes majeures, sans vérification d'identité. En cas de résultat incertain, le formulaire reste rempli.

Le formulaire inclut un champ honeypot masqué contre les soumissions automatisées. Le texte de transparence précise que le recueil est citoyen et informatif, non une pétition institutionnelle ni une signature électronique certifiée.

## Traitement local des exports de signatures

`tools/process_petition_export.py` utilise uniquement la bibliothèque standard de Python. Il lit un export CSV local, classe séparément les tests manifestes, anomalies et doublons potentiels (e-mail normalisé ou combinaison signature + date de naissance + localisation normalisées), et conserve la première occurrence. Il produit une archive CSV nettoyée, un CSV de géographie agrégée avec seuil de confidentialité par défaut de 3, et un rapport JSON de totaux et motifs sans valeurs de champs.

Exemple, avec un nouveau dossier protégé **hors du dépôt** (le chemin de sortie ne doit pas déjà exister) :

```sh
python3 tools/process_petition_export.py /chemin/prive/export.csv --out-dir /chemin/prive/traitement
```

Le script ne téléverse aucune donnée, n'affiche aucun contenu de ligne, exige un nouveau dossier de sortie, le crée en mode privé et limite les permissions des fichiers à l'utilisateur courant. Il échappe les cellules pouvant être interprétées comme formules par un tableur. Protégez aussi l'export source et le dossier par les contrôles d'accès et règles de conservation applicables. Vérifiez le rapport et les exclusions avant d'utiliser les chiffres. Les catégories tests/anomalies peuvent se chevaucher; ne les additionnez pas. La sortie géographique est agrégée, pas une anonymisation garantie contre toute ré-identification : ne diffusez pas les groupes sous le seuil ni d'autres combinaisons rares. Les valeurs ressemblant à des adresses sont masquées. Les messages libres et coordonnées ne sont jamais exportés dans la synthèse. Ne citez un message qu'après contrôle manuel et consentement explicite à sa diffusion.

Lancer les tests du script :

```sh
python3 -m unittest discover -s tests
```

La trame de synthèse et de courrier, avec espaces réservés plutôt que chiffres inventés, se trouve dans [`docs/dossier-interpellation-modele.md`](docs/dossier-interpellation-modele.md). Vérifiez la compétence et les coordonnées officielles du destinataire; la trame ne constitue pas un avis juridique.

## Sécurité

Les scripts et styles sont hébergés localement. Une CSP et une politique de référent sont présentes dans `index.html`; les liens externes sont validés en HTTPS et limités aux domaines renseignés dans les fiches ou au compte TikTok attendu.

`X-Content-Type-Options` est un en-tête HTTP, pas une balise HTML prise en charge. GitHub Pages ne permet pas de définir des en-têtes arbitraires avec un fichier HTML ; vérifiez les en-têtes réellement servis après déploiement. N'ajoutez pas une balise meta qui prétendrait les configurer.
