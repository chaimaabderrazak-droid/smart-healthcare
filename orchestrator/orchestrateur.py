"""Orchestrateur : prise en charge automatique d'une alerte médicale à domicile.

  1. gRPC     : réception d'une alerte critique (abonnement au flux d'alertes)
  2. SOAP     : vérification des droits d'assurance du patient
  3. REST     : créneau d'urgence, ou ambulance (simulation) si critique ou sans créneau
  4. GraphQL  : création de la fiche d'intervention affichée sur le tableau de bord

Le journal des étapes est consultable sur GET /journal (port 8004).
"""
import json
import os
import queue
import threading
import time
import traceback
import urllib.error
import urllib.request
from collections import deque
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from xml.etree import ElementTree as ET
from xml.sax.saxutils import escape

import grpc

import telemetrie_pb2 as pb
import telemetrie_pb2_grpc as rpc

GRPC_HOST = os.getenv("GRPC_HOST", "grpc-telemetrie:50051")
SOAP_URL = os.getenv("SOAP_URL", "http://soap-dossier-patient:8001/")
REST_URL = os.getenv("REST_URL", "http://rest-portail-patient:8002").rstrip("/")
GRAPHQL_URL = os.getenv("GRAPHQL_URL", "http://graphql-dashboard:8003/")
PORT = int(os.getenv("PORT", "8004"))
# une même alerte (patient + motif) n'est pas traitée deux fois pendant ce délai
COOLDOWN_S = float(os.getenv("COOLDOWN_S", "30"))

NS_SOAP = "http://smarthealthcare.tn/dossier-patient"
# Données de démonstration : mêmes vignettes que le service SOAP
VIGNETTES = {"P001": "CNAM-1001", "P002": "CNAM-1002", "P003": "CNAM-1003"}

MUTATION = """
mutation($idPatient: ID!, $alerte: AlerteInput!, $droits: Boolean!, $taux: Int, $action: String!) {
  creerFicheIntervention(idPatient: $idPatient, alerte: $alerte, droitsOuverts: $droits,
                         tauxRemboursement: $taux, action: $action) { id }
}"""

alertes = queue.Queue()
journal = deque(maxlen=50)
verrou = threading.Lock()  # protège le journal, lu par le serveur HTTP
dernieres = {}
stats = {"recues": 0, "ignorees": 0}


def maintenant():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def appeler(url, corps=None, entetes=None):
    """Retourne (code HTTP, corps) ; les erreurs réseau remontent en exception."""
    req = urllib.request.Request(url, data=corps, headers=entetes or {},
                                 method="POST" if corps is not None else "GET")
    try:
        with urllib.request.urlopen(req, timeout=5) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def texte_xml(racine, nom):
    for e in racine.iter():
        if e.tag.split("}")[-1] == nom:
            return e.text
    return None


# ---------- Étape SOAP ----------
def verifier_droits(id_patient):
    vignette = VIGNETTES.get(id_patient)
    if vignette is None:
        raise RuntimeError("vignette CNAM inconnue pour ce patient")
    champs = {"patientId": id_patient, "codeVignette": vignette, "codeActe": "CS"}
    corps = "".join(f"<t:{k}>{escape(v)}</t:{k}>" for k, v in champs.items())
    enveloppe = ('<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" '
                 f'xmlns:t="{NS_SOAP}"><s:Body><t:verifierDroitsCNAM>{corps}'
                 '</t:verifierDroitsCNAM></s:Body></s:Envelope>')
    _, reponse = appeler(SOAP_URL, enveloppe.encode(), {"Content-Type": "text/xml; charset=utf-8"})
    racine = ET.fromstring(reponse)
    faute = texte_xml(racine, "faultstring")
    if faute:
        raise RuntimeError(faute)
    if texte_xml(racine, "couvert") != "true":
        return False, None, "Droits CNAM inactifs"
    taux = int(texte_xml(racine, "tauxRemboursement"))
    return True, taux, f"Couvert, régime {texte_xml(racine, 'regime')}, taux {taux} %"


# ---------- Étape REST ----------
def prendre_en_charge(alerte):
    corps = json.dumps({"patientId": alerte.id_patient, "motif": alerte.motif}).encode()
    entetes = {"Content-Type": "application/json", "X-Role": "service"}
    prefixe = ""
    if alerte.priorite != pb.CRITIQUE:
        code, reponse = appeler(REST_URL + "/urgences/rendez-vous", corps, entetes)
        if code == 201:
            return f"Créneau d'urgence réservé (rendez-vous n° {json.loads(reponse)['id']})"
        prefixe = "Aucun créneau d'urgence, "
    code, reponse = appeler(REST_URL + "/urgences/ambulances", corps, entetes)
    if code != 201:
        raise RuntimeError(f"réponse REST {code}")
    return prefixe + f"ambulance envoyée (simulation) vers {json.loads(reponse)['adresse']}"


