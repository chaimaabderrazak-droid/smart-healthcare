import telemetrie_pb2 as pb
from seuils import analyser

def mesure(**k):
    base = dict(id_patient="P001", frequence_cardiaque=75, spo2=97, temperature=36.8, chute=False)
    base.update(k)
    return pb.Mesure(**base)

def test_normale():      assert analyser(mesure()) == (None, None)
def test_tachycardie():  assert analyser(mesure(frequence_cardiaque=170))[0] == pb.CRITIQUE
def test_bradycardie():  assert analyser(mesure(frequence_cardiaque=35))[0] == pb.CRITIQUE
def test_spo2():         assert analyser(mesure(spo2=85))[0] == pb.CRITIQUE
def test_chute():        assert analyser(mesure(chute=True))[0] == pb.CRITIQUE
def test_fievre():       assert analyser(mesure(temperature=40.2))[0] == pb.HAUTE