import grpc, queue, threading, time, uuid
from concurrent import futures
import telemetrie_pb2 as pb
import telemetrie_pb2_grpc as rpc
from seuils import analyser

abonnes = []
verrou = threading.Lock()

def publier(alerte):
    with verrou:
        for q in abonnes:
            q.put(alerte)

class Telemetrie(rpc.TelemetrieServicer):
    def StreamConstantes(self, request_iterator, context):
        n = 0
        for m in request_iterator:
            n += 1
            print(f"[{m.id_patient}] FC={m.frequence_cardiaque} SpO2={m.spo2} T={m.temperature:.1f} chute={m.chute}")
            priorite, motif = analyser(m)
            if priorite is not None:
                alerte = pb.Alerte(id_alerte=str(uuid.uuid4()), id_patient=m.id_patient,
                                   priorite=priorite, motif=motif, mesure=m,
                                   horodatage=int(time.time() * 1000))
                print(f"  >>> ALERTE {pb.Priorite.Name(priorite)} : {motif}")
                publier(alerte)
        return pb.Accuse(mesures_recues=n)

    def SubscribeAlertes(self, request, context):
        q = queue.Queue()
        with verrou:
            abonnes.append(q)
        print(f"Nouvel abonné : {request.id_abonne}")
        try:
            while context.is_active():
                try:
                    yield q.get(timeout=1)
                except queue.Empty:
                    continue
        finally:
            with verrou:
                abonnes.remove(q)

if __name__ == "__main__":
    server = grpc.server(futures.ThreadPoolExecutor(max_workers=10))
    rpc.add_TelemetrieServicer_to_server(Telemetrie(), server)
    server.add_insecure_port("[::]:50051")
    server.start()
    print("gRPC sur :50051")
    server.wait_for_termination()