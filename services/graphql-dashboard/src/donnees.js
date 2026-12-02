module.exports = {
  patients: [
    { id: "P001", nom: "Mansour", prenom: "Sami", age: 67, service: "cardiologie", pathologie: "insuffisance cardiaque", niveauRisque: "ELEVE" },
    { id: "P002", nom: "Gharbi", prenom: "Leila", age: 54, service: "pneumologie", pathologie: "BPCO", niveauRisque: "MOYEN" },
    { id: "P003", nom: "Jlassi", prenom: "Karim", age: 72, service: "cardiologie", pathologie: "hypertension", niveauRisque: "MOYEN" },
  ],
  constantes: [
    { idPatient: "P001", horodatage: "2026-12-01T08:00:00Z", frequenceCardiaque: 88, spo2: 95, temperature: 36.9, chute: false },
  ],
  alertes: [],
  traitements: [
    { idPatient: "P001", medicament: "Bisoprolol", posologie: "5 mg par jour" },
    { idPatient: "P002", medicament: "Salbutamol", posologie: "2 bouffées si besoin" },
  ],
  soins: [
    { idPatient: "P001", date: "2026-10-12", type: "consultation", description: "Contrôle cardiologique", medecin: "Dr Ben Salah" },
    { idPatient: "P001", date: "2026-11-03", type: "examen", description: "Échographie cardiaque", medecin: "Dr Ben Salah" },
    { idPatient: "P001", date: "2026-11-20", type: "consultation", description: "Ajustement du traitement", medecin: "Dr Ben Salah" },
  ],
  fiches: [],
};