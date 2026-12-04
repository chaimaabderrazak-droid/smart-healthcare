"""Test rapide (service fraîchement démarré). Aucune dépendance à installer."""
import json
from urllib.error import HTTPError
from urllib.request import Request, urlopen

BASE = "http://localhost:8002"


ADMIN = {"X-Role": "admin"}  # en production, ces en-têtes sont ajoutés par la gateway
PATIENT1 = {"X-Role": "patient", "X-Patient-Id": "P001"}
MEDECIN1 = {"X-Role": "medecin", "X-Medecin-Id": "M001"}
MEDECIN2 = {"X-Role": "medecin", "X-Medecin-Id": "M002"}


def appel(methode, chemin, attendu, corps=None, entetes=ADMIN):
    req = Request(BASE + chemin, method=methode, headers={"Content-Type": "application/json", **entetes},
                  data=json.dumps(corps).encode() if corps else None)
    try:
        with urlopen(req) as r:
            code, texte = r.status, r.read()
    except HTTPError as e:
        code, texte = e.code, e.read()
    print("OK " if code == attendu else "ECHEC", methode, chemin, code)
    assert code == attendu, texte.decode()
    return json.loads(texte) if texte else None


rdv = {"patientId": "P001", "creneauId": 1, "motif": "Controle"}
appel("GET", "/creneaux", 200)
num = appel("POST", "/rendez-vous", 201, rdv)["id"]
appel("POST", "/rendez-vous", 409, rdv)
appel("GET", f"/rendez-vous/{num}", 200)
appel("PUT", f"/rendez-vous/{num}", 200, {"creneauId": 2, "motif": "Nouveau motif"})
appel("GET", "/rendez-vous?patientId=P001", 200)
appel("DELETE", f"/rendez-vous/{num}", 204)
appel("GET", f"/rendez-vous/{num}", 404)
appel("GET", "/patients/P001", 200)
appel("PATCH", "/patients/P001", 200, {"telephone": "22333444"})
appel("PATCH", "/patients/P001", 422, {"telephone": "abc"})
appel("GET", "/patients/P001/prescriptions", 200)
appel("GET", "/patients/P999", 404)
urgence = {"patientId": "P001", "motif": "Alerte cardiaque"}
appel("POST", "/urgences/rendez-vous", 201, urgence)
appel("POST", "/urgences/rendez-vous", 201, urgence)
appel("POST", "/urgences/rendez-vous", 409, urgence)
appel("POST", "/urgences/ambulances", 201, urgence)

# contrôles d'accès
appel("GET", "/patients/P001", 401, entetes={})
appel("GET", "/patients/P001", 200, entetes=PATIENT1)
appel("GET", "/patients/P002", 403, entetes=PATIENT1)
appel("PATCH", "/patients/P002", 403, {"telephone": "22333444"}, entetes=PATIENT1)
appel("POST", "/rendez-vous", 403, {"patientId": "P002", "creneauId": 3, "motif": "Controle"}, entetes=PATIENT1)
autre = appel("POST", "/rendez-vous", 201, {"patientId": "P002", "creneauId": 3, "motif": "Controle"})["id"]
appel("GET", f"/rendez-vous/{autre}", 404, entetes=PATIENT1)
appel("DELETE", f"/rendez-vous/{autre}", 404, entetes=PATIENT1)
appel("GET", "/rendez-vous?patientId=P002", 403, entetes=PATIENT1)
appel("POST", "/urgences/ambulances", 403, {"patientId": "P002", "motif": "Test"}, entetes=PATIENT1)

# choix du médecin et agenda
medecins = appel("GET", "/medecins", 200, entetes=PATIENT1)
assert [m["id"] for m in medecins] == ["M001", "M002", "M003"], medecins  # M004 est inactif : non proposé
creneaux_m2 = appel("GET", "/creneaux?medecinId=M002", 200, entetes=PATIENT1)
assert creneaux_m2 and all(c["medecinId"] == "M002" for c in creneaux_m2)
assert all(c["medecinId"] != "M004" for c in appel("GET", "/creneaux", 200, entetes=PATIENT1))
appel("POST", "/rendez-vous", 400, {"patientId": "P001", "creneauId": 11, "motif": "Controle"}, entetes=PATIENT1)  # médecin inactif
nouveau = appel("POST", "/rendez-vous", 201, {"patientId": "P001", "creneauId": creneaux_m2[0]["id"], "motif": "Toux"}, entetes=PATIENT1)
assert nouveau["medecinId"] == "M002" and nouveau["patientNom"] == "Patient Un"
agenda2 = appel("GET", "/rendez-vous", 200, entetes=MEDECIN2)
assert [r["id"] for r in agenda2 if r["id"] == nouveau["id"]], agenda2     # le rendez-vous apparaît chez Dr Trabelsi
agenda1 = appel("GET", "/rendez-vous", 200, entetes=MEDECIN1)
assert all(r["medecinId"] == "M001" for r in agenda1)                      # mais pas chez Dr Ben Salah
assert nouveau["id"] not in [r["id"] for r in agenda1]
appel("GET", f"/rendez-vous/{nouveau['id']}", 404, entetes=MEDECIN1)
appel("GET", f"/rendez-vous/{nouveau['id']}", 200, entetes=MEDECIN2)
appel("DELETE", f"/rendez-vous/{nouveau['id']}", 403, entetes=MEDECIN2)    # le médecin consulte, il ne modifie pas
appel("GET", "/rendez-vous", 401, entetes={"X-Role": "medecin"})           # médecin sans identifiant
print("Tous les tests ont réussi.")
