// Tous les appels passent par l'API Gateway (même origine, donc pas de CORS).
const REST = "/api/rest";
const SOAP = "/api/soap/";
const GRAPHQL = "/api/graphql/";
const ORCHESTRATEUR = "/api/orchestrateur";
const NS = "http://smarthealthcare.tn/dossier-patient";
const $ = (s) => document.querySelector(s);

let utilisateur = null;
let onglet = null;
let rdvEnModification = null;

// Chaque rôle a sa propre interface : le portail pour les patients, la console pour le personnel.
const ONGLETS = {
  patient: ["rdv", "profil", "urgence"],
  medecin: ["dashboard", "agenda", "interventions", "cnam", "contrats"],
  admin: ["dashboard", "agenda", "interventions", "cnam", "contrats"],
};

const patient = () => utilisateur?.patientId;
const patientCnam = () => $("#cnam-patient").value;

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
  controleAcces(r);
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
  controleAcces(r);
  const xml = new DOMParser().parseFromString(await r.text(), "text/xml");
  const faute = valeur(xml, "faultstring");
  if (faute) throw new Error(faute);
  if (!r.ok) throw new Error(`Erreur SOAP (${r.status})`);
  return xml;
}

async function graphql(requete, variables) {
  const r = await fetch(GRAPHQL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query: requete, variables }),
  });
  controleAcces(r);
  const data = await r.json().catch(() => null);
  if (!data || data.errors) throw new Error(data?.errors?.[0]?.message || `Erreur GraphQL (${r.status})`);
  return data.data;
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
  return li;
}

async function executer(action) {
  afficher("");
  try { await action(); } catch (e) { afficher(e.message, true); }
}

