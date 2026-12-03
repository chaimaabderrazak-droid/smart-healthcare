"""API REST : portail patient (données fictives, en mémoire)."""
from datetime import datetime
from threading import Lock
from typing import Literal, Optional

from fastapi import Depends, FastAPI, Header, HTTPException, Response
from pydantic import BaseModel, Field

app = FastAPI(
    title="API REST - Portail Patient", version="1.0.0",
    description="Les requêtes arrivent par la gateway, qui authentifie l'utilisateur et ajoute les en-têtes "
    "X-Role et X-Patient-Id. Un patient n'accède qu'à ses propres données (403 sinon).")
verrou = Lock()  # évite deux réservations simultanées du même créneau

PATIENTS = {
    "P001": {"id": "P001", "nom": "Patient Un", "telephone": "20000001", "email": "p1@example.com", "adresse": "Tunis"},
    "P002": {"id": "P002", "nom": "Patient Deux", "telephone": "20000002", "email": "p2@example.com", "adresse": "Sousse"},
    "P003": {"id": "P003", "nom": "Patient Trois", "telephone": "20000003", "email": "p3@example.com", "adresse": "Sfax"},
}
CRENEAUX = {
    i: {"id": i, "medecin": medecin, "debut": datetime.fromisoformat(debut), "urgence": urgence}
    for i, medecin, debut, urgence in [
        (1, "Dr A", "2027-01-11T09:00:00", False),
        (2, "Dr A", "2027-01-11T09:30:00", False),
        (3, "Dr B", "2027-01-12T10:00:00", False),
        (4, "Urgences", "2027-01-11T08:00:00", True),
        (5, "Urgences", "2027-01-11T08:15:00", True),
    ]
}
PRESCRIPTIONS = {
    "P001": [{"id": 1, "date": "2026-11-10", "medecin": "Dr A", "medicament": "Médicament fictif A", "posologie": "Exemple"}],
}
RENDEZ_VOUS: dict = {}
AMBULANCES: dict = {}


class Creneau(BaseModel):
    id: int
    medecin: str
    debut: datetime
    urgence: bool


class RendezVousCreation(BaseModel):
    patientId: str
    creneauId: int
    motif: str = Field(min_length=3)


class RendezVousModification(BaseModel):
    creneauId: int
    motif: str = Field(min_length=3)


class RendezVous(RendezVousCreation):
    id: int


class Profil(BaseModel):
    id: str
    nom: str
    telephone: str
    email: str
    adresse: str


