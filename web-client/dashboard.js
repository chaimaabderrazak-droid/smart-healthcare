"use strict";
// Console du personnel médical : tableau de bord, dossier patient et interventions.
// Dépend de app.js (graphql, controleAcces, ORCHESTRATEUR, utilisateur, onglet) et de charts.js.
const Console = (() => {
  const H = 3600 * 1000;
  const q = (sel) => document.querySelector(sel);

  const NIVEAUX = ["CRITIQUE", "ELEVE", "MOYEN", "FAIBLE"]; // du plus grave au moins grave
  const RISQUE = {
    CRITIQUE: { cle: "critique", nom: "Critique" },
    ELEVE: { cle: "eleve", nom: "Élevé" },
    MOYEN: { cle: "moyen", nom: "Moyen" },
    FAIBLE: { cle: "faible", nom: "Faible" },
  };
  const PRIORITE = { CRITIQUE: "critique", HAUTE: "eleve", MOYENNE: "moyen" };
  const NOM_PRIORITE = { CRITIQUE: "Critique", HAUTE: "Haute", MOYENNE: "Moyenne" };

  // seuils : mêmes valeurs que le service gRPC (services/grpc-telemetrie/seuils.py)
  const VITALES = [
    { cle: "fc", champ: "frequenceCardiaque", nom: "Fréquence cardiaque", unite: "bpm", decimales: 0,
      domaine: [30, 170], bande: [60, 100], hors: (v) => v > 150 || v < 40,
      seuils: [{ v: 150, label: "150" }, { v: 40, label: "40", sens: "bas" }] },
    { cle: "spo2", champ: "spo2", nom: "Saturation en oxygène", unite: "%", decimales: 0,
      domaine: [84, 100], bande: [95, 100], hors: (v) => v < 90,
      seuils: [{ v: 90, label: "90", sens: "bas" }] },
    { cle: "temp", champ: "temperature", nom: "Température", unite: "°C", decimales: 1,
      domaine: [35, 41], bande: [36.1, 37.5], hors: (v) => v > 39.5,
      seuils: [{ v: 39.5, label: "39,5" }] },
  ];

  const REQUETE = `{
    patients { id nom prenom age service pathologie niveauRisque
      constantes: dernieresConstantes(limite: 400) { horodatage frequenceCardiaque spo2 temperature chute }
      alertes: alertesRecentes(limite: 400) { id priorite motif horodatage }
      traitementEnCours { medicament posologie }
      soins: historiqueSoins { date type description medecin } }
    fichesIntervention { id creeLe action droitsOuverts tauxRemboursement
      patient { id nom prenom } alerte { id priorite motif horodatage } } }`;

  const etat = { patients: [], fiches: [], journal: [], maj: null };
  const filtres = { service: "", risque: "" };
  let ouvert = null;

  // ---------- Utilitaires ----------
  // Les chaînes passées en enfant deviennent des nœuds texte : jamais du HTML.
  function h(tag, attrs = {}, ...enfants) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === false || v == null) continue;
      if (k === "class") e.className = v;
      else if (k.startsWith("on")) e[k] = v;
      else e.setAttribute(k, v === true ? "" : v);
    }
    for (const c of enfants.flat()) if (c != null && c !== false) e.append(c);
    return e;
  }

  const SVGNS = "http://www.w3.org/2000/svg";
  function iconeEtat(ok) {
    const svg = document.createElementNS(SVGNS, "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("width", 16);
    svg.setAttribute("height", 16);
    svg.setAttribute("aria-hidden", "true");
    const cercle = document.createElementNS(SVGNS, "circle");
    cercle.setAttribute("cx", 8);
    cercle.setAttribute("cy", 8);
    cercle.setAttribute("r", 7);
    cercle.setAttribute("class", ok ? "st-faible" : "st-critique");
    const trait = document.createElementNS(SVGNS, "path");
    trait.setAttribute("d", ok ? "M4.5 8.3 L7 10.8 L11.5 5.5" : "M5.2 5.2 L10.8 10.8 M10.8 5.2 L5.2 10.8");
    trait.setAttribute("class", "icone-trait");
    svg.append(cercle, trait);
    return svg;
  }

  const fmt = (v, d = 0) => v.toFixed(d).replace(".", ",");
  const heureCourte = (t) => new Date(t).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  const dateHeure = (t) => new Date(t).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

  function depuis(iso) {
    const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
    if (s < 60) return "à l'instant";
    if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
    if (s < 86400) return `il y a ${Math.round(s / 3600)} h`;
    return new Date(iso).toLocaleDateString("fr-FR");
  }

  function badge(cle, nom) {
    return h("span", { class: "badge" }, Graphiques.forme(cle), nom);
  }
  const badgeRisque = (niveau) => badge(RISQUE[niveau].cle, RISQUE[niveau].nom);
  const badgePriorite = (p) => badge(PRIORITE[p] || "moyen", NOM_PRIORITE[p] || p);

  function tableau(entetes, lignes) {
    return h("table", { class: "tableau-donnees" },
      h("thead", {}, h("tr", {}, entetes.map((e) => h("th", { scope: "col" }, e)))),
      h("tbody", {}, lignes.map((l) => h("tr", {}, l.map((c) => h("td", {}, String(c)))))));
  }

  const serie = (p, v, depuisT = Date.now() - 24 * H) => p.constantes
    .filter((c) => c[v.champ] != null && Date.parse(c.horodatage) >= depuisT)
    .map((c) => ({ t: Date.parse(c.horodatage), v: c[v.champ] }));

  const alertes24h = (liste) => liste.flatMap((p) => p.alertes).filter((a) => Date.parse(a.horodatage) >= Date.now() - 24 * H);
  const visibles = () => etat.patients.filter((p) =>
    (!filtres.service || p.service === filtres.service) && (!filtres.risque || p.niveauRisque === filtres.risque));

  // ---------- Données ----------
  async function charger(avecJournal) {
    const [donnees, journal] = await Promise.all([
      graphql(REQUETE),
      avecJournal
        ? fetch(`${ORCHESTRATEUR}/journal`).then((r) => {
            controleAcces(r);
            if (!r.ok) throw new Error(`Erreur orchestrateur (${r.status})`);
            return r.json();
          })
        : Promise.resolve(etat.journal),
    ]);
    const parDate = (a, b) => Date.parse(a.horodatage) - Date.parse(b.horodatage);
    etat.patients = donnees.patients.map((p) => ({ ...p, constantes: [...p.constantes].sort(parDate), alertes: [...p.alertes].sort(parDate) }));
    etat.fiches = donnees.fichesIntervention;
    etat.journal = journal;
    etat.maj = new Date();
  }

  // ---------- Tableau de bord ----------
  function peuplerFiltres() {
    const select = q("#f-service");
    const services = [...new Set(etat.patients.map((p) => p.service).filter(Boolean))].sort();
    select.replaceChildren(new Option("Tous les services", ""), ...services.map((s) => new Option(s, s)));
    select.value = services.includes(filtres.service) ? filtres.service : "";
    filtres.service = select.value;
    q("#f-risque").value = filtres.risque;
  }

  function tranches(liste) {
    const fin = Date.now();
    const debut = fin - 24 * H;
    const seaux = Array.from({ length: 12 }, (_, i) => ({
      debut: debut + i * 2 * H, critique: 0, autres: 0, parPriorite: { CRITIQUE: 0, HAUTE: 0, MOYENNE: 0 } }));
    for (const a of alertes24h(liste)) {
      const i = Math.min(11, Math.floor((Date.parse(a.horodatage) - debut) / (2 * H)));
      seaux[i].parPriorite[a.priorite] = (seaux[i].parPriorite[a.priorite] || 0) + 1;
      seaux[i][a.priorite === "CRITIQUE" ? "critique" : "autres"]++;
    }
    return seaux;
  }

  function tuile(libelle, valeur, mini) {
    return h("div", { class: "tuile" }, h("span", { class: "tuile-libelle" }, libelle),
      h("div", { class: "tuile-valeur" }, h("strong", {}, valeur), mini));
  }

  function dessinerResume(liste, seaux) {
    const urgents = liste.filter((p) => p.niveauRisque === "CRITIQUE" || p.niveauRisque === "ELEVE").length;
    const ids = new Set(liste.map((p) => p.id));
    const fiches = etat.fiches.filter((f) => ids.has(f.patient.id));
    const comptes = seaux.map((s) => s.critique + s.autres);
    q("#resume").replaceChildren(
      h("div", { class: "hero" },
        h("span", { class: "hero-valeur" }, String(urgents)),
        h("div", {}, h("strong", {}, urgents > 1 ? "patients à surveiller en priorité" : "patient à surveiller en priorité"),
          h("span", { class: "aide" }, "Risque élevé ou critique"))),
      tuile("Patients suivis", String(liste.length)),
      tuile("Alertes sur 24 h", String(comptes.reduce((a, b) => a + b, 0)), Graphiques.etincelle(comptes, { domaine: [0, Math.max(1, ...comptes)] })),
      tuile("Interventions déclenchées", String(fiches.length)),
      tuile("Ambulances envoyées", String(fiches.filter((f) => /ambulance/i.test(f.action)).length)),
    );
  }

  function dessinerGraphiques(liste, seaux) {
    const total = seaux.reduce((a, s) => a + s.critique + s.autres, 0);
    const critiques = seaux.reduce((a, s) => a + s.critique, 0);
    const hh = (t) => `${new Date(t).getHours()} h`;
    const categories = seaux.map((s) => ({
      label: hh(s.debut), titre: `${hh(s.debut)} à ${hh(s.debut + 2 * H)}`, parPriorite: s.parPriorite,
      valeurs: { critique: s.critique, autres: s.autres } }));
    Graphiques.colonnesEmpilees(q("#g-alertes"), {
      categories,
      series: [{ cle: "critique", nom: "Critique", classe: "st-critique" }, { cle: "autres", nom: "Haute ou moyenne", classe: "st-autres" }],
      detail: (c) => ["CRITIQUE", "HAUTE", "MOYENNE"].map((p) => ({ cle: PRIORITE[p], nom: NOM_PRIORITE[p], valeur: String(c.parPriorite[p] || 0) })),
      resume: `Alertes par tranche de 2 heures sur les dernières 24 heures : ${total} au total, dont ${critiques} critiques.`,
    });
    q("#l-alertes").replaceChildren(
      h("span", { class: "legende-item" }, Graphiques.forme("critique"), "Critique"),
      h("span", { class: "legende-item" }, h("span", { class: "puce puce-autres" }), "Haute ou moyenne"));
    q("#t-alertes").replaceChildren(tableau(["Tranche", "Critique", "Haute", "Moyenne"],
      categories.map((c) => [c.titre, c.parPriorite.CRITIQUE, c.parPriorite.HAUTE, c.parPriorite.MOYENNE])));

    const compte = Object.fromEntries(NIVEAUX.map((n) => [n, liste.filter((p) => p.niveauRisque === n).length]));
    Graphiques.barresHorizontales(q("#g-risque"), {
      lignes: NIVEAUX.map((n) => ({ cle: RISQUE[n].cle, nom: RISQUE[n].nom, valeur: compte[n] })),
      unite: "patient(s)",
      resume: `Patients par niveau de risque : ${NIVEAUX.map((n) => `${compte[n]} ${RISQUE[n].nom.toLowerCase()}`).join(", ")}.`,
    });
    q("#t-risque").replaceChildren(tableau(["Niveau de risque", "Patients"], NIVEAUX.map((n) => [RISQUE[n].nom, compte[n]])));
  }

  function celluleVitale(p, v) {
    const pts = serie(p, v);
    const dernier = pts[pts.length - 1];
    if (!dernier) return h("td", { class: "col-vitale" }, "—");
    const depasse = v.hors(dernier.v);
    return h("td", { class: "col-vitale" }, h("div", { class: "vitale" },
      depasse ? Graphiques.forme("critique", 14) : null,
      h("strong", { class: depasse ? "hors" : null }, fmt(dernier.v, v.decimales)),
      depasse ? h("span", { class: "sr" }, "seuil dépassé") : null,
      Graphiques.etincelle(pts.slice(-40).map((x) => x.v), { domaine: v.domaine })));
  }

  function dessinerTable(liste) {
    const tries = [...liste].sort((a, b) => NIVEAUX.indexOf(a.niveauRisque) - NIVEAUX.indexOf(b.niveauRisque)
      || alertes24h([b]).length - alertes24h([a]).length || a.nom.localeCompare(b.nom));
    const lignes = tries.map((p) => {
      const derniere = p.alertes[p.alertes.length - 1];
      return h("tr", { class: "ligne-patient", onclick: () => ouvrirDossier(p.id) },
        h("td", {}, badgeRisque(p.niveauRisque)),
        h("td", {}, h("strong", {}, `${p.prenom} ${p.nom}`), h("small", {}, `${p.age} ans, ${p.service}, ${p.pathologie}`)),
        VITALES.map((v) => celluleVitale(p, v)),
        h("td", { class: "col-nombre" }, String(alertes24h([p]).length)),
        h("td", { class: "col-derniere" }, derniere
          ? [h("span", {}, derniere.motif), h("small", {}, depuis(derniere.horodatage))]
          : h("small", {}, "Aucune alerte")),
        h("td", {}, h("button", { class: "secondaire", "aria-label": `Ouvrir le dossier de ${p.prenom} ${p.nom}`,
          onclick: (e) => { e.stopPropagation(); ouvrirDossier(p.id); } }, "Dossier")));
    });
    q("#corps-patients").replaceChildren(...(lignes.length ? lignes
      : [h("tr", {}, h("td", { colspan: 8, class: "vide" }, "Aucun patient pour ce filtre."))]));
  }

  // ---------- Dossier patient ----------
  function carteVitale(p, v, apres) {
    const pts = serie(p, v);
    const dernier = pts[pts.length - 1];
    const depasse = dernier && v.hors(dernier.v);
    const zone = h("div", { class: "graphique" });
    apres.push(() => Graphiques.courbe(zone, {
      points: pts, tMin: Date.now() - 24 * H, tMax: Date.now(), domaine: v.domaine, bande: v.bande, seuils: v.seuils,
      unite: v.unite, decimales: v.decimales, nom: v.nom, hors: v.hors, hauteur: 150,
      resume: `${v.nom} de ${p.prenom} ${p.nom} sur 24 heures${dernier ? `, dernière valeur ${fmt(dernier.v, v.decimales)} ${v.unite}` : ""}.`,
    }));
    return h("div", { class: "carte-vitale" },
      h("div", { class: "vitale-tete" },
        h("span", {}, v.nom),
        h("strong", { class: "vitale-valeur" },
          depasse ? Graphiques.forme("critique", 16) : null,
          dernier ? fmt(dernier.v, v.decimales) : "—", h("small", {}, ` ${v.unite}`),
          depasse ? h("span", { class: "sr" }, "seuil dépassé") : null)),
      zone);
  }

  const bloc = (titre, lignes, vide) => h("section", { class: "bloc" }, h("h3", {}, titre),
    lignes.length ? h("ul", {}, lignes.map((l) => h("li", {}, l))) : h("p", { class: "aide" }, vide));

  function dessinerDossier() {
    const zone = q("#dossier");
    const p = etat.patients.find((x) => x.id === ouvert);
    if (!p || !visibles().includes(p)) {
      ouvert = null;
      zone.hidden = true;
      zone.replaceChildren();
      return;
    }
    const apres = [];
    const recentes = [...p.alertes].reverse().slice(0, 6);
    const mesures = [...p.constantes].reverse().slice(0, 12);
    zone.hidden = false;
    zone.replaceChildren(
      h("div", { class: "dossier-tete" },
        h("div", {}, h("h2", {}, `${p.prenom} ${p.nom}`), h("p", { class: "aide" }, `${p.age} ans, ${p.service}, ${p.pathologie}`)),
        badgeRisque(p.niveauRisque),
        h("button", { class: "secondaire", onclick: () => { ouvert = null; dessinerDossier(); } }, "Fermer le dossier")),
      h("p", { class: "aide" }, "Dernières 24 heures. Zone grise : valeurs habituelles. Ligne rouge : seuil d'alerte. Points rouges : seuil dépassé."),
      h("div", { class: "vitales" }, VITALES.map((v) => carteVitale(p, v, apres))),
      h("div", { class: "dossier-colonnes" },
        bloc("Alertes récentes", recentes.map((a) => [badgePriorite(a.priorite), h("span", {}, a.motif), h("small", {}, dateHeure(a.horodatage))]), "Aucune alerte enregistrée."),
        bloc("Traitement en cours", p.traitementEnCours.map((t) => [h("strong", {}, t.medicament), h("small", {}, t.posologie)]), "Aucun traitement enregistré."),
        bloc("Historique de soins", [...p.soins].reverse().slice(0, 5).map((s) => [h("span", {}, s.description), h("small", {}, `${new Date(s.date).toLocaleDateString("fr-FR")}, ${s.type}${s.medecin ? `, ${s.medecin}` : ""}`)]), "Aucun soin enregistré.")),
      h("details", { class: "donnees" }, h("summary", {}, "Voir les dernières mesures"),
        tableau(["Date", "Fréquence cardiaque (bpm)", "SpO2 (%)", "Température (°C)", "Chute"],
          mesures.map((c) => [dateHeure(c.horodatage), c.frequenceCardiaque ?? "—", c.spo2 ?? "—",
            c.temperature != null ? fmt(c.temperature, 1) : "—", c.chute ? "oui" : "non"]))));
    apres.forEach((f) => f());
  }

  function ouvrirDossier(id) {
    ouvert = id;
    dessinerDossier();
    const reduit = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    q("#dossier").scrollIntoView({ behavior: reduit ? "auto" : "smooth", block: "start" });
  }

  function dessinerDashboard() {
    const liste = visibles();
    const seaux = tranches(liste);
    peuplerFiltres();
    q("#maj").textContent = `Mis à jour à ${etat.maj.toLocaleTimeString("fr-FR")}`;
    dessinerResume(liste, seaux);
    dessinerGraphiques(liste, seaux);
    dessinerTable(liste);
    dessinerDossier();
  }

  // ---------- Interventions ----------
  function pipeline(entree) {
    return h("ol", { class: "pipeline", "aria-label": "Étapes du workflow d'urgence" },
      entree.etapes.map((e) => h("li", { class: e.ok ? "ok" : "echec" },
        iconeEtat(e.ok), h("strong", {}, e.service),
        h("span", { class: "sr" }, e.ok ? "réussi" : "échec"), h("small", {}, e.detail))));
  }

  function carteIntervention(f) {
    const entree = etat.journal.find((j) => j.id === f.alerte.id);
    return h("article", { class: `carte intervention niv-${PRIORITE[f.alerte.priorite] || "moyen"}` },
      h("div", { class: "intervention-tete" }, badgePriorite(f.alerte.priorite), h("strong", {}, f.alerte.motif),
        h("span", { class: "aide" }, `${f.id}, ${depuis(f.creeLe)}`)),
      h("p", { class: "intervention-patient" }, `${f.patient.prenom} ${f.patient.nom} (${f.patient.id})`),
      h("p", {}, f.action),
      h("p", { class: "aide" }, f.droitsOuverts ? `Droits d'assurance ouverts, remboursement ${f.tauxRemboursement} %` : "Droits d'assurance non confirmés"),
      entree ? pipeline(entree) : null);
  }

  function dessinerInterventions() {
    q("#liste-interventions").replaceChildren(...(etat.fiches.length
      ? etat.fiches.slice(0, 20).map(carteIntervention)
      : [h("div", { class: "carte vide-grand" }, h("strong", {}, "Aucune intervention pour le moment"),
          h("p", { class: "aide" }, "Une fiche apparaît dès que l'orchestrateur traite une alerte du capteur. Le premier envoi prend quelques secondes après le démarrage."))]));
  }

  // ---------- Interface ----------
  q("#f-service").onchange = (e) => { filtres.service = e.target.value; dessinerDashboard(); };
  q("#f-risque").onchange = (e) => { filtres.risque = e.target.value; dessinerDashboard(); };

  function reinitialiser() {
    Object.assign(etat, { patients: [], fiches: [], journal: [], maj: null });
    Object.assign(filtres, { service: "", risque: "" });
    ouvert = null;
    Graphiques.cacher();
    for (const s of ["#resume", "#g-alertes", "#l-alertes", "#t-alertes", "#g-risque", "#t-risque", "#corps-patients", "#liste-interventions"]) {
      const e = q(s);
      if (e._obs) e._obs.disconnect();
      e.replaceChildren();
    }
    q("#dossier").hidden = true;
    q("#dossier").replaceChildren();
    q("#maj").textContent = "";
    q("#f-risque").value = "";
  }

  // actualisation automatique : l'affichage précédent reste en place si une requête échoue
  setInterval(async () => {
    if (!utilisateur || document.hidden) return;
    try {
      if (onglet === "dashboard") { await charger(false); dessinerDashboard(); }
      else if (onglet === "interventions") { await charger(true); dessinerInterventions(); }
    } catch (e) { /* on réessaie au prochain passage */ }
  }, 8000);

  return {
    dashboard: async () => { ouvert = null; await charger(false); dessinerDashboard(); },
    interventions: async () => { await charger(true); dessinerInterventions(); },
    reinitialiser,
  };
})();
