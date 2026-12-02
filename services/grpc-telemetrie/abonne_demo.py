import grpc  # type: ignore[reportMissingModuleSource]
import telemetrie_pb2 as pb
import telemetrie_pb2_grpc as rpc

stub = rpc.TelemetrieStub(grpc.insecure_channel("localhost:50051"))
print("En attente des alertes...")
for a in stub.SubscribeAlertes(pb.Abonnement(id_abonne="test")):
    print(f"ALERTE reçue : {pb.Priorite.Name(a.priorite)} - {a.id_patient} - {a.motif}")