class ProfilModification(BaseModel):
    telephone: Optional[str] = Field(None, pattern=r"^\d{8}$")
    email: Optional[str] = Field(None, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    adresse: Optional[str] = Field(None, min_length=2)


class Prescription(BaseModel):
    id: int
    date: str
    medecin: str
    medicament: str
    posologie: str


class DemandeUrgence(BaseModel):
    patientId: str
    motif: str = Field(min_length=3)


class Ambulance(DemandeUrgence):
    id: int
    adresse: str
    statut: Literal["envoyee"]


ROLES = {"patient", "medecin", "admin", "service"}


def utilisateur(x_role: Optional[str] = Header(None, include_in_schema=False),
                x_patient_id: Optional[str] = Header(None, include_in_schema=False)):
    """Identité fournie par la gateway (jamais par le client) ; 'service' = autre microservice."""
    if x_role not in ROLES or (x_role == "patient" and not x_patient_id):
        raise HTTPException(401, "Authentification requise")
    return {"role": x_role, "patientId": x_patient_id}


def autoriser(user, patient_id):
    if user["role"] == "patient" and user["patientId"] != patient_id:
        raise HTTPException(403, "Accès refusé : ce dossier n'est pas le vôtre")


def patient_ou_404(patient_id):
    if patient_id not in PATIENTS:
        raise HTTPException(404, "Patient introuvable")
    return PATIENTS[patient_id]


def rdv_ou_404(rdv_id, user):
    rdv = RENDEZ_VOUS.get(rdv_id)
    # le rendez-vous d'un autre patient est présenté comme introuvable
    if rdv is None or (user["role"] == "patient" and rdv["patientId"] != user["patientId"]):
        raise HTTPException(404, "Rendez-vous introuvable")
    return rdv


def est_libre(creneau_id, sauf_rdv=None):
    return all(r["creneauId"] != creneau_id or r["id"] == sauf_rdv for r in RENDEZ_VOUS.values())


def verifier_creneau(creneau_id, sauf_rdv=None):
    if creneau_id not in CRENEAUX:
        raise HTTPException(404, "Créneau introuvable")
    if not est_libre(creneau_id, sauf_rdv):
        raise HTTPException(409, "Créneau déjà réservé")


def creer_rdv(patient_id, creneau_id, motif):
    rdv_id = max(RENDEZ_VOUS, default=0) + 1
    RENDEZ_VOUS[rdv_id] = {"id": rdv_id, "patientId": patient_id, "creneauId": creneau_id, "motif": motif}
    return RENDEZ_VOUS[rdv_id]


@app.get("/health")
def health():
    return {"status": "ok"}


def liste_creneaux(urgence):
    return [c for c in CRENEAUX.values() if c["urgence"] == urgence and est_libre(c["id"])]


@app.get("/creneaux", response_model=list[Creneau])
def creneaux_disponibles(urgence: bool = False, user=Depends(utilisateur)):
    return liste_creneaux(urgence)


@app.get("/rendez-vous", response_model=list[RendezVous])
def lister_rdv(patientId: Optional[str] = None, user=Depends(utilisateur)):
    if user["role"] == "patient":
        autoriser(user, patientId or user["patientId"])
        patientId = user["patientId"]
    return [r for r in RENDEZ_VOUS.values() if patientId is None or r["patientId"] == patientId]


@app.post("/rendez-vous", response_model=RendezVous, status_code=201)
def ajouter_rdv(data: RendezVousCreation, user=Depends(utilisateur)):
    autoriser(user, data.patientId)
    with verrou:
        patient_ou_404(data.patientId)
        verifier_creneau(data.creneauId)
        if CRENEAUX[data.creneauId]["urgence"]:
            raise HTTPException(400, "Créneau réservé aux urgences")
        return creer_rdv(data.patientId, data.creneauId, data.motif)


@app.get("/rendez-vous/{rdv_id}", response_model=RendezVous)
def lire_rdv(rdv_id: int, user=Depends(utilisateur)):
    return rdv_ou_404(rdv_id, user)


@app.put("/rendez-vous/{rdv_id}", response_model=RendezVous)
def modifier_rdv(rdv_id: int, data: RendezVousModification, user=Depends(utilisateur)):
    with verrou:
        rdv = rdv_ou_404(rdv_id, user)
        verifier_creneau(data.creneauId, sauf_rdv=rdv_id)
        if CRENEAUX[data.creneauId]["urgence"] != CRENEAUX[rdv["creneauId"]]["urgence"]:
            raise HTTPException(400, "Changement de type de créneau interdit")
        rdv.update(creneauId=data.creneauId, motif=data.motif)
        return rdv


@app.delete("/rendez-vous/{rdv_id}", status_code=204)
def annuler_rdv(rdv_id: int, user=Depends(utilisateur)):
    with verrou:
        rdv_ou_404(rdv_id, user)
        del RENDEZ_VOUS[rdv_id]
    return Response(status_code=204)


@app.get("/patients/{patient_id}", response_model=Profil)
def lire_profil(patient_id: str, user=Depends(utilisateur)):
    autoriser(user, patient_id)
    return patient_ou_404(patient_id)


@app.patch("/patients/{patient_id}", response_model=Profil)
def modifier_profil(patient_id: str, data: ProfilModification, user=Depends(utilisateur)):
    autoriser(user, patient_id)
    patient = patient_ou_404(patient_id)
    patient.update(data.model_dump(exclude_none=True))
    return patient


@app.get("/patients/{patient_id}/prescriptions", response_model=list[Prescription])
def historique_prescriptions(patient_id: str, user=Depends(utilisateur)):
    autoriser(user, patient_id)
    patient_ou_404(patient_id)
    return PRESCRIPTIONS.get(patient_id, [])


@app.post("/urgences/rendez-vous", response_model=RendezVous, status_code=201)
def reserver_urgence(data: DemandeUrgence, user=Depends(utilisateur)):
    autoriser(user, data.patientId)
    with verrou:
        patient_ou_404(data.patientId)
        libres = sorted(liste_creneaux(urgence=True), key=lambda c: c["debut"])
        if not libres:
            raise HTTPException(409, "Aucun créneau d'urgence disponible")
        return creer_rdv(data.patientId, libres[0]["id"], data.motif)


@app.post("/urgences/ambulances", response_model=Ambulance, status_code=201)
def envoyer_ambulance(data: DemandeUrgence, user=Depends(utilisateur)):
    """Simulation : aucune ambulance réelle n'est contactée."""
    autoriser(user, data.patientId)
    with verrou:
        patient = patient_ou_404(data.patientId)
        num = len(AMBULANCES) + 1
        AMBULANCES[num] = {"id": num, "patientId": data.patientId, "motif": data.motif,
                           "adresse": patient["adresse"], "statut": "envoyee"}
        return AMBULANCES[num]
