// Tous les appels passent par l'API Gateway (même origine, donc pas de CORS).
const REST = "/api/rest";
const SOAP = "/api/soap/";
const NS = "http://smarthealthcare.tn/dossier-patient";
const $ = (s) => document.querySelector(s);
const patient = () => $("#patient").value;
let rdvEnModification = null;

function afficher(texte, erreur = false) {
  const m = $("#message");
  m.textContent = texte;
  m.classList.toggle("erreur", erreur);
  m.hidden = !texte;
}

async function rest(chemin, methode = "GET", corps) {
  const r = await fetch(REST + chemin, {
    method: methode,
    headers: { "Content-Type": "application/json" },
    body: corps && JSON.stringify(corps),
  });
  if (r.status === 204) return null;
  const data = await r.json().catch(() => null);
  if (!r.ok || data === null) {
    throw new Error(typeof data?.detail === "string" ? data.detail : `Erreur REST (${r.status})`);
  }
  return data;
}

const echapper = (v) => String(v).replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
const noeuds = (parent, nom) => [...parent.getElementsByTagNameNS("*", nom)];
const valeur = (parent, nom) => noeuds(parent, nom)[0]?.textContent;

async function soap(operation, params) {
  const champs = Object.entries(params).map(([k, v]) => `<t:${k}>${echapper(v)}</t:${k}>`).join("");
  const enveloppe = `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" xmlns:t="${NS}"><s:Body><t:${operation}>${champs}</t:${operation}></s:Body></s:Envelope>`;
  const r = await fetch(SOAP, { method: "POST", headers: { "Content-Type": "text/xml; charset=utf-8" }, body: enveloppe });
  const xml = new DOMParser().parseFromString(await r.text(), "text/xml");
  const faute = valeur(xml, "faultstring");
  if (faute) throw new Error(faute);
  if (!r.ok) throw new Error(`Erreur SOAP (${r.status})`);
  return xml;
}

function ligne(liste, texte, boutons = []) {
  const li = document.createElement("li");
  const span = document.createElement("span");
  span.textContent = texte; // textContent évite l'injection de HTML
  li.append(span);
  for (const [nom, action, classe] of boutons) {
    const b = document.createElement("button");
    b.textContent = nom;
    b.className = classe;
    b.onclick = () => executer(action);
    li.append(b);
  }
  $(liste).append(li);
}

async function executer(action) {
  afficher("");
  try { await action(); } catch (e) { afficher(e.message, true); }
}

// ---------- Rendez-vous ----------
// L'API ne liste que les créneaux libres : on mémorise leurs libellés.
const libelles = new Map(JSON.parse(sessionStorage.getItem("libelles") || "[]"));
const libelle = (id) => libelles.get(id) || `Créneau n° ${id}`;

async function chargerRdv() {
  const id = patient();
  const [normaux, urgents, liste] = await Promise.all([
    rest("/creneaux"), rest("/creneaux?urgence=true"), rest(`/rendez-vous?patientId=${id}`)]);
  if (id !== patient()) return;
  for (const c of [...normaux, ...urgents]) {
    libelles.set(c.id, `${c.medecin}, ${new Date(c.debut).toLocaleString("fr-FR")}`);
  }
  sessionStorage.setItem("libelles", JSON.stringify([...libelles]));

  const choix = $("#form-rdv").creneauId;
  choix.replaceChildren(...normaux.map((c) => new Option(libelle(c.id), c.id)));
  if (rdvEnModification) {
    choix.prepend(new Option(`${libelle(rdvEnModification.creneauId)} (actuel)`, rdvEnModification.creneauId));
    choix.value = rdvEnModification.creneauId;
  }
  $("#liste-rdv").replaceChildren();
  if (!liste.length) ligne("#liste-rdv", "Aucun rendez-vous.");
  for (const r of liste) {
    const boutons = [["Annuler", async () => {
      if (!confirm("Annuler ce rendez-vous ?")) return;
      await rest(`/rendez-vous/${r.id}`, "DELETE");
      finModification();
      await chargerRdv();
      afficher("Rendez-vous annulé.");
    }, "danger"]];
    // les créneaux 4 et 5 sont ceux des urgences : annulation seulement
    if (![4, 5].includes(r.creneauId)) {
      boutons.unshift(["Modifier", async () => {
        rdvEnModification = r;
        $("#titre-rdv").textContent = "Modifier le rendez-vous";
        $("#abandon").hidden = false;
        $("#form-rdv").motif.value = r.motif;
        await chargerRdv();
      }, "secondaire"]);
    }
    ligne("#liste-rdv", `${libelle(r.creneauId)} : ${r.motif}`, boutons);
  }
}

function finModification() {
  rdvEnModification = null;
  $("#form-rdv").reset();
  $("#titre-rdv").textContent = "Prendre un rendez-vous";
  $("#abandon").hidden = true;
}

$("#abandon").onclick = () => executer(async () => { finModification(); await chargerRdv(); });

