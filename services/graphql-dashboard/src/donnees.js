// Données de démonstration (fictives).
// Les 24 dernières heures de mesures et d'alertes sont générées à chaque démarrage ;
// les alertes envoyées ensuite par l'orchestrateur s'y ajoutent via creerFicheIntervention.
const H = 3600 * 1000;
const maintenant = Date.now();
const instant = (heures) => new Date(maintenant - heures * H).toISOString();

// générateur pseudo-aléatoire reproductible (mêmes courbes à chaque démarrage)
function generateur(graine) {
  let a = graine;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const patients = [
  { id: "P001", nom: "Mansour", prenom: "Sami", age: 67, service: "cardiologie", pathologie: "insuffisance cardiaque", niveauRisque: "ELEVE" },
  { id: "P002", nom: "Gharbi", prenom: "Leila", age: 54, service: "pneumologie", pathologie: "BPCO", niveauRisque: "MOYEN" },
  { id: "P003", nom: "Jlassi", prenom: "Karim", age: 72, service: "cardiologie", pathologie: "hypertension", niveauRisque: "MOYEN" },
  { id: "P004", nom: "Ben Amor", prenom: "Mariem", age: 61, service: "diabétologie", pathologie: "diabète de type 2", niveauRisque: "FAIBLE" },
  { id: "P005", nom: "Trabelsi", prenom: "Hatem", age: 78, service: "pneumologie", pathologie: "fibrose pulmonaire", niveauRisque: "ELEVE" },
  { id: "P006", nom: "Chaabane", prenom: "Nour", age: 45, service: "diabétologie", pathologie: "diabète de type 1", niveauRisque: "FAIBLE" },
  { id: "P007", nom: "Dridi", prenom: "Mohamed", age: 69, service: "cardiologie", pathologie: "fibrillation auriculaire", niveauRisque: "MOYEN" },
  { id: "P008", nom: "Hamdi", prenom: "Salma", age: 58, service: "pneumologie", pathologie: "asthme sévère", niveauRisque: "MOYEN" },
  { id: "P009", nom: "Zouari", prenom: "Ali", age: 81, service: "cardiologie", pathologie: "insuffisance cardiaque", niveauRisque: "CRITIQUE" },
  { id: "P010", nom: "Bouzid", prenom: "Ines", age: 36, service: "diabétologie", pathologie: "diabète de type 2", niveauRisque: "FAIBLE" },
];

// valeurs habituelles de chaque patient : fréquence cardiaque, SpO2, température
const profils = {
  P001: [86, 96, 36.9], P002: [78, 94, 36.8], P003: [82, 97, 36.8], P004: [74, 98, 36.7],
  P005: [92, 93, 36.9], P006: [70, 98, 36.6], P007: [96, 96, 36.8], P008: [80, 95, 36.7],
  P009: [112, 92, 37.0], P010: [72, 98, 36.7],
};

// épisodes d'alerte des dernières 24 h : [patient, heures avant maintenant, type]
const TYPES = {
  tachycardie: { priorite: "CRITIQUE", motif: "Tachycardie (FC > 150 bpm)" },
  detresse: { priorite: "CRITIQUE", motif: "Détresse respiratoire (SpO2 < 90 %)" },
  fievre: { priorite: "HAUTE", motif: "Fièvre élevée (> 39,5 °C)" },
  chute: { priorite: "CRITIQUE", motif: "Chute détectée" },
};
const episodes = [
  ["P009", 3, "tachycardie"], ["P009", 7, "detresse"], ["P009", 12, "fievre"], ["P009", 17, "tachycardie"],
  ["P005", 5, "detresse"], ["P005", 9, "detresse"], ["P005", 20, "chute"],
  ["P007", 9, "tachycardie"], ["P007", 15, "tachycardie"],
  ["P001", 14, "fievre"], ["P001", 21, "chute"],
  ["P003", 6, "fievre"], ["P002", 11, "detresse"], ["P008", 18, "fievre"],
];

const constantes = [];
const alertes = [];
patients.forEach((p, n) => {
  const hasard = generateur(1000 + n);
  const [fc, spo2, temp] = profils[p.id];
  for (let h = 23; h >= 0; h--) {
    const ep = episodes.find(([id, heures]) => id === p.id && heures === h);
    const point = {
      idPatient: p.id,
      horodatage: instant(h),
      frequenceCardiaque: Math.round(fc + 6 * Math.sin(h / 3 + n) + (hasard() - 0.5) * 8),
      spo2: Math.min(100, Math.round(spo2 + (hasard() - 0.5) * 3)),
      temperature: Math.round((temp + (hasard() - 0.5) * 0.5) * 10) / 10,
      chute: false,
    };
    if (ep) {
      const type = ep[2];
      if (type === "tachycardie") point.frequenceCardiaque = 152 + Math.floor(hasard() * 16);
      if (type === "detresse") point.spo2 = 86 + Math.floor(hasard() * 4);
      if (type === "fievre") point.temperature = 39.6 + Math.round(hasard() * 6) / 10;
      if (type === "chute") point.chute = true;
      alertes.push({ id: `A-${p.id}-${h}`, idPatient: p.id, priorite: TYPES[type].priorite,
                     motif: TYPES[type].motif, horodatage: point.horodatage });
    }
    constantes.push(point);
  }
});

module.exports = {
  patients,
  constantes,
  alertes,
  traitements: [
    { idPatient: "P001", medicament: "Bisoprolol", posologie: "5 mg par jour" },
    { idPatient: "P001", medicament: "Furosémide", posologie: "40 mg le matin" },
    { idPatient: "P002", medicament: "Salbutamol", posologie: "2 bouffées si besoin" },
    { idPatient: "P003", medicament: "Amlodipine", posologie: "5 mg par jour" },
    { idPatient: "P004", medicament: "Metformine", posologie: "850 mg deux fois par jour" },
    { idPatient: "P005", medicament: "Oxygénothérapie", posologie: "2 L/min la nuit" },
    { idPatient: "P007", medicament: "Apixaban", posologie: "5 mg deux fois par jour" },
    { idPatient: "P008", medicament: "Budésonide", posologie: "2 inhalations par jour" },
    { idPatient: "P009", medicament: "Furosémide", posologie: "80 mg le matin" },
    { idPatient: "P009", medicament: "Bisoprolol", posologie: "2,5 mg par jour" },
  ],
  soins: [
    { idPatient: "P001", date: "2026-10-12", type: "consultation", description: "Contrôle cardiologique", medecin: "Dr Ben Salah" },
    { idPatient: "P001", date: "2026-11-03", type: "examen", description: "Échographie cardiaque", medecin: "Dr Ben Salah" },
    { idPatient: "P001", date: "2026-11-20", type: "consultation", description: "Ajustement du traitement", medecin: "Dr Ben Salah" },
    { idPatient: "P005", date: "2026-11-08", type: "examen", description: "Scanner thoracique", medecin: "Dr Ben Salah" },
    { idPatient: "P005", date: "2026-11-25", type: "consultation", description: "Bilan respiratoire", medecin: "Dr Ben Salah" },
    { idPatient: "P009", date: "2026-11-15", type: "consultation", description: "Suivi de l'insuffisance cardiaque", medecin: "Dr Ben Salah" },
    { idPatient: "P009", date: "2026-11-28", type: "examen", description: "Électrocardiogramme", medecin: "Dr Ben Salah" },
    { idPatient: "P002", date: "2026-11-10", type: "consultation", description: "Spirométrie de contrôle", medecin: "Dr Ben Salah" },
  ],
  fiches: [],
};
