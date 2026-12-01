"""Test rapide : pip install zeep, avec le service déjà lancé."""
from zeep import Client
from zeep.exceptions import Fault

service = Client("http://localhost:8001/?wsdl").service
print(service.verifierDroitsCNAM("P001", "CNAM-1001", "CS"))
print(service.emettreFeuilleDeSoins("P001", "K", 10))
print(service.consulterHistorique("P001"))
print(service.comparerGaranties("P001", "P002"))
for appel in (lambda: service.emettreFeuilleDeSoins("P003", "C", 1),
              lambda: service.consulterHistorique("P999")):
    try:
        appel()
    except Fault as e:
        print("Erreur attendue :", e.message)
