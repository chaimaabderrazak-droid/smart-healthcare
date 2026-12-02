const fs = require("fs");
const path = require("path");
const { ApolloServer } = require("@apollo/server");
const { startStandaloneServer } = require("@apollo/server/standalone");
const db = require("./donnees");

const typeDefs = fs.readFileSync(path.join(__dirname, "..", "schema.graphql"), "utf8");
const duPatient = (liste, id) => liste.filter(x => x.idPatient === id);

const resolvers = {
  Query: {
    patient: (_, { id }) => db.patients.find(p => p.id === id),
    patients: (_, f) => db.patients.filter(p =>
      (!f.service || p.service === f.service) &&
      (!f.pathologie || p.pathologie === f.pathologie) &&
      (!f.niveauRisque || p.niveauRisque === f.niveauRisque)),
    fichesIntervention: () => [...db.fiches].reverse(),
  },
  Patient: {
    dernieresConstantes: (p, { limite }) => duPatient(db.constantes, p.id).slice(-limite).reverse(),
    alertesRecentes: (p, { limite }) => duPatient(db.alertes, p.id).slice(-limite).reverse(),
    traitementEnCours: p => duPatient(db.traitements, p.id),
    historiqueSoins: (p, { type }) => duPatient(db.soins, p.id).filter(s => !type || s.type === type),
    resumeSoins: p => {
      const soins = duPatient(db.soins, p.id);
      const compte = {};
      soins.forEach(s => { compte[s.type] = (compte[s.type] || 0) + 1; });
      return {
        total: soins.length,
        parType: Object.entries(compte).map(([type, nombre]) => ({ type, nombre })),
        dernierSoin: soins[soins.length - 1] || null,
      };
    },
  },
  FicheIntervention: {
    patient: f => db.patients.find(p => p.id === f.idPatient),
  },
  Mutation: {
    creerFicheIntervention: (_, { idPatient, alerte, droitsOuverts, tauxRemboursement, action }) => {
      const patient = db.patients.find(p => p.id === idPatient);
      if (!patient) throw new Error(`Patient ${idPatient} inconnu`);
      const a = { id: alerte.id, idPatient, priorite: alerte.priorite, motif: alerte.motif, horodatage: alerte.horodatage };
      db.alertes.push(a);
      if (alerte.mesure) db.constantes.push({ idPatient, horodatage: alerte.horodatage, ...alerte.mesure });
      if (alerte.priorite === "CRITIQUE") patient.niveauRisque = "CRITIQUE";
      const fiche = { id: `F${db.fiches.length + 1}`, idPatient, alerte: a, droitsOuverts,
                      tauxRemboursement, action, creeLe: new Date().toISOString() };
      db.fiches.push(fiche);
      console.log(`Fiche ${fiche.id} créée pour ${idPatient} (${action})`);
      return fiche;
    },
  },
};

startStandaloneServer(new ApolloServer({ typeDefs, resolvers }), { listen: { port: 8003, host: "0.0.0.0" } })
  .then(({ url }) => console.log(`GraphQL sur ${url}`));