"use strict";
// Graphiques en SVG, sans dépendance. Toutes les couleurs viennent de classes CSS (style.css),
// ce qui permet le mode sombre. Les textes passent par textContent : aucune donnée n'est
// interprétée comme du HTML.
const Graphiques = (() => {
  const SVGNS = "http://www.w3.org/2000/svg";

  function s(tag, attrs, ...enfants) {
    const e = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v !== undefined && v !== null) e.setAttribute(k, v);
    for (const c of enfants.flat()) if (c) e.append(c);
    return e;
  }

  function texte(attrs, contenu) {
    const t = s("text", attrs);
    t.textContent = contenu;
    return t;
  }

  // ---------- Formes des niveaux de gravité : la forme et le libellé doublent la couleur ----------
  const FORMES = {
    faible: (c) => s("circle", { cx: 6, cy: 6, r: 5, class: c }),
    moyen: (c) => s("polygon", { points: "6,0.8 11.2,6 6,11.2 0.8,6", class: c }),
    eleve: (c) => s("polygon", { points: "6,1 11.5,10.5 0.5,10.5", class: c }),
    critique: (c) => s("polygon", { points: "3.8,0.8 8.2,0.8 11.2,3.8 11.2,8.2 8.2,11.2 3.8,11.2 0.8,8.2 0.8,3.8", class: c }),
  };

  function forme(cle, taille = 12) {
    return s("svg", { viewBox: "0 0 12 12", width: taille, height: taille, "aria-hidden": "true", class: "forme" },
      (FORMES[cle] || FORMES.faible)(`st-${cle}`));
  }

  // ---------- Infobulle (une seule pour toute la page) ----------
  let bulle = null;

  function creerBulle() {
    if (!bulle) {
      bulle = document.createElement("div");
      bulle.className = "infobulle";
      bulle.setAttribute("role", "tooltip");
      bulle.hidden = true;
      document.body.append(bulle);
    }
    return bulle;
  }

  function positionner(point) {
    const b = creerBulle();
    const r = b.getBoundingClientRect();
    let x = point.x + 14;
    let y = point.y + 14;
    if (x + r.width > window.innerWidth - 8) x = point.x - r.width - 14;
    if (y + r.height > window.innerHeight - 8) y = point.y - r.height - 14;
    b.style.left = `${Math.max(8, x)}px`;
    b.style.top = `${Math.max(8, y)}px`;
  }

  // lignes : [{ cle: "critique", valeur: "3", nom: "Critique" }]
  function montrer(point, titre, lignes) {
    const b = creerBulle();
    b.replaceChildren();
    if (titre) {
      const t = document.createElement("div");
      t.className = "ib-titre";
      t.textContent = titre;
      b.append(t);
    }
    for (const l of lignes) {
      const r = document.createElement("div");
      r.className = "ib-ligne";
      if (l.cle) {
        const k = document.createElement("span");
        k.className = `ib-cle cle-${l.cle}`;
        r.append(k);
      }
      const v = document.createElement("strong");
      v.textContent = l.valeur;
      const n = document.createElement("span");
      n.className = "ib-nom";
      n.textContent = l.nom || "";
      r.append(v, n);
      b.append(r);
    }
    b.hidden = false;
    positionner(point);
  }

  function cacher() {
    if (bulle) bulle.hidden = true;
  }

  const pointSouris = (evt) => ({ x: evt.clientX, y: evt.clientY });
  function pointElement(el) {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top };
  }

  // Dessine à la largeur réelle du conteneur et redessine quand elle change.
  function monter(conteneur, dessiner) {
    if (conteneur._obs) conteneur._obs.disconnect();
    let largeur = 0;
    const rendre = () => {
      const l = Math.floor(conteneur.clientWidth);
      if (l < 40 || l === largeur) return;
      largeur = l;
      conteneur.replaceChildren(dessiner(l));
    };
    rendre();
    const obs = new ResizeObserver(() => (conteneur.isConnected ? rendre() : obs.disconnect()));
    obs.observe(conteneur);
    conteneur._obs = obs;
  }

  function pasRond(maximum, cibles = 4) {
    for (const pas of [1, 2, 5, 10, 20, 50, 100, 200, 500]) {
      if (maximum / pas <= cibles) return pas;
    }
    return 1000;
  }

  // ---------- Colonnes empilées ----------
  // categories : [{ label, titre, valeurs: { cleSerie: nombre } }]
  // series : du bas vers le haut [{ cle, nom, classe }] ; detail : lignes supplémentaires de l'infobulle
  function colonnesEmpilees(conteneur, { categories, series, hauteur = 210, resume, detail }) {
    monter(conteneur, (L) => {
      const m = { g: 30, d: 6, h: 10, b: 24 };
      const ph = hauteur - m.h - m.b;
      const pw = L - m.g - m.d;
      const totaux = categories.map((c) => series.reduce((a, se) => a + (c.valeurs[se.cle] || 0), 0));
      const pas = pasRond(Math.max(1, ...totaux));
      const max = Math.ceil(Math.max(1, ...totaux) / pas) * pas;
      const y = (v) => m.h + ph - (v / max) * ph;
      const bande = pw / categories.length;
      const epaisseur = Math.min(24, bande * 0.62);
      const svg = s("svg", { width: L, height: hauteur, role: "img", "aria-label": resume, class: "graphique-svg" });

      for (let v = 0; v <= max; v += pas) {
        svg.append(
          s("line", { x1: m.g, x2: L - m.d, y1: y(v), y2: y(v), class: v === 0 ? "g-base" : "g-grille" }),
          texte({ x: m.g - 6, y: y(v), dy: "0.32em", "text-anchor": "end", class: "g-texte" }, String(v)),
        );
      }

      categories.forEach((c, i) => {
        const cx = m.g + bande * i + bande / 2;
        const x = cx - epaisseur / 2;
        const groupe = s("g", { class: "colonne", tabindex: 0, role: "img", "aria-label": `${c.titre} : ${totaux[i]} alerte(s)` });
        let cumul = 0;
        const dernier = series.map((se) => c.valeurs[se.cle] || 0).reduce((a, v, k) => (v > 0 ? k : a), -1);
        series.forEach((se, k) => {
          const v = c.valeurs[se.cle] || 0;
          if (!v) return;
          const hs = (v / max) * ph;
          const haut = y(cumul + v);
          cumul += v;
          const ecart = k === 0 || cumul - v === 0 ? 0 : 2; // 2 px de surface entre deux segments
          const hauteurSeg = Math.max(1, hs - ecart);
          if (k === dernier) {
            const r = Math.min(4, hauteurSeg);
            groupe.append(s("path", { class: `seg ${se.classe}`,
              d: `M${x},${haut + hauteurSeg} L${x},${haut + r} Q${x},${haut} ${x + r},${haut} L${x + epaisseur - r},${haut} Q${x + epaisseur},${haut} ${x + epaisseur},${haut + r} L${x + epaisseur},${haut + hauteurSeg} Z` }));
          } else {
            groupe.append(s("rect", { x, y: haut, width: epaisseur, height: hauteurSeg, class: `seg ${se.classe}` }));
          }
        });
        const cible = s("rect", { x: cx - bande / 2, y: m.h, width: bande, height: ph + m.b - 4, class: "g-cible" });
        groupe.append(cible);
        const lignes = () => [
          ...(detail ? detail(c) : series.slice().reverse().map((se) => ({ cle: se.classe.replace(/^st-/, ""), nom: se.nom, valeur: String(c.valeurs[se.cle] || 0) }))),
          { nom: "Total", valeur: String(totaux[i]) },
        ];
        const actif = (point) => { svg.classList.add("survol"); groupe.classList.add("actif"); montrer(point, c.titre, lignes()); };
        const repos = () => { svg.classList.remove("survol"); groupe.classList.remove("actif"); cacher(); };
        groupe.addEventListener("pointermove", (e) => actif(pointSouris(e)));
        groupe.addEventListener("pointerleave", repos);
        groupe.addEventListener("focus", () => actif(pointElement(cible)));
        groupe.addEventListener("blur", repos);
        svg.append(groupe);
        if (i % 2 === 0) svg.append(texte({ x: cx, y: hauteur - 6, "text-anchor": "middle", class: "g-texte" }, c.label));
      });
      if (!totaux.some((t) => t > 0)) {
        svg.append(texte({ x: m.g + pw / 2, y: m.h + ph / 2, "text-anchor": "middle", class: "g-texte" }, "Aucune alerte sur la période"));
      }
      return svg;
    });
  }

  // ---------- Barres horizontales classées ----------
  // lignes : [{ cle, nom, valeur }] ; la clé choisit la forme et la couleur du niveau
  function barresHorizontales(conteneur, { lignes, unite = "", resume }) {
    monter(conteneur, (L) => {
      const hauteurLigne = 32;
      const hauteur = lignes.length * hauteurLigne + 4;
      const etiquette = Math.min(112, Math.round(L * 0.36));
      const x0 = etiquette + 8;
      const total = lignes.reduce((a, l) => a + l.valeur, 0);
      const max = Math.max(1, ...lignes.map((l) => l.valeur));
      const largeurMax = Math.max(10, L - x0 - 34);
      const svg = s("svg", { width: L, height: hauteur, role: "img", "aria-label": resume, class: "graphique-svg" });
      svg.append(s("line", { x1: x0, x2: x0, y1: 0, y2: hauteur, class: "g-base" }));
      lignes.forEach((l, i) => {
        const yc = i * hauteurLigne + hauteurLigne / 2;
        const groupe = s("g", { class: "barre", tabindex: 0, role: "img", "aria-label": `${l.nom} : ${l.valeur} ${unite}` });
        const icone = forme(l.cle);
        icone.setAttribute("x", 2);
        icone.setAttribute("y", yc - 6);
        groupe.append(icone, texte({ x: 20, y: yc, dy: "0.32em", class: "g-etiquette" }, l.nom));
        const w = (l.valeur / max) * largeurMax;
        if (l.valeur > 0) {
          const r = Math.min(4, w);
          groupe.append(s("path", { class: `seg st-${l.cle}`,
            d: `M${x0},${yc - 8} L${x0 + w - r},${yc - 8} Q${x0 + w},${yc - 8} ${x0 + w},${yc - 8 + r} L${x0 + w},${yc + 8 - r} Q${x0 + w},${yc + 8} ${x0 + w - r},${yc + 8} L${x0},${yc + 8} Z` }));
        }
        groupe.append(texte({ x: x0 + w + 8, y: yc, dy: "0.32em", class: "g-valeur" }, String(l.valeur)));
        const cible = s("rect", { x: 0, y: i * hauteurLigne, width: L, height: hauteurLigne, class: "g-cible" });
        groupe.append(cible);
        const part = total ? Math.round((l.valeur / total) * 100) : 0;
        const actif = (p) => { svg.classList.add("survol"); groupe.classList.add("actif"); montrer(p, l.nom, [{ cle: l.cle, valeur: `${l.valeur} ${unite}`, nom: `${part} %` }]); };
        const repos = () => { svg.classList.remove("survol"); groupe.classList.remove("actif"); cacher(); };
        groupe.addEventListener("pointermove", (e) => actif(pointSouris(e)));
        groupe.addEventListener("pointerleave", repos);
        groupe.addEventListener("focus", () => actif(pointElement(cible)));
        groupe.addEventListener("blur", repos);
        svg.append(groupe);
      });
      return svg;
    });
  }

  // ---------- Courbe d'une constante vitale ----------
  // points : [{ t (ms), v }] triés ; hors(v) : vrai si la valeur dépasse un seuil
  function courbe(conteneur, { points, tMin, tMax, domaine, bande, seuils = [], unite, decimales = 0, nom, hors, hauteur = 150, resume }) {
    monter(conteneur, (L) => {
      const m = { g: 34, d: 10, h: 8, b: 22 };
      const pw = L - m.g - m.d;
      const ph = hauteur - m.h - m.b;
      const [a, b] = domaine;
      const x = (t) => m.g + ((t - tMin) / (tMax - tMin)) * pw;
      const y = (v) => m.h + ph * (1 - (Math.min(b, Math.max(a, v)) - a) / (b - a));
      const fmt = (v) => v.toFixed(decimales).replace(".", ",");
      const svg = s("svg", { width: L, height: hauteur, role: "img", "aria-label": resume, class: "graphique-svg" });

      if (bande) svg.append(s("rect", { x: m.g, y: y(bande[1]), width: pw, height: y(bande[0]) - y(bande[1]), class: "g-bande" }));
      const graduations = [a, (a + b) / 2, b];
      for (const v of graduations) {
        svg.append(
          s("line", { x1: m.g, x2: L - m.d, y1: y(v), y2: y(v), class: v === a ? "g-base" : "g-grille" }),
          texte({ x: m.g - 6, y: y(v), dy: "0.32em", "text-anchor": "end", class: "g-texte" }, fmt(v)),
        );
      }
      const nbRepere = L < 360 ? 3 : 5;
      for (let i = 0; i < nbRepere; i++) {
        const t = tMin + ((tMax - tMin) * i) / (nbRepere - 1);
        const etiquette = new Date(t).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
        svg.append(texte({ x: x(t), y: hauteur - 6, "text-anchor": i === 0 ? "start" : i === nbRepere - 1 ? "end" : "middle", class: "g-texte" }, etiquette));
      }
      for (const sl of seuils) {
        if (sl.v <= a || sl.v >= b) continue;
        svg.append(
          s("line", { x1: m.g, x2: L - m.d, y1: y(sl.v), y2: y(sl.v), class: "g-seuil" }),
          texte({ x: L - m.d - 2, y: y(sl.v) + (sl.sens === "bas" ? 11 : -4), "text-anchor": "end", class: "g-texte" }, sl.label),
        );
      }

      const visibles = points.filter((p) => p.t >= tMin && p.t <= tMax);
      if (visibles.length) {
        const d = visibles.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
        svg.append(
          s("path", { d: `${d} L${x(visibles[visibles.length - 1].t)},${y(a)} L${x(visibles[0].t)},${y(a)} Z`, class: "g-aire" }),
          s("path", { d, class: "g-ligne" }),
        );
        for (const p of visibles) {
          if (hors && hors(p.v)) svg.append(s("circle", { cx: x(p.t), cy: y(p.v), r: 4.5, class: "g-point-alerte" }));
        }
        const fin = visibles[visibles.length - 1];
        svg.append(s("circle", { cx: x(fin.t), cy: y(fin.v), r: 4, class: "g-point-fin" }));
      } else {
        svg.append(texte({ x: m.g + pw / 2, y: m.h + ph / 2, "text-anchor": "middle", class: "g-texte" }, "Aucune mesure sur la période"));
      }

      // repère vertical qui suit le pointeur et s'accroche à la mesure la plus proche
      const repere = s("line", { y1: m.h, y2: m.h + ph, class: "g-repere", visibility: "hidden" });
      const marque = s("circle", { r: 5, class: "g-point-survol", visibility: "hidden" });
      const zone = s("rect", { x: m.g, y: m.h, width: pw, height: ph, class: "g-cible", tabindex: 0, "aria-label": `${nom} : naviguer avec les flèches` });
      let indice = visibles.length - 1;
      const afficher = (i, point) => {
        const p = visibles[i];
        if (!p) return;
        indice = i;
        repere.setAttribute("x1", x(p.t));
        repere.setAttribute("x2", x(p.t));
        marque.setAttribute("cx", x(p.t));
        marque.setAttribute("cy", y(p.v));
        repere.setAttribute("visibility", "visible");
        marque.setAttribute("visibility", "visible");
        const lignes = [{ cle: "serie", valeur: `${fmt(p.v)} ${unite}`, nom }];
        if (hors && hors(p.v)) lignes.push({ cle: "critique", valeur: "Seuil dépassé", nom: "" });
        montrer(point, new Date(p.t).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }), lignes);
      };
      const plusProche = (evt) => {
        const bord = svg.getBoundingClientRect();
        const px = evt.clientX - bord.left;
        let meilleur = 0;
        visibles.forEach((p, i) => { if (Math.abs(x(p.t) - px) < Math.abs(x(visibles[meilleur].t) - px)) meilleur = i; });
        return meilleur;
      };
      const effacer = () => { repere.setAttribute("visibility", "hidden"); marque.setAttribute("visibility", "hidden"); cacher(); };
      zone.addEventListener("pointermove", (e) => afficher(plusProche(e), pointSouris(e)));
      zone.addEventListener("pointerleave", effacer);
      zone.addEventListener("blur", effacer);
      zone.addEventListener("focus", () => afficher(indice, pointElement(zone)));
      zone.addEventListener("keydown", (e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        afficher(Math.min(visibles.length - 1, Math.max(0, indice + (e.key === "ArrowRight" ? 1 : -1))), pointElement(zone));
      });
      svg.append(repere, marque, zone);
      return svg;
    });
  }

  // ---------- Mini-courbe (décorative : la valeur est écrite à côté) ----------
  function etincelle(valeurs, { domaine, largeur = 84, hauteur = 26 } = {}) {
    const svg = s("svg", { width: largeur, height: hauteur, "aria-hidden": "true", class: "etincelle" });
    if (valeurs.length < 2) return svg;
    const [a, b] = domaine || [Math.min(...valeurs), Math.max(...valeurs) || 1];
    const pas = (largeur - 8) / (valeurs.length - 1);
    const pts = valeurs.map((v, i) => [4 + i * pas, 3 + (hauteur - 6) * (1 - (Math.min(b, Math.max(a, v)) - a) / ((b - a) || 1))]);
    svg.append(
      s("path", { d: pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" "), class: "g-ligne" }),
      s("circle", { cx: pts[pts.length - 1][0], cy: pts[pts.length - 1][1], r: 3, class: "g-point-fin" }),
    );
    return svg;
  }

  return { colonnesEmpilees, barresHorizontales, courbe, etincelle, forme, cacher };
})();
