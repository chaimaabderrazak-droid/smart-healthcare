# Architecture

| Composant | Protocole | Port interne | Dossier |
|---|---|---|---|
| Dossier patient et assurance | SOAP | 8001 | services/soap-dossier-patient |
| Portail patient et rendez-vous | REST | 8002 | services/rest-portail-patient |
| Tableau de bord médical | GraphQL | 8003 | services/graphql-dashboard |
| Télémétrie et alertes | gRPC | 50051 | services/grpc-telemetrie |
| Orchestrateur (workflow d'urgence) | HTTP (journal) | 8004 | orchestrator |
| Capteur IoT simulé | client gRPC | | iot-simulator |
| API Gateway (Nginx) | HTTP | 8090 (hôte) | api-gateway |
| Client web | HTTP | via la gateway | web-client |

Seule la gateway est exposée : http://localhost:8090

Routes de la gateway : `/api/soap/`, `/api/rest/`, `/api/graphql/`, `/api/orchestrateur/`, et `/` pour le client web.

## Workflow d'urgence (orchestrateur)
1. Le capteur envoie des mesures en flux au service gRPC, qui détecte les dépassements de seuils.
2. L'orchestrateur, abonné aux alertes gRPC, reçoit l'alerte.
3. SOAP : `verifierDroitsCNAM` (couverture et taux de remboursement).
4. REST : alerte CRITIQUE, envoi d'une ambulance (simulation) ; autre alerte, réservation d'un créneau d'urgence, avec repli sur l'ambulance s'il n'y en a plus.
5. GraphQL : mutation `creerFicheIntervention`, affichée dans l'onglet « Tableau de bord ».

Une étape en échec n'interrompt pas les suivantes : la fiche est créée avec « droits non confirmés » ou « prise en charge manuelle ». Le détail de chaque étape est dans `GET /api/orchestrateur/journal`.

## Lancer
    docker compose up --build

Le capteur tourne en mode `critique` (une mesure critique environ toutes les 9 s). Modifier `MODE` dans `docker-compose.yml` : `aleatoire` ou `normal`.

## Documentation des interfaces
- SOAP : `http://localhost:8001/?wsdl` (port non publié ; via `docker compose exec`)
- REST : `services/rest-portail-patient/openapi.yaml`
- GraphQL : `services/graphql-dashboard/schema.graphql`
- gRPC : `services/grpc-telemetrie/proto/telemetrie.proto`

## Limites connues
Données fictives en mémoire, perdues au redémarrage. Pas d'authentification. Les vignettes CNAM de l'orchestrateur sont codées en dur (P001 à P003).
