# Architecture

| Composant | Protocole | Port interne | Dossier |
|---|---|---|---|
| Authentification (JWT, rôles) | HTTP | 8005 | services/auth-service |
| Dossier patient et assurance | SOAP | 8001 | services/soap-dossier-patient |
| Portail patient et rendez-vous | REST | 8002 | services/rest-portail-patient |
| Tableau de bord médical | GraphQL | 8003 | services/graphql-dashboard |
| Télémétrie et alertes | gRPC | 50051 | services/grpc-telemetrie |
| Orchestrateur (workflow d'urgence) | HTTP (journal) | 8004 | orchestrator |
| Capteur IoT simulé | client gRPC | | iot-simulator |
| API Gateway (Nginx) | HTTP | 8090 (hôte) | api-gateway |
| Client web | HTTP | via la gateway | web-client |

Seule la gateway est exposée : http://localhost:8090

Routes de la gateway : `/api/auth/` (login, logout, me), `/api/soap/`, `/api/rest/`, `/api/graphql/`, `/api/orchestrateur/`, et `/` pour le client web.

## Workflow d'urgence (orchestrateur)
1. Le capteur envoie des mesures en flux au service gRPC, qui détecte les dépassements de seuils.
2. L'orchestrateur, abonné aux alertes gRPC, reçoit l'alerte.
3. SOAP : `verifierDroitsCNAM` (couverture et taux de remboursement).
4. REST : alerte CRITIQUE, envoi d'une ambulance (simulation) ; autre alerte, réservation d'un créneau d'urgence, avec repli sur l'ambulance s'il n'y en a plus.
5. GraphQL : mutation `creerFicheIntervention`, affichée dans l'onglet « Interventions » de la console.

Une étape en échec n'interrompt pas les suivantes : la fiche est créée avec « droits non confirmés » ou « prise en charge manuelle ». Le détail de chaque étape est dans `GET /api/orchestrateur/journal`.

## Lancer
    docker compose up --build

Le capteur tourne en mode `critique` (une mesure critique environ toutes les 9 s). Modifier `MODE` dans `docker-compose.yml` : `aleatoire` ou `normal`.

## Authentification et autorisations
Connexion sur la page d'accueil. Le service `auth-service` vérifie le mot de passe (PBKDF2) et crée un jeton JWT (HS256, 1 h) placé dans un cookie `HttpOnly` et `SameSite=Strict`. Avant chaque requête vers un service, Nginx interroge `auth-service` (`auth_request`) : sans jeton valide, la gateway répond **401** ; avec un rôle insuffisant, **403**. L'identité du jeton remplace les en-têtes `X-Role` et `X-Patient-Id` : le client ne peut pas les falsifier.

| Route | patient | medecin | admin |
|---|---|---|---|
| `/api/rest/` (portail) | ses données seulement | tout | tout |
| `/api/soap/` (assurance) | non | oui | oui |
| `/api/graphql/` (tableau de bord) | non | oui | oui |
| `/api/orchestrateur/` (journal) | non | oui | oui |

Dans le service REST, un patient reçoit **403** sur le profil, les ordonnances ou les urgences d'un autre patient, et **404** sur le rendez-vous d'un autre patient.

Comptes de démonstration : `patient1`, `patient2`, `patient3` (mot de passe `patient123`, dossiers P001 à P003), `medecin` / `medecin123`, `admin` / `admin123`. Après 5 échecs en une minute, la connexion d'un identifiant est bloquée une minute.

Variables : `JWT_SECRET` (si vide, clé aléatoire à chaque démarrage, donc sessions perdues au redémarrage) et `COOKIE_SECURE=true` derrière HTTPS. Exemple : `JWT_SECRET=une-longue-phrase-secrete docker compose up`.

## Interfaces du client web (une par rôle)

Après la connexion, chaque rôle voit uniquement son interface (la gateway applique les mêmes règles côté serveur) :

| Rôle | Interface | Onglets |
|---|---|---|
| patient | Portail patient (REST) | Rendez-vous, Profil et ordonnances, Urgence |
| medecin, admin | Console du personnel (GraphQL, SOAP, orchestrateur) | Tableau de bord, Rendez-vous, Interventions, Assurance CNAM, Contrats d'API |

Le tableau de bord présente : indicateurs clés, alertes par tranche de 2 h (colonnes empilées), patients par niveau de risque (barres), tableau de triage trié par gravité avec mini-courbes, puis dossier détaillé (courbes FC, SpO2, température avec zone habituelle et seuil d'alerte). Chaque niveau de risque associe couleur, forme et texte (jamais la couleur seule). Chaque graphique a une vue « Voir les données » en tableau. Les graphiques sont dessinés en SVG sans bibliothèque externe (`charts.js`, `dashboard.js`) à cause de la politique CSP `default-src 'self'`. Les données de démonstration (10 patients fictifs, 24 h de mesures) sont générées par `services/graphql-dashboard/src/donnees.js`.

## Documentation des interfaces
- SOAP : `http://localhost:8001/?wsdl` (port non publié ; via `docker compose exec`)
- REST : `services/rest-portail-patient/openapi.yaml`
- GraphQL : `services/graphql-dashboard/schema.graphql`
- gRPC : `services/grpc-telemetrie/proto/telemetrie.proto`

## Limites connues
Données fictives en mémoire, perdues au redémarrage. Comptes en mémoire et mots de passe de démonstration (à remplacer par une base de données). Le trafic est en HTTP : en production, utiliser HTTPS. La déconnexion supprime le cookie, mais un jeton déjà copié reste valide jusqu'à son expiration. Un médecin ou un admin peut appeler toute opération GraphQL, y compris la mutation `creerFicheIntervention`. Les vignettes CNAM de l'orchestrateur sont codées en dur (P001 à P003).

## Contrats d'API

| Service | Contrat | Fichier |
|---|---|---|
| SOAP | WSDL | `web-client/contrats/dossier-patient.wsdl` |
| REST | OpenAPI | `web-client/contrats/portail-patient.openapi.yaml` |
| GraphQL | Schéma | `web-client/contrats/dashboard.graphql` |
| gRPC | Protobuf | `web-client/contrats/telemetrie.proto` |

Ils sont affichés et téléchargeables dans l'onglet « Contrats d'API » de la console (médecin et admin). Ce sont des copies : si un service change, recopier son contrat (le WSDL se régénère avec `http://localhost:8001/?wsdl`).

## Prise de rendez-vous et agenda des médecins

- Le patient choisit un médecin en activité (`GET /api/rest/medecins`), puis un créneau libre de ce médecin (`GET /api/rest/creneaux?medecinId=M002`). Un médecin inactif (ex. M004) n'est jamais proposé et ses créneaux sont refusés (400).
- Les comptes médecins portent un identifiant médecin (M001 `medecin`, M002 `medecin2`, M003 `medecin3`). L'auth-service le met dans le jeton, la gateway le transmet à l'API REST dans `X-Medecin-Id`.
- `GET /api/rest/rendez-vous` renvoie : au patient ses rendez-vous, au médecin ceux de son agenda uniquement (le rendez-vous d'un autre médecin répond 404), à l'admin tous. L'onglet « Rendez-vous » de la console s'actualise toutes les 8 secondes.
- Le médecin consulte mais ne modifie pas ni n'annule les rendez-vous (403).