# ---------- Étape GraphQL ----------
def creer_fiche(alerte, droits, taux, action):
    m = alerte.mesure
    variables = {
        "idPatient": alerte.id_patient, "droits": droits, "taux": taux, "action": action,
        "alerte": {
            "id": alerte.id_alerte, "priorite": pb.Priorite.Name(alerte.priorite),
            "motif": alerte.motif,
            "horodatage": datetime.fromtimestamp(alerte.horodatage / 1000, timezone.utc).isoformat(),
            "mesure": {"frequenceCardiaque": m.frequence_cardiaque, "spo2": m.spo2,
                       "temperature": round(m.temperature, 1), "chute": m.chute},
        },
    }
    corps = json.dumps({"query": MUTATION, "variables": variables}).encode()
    _, reponse = appeler(GRAPHQL_URL, corps, {"Content-Type": "application/json"})
    donnees = json.loads(reponse)
    if donnees.get("errors"):
        raise RuntimeError(donnees["errors"][0]["message"])
    return donnees["data"]["creerFicheIntervention"]["id"]


# ---------- Workflow ----------
def traiter(alerte):
    priorite = pb.Priorite.Name(alerte.priorite)
    entree = {"id": alerte.id_alerte, "patient": alerte.id_patient, "priorite": priorite,
              "motif": alerte.motif, "date": maintenant(), "statut": "en cours", "etapes": []}
    with verrou:
        journal.appendleft(entree)

    def etape(service, fonction):
        try:
            resultat = fonction()
            ok, detail = True, resultat if isinstance(resultat, str) else resultat[-1]
        except Exception as e:  # une étape en échec ne bloque pas les suivantes
            ok, resultat, detail = False, None, f"échec : {e}"
        with verrou:
            entree["etapes"].append({"service": service, "ok": ok, "detail": detail})
        return resultat

    with verrou:
        entree["etapes"].append({"service": "gRPC", "ok": True,
                                 "detail": f"Alerte {priorite} reçue : {alerte.motif}"})
    droits = etape("SOAP", lambda: verifier_droits(alerte.id_patient))
    ouverts, taux = (droits[0], droits[1]) if droits else (False, None)
    action = etape("REST", lambda: prendre_en_charge(alerte))
    fiche = etape("GraphQL", lambda: f"Fiche d'intervention {creer_fiche(alerte, ouverts, taux, action or 'Prise en charge manuelle requise')} créée")
    with verrou:
        entree["statut"] = "terminé" if all(e["ok"] for e in entree["etapes"]) else "partiel"
    print(f"[{alerte.id_patient}] {priorite} {alerte.motif} -> {entree['statut']}", flush=True)
    return fiche


def boucle_traitement():
    while True:
        alerte = alertes.get()
        cle, instant = (alerte.id_patient, alerte.motif), time.monotonic()
        stats["recues"] += 1
        if instant - dernieres.get(cle, -1e9) < COOLDOWN_S:
            stats["ignorees"] += 1
            continue
        dernieres[cle] = instant
        try:
            traiter(alerte)
        except Exception:
            traceback.print_exc()


def ecouter_alertes():
    while True:
        try:
            print(f"Abonnement aux alertes sur {GRPC_HOST}", flush=True)
            with grpc.insecure_channel(GRPC_HOST) as canal:
                for alerte in rpc.TelemetrieStub(canal).SubscribeAlertes(pb.Abonnement(id_abonne="orchestrateur")):
                    alertes.put(alerte)
        except grpc.RpcError as e:
            print("Flux d'alertes interrompu, nouvel essai dans 3 s :", e.code(), flush=True)
        time.sleep(3)


class Api(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/journal":
            with verrou:
                corps = json.dumps(list(journal))
        elif self.path == "/health":
            corps = json.dumps({"status": "ok", **stats})
        else:
            self.send_error(404)
            return
        donnees = corps.encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(donnees)))
        self.end_headers()
        self.wfile.write(donnees)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    threading.Thread(target=boucle_traitement, daemon=True).start()
    threading.Thread(target=ecouter_alertes, daemon=True).start()
    print(f"Orchestrateur : http://localhost:{PORT}/journal", flush=True)
    ThreadingHTTPServer(("0.0.0.0", PORT), Api).serve_forever()