$("#form-rdv").onsubmit = (e) => {
  e.preventDefault();
  executer(async () => {
    const f = e.target;
    const corps = { creneauId: Number(f.creneauId.value), motif: f.motif.value };
    if (rdvEnModification) await rest(`/rendez-vous/${rdvEnModification.id}`, "PUT", corps);
    else await rest("/rendez-vous", "POST", { ...corps, patientId: patient() });
    finModification();
    await chargerRdv();
    afficher("Rendez-vous enregistré.");
  });
};

// ---------- Profil ----------
async function chargerProfil() {
  const id = patient();
  $("#form-profil").reset();
  $("#liste-ordonnances").replaceChildren();
  const [p, ordonnances] = await Promise.all([rest(`/patients/${id}`), rest(`/patients/${id}/prescriptions`)]);
  if (id !== patient()) return;
  const f = $("#form-profil");
  for (const champ of ["telephone", "email", "adresse"]) f[champ].value = p[champ];
  $("#liste-ordonnances").replaceChildren();
  if (!ordonnances.length) ligne("#liste-ordonnances", "Aucune ordonnance.");
  for (const o of ordonnances) ligne("#liste-ordonnances", `${o.date}, ${o.medecin} : ${o.medicament} (${o.posologie})`);
}

$("#form-profil").onsubmit = (e) => {
  e.preventDefault();
  executer(async () => {
    await rest(`/patients/${patient()}`, "PATCH", Object.fromEntries(new FormData(e.target)));
    afficher("Profil mis à jour.");
  });
};

// ---------- Assurance (SOAP) ----------
const dinars = (millimes) => `${(millimes / 1000).toFixed(3)} DT`;

async function chargerFeuilles() {
  const id = patient();
  const xml = await soap("consulterHistorique", { patientId: id });
  if (id !== patient()) return;
  $("#liste-feuilles").replaceChildren();
  const feuilles = noeuds(xml, "FeuilleSoins");
  if (!feuilles.length) ligne("#liste-feuilles", "Aucune feuille de soins.");
  for (const f of feuilles) {
    ligne("#liste-feuilles", `${valeur(f, "dateActe")}, acte ${valeur(f, "codeActe")} x ${valeur(f, "coefficient")} : ${dinars(valeur(f, "montantMillimes"))}, remboursé ${dinars(valeur(f, "rembourseMillimes"))}`);
  }
}

$("#form-cnam").onsubmit = (e) => {
  e.preventDefault();
  const f = e.target;
  const choix = e.submitter.value;
  $("#resultat-cnam").textContent = "";
  executer(async () => {
    const id = patient();
    // La vignette est vérifiée avant les deux actions
    const droits = await soap("verifierDroitsCNAM", { patientId: id, codeVignette: f.codeVignette.value, codeActe: f.codeActe.value });
    if (choix === "droits") {
      $("#resultat-cnam").textContent = valeur(droits, "couvert") === "true"
        ? `Couvert, régime ${valeur(droits, "regime")}, taux ${valeur(droits, "tauxRemboursement")} %.`
        : "Patient non couvert.";
      return;
    }
    await soap("emettreFeuilleDeSoins", { patientId: id, codeActe: f.codeActe.value, coefficient: f.coefficient.value });
    await chargerFeuilles();
    afficher("Feuille de soins émise.");
  });
};

$("#form-comparer").onsubmit = (e) => {
  e.preventDefault();
  $("#resultat-comparer").textContent = "";
  executer(async () => {
    const id = patient(), autre = e.target.autre.value;
    const x = await soap("comparerGaranties", { patientId1: id, patientId2: autre });
    $("#resultat-comparer").textContent = `${id} : ${valeur(x, "tauxPatient1")} %, ${autre} : ${valeur(x, "tauxPatient2")} %, écart : ${valeur(x, "differenceTaux")} points.`;
  });
};

// ---------- Urgence ----------
$("#form-urgence").onsubmit = (e) => {
  e.preventDefault();
  const type = e.submitter.value;
  executer(async () => {
    const r = await rest(`/urgences/${type}`, "POST", { patientId: patient(), motif: e.target.motif.value });
    e.target.reset();
    afficher(type === "ambulances" ? `Ambulance envoyée (simulation) vers : ${r.adresse}.` : `Créneau d'urgence réservé (rendez-vous n° ${r.id}).`);
  });
};

// ---------- Navigation ----------
const chargeurs = { rdv: chargerRdv, profil: chargerProfil, cnam: chargerFeuilles, urgence: async () => {} };
let onglet = "rdv";

function ouvrir(nom) {
  onglet = nom;
  for (const s of document.querySelectorAll("main section")) s.hidden = s.id !== nom;
  for (const b of document.querySelectorAll("nav button")) b.classList.toggle("actif", b.dataset.tab === nom);
  executer(chargeurs[nom]);
}

for (const b of document.querySelectorAll("nav button")) b.onclick = () => ouvrir(b.dataset.tab);
$("#patient").onchange = () => {
  finModification();
  for (const f of document.querySelectorAll("main form")) f.reset();
  for (const s of ["#resultat-cnam", "#resultat-comparer"]) $(s).textContent = "";
  for (const s of ["#liste-rdv", "#liste-feuilles"]) $(s).replaceChildren();
  ouvrir(onglet);
};
ouvrir("rdv");