// ---------- Portail patient : rendez-vous ----------
const quand = (iso) => new Date(iso).toLocaleString("fr-FR", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

async function chargerRdv() {
  const id = patient();
  const f = $("#form-rdv");
  const medecins = await rest("/medecins");
  if (id !== patient()) return;
  // le médecin choisi est conservé quand la liste se recharge
  const choisi = medecins.some((m) => m.id === f.medecinId.value) ? f.medecinId.value : medecins[0]?.id;
  f.medecinId.replaceChildren(...medecins.map((m) => new Option(`${m.nom}, ${m.specialite}`, m.id)));
  f.medecinId.value = choisi ?? "";
  const [normaux, liste] = await Promise.all([
    choisi ? rest(`/creneaux?medecinId=${encodeURIComponent(choisi)}`) : [],
    rest(`/rendez-vous?patientId=${id}`)]);
  if (id !== patient()) return;

  f.creneauId.replaceChildren(...normaux.map((c) => new Option(quand(c.debut), c.id)));
  if (!normaux.length) f.creneauId.append(new Option("Aucun créneau libre pour ce médecin", ""));
  if (rdvEnModification && rdvEnModification.medecinId === choisi) {
    f.creneauId.prepend(new Option(`${quand(rdvEnModification.debut)} (actuel)`, rdvEnModification.creneauId));
    f.creneauId.value = rdvEnModification.creneauId;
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
    // les rendez-vous d'urgence n'ont pas de médecin choisi : annulation seulement
    if (r.medecinId) {
      boutons.unshift(["Modifier", async () => {
        rdvEnModification = r;
        $("#titre-rdv").textContent = "Modifier le rendez-vous";
        $("#abandon").hidden = false;
        f.motif.value = r.motif;
        f.medecinId.value = r.medecinId;
        await chargerRdv();
      }, "secondaire"]);
    }
    ligne("#liste-rdv", `${r.medecin}, ${quand(r.debut)} : ${r.motif}`, boutons);
  }
}

$("#form-rdv").medecinId.onchange = () => executer(chargerRdv);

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

// ---------- Portail patient : profil et ordonnances ----------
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

// ---------- Portail patient : urgence ----------
$("#form-urgence").onsubmit = (e) => {
  e.preventDefault();
  const type = e.submitter.value;
  executer(async () => {
    const r = await rest(`/urgences/${type}`, "POST", { patientId: patient(), motif: e.target.motif.value });
    e.target.reset();
    afficher(type === "ambulances" ? `Ambulance envoyée (simulation) vers : ${r.adresse}.` : `Créneau d'urgence réservé (rendez-vous n° ${r.id}).`);
  });
};

// ---------- Console : assurance (SOAP) ----------
const dinars = (millimes) => `${(millimes / 1000).toFixed(3)} DT`;

async function chargerFeuilles() {
  const id = patientCnam();
  const xml = await soap("consulterHistorique", { patientId: id });
  if (id !== patientCnam()) return;
  $("#liste-feuilles").replaceChildren();
  const feuilles = noeuds(xml, "FeuilleSoins");
  if (!feuilles.length) ligne("#liste-feuilles", "Aucune feuille de soins.");
  for (const f of feuilles) {
    ligne("#liste-feuilles", `${valeur(f, "dateActe")}, acte ${valeur(f, "codeActe")} x ${valeur(f, "coefficient")} : ${dinars(valeur(f, "montantMillimes"))}, remboursé ${dinars(valeur(f, "rembourseMillimes"))}`);
  }
}

$("#cnam-patient").onchange = () => {
  $("#resultat-cnam").textContent = "";
  $("#resultat-comparer").textContent = "";
  $("#liste-feuilles").replaceChildren();
  executer(chargerFeuilles);
};

$("#form-cnam").onsubmit = (e) => {
  e.preventDefault();
  const f = e.target;
  const choix = e.submitter.value;
  $("#resultat-cnam").textContent = "";
  executer(async () => {
    const id = patientCnam();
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
    const id = patientCnam(), autre = e.target.autre.value;
    const x = await soap("comparerGaranties", { patientId1: id, patientId2: autre });
    $("#resultat-comparer").textContent = `${id} : ${valeur(x, "tauxPatient1")} %, ${autre} : ${valeur(x, "tauxPatient2")} %, écart : ${valeur(x, "differenceTaux")} points.`;
  });
};

// ---------- Console : contrats d'API ----------
const CONTRATS = [
  { fichier: "dossier-patient.wsdl", nom: "SOAP, dossier patient et CNAM", format: "WSDL", adresse: "/api/soap/", role: "Droits d'assurance, feuilles de soins, comparaison des garanties." },
  { fichier: "portail-patient.openapi.yaml", nom: "REST, portail patient", format: "OpenAPI", adresse: "/api/rest/", role: "Rendez-vous, profil, ordonnances, urgences." },
  { fichier: "dashboard.graphql", nom: "GraphQL, tableau de bord", format: "Schéma GraphQL", adresse: "/api/graphql/", role: "Patients, constantes, alertes, fiches d'intervention." },
  { fichier: "telemetrie.proto", nom: "gRPC, télémétrie", format: "Protobuf", adresse: "service interne (port 50051)", role: "Flux de mesures des capteurs et alertes." },
];
let contratsCharges = false;

async function chargerContrats() {
  if (contratsCharges) return;
  const zone = $("#liste-contrats");
  zone.replaceChildren();
  for (const c of CONTRATS) {
    const r = await fetch(`/contrats/${c.fichier}`);
    if (!r.ok) throw new Error(`Contrat introuvable : ${c.fichier}`);
    const texte = await r.text();
    const carte = document.createElement("article");
    carte.className = "carte";
    const titre = document.createElement("h3");
    titre.textContent = `${c.nom} (${c.format})`;
    const info = document.createElement("p");
    info.className = "aide";
    info.textContent = `${c.role} Adresse : ${c.adresse}`;
    const lien = document.createElement("a");
    lien.href = `/contrats/${c.fichier}`;
    lien.download = c.fichier;
    lien.textContent = `Télécharger ${c.fichier}`;
    const details = document.createElement("details");
    details.className = "donnees";
    const resume = document.createElement("summary");
    resume.textContent = `Afficher le contrat (${texte.split("\n").length} lignes)`;
    const code = document.createElement("pre");
    code.className = "contrat";
    code.tabIndex = 0;
    code.textContent = texte;
    details.append(resume, code);
    carte.append(titre, info, lien, details);
    zone.append(carte);
  }
  contratsCharges = true;
}

// ---------- Console : agenda des rendez-vous ----------
async function chargerAgenda() {
  const liste = await rest("/rendez-vous");
  if (!utilisateur) return;
  const admin = utilisateur.role === "admin";
  $("#agenda-titre").textContent = admin ? "Tous les rendez-vous" : "Mes rendez-vous";
  $("#col-medecin").hidden = !admin;
  $("#agenda-compte").textContent = liste.length === 0 ? "Aucun rendez-vous pour le moment." :
    `${liste.length} rendez-vous, du plus proche au plus lointain. La liste se met à jour toute seule.`;
  const lignes = liste.map((r) => {
    const tr = document.createElement("tr");
    const cellules = [quand(r.debut), `${r.patientNom} (${r.patientId})`, r.motif];
    if (admin) cellules.push(r.medecin);
    for (const texte of cellules) {
      const td = document.createElement("td");
      td.textContent = texte;
      tr.append(td);
    }
    return tr;
  });
  $("#corps-agenda").replaceChildren(...lignes);
  $("#maj-agenda").textContent = `Mis à jour à ${new Date().toLocaleTimeString("fr-FR")}`;
}

// L'agenda se rafraîchit seul : un nouveau rendez-vous pris par un patient apparaît sans recharger la page
setInterval(() => {
  if (onglet === "agenda" && utilisateur) chargerAgenda().catch(() => {});
}, 8000);

// ---------- Navigation ----------
const chargeurs = {
  rdv: chargerRdv,
  profil: chargerProfil,
  urgence: async () => {},
  cnam: chargerFeuilles,
  dashboard: () => Console.dashboard(),
  interventions: () => Console.interventions(),
  contrats: chargerContrats,
  agenda: chargerAgenda,
};

function ouvrir(nom) {
  onglet = nom;
  Graphiques.cacher();
  for (const s of document.querySelectorAll("main > section")) s.hidden = s.id !== nom;
  for (const b of document.querySelectorAll("#onglets button")) {
    const actif = b.dataset.tab === nom;
    b.classList.toggle("actif", actif);
    if (actif) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  }
  executer(chargeurs[nom]);
}

for (const b of document.querySelectorAll("#onglets button")) b.onclick = () => ouvrir(b.dataset.tab);

// ---------- Authentification ----------
// Le jeton est dans un cookie HttpOnly : le JavaScript ne le voit jamais.
function controleAcces(r) {
  if (r.status === 401) {
    afficherConnexion("Session expirée, reconnectez-vous.");
    throw new Error("Session expirée, reconnectez-vous.");
  }
  if (r.status === 403 && !(r.headers.get("content-type") || "").includes("json")) {
    throw new Error("Accès refusé pour votre rôle.");
  }
}

function afficherConnexion(message) {
  if (!$("#connexion").hidden) { $("#erreur-connexion").textContent = message || ""; return; } // déjà affiché
  utilisateur = null;
  onglet = null;
  finModification();
  for (const f of document.querySelectorAll("main form")) f.reset();
  for (const l of document.querySelectorAll("main .liste")) l.replaceChildren();
  for (const s of ["#resultat-cnam", "#resultat-comparer"]) $(s).textContent = "";
  Console.reinitialiser();
  afficher("");
  $("#application").hidden = true;
  $("#session").hidden = true;
  $("#connexion").hidden = false;
  $("#erreur-connexion").textContent = message || "";
}

function demarrerSession(u) {
  utilisateur = u;
  $("#connexion").hidden = true;
  $("#application").hidden = false;
  $("#application").classList.toggle("portail", u.role === "patient");
  $("#session").hidden = false;
  $("#utilisateur").textContent = `${u.nom} (${u.role})`;
  const autorises = ONGLETS[u.role] || [];
  for (const b of document.querySelectorAll("#onglets button")) b.hidden = !autorises.includes(b.dataset.tab);
  ouvrir(autorises[0]);
}

$("#form-connexion").onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target;
  $("#erreur-connexion").textContent = "";
  try {
    const r = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: f.username.value, password: f.password.value }),
    });
    const data = await r.json().catch(() => null);
    if (!r.ok) throw new Error(typeof data?.detail === "string" ? data.detail : `Erreur de connexion (${r.status})`);
    f.reset();
    demarrerSession(data);
  } catch (err) {
    $("#erreur-connexion").textContent = err.message;
  }
};

$("#deconnexion").onclick = async () => {
  await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
  afficherConnexion("");
};

fetch("/api/auth/me")
  .then((r) => (r.ok ? r.json() : null))
  .then((u) => (u ? demarrerSession(u) : afficherConnexion("")))
  .catch(() => afficherConnexion("Service d'authentification indisponible."));
