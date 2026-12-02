"""Service SOAP : dossier patient et assurance (données fictives, en mémoire)."""
import uuid
from datetime import date
from wsgiref.simple_server import make_server

from spyne import (Application, Array, Boolean, ComplexModel, Date, Fault,
                   Integer, ServiceBase, Unicode, rpc)
from spyne.protocol.soap import Soap11
from spyne.server.wsgi import WsgiApplication

NS = "http://smarthealthcare.tn/dossier-patient"

# Données de démonstration : les codes, tarifs et taux sont fictifs.
PATIENTS = {
    "P001": {"vignette": "CNAM-1001", "actif": True, "regime": "APCI"},
    "P002": {"vignette": "CNAM-1002", "actif": True, "regime": "ORDINAIRE"},
    "P003": {"vignette": "CNAM-1003", "actif": False, "regime": "ORDINAIRE"},
}
TAUX = {"APCI": 80, "ORDINAIRE": 50}
TARIFS = {"C": 30000, "CS": 45000, "K": 3000}  # en millimes, par unité
FEUILLES = []


class Droits(ComplexModel):
    __namespace__ = NS
    patientId = Unicode
    couvert = Boolean
    regime = Unicode
    tauxRemboursement = Integer


class FeuilleSoins(ComplexModel):
    __namespace__ = NS
    numero = Unicode
    patientId = Unicode
    codeActe = Unicode
    coefficient = Integer
    dateActe = Date
    montantMillimes = Integer
    rembourseMillimes = Integer


class Comparaison(ComplexModel):
    __namespace__ = NS
    tauxPatient1 = Integer
    tauxPatient2 = Integer
    differenceTaux = Integer


def trouver_patient(patient_id):
    if patient_id not in PATIENTS:
        raise Fault("Client.PatientInconnu", "Patient introuvable")
    return PATIENTS[patient_id]


def droits(patient_id, code_acte):
    patient = trouver_patient(patient_id)
    if code_acte not in TARIFS:
        raise Fault("Client.ActeInconnu", "Code acte inconnu (C, CS ou K)")
    couvert = patient["actif"]
    return Droits(patientId=patient_id, couvert=couvert, regime=patient["regime"],
                  tauxRemboursement=TAUX[patient["regime"]] if couvert else 0)


class DossierPatientService(ServiceBase):
    @rpc(Unicode(min_occurs=1, nillable=False), Unicode(min_occurs=1, nillable=False),
         Unicode(min_occurs=1, nillable=False), _returns=Droits)
    def verifierDroitsCNAM(ctx, patientId, codeVignette, codeActe):
        if trouver_patient(patientId)["vignette"] != codeVignette:
            raise Fault("Client.VignetteInvalide", "Vignette CNAM incorrecte")
        return droits(patientId, codeActe)

    @rpc(Unicode(min_occurs=1, nillable=False), Unicode(min_occurs=1, nillable=False),
         Integer(min_occurs=1, nillable=False), _returns=FeuilleSoins)
    def emettreFeuilleDeSoins(ctx, patientId, codeActe, coefficient):
        d = droits(patientId, codeActe)
        if not d.couvert:
            raise Fault("Client.NonCouvert", "Droits CNAM inactifs")
        if coefficient is None or not 1 <= coefficient <= 500:
            raise Fault("Client.CoefficientInvalide", "Coefficient entre 1 et 500")
        montant = TARIFS[codeActe] * coefficient
        feuille = FeuilleSoins(
            numero="FS-" + uuid.uuid4().hex, patientId=patientId, codeActe=codeActe,
            coefficient=coefficient, dateActe=date.today(), montantMillimes=montant,
            rembourseMillimes=montant * d.tauxRemboursement // 100)
        FEUILLES.append(feuille)
        return feuille

    @rpc(Unicode(min_occurs=1, nillable=False), _returns=Array(FeuilleSoins))
    def consulterHistorique(ctx, patientId):
        trouver_patient(patientId)
        return [f for f in FEUILLES if f.patientId == patientId]

    @rpc(Unicode(min_occurs=1, nillable=False), Unicode(min_occurs=1, nillable=False),
         _returns=Comparaison)
    def comparerGaranties(ctx, patientId1, patientId2):
        def taux(pid):
            p = trouver_patient(pid)
            return TAUX[p["regime"]] if p["actif"] else 0
        t1, t2 = taux(patientId1), taux(patientId2)
        return Comparaison(tauxPatient1=t1, tauxPatient2=t2, differenceTaux=t1 - t2)


application = Application([DossierPatientService], tns=NS,
                          in_protocol=Soap11(validator="lxml"),
                          out_protocol=Soap11())
wsgi_app = WsgiApplication(application)

if __name__ == "__main__":
    print("Service SOAP : http://localhost:8001/?wsdl", flush=True)
    make_server("0.0.0.0", 8001, wsgi_app).serve_forever()
