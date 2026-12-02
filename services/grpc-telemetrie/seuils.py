import telemetrie_pb2 as pb

def analyser(m):
    """Retourne (priorite, motif) si un seuil est dépassé, sinon (None, None)."""
    if m.chute:
        return pb.CRITIQUE, "Chute détectée"
    if m.frequence_cardiaque > 150:
        return pb.CRITIQUE, "Tachycardie (FC > 150 bpm)"
    if m.frequence_cardiaque < 40:
        return pb.CRITIQUE, "Bradycardie (FC < 40 bpm)"
    if m.spo2 < 90:
        return pb.CRITIQUE, "Détresse respiratoire (SpO2 < 90 %)"
    if m.temperature > 39.5:
        return pb.HAUTE, "Fièvre élevée (> 39,5 °C)"
    return None, None