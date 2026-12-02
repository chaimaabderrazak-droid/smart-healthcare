import grpc, os, random, time
import telemetrie_pb2 as pb
import telemetrie_pb2_grpc as rpc

HOTE = os.getenv("GRPC_HOST", "localhost:50051")
ID = os.getenv("ID_PATIENT", "P001")
MODE = os.getenv("MODE", "aleatoire")

def mesure(critique=False):
    m = pb.Mesure(id_patient=ID, horodatage=int(time.time() * 1000),
                  frequence_cardiaque=random.randint(60, 100), spo2=random.randint(94, 99),
                  temperature=round(random.uniform(36.2, 37.5), 1), chute=False)
    if critique:
        cas = random.choice(["fc", "spo2", "chute"])
        if cas == "fc":
            m.frequence_cardiaque = random.randint(160, 190)
        elif cas == "spo2":
            m.spo2 = random.randint(80, 88)
        else:
            m.chute = True
    return m

def flux():
    i = 0
    while True:
        i += 1
        if MODE == "critique":
            critique = (i % 9 == 0)
        elif MODE == "aleatoire":
            critique = random.random() < 0.05
        else:
            critique = False
        yield mesure(critique)
        time.sleep(1)

if __name__ == "__main__":
    while True:
        try:
            print(f"Capteur {ID} -> {HOTE} (mode {MODE})")
            rpc.TelemetrieStub(grpc.insecure_channel(HOTE)).StreamConstantes(flux())
        except grpc.RpcError as e:
            print("Serveur indisponible, nouvel essai dans 3 s :", e.code())
            time.sleep(3)