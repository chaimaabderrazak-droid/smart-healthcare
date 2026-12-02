"""Test rapide (service fraîchement démarré). Aucune dépendance à installer."""
import json
from urllib.error import HTTPError
from urllib.request import Request, urlopen

BASE = "http://localhost:8002"


def appel(methode, chemin, attendu, corps=None):
    req = Request(BASE + chemin, method=methode, headers={"Content-Type": "application/json"},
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
print("Tous les tests ont réussi.")
