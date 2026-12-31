"use strict";
// Entraînement — module n° 5 de la suite GolfNexus (V1 16/11/2026, V2 29/11/2026).
// Catalogue (exercices + séances types, exercices.js) → séance (conditions du jour, exercices enchaînés, un appui par balle)
// → historique (score et niveau d'une fois à l'autre). Table entrainement_seances (supabase/entrainement-v1.sql).
// V2 : six gestes de saisie, cible selon l'index, composer une séance, feuille A4 imprimée puis ressaisie (#ressaisir=<id>),
// « Écrire un exercice » pour le coach (brouillons dans sa fiche de profil, fiche.entrainement.exos, pas encore partagés).
// Hors réseau : la séance en cours vit dans le navigateur (localStorage) et part vers la base dès que possible.

const $ = (id) => document.getElementById(id);
const etat = { vue: "", filtre: "tout", seance: null, seances: [], envoi: "ok", minuteur: null, confirmer: null, compo: null, feuille: null, ed: null, bilan: null, fini: false, apercu: null, histSecteur: "", histCherche: "" };
let PERSO = [];   // exercices écrits par le coach (sa fiche), préparés comme ceux du catalogue
const exo = (id) => EXERCICES.find((e) => e.id === id) || PERSO.find((e) => e.id === id) || DONNES.find((e) => e.id === id);
const tousExos = () => [...EXERCICES, ...PERSO];
const fr = (x, d = 1) => (x == null || Number.isNaN(x) ? "—" : (Math.round(x * 10 ** d) / 10 ** d).toLocaleString("fr-FR"));
const pct = (a, b) => (b ? Math.round((100 * a) / b) : null);
const nivHaut = (v, b) => { const i = b.findIndex((x) => v >= x); return i < 0 ? 5 : i; };   // points : plus haut = mieux
const nivBas = (v, b) => { const i = b.findIndex((x) => v <= x); return i < 0 ? 5 : i; };    // dispersion, séries ratées : plus bas = mieux
const mediane = (a) => { const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
const pastille = (i, approx) => (i == null ? "" : `<span class="en-niv en-n${i}">${NIVEAUX[i]}${approx ? " (approché)" : ""}</span>`);
const couleur = (secteur) => SECTEURS[secteur] || "#7a8a80";
const ecrivain = () => ["coach", "admin"].includes(Compte.role);
const matchTxt = (d) => (d === 0 ? "Square" : `${Math.abs(d)} ${d > 0 ? "up" : "down"}`);

// ------------------------------------------------------------------ compte (comme Stats)
const Compte = {
  moi: null, user: null, role: "joueur", fiche: {}, joueurs: [],
  async connecter(user) {
    const P = await nexusLireProfil(user);
    Object.assign(this, { moi: user, user, role: P.role, mineur: P.mineur, parentValide: P.parentValide, fiche: P.fiche });
  },
  setFiche(champs) {
    this.fiche = { ...this.fiche, ...champs };
    return sb.from("profils").update({ fiche: this.fiche, modifie_le: new Date().toISOString() }).eq("id", this.moi.id)
      .then(({ error }) => { if (error) signaler("Enregistrement impossible (profil) : " + error.message); return !error; });
  },
  // fiche.entrainement = { exos: [exercices écrits par le coach], seances: [séances gardées : { id, titre, exos }] }
  ent() { return this.fiche.entrainement || {}; },
  setEnt(champs) { return this.setFiche({ entrainement: { ...this.ent(), ...champs } }); },
};
function majPerso() { PERSO = (Compte.ent().exos || []).map((x) => preparer(JSON.parse(JSON.stringify(x)))); }
function rendreCompte() {
  const b = $("b-compte"), pan = $("b-pan");
  pan.hidden = !compte.ouvert;
  if (!Compte.user) { b.innerHTML = ""; pan.innerHTML = nexusPanneauConnexion(); return; }
  const mel = Compte.user.email || "", nom = Compte.fiche.nom || mel;
  b.innerHTML = `<button type="button" class="b-btn b-moi" id="c-ouvrir" aria-haspopup="menu" aria-expanded="${compte.ouvert}" aria-controls="b-pan" title="${esc(mel)}">
      <span class="b-init" aria-hidden="true">${esc((nom.trim()[0] || "?").toUpperCase())}</span><span class="b-qui">${esc(nom)}</span><span aria-hidden="true">▾</span></button>`;
  pan.innerHTML = nexusPanneauConnecte(mel);
}
nexusBrancherPanneau(rendreCompte, Compte);

// ------------------------------------------------------------------ grille : position d'une balle (ordre « tour » ou « ligne »)
const nlg = (e) => e.lignes.length;
const posJ = (e, j) => (e.ordre === "ligne" ? { i: Math.floor(j / e.tours), t: j % e.tours } : { i: j % nlg(e), t: Math.floor(j / nlg(e)) });
const idxJ = (e, i, t) => (e.ordre === "ligne" ? i * e.tours + t : t * nlg(e) + i);
const titreLigne = (l, cond) => (cond?.s === "F" && l.tF ? l.tF : l.t);
// cible : rayon de réussite (« trou », % fixe de la distance, ou % selon le niveau choisi dans les conditions)
const pctCible = (e, cond) => (e.cible?.mode === "fixe" ? e.cible.pct : e.cible?.mode === "index" ? CIBLE_INDEX.find((x) => x[0] === cond?.i)?.[2] : null);
function cibleTxt(e, l, cond) {
  const c = e.cible; if (!c) return "";
  if (c.mode === "trou" || (e.secteur === "Putting" && l.d && l.d <= 3)) return "Cible : le trou";
  const p = pctCible(e, cond);
  if (!p) return "Cible : choisis ton niveau dans les conditions";
  return l.d ? `Cible : ${fr((l.d * p) / 100)} m autour du trou (${fr(p)} % de ${fr(l.d)} m)` : `Cible : ${fr(p)} % de la distance`;
}
const indexVersNiveau = (ix) => (ix <= 7 ? "7" : ix <= 17 ? "17" : "28");

// ------------------------------------------------------------------ calculs (un exercice, sa saisie brute r)
function calc(e, r) {
  if (e.type === "spirale") {
    const L = r.L || [], fini = L.includes("ok") || L.length >= 10, rates = L.filter((x) => x !== "ok").length, ten = {}, ok = {};
    for (let d = 2; d <= 7; d++) { ten[d] = 0; ok[d] = 0; }
    L.forEach((x) => { const fin = x === "ok" ? 7 : x; for (let d = 2; d <= fin; d++) { ten[d]++; if (x === "ok" || d < x) ok[d]++; } });
    return { fini, score: rates, niv: fini ? nivBas(rates, e.niv) : null, ten, ok, n: L.length };
  }
  if (e.type === "mesure") { const L = r.L || []; return { fini: L.length >= e.n, best: L.length ? Math.max(...L) : null, n: L.length }; }
  const L = r.L || [];
  const Lg = e.lignes.map((l, i) => {
    const C = CHOIX[l.choix], v = [];
    for (let t = 0; t < e.tours; t++) { const x = L[idxJ(e, i, t)], o = x && C.L.find((y) => y.c === x.c); if (o) v.push({ x, o }); }
    const pts = v.reduce((a, b) => a + (b.o.p || 0), 0), bon = v.filter((b) => b.o.bon).length, trois = v.filter((b) => b.o.trois).length;
    const somme = v.reduce((a, b) => a + (b.o.v || 0), 0);
    const complet = v.length === e.tours, vals = v.filter((b) => b.o.v != null).map((b) => b.x.m ?? b.o.v);
    const approx = v.some((b) => b.o.v != null && b.x.m == null), med = l.med && complet ? mediane(vals) : null;
    const cotes = { g: v.filter((b) => b.x.c === "g").length, d: v.filter((b) => b.x.c === "d").length };
    const par = Object.fromEntries(C.L.map((o) => [o.c, v.filter((b) => b.o.c === o.c).length]));
    return { n: v.length, pts, bon, trois, somme, complet, med, approx, cotes, par, niv: !complet ? null : l.niv ? nivHaut(pts, l.niv) : l.med ? nivBas(med, l.med) : null };
  });
  const fini = Lg.every((x) => x.complet), tot = Lg.reduce((a, b) => a + b.pts, 0);
  const bon = Lg.reduce((a, b) => a + b.bon, 0), n = Lg.reduce((a, b) => a + b.n, 0), somme = Lg.reduce((a, b) => a + b.somme, 0);
  return { fini, Lg, tot, bon, somme, nivTot: fini && e.nivTot ? nivHaut(tot, e.nivTot) : null, n, max: e.tours * nlg(e) };
}
// le chiffre qui résume un exercice terminé (historique, courbe d'une fois à l'autre)
function principal(e, R) {
  if (!R.fini) return null;
  if (e.type === "spirale") return { val: R.score, txt: `${R.score} série${R.score > 1 ? "s" : ""} ratée${R.score > 1 ? "s" : ""}`, niv: R.niv };
  if (e.type === "mesure") return { val: R.best, txt: `${fr(R.best)} ${e.unite}`.trim(), niv: null };
  switch (e.score) {
    case "points": return { val: R.tot, txt: `${R.tot} points`, niv: R.nivTot };
    case "reussite": { const p = pct(R.bon, R.n); return { val: p, txt: `${p} % réussis (${R.bon}/${R.n})${e.obj ? (p >= e.obj ? " · objectif atteint" : ` · objectif ${e.obj} %`) : ""}`, niv: null, obj: e.obj ? p >= e.obj : undefined }; }
    case "coups": return { val: R.somme, txt: `${R.somme} coups en ${nlg(e)} trous`, niv: null };
    case "match": return { val: R.tot, txt: matchTxt(R.tot), niv: null };
    case "ressenti": return { val: null, txt: `${R.bon} variante${R.bon > 1 ? "s" : ""} 🙂 sur ${R.n}`, niv: null, stats: false };
  }
  const M = R.Lg.filter((x) => x.med != null), moy = M.length ? M.reduce((a, b) => a + b.med, 0) / M.length : null;
  const d = e.lignes.findIndex((l) => l.choix === "drive");
  if (moy == null && d >= 0) return { val: pct(R.Lg[d].bon, R.Lg[d].n), txt: `fairways ${R.Lg[d].bon}/${R.Lg[d].n}`, niv: null };
  if (moy == null) { const p = pct(R.bon, R.n); return { val: p, txt: `${p} % ${CHOIX[e.lignes[0].choix].bon}`, niv: null }; }
  return { val: moy, txt: `médiane ${fr(moy)} m${d >= 0 ? ` · drive ${R.Lg[d].bon}/${R.Lg[d].n}` : ""}`, niv: null };
}
// résumé enregistré avec la séance (scores) : l'historique et Stats le lisent sans recalculer ; stats: false = à ne pas compter (ressenti)
function resumer(s) {
  const out = {};
  for (const id of s.exercices) {
    const e = exo(id); if (!e) continue;
    const R = calc(e, s.resultats[id] || {}), P = principal(e, R);
    out[id] = { fini: R.fini, geste: e.geste, principal: P, stats: e.score === "ressenti" ? false : undefined,
      lignes: R.Lg ? R.Lg.map((x, i) => ({ t: titreLigne(e.lignes[i], s.conditions), dist: e.lignes[i].d, n: x.n, pts: x.pts, bon: x.bon, trois: x.trois || undefined,
        coups: e.score === "coups" ? x.somme : undefined, med: x.med, niv: x.niv, approx: x.approx || undefined, g: x.cotes.g || undefined, d: x.cotes.d || undefined })) : undefined,
      cible: e.cible ? { mode: e.cible.mode, pct: pctCible(e, s.conditions) ?? undefined } : undefined,
      spirale: e.type === "spirale" ? { score: R.score, niv: R.niv, tentes: R.ten, reussis: R.ok } : undefined,
      mesures: e.type === "mesure" ? s.resultats[id]?.L : undefined };
  }
  return out;
}

// ------------------------------------------------------------------ séance en cours : navigateur d'abord, base ensuite
const cleLocale = () => `gn-entrainement-${Compte.moi?.id || "anon"}`;
const cleCompo = () => `gn-entrainement-compo-${Compte.moi?.id || "anon"}`;
function nouvelleSeance(titre, ids, modele = null, don = null) {
  const cond = {}, E = ids.map(exo);
  if (E.some((e) => e.conds.includes("s"))) cond.s = /^f/i.test(Compte.fiche.sexe || "") ? "F" : "G";   // distances selon ta fiche
  const ix = parseFloat(String(Compte.fiche.index ?? "").replace(",", "."));
  if (E.some((e) => e.conds.includes("i")) && !Number.isNaN(ix)) cond.i = indexVersNiveau(ix);          // taille de la cible selon ton index
  return { ...(don ? { don_id: don } : {}), id: uuid(), jour: AUJ, titre: titre.slice(0, 120), modele, exercices: ids, conditions: cond, resultats: Object.fromEntries(ids.map((id) => [id, vide(exo(id))])),
    terminee: false, note: "", cur: ids[0], condOuvert: true, local: true };
}
const vide = (e) => (e.type === "grille" ? { L: Array(e.tours * nlg(e)).fill(null), k: 0, radar: false } : { L: [] });
function garder() {
  const s = etat.seance; if (!s) return;
  delete s.envoyee; lsSet(cleLocale(), JSON.stringify(s));
  etat.envoi = "attente"; clearTimeout(etat.minuteur); etat.minuteur = setTimeout(envoyer, 1200);
}
const ligneDe = (s) => ({ ...(s.don_id ? { don_id: s.don_id } : {}), id: s.id, user_id: Compte.moi.id, jour: s.jour, titre: s.titre, modele: s.modele, exercices: s.exercices, conditions: s.conditions,
  resultats: Object.fromEntries(Object.entries(s.resultats).map(([k, r]) => [k, { L: r.L, radar: r.radar || undefined }])),
  scores: resumer(s), terminee: s.terminee, note: s.note ? s.note.slice(0, 500) : null, modifie_le: new Date().toISOString() });
async function enregistrer(s) {
  const ligne = ligneDe(s);
  const { error } = await sb.from("entrainement_seances").upsert(ligne);
  if (!error) { const i = etat.seances.findIndex((x) => x.id === s.id); if (i >= 0) etat.seances[i] = { ...etat.seances[i], ...ligne }; else etat.seances.unshift(ligne); }
  return error;
}
async function envoyer(s = etat.seance) {
  if (!s || !Compte.moi) return;
  const copie = lsGet(cleLocale()), error = await enregistrer(s);
  // la copie du navigateur est dans le compte (rien saisi entre-temps) : la déconnexion pourra l'effacer (nexus.js)
  if (!error && copie && lsGet(cleLocale()) === copie && jsonLs(cleLocale())?.id === s.id) lsSet(cleLocale(), JSON.stringify({ ...JSON.parse(copie), envoyee: true }));
  if (s !== etat.seance) { if (error) signaler("Séance précédente non envoyée : " + error.message); return; }
  etat.envoi = error ? "attente" : "ok";
  const m = $("en-envoi"); if (m) majEnvoi(m);
}
// on change de séance alors que la précédente attend son envoi (1,2 s après le dernier appui) : l'envoyer tout de suite, sinon elle serait perdue
function envoyerAvantChange() { if (etat.seance && etat.envoi === "attente") { clearTimeout(etat.minuteur); envoyer(etat.seance); etat.envoi = "ok"; } }
window.addEventListener("online", () => { if (etat.envoi === "attente") envoyer(); });
// avant de quitter la séance en cours : elle doit être dans le compte, sinon (hors réseau) on la garde ouverte sur le téléphone
async function rangee() {
  if (!etat.seance) return true;
  clearTimeout(etat.minuteur); await envoyer();
  if (etat.envoi === "ok") return true;
  signaler("Pas de réseau : la séance reste ouverte sur ce téléphone. Réessaie quand le réseau revient."); return false;
}
const majEnvoi = (m) => { m.className = "en-envoi" + (etat.envoi === "attente" ? " en-attend" : ""); m.textContent = etat.envoi === "attente" ? "Enregistrée sur le téléphone, envoi dès que le réseau revient" : "Enregistrée dans ton compte"; };

// ------------------------------------------------------------------ saisie
const cur = () => exo(etat.seance.cur), rc = () => etat.seance.resultats[etat.seance.cur];
const suivantVide = (A, k) => { for (let j = k + 1; j < A.length; j++) if (!A[j]) return j; for (let j = 0; j < k; j++) if (!A[j]) return j; return k; };
function finSaisie() {
  const s = etat.seance, avant = s.terminee; s.terminee = s.exercices.every((id) => calc(exo(id), s.resultats[id]).fini);
  garder(); rendre();
  if (s.terminee && !avant) terminer(s);
}
// séance complète : enregistrée, elle quitte « À faire » et son bilan s'ouvre (hors réseau, elle reste ouverte)
async function terminer(s) {
  if (!(await rangee())) { if (etat.vue === "seance") rendre(); return; }
  if (etat.seance !== s || !s.terminee) return;   // entre-temps : dernier appui annulé, ou autre séance ouverte
  const x = etat.seances.find((y) => y.id === s.id), ici = etat.vue === "seance";
  etat.seance = null; lsSet(cleLocale(), "");
  if (ici && x) aller("historique", x, true); else rendre();
}
function choisir(val) {
  const e = cur(), r = rc();
  if (e.type === "spirale") { if (calc(e, r).fini) return; r.L.push(val); }
  else if (e.type === "mesure") { if (r.L.length >= e.n) return; r.L.push(val); r.buf = ""; }
  else { r.L[r.k] = val; r.k = suivantVide(r.L, r.k); r.buf = ""; }
  finSaisie();
}
function annuler() {
  const e = cur(), r = rc();
  if (e.type !== "grille") r.L.pop();
  else if (r.L[r.k]) r.L[r.k] = null;
  else { let j = r.k - 1; while (j >= 0 && !r.L[j]) j--; if (j >= 0) { r.L[j] = null; r.k = j; } }
  r.buf = ""; finSaisie();
}
function pave(x) {
  const e = cur(), r = rc(); r.buf = r.buf || "";
  if (x === "ok") {
    if (!r.buf) return; const m = parseFloat(r.buf.replace(",", "."));
    if (Number.isNaN(m)) return;
    if (e.type === "mesure") return choisir(m);
    const C = CHOIX[e.lignes[posJ(e, r.k).i].choix], o = C.L.find((y) => m <= y.max);
    return choisir({ c: o.c, m });
  }
  if (x === ",") { if (!r.buf.includes(",")) r.buf = (r.buf || "0") + ","; }
  else if (r.buf.replace(",", "").length < 4) r.buf = r.buf === "0" ? x : r.buf + x;
  rendre();
}
const avecPave = (e, r) => e.type === "mesure" || (e.type === "grille" && e.radar && r.radar && e.lignes[posJ(e, r.k).i].choix !== "drive");

// ------------------------------------------------------------------ écrans
const VUES = ["catalogue", "composer", "seance", "historique", "ecrire", "feuille", "donner", "suivi"];
const RESERVEES = ["ecrire", "donner", "suivi"];   // coach et administrateur
function rendre() {
  document.querySelectorAll("#vues [data-vue]").forEach((b) => (b.dataset.vue === etat.vue ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")));
  for (const k of ["vue-ecrire", "vue-suivi"]) { const ec = $(k); if (ec) ec.hidden = !ecrivain(); }
  const af = $("vue-seance-nb"); if (af) { const n = aFaire().length + donsAFaire().length; af.textContent = n ? ` (${n})` : ""; }
  const nb = $("vue-compo-nb"); if (nb) nb.textContent = etat.compo?.exos.length ? ` (${etat.compo.exos.length})` : "";
  document.body.classList.toggle("en-mode-feuille", etat.vue === "feuille");
  const el = $("ecran");
  el.innerHTML = etat.vue === "catalogue" ? vueCatalogue() : etat.vue === "composer" ? vueComposer() : etat.vue === "historique" ? vueHistorique()
    : etat.vue === "ecrire" ? vueEcrire() : etat.vue === "feuille" ? vueFeuille() : etat.vue === "donner" ? vueDonner() : etat.vue === "suivi" ? (etat.bilan ? vueBilanSeul(etat.bilan, true) : vueSuivi()) : vueSeance();
  const m = $("en-envoi"); if (m) majEnvoi(m);
  if (etat.vue === "ecrire") majApercu();
}
const badge = (x) => (x.brouillon ? `<span class="en-brouillon" title="Exercice proposé, pas encore validé par un coach">à valider</span>` : "");
const nbBalles = (e) => (e.type === "spirale" ? 30 : e.type === "mesure" ? e.n : e.score === "ressenti" ? nlg(e) * 5 : e.tours * nlg(e));
const nbAppuis = (e) => (e.type === "spirale" ? 10 : e.type === "mesure" ? e.n : e.tours * nlg(e));
function resumeGeste(e) {
  if (e.type === "spirale") return "Putting · séries de 6 putts · protocole ffgolf";
  if (e.type === "mesure") return `${e.secteur} · ${e.n} mesures${e.unite ? " en " + e.unite : ""}`;
  const unite = e.geste === "coups" ? "trous" : e.geste === "match" ? "défis" : e.geste === "ressenti" ? "variantes" : null;
  const n = unite ? `${nlg(e)} ${unite}` : e.tours > 1 ? `${nlg(e)} situation${nlg(e) > 1 ? "s" : ""} × ${e.tours} balles` : `${nlg(e)} situation${nlg(e) > 1 ? "s" : ""}`;
  const g = GESTES[e.geste], z = e.geste === "zone" ? ` (${CHOIX[e.lignes[0].choix].t.toLowerCase()})` : "";
  return `${e.secteur} · ${n} · ${g ? g.nom.toLowerCase() : ""}${z}${e.obj ? ` · objectif ${e.obj} %` : ""}${e.cible ? ` · cible ${e.cible.mode === "trou" ? "le trou" : e.cible.mode === "index" ? "selon l'index" : e.cible.pct + " %"}` : ""}`;
}
function filtres() {
  const F = [["tout", "Tout"], ["seances", "Séances types"]];
  if ((Compte.ent().seances || []).length) F.push(["miennes", "Mes séances"]);
  if (PERSO.length) F.push(["perso", "Mes exercices"]);
  F.push(["ffgolf", "Évaluation ffgolf"]);
  for (const s of [...new Set(tousExos().map((e) => e.secteur))]) F.push([s, s]);
  return F;
}
const blocRemplacer = () => (etat.confirmer?.type === "remplacer" ? `<div class="en-bloc"><p><b>Une séance est en cours (${esc(etat.seance.titre)}).</b> Elle reste dans l'onglet « À faire », tu pourras la reprendre.</p>
      <div class="en-outils"><button type="button" class="btn plein" data-confirmer-oui>Commencer la nouvelle</button><button type="button" class="btn" data-confirmer-non>Garder la séance en cours</button></div></div>` : "");
// lire avant de faire : la fiche d'un exercice ou d'une séance, sans rien démarrer (etat.fiche = { exo } ou { seance, mienne })
function vueFiche(f) {
  const x = f.seance && (f.mienne ? Compte.ent().seances || [] : SEANCES_TYPES).find((y) => y.id === f.seance), E = (x ? x.exos : [f.exo]).map(exo).filter(Boolean);
  if (!E.length) return `<div class="en-outils" style="margin:0"><button type="button" class="btn" data-fiche-fermer>← Catalogue</button></div><p class="en-note">Exercice retiré du catalogue.</p>`;
  const e = E[0], dans = !x && etat.compo?.exos.includes(e.id), m = x && f.mienne ? "data-mienne" : "";
  const situations = (y) => (y.type === "grille" && y.lignes.length > 1 ? `<h4>${pl(nlg(y), libUnite(y).toLowerCase())}${y.tours > 1 ? `, ${y.tours} balles chacune` : ""}</h4><ol>${y.lignes.map((l) => `<li>${esc(l.t)}${l.tF ? ` <span class="meta">(filles : ${esc(l.tF)})</span>` : ""}</li>`).join("")}</ol>` : "");
  const lecture = (y) => `<p class="en-note" style="margin:0 0 8px">${esc(resumeGeste(y))}${y.resume ? `<br>${esc(y.resume)}` : ""}</p>
      ${y.aide.length ? `<h4>Comment se passe l'exercice ?</h4><ul>${y.aide.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}${situations(y)}`;
  const outils = x ? `${ecrivain() ? `<button type="button" class="btn" data-donner-seance="${x.id}" ${m}>Donner à…</button>` : ""}<button type="button" class="btn" data-imprimer-seance="${x.id}" ${m}>Imprimer</button><button type="button" class="btn plein" data-lancer-seance="${x.id}" ${m}>Commencer</button>`
    : `<button type="button" class="btn" data-compo-ajout="${e.id}" ${dans ? "disabled" : ""}>${dans ? "Dans la séance" : "+ Séance"}</button><button type="button" class="btn plein" data-lancer-exo="${e.id}">Faire seul</button>`;
  return `<div class="en-outils" style="margin:0"><button type="button" class="btn" data-fiche-fermer>← Catalogue</button></div>${barreCompo()}${blocRemplacer()}
    <div class="en-feuille-tete"><h2>${esc(x ? x.titre : e.titre)} ${badge(x || e)}</h2><span>${x ? `${pl(E.length, "exercice")} · ` : ""}${x ? x.duree || dureeTxt(E.reduce((a, y) => a + y.min, 0)) : e.duree} · ${E.some((y) => y.type === "mesure") && !x ? `${nbBalles(e)} mesures` : `${E.reduce((a, y) => a + nbBalles(y), 0)} balles`}</span></div>
    ${x?.resume ? `<p>${esc(x.resume)}</p>` : ""}
    ${E.map((y, i) => `<section class="en-bloc en-lire">${x ? `<div class="en-feuille-tete"><h3><i class="en-pastille" style="background:${couleur(y.secteur)}"></i>${i + 1}. ${esc(y.titre)}</h3><span>${y.duree}</span></div>` : ""}${lecture(y)}</section>`).join("")}
    <div class="en-outils">${outils}</div>`;
}
function vueCatalogue() {
  if (etat.fiche) return vueFiche(etat.fiche);
  const f = etat.filtre, mes = Compte.ent().seances || [];
  const seances = f === "tout" || f === "seances" ? SEANCES_TYPES : [];
  const miennes = f === "tout" || f === "miennes" ? mes : [];
  const exos = ["seances", "miennes"].includes(f) ? [] : tousExos().filter((e) => f === "tout" || e.secteur === f || (f === "perso" && e.source === "coach") || (f === "ffgolf" && e.source === "ffgolf"));
  const dans = (id) => etat.compo?.exos.includes(id);
  const carteSeance = (x, mienne) => `<article class="en-bloc en-fiche"><span class="en-type">${mienne ? "Ma séance" : "Séance type"} · ${x.exos.length} exercices ${badge(x)}</span><h3>${esc(x.titre)}</h3>${x.resume ? `<p>${esc(x.resume)}</p>` : ""}
    <p>${x.exos.map((id) => esc(exo(id)?.titre || "exercice retiré")).join(" · ")}</p>
    <div class="en-bas"><span>${x.duree || dureeTxt(x.exos.filter(exo).reduce((a, id) => a + exo(id).min, 0))}</span><span class="en-outils" style="margin:0">
      <button type="button" class="btn" data-lire-seance="${x.id}" ${mienne ? "data-mienne" : ""}>Voir</button>
      ${ecrivain() ? `<button type="button" class="btn" data-donner-seance="${x.id}" ${mienne ? "data-mienne" : ""}>Donner à…</button>` : ""}
      <button type="button" class="btn" data-imprimer-seance="${x.id}" ${mienne ? "data-mienne" : ""}>Imprimer</button>
      <button type="button" class="btn plein" data-lancer-seance="${x.id}" ${mienne ? "data-mienne" : ""}>Commencer</button></span></div></article>`;
  const carteExo = (e) => `<article class="en-bloc en-fiche"><span class="en-type"><i class="en-pastille" style="background:${couleur(e.secteur)}"></i>${esc(e.secteur)} · ${esc(GESTES[e.geste]?.nom || "protocole ffgolf")} ${badge(e)}${e.source === "coach" ? `<span class="en-brouillon en-coach">mon exercice</span>` : ""}</span>
    <h3>${esc(e.titre)}</h3><p>${esc(e.resume || "")}</p>
    <div class="en-bas"><span>${e.duree}</span><span class="en-outils" style="margin:0">
      <button type="button" class="btn" data-lire-exo="${e.id}">Voir</button>
      <button type="button" class="btn" data-compo-ajout="${e.id}" ${dans(e.id) ? "disabled" : ""}>${dans(e.id) ? "Dans la séance" : "+ Séance"}</button>
      <button type="button" class="btn plein" data-lancer-exo="${e.id}">Faire seul</button></span></div></article>`;
  return `<h2>Catalogue</h2>
    ${barreCompo()}
    <div class="en-puces" role="group" aria-label="Filtrer le catalogue">${filtres().map(([k, l]) => `<button type="button" class="en-puce" aria-pressed="${f === k}" data-filtre="${esc(k)}">${esc(l)}</button>`).join("")}</div>
    ${blocRemplacer()}
    <div class="en-cartes">${miennes.map((x) => carteSeance(x, true)).join("")}${seances.map((x) => carteSeance(x)).join("")}${exos.map(carteExo).join("")}</div>
    <p class="en-note">Exercices « à valider » : premier lot proposé par GolfNexus, en attente de l'avis d'un coach. « + Séance » ajoute un exercice à la séance que tu composes.</p>`;
}
const dureeTxt = (m) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? " " + String(m % 60).padStart(2, "0") : ""}` : `${m} min`);
function barreCompo() {
  const c = etat.compo; if (!c?.exos.length || etat.vue === "composer") return "";
  const m = c.exos.filter(exo).reduce((a, id) => a + exo(id).min, 0);
  return `<div class="en-bloc en-barre-compo"><span><b>Séance en préparation</b> · ${c.exos.length} exercice${c.exos.length > 1 ? "s" : ""} · ${dureeTxt(m)}</span><button type="button" class="btn plein" data-vue="composer">Ouvrir</button></div>`;
}
function vueConds() {
  const s = etat.seance, ks = [...new Set(s.exercices.flatMap((id) => exo(id).conds))], complet = ks.every((k) => s.conditions[k]);
  if (!ks.length) return "";
  if (complet && !s.condOuvert) return `<button type="button" class="en-resume-cond" data-cond-ouvrir>Conditions : ${ks.map((k) => `${CONDITIONS[k].t.toLowerCase()} ${CONDITIONS[k].L.find(([v]) => v === s.conditions[k])[1].toLowerCase()}`).join(" · ")}<span>modifier</span></button>`;
  return `<div class="en-conds">${complet ? `<button type="button" class="en-resume-cond" data-cond-fermer style="width:auto">Conditions<span>réduire</span></button>` : `<span class="en-lib" style="width:100%">Conditions du jour, une fois pour toute la séance</span>`}
    ${ks.map((k) => `<div class="en-grp"><span class="en-lib">${CONDITIONS[k].t}</span>${CONDITIONS[k].L.map(([v, l]) => `<button type="button" aria-pressed="${s.conditions[k] === v}" data-cond="${k}" data-v="${v}">${l}</button>`).join("")}</div>`).join("")}</div>`;
}
function vueSeance() {
  const s = etat.seance;
  if (etat.apercu) return vueApercu(etat.apercu);
  if (!s) return `<h2>À faire</h2>${blocSupprimer()}${vueAFaire() || `<div class="en-bloc en-vide"><p><b>Rien à faire pour l'instant.</b></p><p class="meta">Choisis un exercice ou une séance dans le catalogue, ou compose la tienne.</p></div>`}
    <div class="en-outils"><button type="button" class="btn ${aFaire().length + donsAFaire().length ? "" : "plein"}" data-vue="catalogue">Ouvrir le catalogue</button></div>`;
  const onglets = s.exercices.map((id) => { const e = exo(id), R = calc(e, s.resultats[id]); return `<button type="button" class="en-puce ${R.fini ? "fait" : ""}" aria-pressed="${s.cur === id}" data-exo="${id}">${esc(e.titre)}</button>`; }).join("")
    + (s.exercices.length > 1 ? `<button type="button" class="en-puce" aria-pressed="${s.cur === "bilan"}" data-exo="bilan">Bilan</button>` : "");
  const tete = `<div class="en-feuille-tete"><h2>${esc(s.titre)}</h2><span id="en-envoi" class="en-envoi"></span></div>`;
  const papier = s.conditions.papier ? `<div class="en-bloc en-papier"><span><b>Ressaisie d'une feuille papier.</b> Recopie case par case, dans l'ordre de la feuille : la case jaune est la prochaine.</span>
    <label class="en-jour">Date de la séance <input type="date" id="en-jour" value="${esc(s.jour)}" max="${AUJ}"></label></div>` : "";
  const fin = `<div class="en-outils">${etat.confirmer?.type === "supprimer"
    ? `<span>Supprimer cette séance et tout ce qui a été saisi ?</span><button type="button" class="btn plein" data-supprimer-oui>Supprimer</button><button type="button" class="btn" data-confirmer-non>Garder</button>`
    : `<button type="button" class="btn" data-fermer-seance>${s.terminee ? "Séance terminée : voir le bilan" : "Finir plus tard"}</button>${!s.terminee && s.exercices.some((id) => calc(exo(id), s.resultats[id]).fini) ? `<button type="button" class="btn" data-cloturer>Terminer ici</button>` : ""}<button type="button" class="btn" data-imprimer-courante>Imprimer la feuille</button><button type="button" class="lien" data-supprimer>Supprimer la séance</button>`}</div>`;
  return `${blocSupprimer()}${tete}${papier}<div class="en-puces">${onglets}</div>${vueConds()}${s.cur === "bilan" ? vueBilan(s) : vueExo(exo(s.cur), s)}${fin}${vueAFaire()}`;
}
const touche = (i) => `<span class="en-k">${i}</span>`;
const aideHtml = (e) => (e.aide.length ? `<details class="en-aide"><summary>Comment se passe l'exercice ?</summary><ul>${e.aide.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></details>` : "");
const paveHtml = () => `<div class="en-pave">${["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", ","].map((x) => `<button type="button" data-pave="${x}">${x}</button>`).join("")}<button type="button" data-pave="ok" class="en-ok">OK</button></div>`;
const libUnite = (e) => (e.geste === "coups" ? "Trou" : e.geste === "match" ? "Défi" : e.geste === "ressenti" ? "Variante" : "Situation");
function valLigne(e, li, L) {
  if (e.score === "points") return L.pts;
  if (e.score === "reussite") return `${L.bon}/${L.n}`;
  if (e.score === "coups") return L.n ? L.somme : "—";
  if (e.score === "match" || e.score === "ressenti") return L.n ? CHOIX[li.choix].L.find((o) => L.par[o.c])?.court || "—" : "—";
  return L.med != null ? fr(L.med) + " m" : li.choix === "drive" ? `${L.bon}/${L.n} FW` : `${L.bon}/${L.n}`;
}
function vueExo(e, s) {
  const r = s.resultats[e.id], R = calc(e, r), cond = s.conditions;
  const outils = `<div class="en-outils"><button type="button" class="btn" data-annuler>↶ Annuler le dernier</button>${R.fini ? suite(s) : ""}</div>`;
  let saisie, feuille;
  if (e.type === "spirale") {
    saisie = R.fini ? `<div class="en-consigne"><span class="en-fini">Exercice terminé</span><small>${r.L.includes("ok") ? `6 sur 6 à la ${R.n}e série` : "10 séries jouées"}</small></div>`
      : `<div class="en-consigne">Série ${R.n + 1}<small>Un putt raté : touche sa distance. Les 6 rentrés : le gros bouton.</small></div>
        <div class="en-choix en-g6">${[2, 3, 4, 5, 6, 7].map((d, i) => `<button type="button" data-ch="${d}">${d}'${touche(i + 1)}</button>`).join("")}
        <button type="button" class="en-grand" data-ch="ok">✓ 6 sur 6 rentrés ${touche(0)}</button></div>`;
    feuille = `<div class="en-feuille-tete"><h3>Feuille</h3><span>putt raté à chaque série (en pieds) · ✓ = 6 sur 6</span></div><div class="en-defile"><table class="en-feuille">
      <tr><th class="en-lig">Série</th>${Array.from({ length: 10 }, (_, i) => `<th>${i + 1}</th>`).join("")}</tr>
      <tr><th class="en-lig">Putt raté</th>${Array.from({ length: 10 }, (_, i) => { const x = r.L[i]; return `<td><span class="en-case ${x == null ? "en-rien" : ""} ${i === R.n && !R.fini ? "en-cur" : ""}">${x == null ? "·" : x === "ok" ? "✓" : x + "'"}</span></td>`; }).join("")}</tr></table></div>
      <div class="en-res"><div><span>Séries ratées</span><b>${R.score}</b>${pastille(R.niv)}</div></div>
      <div class="en-stats"><h4>Réussite par distance</h4><div class="en-barres">${[2, 3, 4, 5, 6, 7].map((d) => { const p = pct(R.ok[d], R.ten[d]);
        return `<div class="en-barre"><span>${d} pieds (${fr(d * 0.3)} m)</span><i><em style="width:${p ?? 0}%"></em></i><b>${p == null ? "—" : p + " %"}</b></div>`; }).join("")}</div>
      <p class="en-note">Dans une série, les putts avant le raté sont rentrés.</p></div>`;
  } else if (e.type === "mesure") {
    saisie = R.fini ? `<div class="en-consigne"><span class="en-fini">Exercice terminé</span><small>Meilleure valeur : ${fr(R.best)} ${e.unite}</small></div>`
      : `<div class="en-consigne">${esc(e.lignes?.[0]?.t || "Mesure")} · ${R.n + 1} sur ${e.n}<small>${e.id === "vmax" ? "Vitesse de club lue sur le radar, en mph." : `Tape la valeur${e.unite ? " en " + esc(e.unite) : ""}, puis OK.`}</small></div>
        <div class="en-lecture" aria-live="polite">${r.buf ? r.buf + " " + esc(e.unite) : `<span class="en-attente">— ${esc(e.unite)}</span>`}</div>${paveHtml()}`;
    feuille = `<div class="en-feuille-tete"><h3>Feuille</h3><span>meilleure des ${e.n}</span></div>
      <div class="en-mesures">${r.L.map((x) => `<span class="${x === R.best ? "en-max" : ""}">${fr(x)} ${esc(e.unite)}</span>`).join("") || `<span class="meta">aucune mesure</span>`}</div>
      <div class="en-res"><div><span>Record</span><b>${R.best == null ? "—" : fr(R.best) + " " + esc(e.unite)}</b></div></div>
      ${e.id === "vmax" ? `<p class="en-note">La ffgolf ne donne pas de tableau de niveau pour cet exercice : l'historique suit ta progression.</p>` : ""}`;
  } else {
    const nl = nlg(e), k = r.k, P = posJ(e, k), l = e.lignes[P.i], C = CHOIX[l.choix];
    const mode = e.radar ? `<div class="en-mode" role="group" aria-label="Mode de saisie"><button type="button" aria-pressed="${!r.radar}" data-radar="0">Sans radar (zones)</button><button type="button" aria-pressed="${!!r.radar}" data-radar="1">Avec radar (mètres)</button></div>` : "";
    const ou = e.tours === 1 ? `${libUnite(e)} ${P.i + 1} sur ${nl}` : e.ordre === "ligne" ? `Balle ${P.t + 1} sur ${e.tours}` : `Tour ${P.t + 1} sur ${e.tours}`;
    const q = e.geste === "zone" || !GESTES[e.geste] ? (l.choix === "putts" ? "Joue la balle jusqu'au trou, puis touche le résultat." : l.choix === "drive" ? "Où a fini le drive ?" : "Où s'est arrêtée la balle ?") : GESTES[e.geste].q;
    const cb = cibleTxt(e, l, cond);
    const g = e.geste === "reussite" ? " en-g2" : e.geste === "coups" ? " en-g5" : "";
    if (R.fini) saisie = `${mode}<div class="en-consigne"><span class="en-fini">Exercice terminé</span><small>${R.max} résultats saisis. Touche une case de la feuille pour corriger.</small></div>`;
    else if (avecPave(e, r)) saisie = `${mode}<div class="en-consigne">${esc(titreLigne(l, cond))}<small>${ou} · distance au drapeau lue sur le radar, en mètres.</small></div>
        <div class="en-lecture" aria-live="polite">${r.buf ? r.buf + " m" : `<span class="en-attente">— m</span>`}</div>${paveHtml()}`;
    else saisie = `${mode}<div class="en-consigne">${esc(titreLigne(l, cond))}<small>${ou} · ${esc(q)}</small>${cb ? `<small class="en-cible">${esc(cb)}</small>` : ""}</div>
        <div class="en-choix${g}">${C.L.map((o, i) => `<button type="button" class="${o.c === "ok" ? "en-oui" : o.c === "ko" ? "en-non" : ""}" data-zone="${o.c}">${touche(i + 1)}${esc(o.t)}${o.p != null && e.score === "points" ? `<span class="en-pts">${o.p > 0 ? "+" : ""}${o.p}</span>` : ""}</button>`).join("")}</div>`;
    const legende = [...new Set(e.lignes.map((x) => x.choix))].map((ch) => CHOIX[ch].L.map((o) => `${o.court} : ${o.t.replace(/^\S+ (?=Ça|Moyen)/, "").toLowerCase()}`).join(" · ")).join(" — ");
    const colTot = e.tours > 1;
    feuille = `<div class="en-feuille-tete"><h3>Feuille</h3><span>${esc(legende)}</span></div><div class="en-defile"><table class="en-feuille">
      <tr><th class="en-lig">${e.tours === 1 ? libUnite(e) : "Situation"}</th>${e.tours === 1 ? "<th>Résultat</th>" : Array.from({ length: e.tours }, (_, i) => `<th>${i + 1}</th>`).join("")}${colTot ? `<th>${e.score === "points" ? "Pts" : e.score === "reussite" ? "Réussis" : e.score === "dispersion" ? "Méd." : "Total"}</th>` : ""}</tr>
      ${e.lignes.map((li, i) => `<tr><th class="en-lig">${e.tours === 1 ? `<span class="en-num">${i + 1}</span>` : ""}${esc(titreLigne(li, cond))}</th>${Array.from({ length: e.tours }, (_, t) => { const j = idxJ(e, i, t), x = r.L[j], o = x && CHOIX[li.choix].L.find((y) => y.c === x.c);
        return `<td><button type="button" class="en-case ${x ? "" : "en-rien"} ${o?.c === "ok" ? "en-ok-c" : o?.c === "ko" ? "en-ko-c" : ""} ${j === k && !R.fini ? "en-cur" : ""}" data-aller="${j}" aria-label="${esc(titreLigne(li, cond))}${e.tours > 1 ? ", balle " + (t + 1) : ""}">${!o ? "·" : x.m != null ? fr(x.m) : o.court}</button></td>`; }).join("")}
        ${colTot ? `<td class="en-tot">${valLigne(e, li, R.Lg[i])}</td>` : ""}</tr>`).join("")}
      </table></div>
      ${resultatsGrille(e, R, cond)}
      ${statsGrille(e, R, cond)}
      ${e.score === "ressenti" ? `<label class="en-note-seance">Ce que tu retiens (facultatif, pour toi et ton coach)<textarea id="en-note" maxlength="500" rows="3">${esc(s.note || "")}</textarea></label>` : ""}`;
  }
  return `${aideHtml(e)}<div class="en-zone"><section class="en-bloc">${feuille}</section><section class="en-bloc en-saisie">${saisie}${outils}</section></div>`;
}
function resultatsGrille(e, R, cond) {
  const nom = (li) => esc(titreLigne(li, cond));
  if (e.score === "reussite") { const p = pct(R.bon, R.n);
    return `<div class="en-res"><div><span>Réussite</span><b>${p == null ? "—" : p + " %"}</b>${e.obj ? `<span class="en-niv ${p != null && p >= e.obj && R.fini ? "en-n1" : "en-n4"}">objectif ${e.obj} %</span>` : ""}</div>
      ${e.lignes.length > 1 ? e.lignes.map((li, i) => `<div><span>${nom(li)}</span><b>${R.Lg[i].bon}/${R.Lg[i].n}</b></div>`).join("") : ""}</div>`; }
  if (e.score === "coups") return `<div class="en-res"><div><span>Total</span><b>${R.somme} coups</b></div><div><span>Trous joués</span><b>${R.n}/${nlg(e)}</b></div>${R.n ? `<div><span>Moyenne</span><b>${fr(R.somme / R.n)}</b></div>` : ""}</div>`;
  if (e.score === "match") { const c = (k) => R.Lg.reduce((a, L) => a + (L.par[k] || 0), 0);
    return `<div class="en-res"><div><span>Score</span><b>${R.n ? matchTxt(R.tot) : "—"}</b></div><div><span>Gagnés</span><b>${c("up")}</b></div><div><span>Égalités</span><b>${c("sq")}</b></div><div><span>Perdus</span><b>${c("dn")}</b></div></div>`; }
  if (e.score === "ressenti") { const c = (k) => R.Lg.reduce((a, L) => a + (L.par[k] || 0), 0);
    return `<div class="en-res"><div><span>🙂 Ça marche</span><b>${c("bien")}</b></div><div><span>😐 Moyen</span><b>${c("moyen")}</b></div><div><span>🙁 Non</span><b>${c("mal")}</b></div></div><p class="en-note">Pas de score : le ressenti reste dans ton historique (et chez ton coach), il ne compte pas dans Stats.</p>`; }
  return `<div class="en-res">${e.lignes.map((li, i) => { const L = R.Lg[i]; return `<div><span>${nom(li)}</span><b>${valLigne(e, li, L)}</b>${L.niv != null ? pastille(L.niv, L.approx && !!li.med) : `<span>${L.n}/${e.tours}</span>`}</div>`; }).join("")}
    ${e.score === "points" ? `<div><span>Total</span><b>${R.tot}</b>${pastille(R.nivTot)}</div>` : ""}</div>`;
}
function suite(s) {
  const i = s.exercices.indexOf(s.cur), nx = s.exercices[i + 1];
  return nx ? `<button type="button" class="btn plein" data-exo="${nx}">Suivant : ${esc(exo(nx).titre)} →</button>` : s.exercices.length > 1 ? `<button type="button" class="btn plein" data-exo="bilan">Voir le bilan →</button>` : "";
}
function statsGrille(e, R, cond) {
  if (!["points", "dispersion", "reussite"].includes(e.score) || (e.score === "reussite" && e.tours === 1)) return "";
  const barres = e.lignes.map((l, i) => { const L = R.Lg[i], p = pct(L.bon, L.n); return `<div class="en-barre"><span>${esc(titreLigne(l, cond))}</span><i><em style="width:${p ?? 0}%"></em></i><b>${p == null ? "—" : p + " %"}</b></div>`; }).join("");
  const trois = e.lignes.some((l) => l.choix === "putts") ? e.lignes.map((l, i) => { const L = R.Lg[i], p = pct(L.trois, L.n); return `<div class="en-barre"><span>3 putts à ${esc(l.t)}</span><i><em class="en-mal" style="width:${p ?? 0}%"></em></i><b>${p == null ? "—" : p + " %"}</b></div>`; }).join("") : "";
  const d = e.lignes.findIndex((l) => l.choix === "drive"), cotes = d >= 0 && R.Lg[d].n ? `<p class="en-note">Drives ratés : ${R.Lg[d].cotes.g} à gauche, ${R.Lg[d].cotes.d} à droite.</p>` : "";
  const ch = [...new Set(e.lignes.map((l) => CHOIX[l.choix].bon))].join(" · ");
  return `<div class="en-stats"><h4>Réussite : ${esc(ch)}</h4><div class="en-barres">${barres}${trois}</div>${cotes}
    ${e.score === "dispersion" && e.lignes.some((l) => l.med) ? `<p class="en-note">Avec les zones, la médiane est estimée au milieu de la zone : le niveau est « approché ». Avec un radar, il est exact.</p>` : ""}</div>`;
}
function vueBilan(s) {
  return `<div class="en-bilan">${s.exercices.map((id) => { const e = exo(id), R = calc(e, s.resultats[id]);
    const ligne = e.type === "spirale" ? `<div class="en-res"><div><span>Séries ratées</span><b>${R.score}</b>${pastille(R.niv)}</div></div>`
      : e.type === "mesure" ? `<div class="en-res"><div><span>Record</span><b>${R.best == null ? "—" : fr(R.best) + " " + esc(e.unite)}</b></div></div>`
      : resultatsGrille(e, R, s.conditions);
    return `<section class="en-bloc"><div class="en-feuille-tete"><h3>${esc(e.titre)}</h3><span>${R.fini ? "terminé" : e.type === "grille" ? `${R.n}/${R.max}` : "en cours"}</span></div>${ligne}</section>`; }).join("")}</div>`;
}

// ------------------------------------------------------------------ composer une séance
function compo() { if (!etat.compo) etat.compo = { titre: "Ma séance", exos: [] }; return etat.compo; }
const garderCompo = () => lsSet(cleCompo(), JSON.stringify(etat.compo || null));
function vueComposer() {
  const c = compo(), E = c.exos.map(exo).filter(Boolean), mes = Compte.ent().seances || [];
  const m = E.reduce((a, e) => a + e.min, 0), ap = E.reduce((a, e) => a + nbAppuis(e), 0), ba = E.reduce((a, e) => a + nbBalles(e), 0);
  const parSect = {}; E.forEach((e) => { parSect[e.secteur] = (parSect[e.secteur] || 0) + e.min; });
  return `<h2>Composer une séance</h2>
    <div class="en-compo">
      <section class="en-bloc en-groupe">
        <label class="en-champ">Nom de la séance<input id="en-compo-titre" maxlength="120" value="${esc(c.titre)}"></label>
        <div class="en-frise" aria-hidden="true">${E.map((e) => `<i style="flex:${e.min};background:${couleur(e.secteur)}" title="${esc(e.titre)}"></i>`).join("") || "<i></i>"}</div>
        <p class="en-note" style="margin:0">${Object.entries(parSect).map(([s, n]) => `<span class="en-leg"><i class="en-pastille" style="background:${couleur(s)}"></i>${esc(s)} ${dureeTxt(n)}</span>`).join("") || "Ajoute des exercices depuis le catalogue (« + Séance ») ou ci-dessous."}</p>
        <div class="en-chiffres"><div><b>${dureeTxt(m)}</b><span>durée</span></div><div><b>${ba}</b><span>balles</span></div><div><b>${ap}</b><span>appuis</span></div><div><b>≈ ${Math.max(1, Math.round((ap * 1.5) / 60))} min</b><span>ressaisie</span></div></div>
        <ol class="en-liste">${E.map((e, i) => `<li><i class="en-pastille" style="background:${couleur(e.secteur)}"></i><span><b>${esc(e.titre)}</b><small>${esc(resumeGeste(e))} · ${e.duree}</small></span>
          <span class="en-ops"><button type="button" data-compo-haut="${i}" aria-label="Monter">↑</button><button type="button" data-compo-bas="${i}" aria-label="Descendre">↓</button><button type="button" data-compo-retire="${i}" aria-label="Retirer">✕</button></span></li>`).join("")}</ol>
        ${E.length ? `<div class="en-outils"><button type="button" class="btn plein" data-compo-go>Commencer maintenant</button><button type="button" class="btn" data-compo-imprimer>Imprimer la feuille</button>
          <button type="button" class="btn" data-compo-garder>Garder dans Mes séances</button>${ecrivain() ? `<button type="button" class="btn" data-compo-donner>Donner à…</button>` : ""}<button type="button" class="lien" data-compo-vider>Vider</button></div>` : ""}
      </section>
      <section class="en-bloc en-groupe">
        <h3 style="margin:0">Ajouter un exercice</h3>
        <div class="en-ajouts">${tousExos().map((e) => `<button type="button" data-compo-ajout="${e.id}" ${c.exos.includes(e.id) ? "disabled" : ""}><i class="en-pastille" style="background:${couleur(e.secteur)}"></i><span>${esc(e.titre)}<small>${esc(e.secteur)} · ${e.duree}</small></span><b aria-hidden="true">${c.exos.includes(e.id) ? "✓" : "+"}</b></button>`).join("")}</div>
        ${mes.length ? `<h3 style="margin:8px 0 0">Mes séances</h3><div class="en-hist">${mes.map((x) => `<div class="en-hist-ligne"><span class="en-date">${x.exos.length} exos</span><span class="en-quoi">${esc(x.titre)}<small>${x.exos.map((id) => esc(exo(id)?.titre || "exercice retiré")).join(" · ")}</small></span>
          <span class="en-outils" style="margin:0"><button type="button" class="btn" data-compo-charger="${x.id}">Modifier</button><button type="button" class="lien" data-compo-oublier="${x.id}">Supprimer</button></span></div>`).join("")}</div>` : ""}
      </section>
    </div>`;
}

// ------------------------------------------------------------------ feuille A4 (impression), puis ressaisie (#ressaisir=<id>)
const lienRessaisie = (s) => `${location.origin}${location.pathname}#ressaisir=${s.id}`;
const codeCourt = (s) => s.id.replace(/-/g, "").slice(0, 6).toUpperCase();
function qrSvg(texte) {
  try { if (typeof qrcode !== "function") return ""; const q = qrcode(0, "M"); q.addData(texte); q.make(); return q.createSvgTag({ cellSize: 2, margin: 0, scalable: true }); }
  catch { return ""; }
}
const rond = `<span class="fp-o"></span>`, carre = `<span class="fp-x"></span>`, ecrire = `<span class="fp-w"></span>`;
function papierExo(e, cond) {
  const sep = (t) => (e.tours >= 10 && t === 5 ? ' class="fp-sep"' : "");
  const nums = (n) => Array.from({ length: n }, (_, t) => `<th${sep(t)}>${t + 1}</th>`).join("");
  const cb = (l) => { const c = cibleTxt(e, l, cond); if (!c) return ""; if (e.cible.mode === "index" && !cond.i && l.d) return ` <small>(rayon ${CIBLE_INDEX.map(([, , p]) => fr((l.d * p) / 100)).join(" / ")} m : pro / ≤7 / 8-17 / 18+)</small>`; return ` <small>(${esc(c.replace(/^Cible : /, ""))})</small>`; };
  if (e.type === "spirale") return `<table class="fp-g"><tr><th class="fp-l">Série</th>${nums(10)}</tr><tr><td class="fp-l">Putt raté (pieds) ou ✓</td>${`<td>${ecrire}</td>`.repeat(10)}</tr></table>`;
  if (e.type === "mesure") return `<table class="fp-g"><tr><th class="fp-l">écrire la valeur${e.unite ? " (" + esc(e.unite) + ")" : ""}</th>${nums(e.n)}</tr><tr><td class="fp-l">${esc(e.lignes?.[0]?.t || e.titre)}</td>${`<td>${ecrire}</td>`.repeat(e.n)}</tr></table>`;
  if (e.geste === "reussite") {
    if (e.tours === 1) return `<table class="fp-g"><tr><th>n°</th><th class="fp-l">défi</th><th>réussi</th><th>raté</th></tr>${e.lignes.map((l, i) => `<tr><td>${i + 1}</td><td class="fp-l">${esc(titreLigne(l, cond))}${cb(l)}</td><td>${rond}</td><td>${rond}</td></tr>`).join("")}</table>`;
    return `<table class="fp-g"><tr><th class="fp-l">cocher si réussi · case vide = raté</th>${nums(e.tours)}</tr>${e.lignes.map((l) => `<tr><td class="fp-l">${esc(titreLigne(l, cond))}${cb(l)}</td>${Array.from({ length: e.tours }, (_, t) => `<td${sep(t)}>${carre}</td>`).join("")}</tr>`).join("")}</table>`;
  }
  if (e.tours === 1) {
    const C = CHOIX[e.lignes[0].choix].L;
    return `<table class="fp-g"><tr><th>${libUnite(e).toLowerCase()}</th><th class="fp-l">${e.geste === "match" ? "défi et seuils" : "situation"}</th>${C.map((o) => `<th>${esc(o.court)}</th>`).join("")}${e.geste === "ressenti" ? `<th class="fp-l fp-note">note</th>` : ""}</tr>
      ${e.lignes.map((l, i) => `<tr><td>${i + 1}</td><td class="fp-l">${esc(titreLigne(l, cond))}${cb(l)}</td>${`<td>${rond}</td>`.repeat(C.length)}${e.geste === "ressenti" ? "<td></td>" : ""}</tr>`).join("")}</table>`;
  }
  // zone, plusieurs balles : une petite grille par situation (zones en lignes, balles en colonnes), une case par colonne
  return e.lignes.map((l) => { const C = CHOIX[l.choix].L;
    return `<table class="fp-g fp-zone"><tr><th class="fp-l"><b>${esc(titreLigne(l, cond))}</b>${cb(l)} · une case par balle</th>${nums(e.tours)}</tr>
      ${C.map((o) => `<tr><td class="fp-l">${esc(o.court)} · ${esc(o.t)}</td>${Array.from({ length: e.tours }, (_, t) => `<td${sep(t)}>${rond}</td>`).join("")}</tr>`).join("")}</table>`; }).join("");
}
function feuilleA4(s) {
  const E = s.exercices.map(exo).filter(Boolean), ks = [...new Set(E.flatMap((e) => e.conds))];
  const conds = ks.map((k) => `<span><b>${CONDITIONS[k].t}</b>${CONDITIONS[k].L.map(([v, l]) => `<span class="fp-c ${s.conditions[k] === v ? "fp-pris" : ""}">${rond}${esc(l)}</span>`).join("")}</span>`).join("");
  const qr = qrSvg(lienRessaisie(s));
  return `<div class="fp"><i class="fp-coin fp-c1"></i><i class="fp-coin fp-c2"></i><i class="fp-coin fp-c3"></i><i class="fp-coin fp-c4"></i>
    <div class="fp-tete"><div><h1>${esc(s.titre)}</h1><div class="fp-champs"><span>Joueur : <b>${esc(Compte.fiche.nom || "")}</b></span><span>Date : <u></u></span><span>Lieu : <u></u></span>
      <span>${E.length} exercice${E.length > 1 ? "s" : ""} · ${dureeTxt(E.reduce((a, e) => a + e.min, 0))}</span></div></div>
      <div class="fp-qr">${qr || `<span class="fp-sansqr">code</span>`}<span>${codeCourt(s)}</span></div></div>
    ${conds ? `<div class="fp-conds">${conds}</div>` : ""}
    ${E.map((e, i) => `<div class="fp-ex"><div class="fp-t" style="border-color:${couleur(e.secteur)}"><b>${i + 1}. ${esc(e.titre)}</b><span>${esc(resumeGeste(e))}</span></div>
      ${e.aide.length ? `<div class="fp-cons">${e.aide.map(esc).join(" ")}</div>` : ""}${papierExo(e, s.conditions)}</div>`).join("")}
    <div class="fp-pied"><span>Une case par balle, dans l'ordre. Rien à additionner : l'appli calcule.</span><span>Ressaisie : scanner le code, ou Entraînement › À faire › À ressaisir (${codeCourt(s)})</span></div></div>`;
}
function vueFeuille() {
  const s = etat.feuille;
  if (!s) return `<div class="en-bloc en-vide"><p><b>Aucune feuille à imprimer.</b></p><button type="button" class="btn plein" data-vue="catalogue">Ouvrir le catalogue</button></div>`;
  return `<div class="en-noprint en-bloc en-barre-compo"><span><b>Feuille prête.</b> Elle est rangée dans l'onglet « À faire », rubrique « À ressaisir ». Après la séance, scanne le code ou ouvre-la depuis cet onglet.</span>
      <span class="en-outils" style="margin:0"><button type="button" class="btn plein" data-imprimer-maintenant>Imprimer</button><button type="button" class="btn" data-vue="seance">Fermer</button></span></div>
    <div class="fp-defile">${feuilleA4(s)}</div>`;
}
async function preparerFeuille(titre, ids, modele, don = null) {
  const s = nouvelleSeance(titre, ids, modele, don); s.conditions.papier = 1; s.condOuvert = false; delete s.local;
  const error = await enregistrer(s);
  if (error) { signaler("Feuille non enregistrée : " + error.message + ". Vérifie le réseau et recommence."); return; }
  etat.feuille = s; aller("feuille");
}
const aRessaisir = (x) => x.conditions?.papier && !x.terminee && !Object.values(x.resultats || {}).some((r) => (r.L || []).some((v) => v != null));
// saisie brute d'une séance lue en base, remise à la taille attendue par chaque exercice (cases vides comprises)
function completer(x) {
  return Object.fromEntries(x.exercices.filter(exo).map((i) => {
    const e = exo(i), r = { ...vide(e), ...(x.resultats?.[i] || {}) };
    if (e.type === "grille") { r.L = Array.from({ length: e.tours * nlg(e) }, (_, j) => r.L?.[j] || null); r.k = Math.max(0, r.L.findIndex((v) => !v)); }
    return [i, r];
  }));
}
function ouvrirSeance(x) {
  if (x.exercices.some((i) => !exo(i))) { signaler("Cette séance contient un exercice qui n'existe plus dans le catalogue."); return false; }
  envoyerAvantChange();
  etat.seance = { ...x, note: x.note || "", resultats: completer(x), cur: x.exercices[0], condOuvert: !!x.conditions?.papier };
  lsSet(cleLocale(), JSON.stringify({ ...etat.seance, envoyee: true }));   // elle vient du compte
  return true;
}

// ------------------------------------------------------------------ onglet « À faire » (vue « seance ») : séances à reprendre, feuilles à ressaisir
const parDate = (a, b) => (b.jour + (b.modifie_le || "")).localeCompare(a.jour + (a.modifie_le || ""));
const aFaire = () => etat.seances.filter((x) => !x.terminee && x.id !== etat.seance?.id && !donsAFaire().some((d) => d.id === x.don_id)).sort(parDate);   // celles du coach ont leur propre bloc
const pl = (n, mot) => `${n} ${mot}${n > 1 ? "s" : ""}`;
function vueAFaire() {
  const S = aFaire(), papiers = S.filter(aRessaisir), autres = S.filter((x) => !aRessaisir(x));
  const bloc = (titre, note, L, cls = "") => (L.length ? `<section class="en-bloc ${cls}"><div class="en-feuille-tete"><h3>${titre}</h3><span>${note}</span></div><div class="en-hist">${L.join("")}</div></section>` : "");
  return vueDonsRecus() + bloc("À reprendre", "séances commencées, pas terminées", autres.map((s) => `<div class="en-hist-ligne"><span class="en-date">${fmtDate(s.jour)}</span>
      <span class="en-quoi">${esc(s.titre)}<small>${pl(s.exercices.filter((id) => s.scores?.[id]?.fini).length, "exercice")} fait${s.exercices.filter((id) => s.scores?.[id]?.fini).length > 1 ? "s" : ""} sur ${s.exercices.length}</small></span>
      <span class="en-outils"><button type="button" class="btn" data-apercu="${s.id}">Voir</button><button type="button" class="btn plein" data-ouvrir="${s.id}">Reprendre</button><button type="button" class="lien" data-suppr="${s.id}">Supprimer</button></span></div>`))
    + bloc("À ressaisir", "feuilles imprimées, pas encore recopiées", papiers.map((s) => `<div class="en-hist-ligne"><span class="en-date">${codeCourt(s)}</span>
      <span class="en-quoi">${esc(s.titre)}<small>imprimée le ${fmtDate(s.cree_le ? s.cree_le.slice(0, 10) : s.jour)} · ${pl(s.exercices.length, "exercice")}</small></span>
      <span class="en-outils"><button type="button" class="btn" data-apercu="${s.id}">Voir</button><button type="button" class="btn" data-reimprimer="${s.id}">Réimprimer</button><button type="button" class="btn plein" data-ouvrir="${s.id}">Ressaisir</button><button type="button" class="lien" data-suppr="${s.id}">Supprimer</button></span></div>`), "en-a-ressaisir");
}

// contenu d'une séance à faire, sans la démarrer
function vueApercu(x) {
  const E = x.exercices.map(exo).filter(Boolean), papier = aRessaisir(x), perdus = x.exercices.length - E.length;
  return `<div class="en-outils" style="margin:0"><button type="button" class="btn" data-vue="seance">← À faire</button></div>${blocSupprimer()}
    <div class="en-feuille-tete"><h2>${esc(x.titre)}</h2><span>${pl(x.exercices.length, "exercice")} · ${dureeTxt(E.reduce((a, e) => a + e.min, 0))} · ${E.reduce((a, e) => a + nbBalles(e), 0)} balles</span></div>
    ${x.don ? `<div class="en-bloc en-dons"><b>${esc(x.don.coach)}</b> te demande cette séance ${quand(x.don)}${x.don.mot ? `<p class="en-note">« ${esc(x.don.mot)} »</p>` : ""}</div>` : ""}
    ${E.map((e, i) => `<section class="en-bloc"><div class="en-feuille-tete"><h3><i class="en-pastille" style="background:${couleur(e.secteur)}"></i>${i + 1}. ${esc(e.titre)}</h3><span>${x.scores?.[e.id]?.fini ? "fait" : e.duree}</span></div>
      <p class="en-note" style="margin:0 0 8px">${esc(resumeGeste(e))}${e.resume ? `<br>${esc(e.resume)}` : ""}</p>${aideHtml(e)}</section>`).join("")}
    ${perdus ? `<p class="en-note">${pl(perdus, "exercice")} retiré${perdus > 1 ? "s" : ""} du catalogue.</p>` : ""}
    ${x.don ? `<div class="en-outils">${seanceDuDon(x.don) ? "" : `<button type="button" class="btn" data-don-imprimer="${x.id}">Imprimer</button><button type="button" class="btn plein" data-don-faire="${x.id}">Commencer</button>`}<button type="button" class="lien" data-don-refus="${x.id}">Je ne peux pas</button></div>` : `<div class="en-outils">${papier ? `<button type="button" class="btn" data-reimprimer="${x.id}">Réimprimer</button>` : ""}<button type="button" class="btn plein" data-ouvrir="${x.id}">${papier ? "Ressaisir" : "Reprendre"}</button><button type="button" class="lien" data-suppr="${x.id}">Supprimer</button></div>`}`;
}
// supprimer une séance (À faire, Historique) : toujours confirmé, c'est définitif
function blocSupprimer() {
  const x = etat.confirmer?.type === "suppr" && etat.seances.find((y) => y.id === etat.confirmer.id); if (!x) return "";
  const saisi = !aRessaisir(x) && Object.values(x.resultats || {}).some((r) => (r.L || []).some((v) => v != null));
  return `<div class="en-bloc en-a-supprimer" role="alert"><p style="margin:0"><b>Supprimer « ${esc(x.titre)} » du ${fmtDate(x.jour)} ?</b> ${saisi ? "Tout ce qui a été saisi est effacé et sort de « Mes progrès »." : aRessaisir(x) ? "La feuille imprimée ne pourra plus être ressaisie." : "Rien n'y a été saisi."} C'est définitif.${x.don_id && donRecu(x.don_id)?.recu ? " La demande de ton coach reviendra dans « À faire »." : ""}</p>
    <div class="en-outils"><button type="button" class="btn plein" data-suppr-oui="${x.id}">Supprimer</button><button type="button" class="btn" data-confirmer-non>Garder</button></div></div>`;
}
// refaire une séance terminée : une nouvelle séance avec les mêmes exercices, l'ancienne garde ses résultats
function blocRefaire() {
  const x = etat.confirmer?.type === "refaire" && etat.seances.find((y) => y.id === etat.confirmer.id); if (!x) return "";
  return `<div class="en-bloc en-a-ressaisir"><p style="margin:0"><b>Refaire « ${esc(x.titre)} » :</b> les mêmes exercices, dans une nouvelle séance.</p>
    <div class="en-outils"><button type="button" class="btn plein" data-refaire-ici="${x.id}">Sur l'écran</button><button type="button" class="btn" data-refaire-papier="${x.id}">Imprimer une feuille</button><button type="button" class="lien" data-confirmer-non>Annuler</button></div></div>`;
}

// ------------------------------------------------------------------ historique : ce qui est terminé (progrès par exercice, séances, bilan en lecture seule)
// sens du résultat : 1 = plus haut est mieux, -1 = plus bas est mieux, 0 = pas de score (ressenti)
function sensDe(e, p) {
  if (p.val == null) return 0;
  if (e.type === "spirale" || e.score === "coups") return -1;
  return e.type !== "mesure" && !["points", "reussite", "match"].includes(e.score) && /^médiane/.test(p.txt) ? -1 : 1;
}
function valTxt(e, p) {
  if (e.type === "spirale") return `${pl(p.val, "série")} ratée${p.val > 1 ? "s" : ""}${p.val >= 10 ? " sur 10" : ""}`;
  if (e.type === "mesure") return `${fr(p.val)} ${e.unite || ""}`.trim();
  if (e.score === "points") return pl(p.val, "point");
  if (e.score === "coups") return `${p.val} coups`;
  if (e.score === "match") return matchTxt(p.val);
  return sensDe(e, p) < 0 ? `${fr(p.val)} m d'écart` : `${p.val} %`;
}
// tendance : la dernière fois comparée à la moyenne des 3 précédentes ; un petit écart reste « stable »
function tendance(e, V, sens) {
  if (V.length < 2) return ["", "première fois"];
  const av = V.slice(-4, -1), ref = av.reduce((a, b) => a + b, 0) / av.length, ecart = (V[V.length - 1] - ref) * sens;
  const seuil = e.type === "mesure" ? Math.abs(ref) * 0.02 : e.type === "spirale" || e.score === "coups" || e.score === "match" ? 0.5 : e.score === "points" || sens < 0 ? Math.abs(ref) * 0.05 : 5;
  return ecart > seuil ? ["en-haut", "↗ en progrès"] : ecart < -seuil ? ["en-bas-t", "↘ en baisse"] : ["", "→ stable"];
}
function progres(e) {
  const P = [...etat.seances].sort(parDate).reverse().map((s) => ({ jour: s.jour, p: s.scores?.[e.id]?.fini ? s.scores[e.id].principal : null })).filter((x) => x.p);
  if (!P.length) return null;
  const der = P[P.length - 1], sens = sensDe(e, der.p), M = P.filter((x) => sensDe(e, x.p) === sens);   // même mesure seulement
  if (!sens) return { e, n: P.length, der };
  const V = M.map((x) => x.p.val), best = sens > 0 ? Math.max(...V) : Math.min(...V);
  return { e, n: P.length, der, sens, V: M, record: M.find((x) => x.p.val === best), t: tendance(e, V, sens) };
}
const secteursDe = (s) => [...new Set(s.exercices.map((id) => exo(id)?.secteur).filter(Boolean))];
function listesHistorique() {
  const f = etat.histSecteur, mots = plier(etat.histCherche).split(" ").filter(Boolean), a = (txt) => { const t = plier(txt); return mots.every((m) => t.includes(m)); };
  const E = [...tousExos(), ...DONNES].filter((e) => (!f || e.secteur === f) && a(e.titre + " " + e.secteur)).map(progres).filter(Boolean);
  const S = etat.seances.filter((s) => s.terminee && (!f || secteursDe(s).includes(f)) && a([s.titre, fmtDate(s.jour), ...s.exercices.map((id) => exo(id)?.titre || "")].join(" "))).sort(parDate);
  if (!E.length && !S.length) return `<div class="en-bloc en-vide"><p><b>Aucun résultat.</b></p><p class="meta">Change la recherche ou le secteur.</p></div>`;
  return (E.length ? `<section class="en-bloc"><div class="en-feuille-tete"><h3>Mes progrès</h3><span>dernière fois comparée aux 3 précédentes</span></div><div class="en-hist">${E.map(({ e, n, der, sens, V, record, t }) => `<div class="en-hist-ligne en-prog">
      <span class="en-date"><i class="en-pastille" style="background:${couleur(e.secteur)}"></i>${esc(e.secteur)}</span>
      <span class="en-quoi">${esc(e.titre)}<small>${n > 1 ? `${n} fois · dernière le` : "fait le"} ${fmtDate(der.jour)}${n > 1 && sens ? ` · ${sens > 0 ? "plus haut" : "plus bas"}, c'est mieux` : ""}${n === 1 && sens ? " · refais-le pour voir ta progression" : ""}</small></span>
      <span class="en-chif"><b>${sens ? esc(valTxt(e, der.p)) : esc(der.p.txt)}</b>${pastille(der.p.niv)}${sens && V.length > 1 ? `<small>record : ${esc(valTxt(e, record.p))}</small>` : ""}</span>
      ${sens ? `<span class="en-tend ${t[0]}" title="${esc(V.slice(-5).map((x) => fmtDate(x.jour) + " : " + valTxt(e, x.p)).join("\n"))}">${t[1]}</span>` : "<span></span>"}</div>`).join("")}</div></section>` : "")
    + (S.length ? `<section class="en-bloc"><div class="en-feuille-tete"><h3>Séances terminées</h3><span>${S.length}</span></div><div class="en-hist">${S.map((s) => `<div class="en-hist-ligne"><span class="en-date">${fmtDate(s.jour)}</span>
      <span class="en-quoi">${esc(s.titre)}${s.conditions?.papier ? ` <span class="en-brouillon en-coach">feuille</span>` : ""}${s.exercices.map((id) => { const p = s.scores?.[id]?.fini && s.scores[id].principal; return p ? `<small>${esc(exo(id)?.titre || "exercice retiré")} : ${esc(p.txt)} ${pastille(p.niv)}</small>` : ""; }).join("")}</span>
      <span class="en-outils"><button type="button" class="btn" data-bilan="${s.id}">Voir</button><button type="button" class="btn" data-refaire="${s.id}">Refaire</button><button type="button" class="lien" data-suppr="${s.id}">Supprimer</button></span></div>`).join("")}</div></section>` : "");
}
function vueHistorique() {
  if (etat.bilan) return vueBilanSeul(etat.bilan);
  const n = aFaire().length + donsAFaire().length + (etat.seance && !etat.seance.terminee ? 1 : 0);
  const rappel = n ? `<button type="button" class="en-resume-cond" data-vue="seance">${pl(n, "séance")} pas encore terminée${n > 1 ? "s" : ""}<span>voir dans « À faire »</span></button>` : "";
  const T = etat.seances.filter((s) => s.terminee || s.exercices.some((id) => s.scores?.[id]?.fini));
  if (!T.length) return `<h2>Historique</h2>${rappel}<div class="en-bloc en-vide"><p><b>Aucune séance terminée pour l'instant.</b></p><p class="meta">Dès ta première séance terminée, tu verras ici tes scores, ton niveau et tes progrès.</p>${n ? "" : `<button type="button" class="btn plein" data-vue="catalogue">Ouvrir le catalogue</button>`}</div>`;
  const F = [...new Set(T.flatMap(secteursDe))];
  if (!F.includes(etat.histSecteur)) etat.histSecteur = "";
  return `<h2>Historique</h2>${blocSupprimer()}${blocRefaire()}${rappel}
    <input type="search" class="en-cherche" id="en-hist-cherche" placeholder="Chercher un exercice ou une séance" aria-label="Chercher un exercice ou une séance" value="${esc(etat.histCherche)}">
    <div class="en-puces" role="group" aria-label="Filtrer par secteur">${["", ...F].map((x) => `<button type="button" class="en-puce" aria-pressed="${etat.histSecteur === x}" data-hist-secteur="${esc(x)}">${esc(x || "Tout")}</button>`).join("")}</div>
    <div class="en-hist-listes" id="en-hist-listes">${listesHistorique()}</div>`;
}
// bilan d'une séance terminée, sans aucune saisie possible ; « Corriger » rouvre la séance dans son onglet
function vueBilanSeul(x, coach = false) {
  const connus = x.exercices.filter(exo), perdus = x.exercices.filter((id) => !exo(id));
  const conds = Object.entries(x.conditions || {}).map(([k, v]) => CONDITIONS[k]?.L.find(([y]) => y === v)).filter(Boolean).map((y) => y[1]);
  const don = !coach && x.don_id && donRecu(x.don_id), qui = coach && dn.joueurs.find((j) => j.joueur_id === x.user_id);
  return `<div class="en-outils" style="margin:0">${coach ? `<button type="button" class="btn" data-dn-fermer>← Retour au suivi</button>` : `<button type="button" class="btn" data-vue="historique">← Historique</button>`}</div>
    ${etat.fini ? `<div class="en-bloc en-barre-compo" role="status"><span><b>✓ Séance terminée et enregistrée.</b> Tu la retrouves dans Historique, et elle compte dans « Mes progrès ».${don ? ` ${esc(don.coach)} voit ton résultat.` : ""}</span></div>` : ""}${blocSupprimer()}${blocRefaire()}
    <div class="en-feuille-tete"><h2>${qui ? esc(nomJ(qui)) + " · " : ""}${esc(x.titre)}</h2><span>${[fmtDate(x.jour), ...conds].map(esc).join(" · ")}</span></div>
    ${vueBilan({ ...x, exercices: connus, resultats: completer(x) })}
    ${perdus.length ? `<section class="en-bloc"><p class="en-note" style="margin:0">Exercice retiré du catalogue${perdus.map((id) => (x.scores?.[id]?.principal ? ` · ${esc(x.scores[id].principal.txt)}` : "")).join("")}</p></section>` : ""}
    ${x.note ? `<section class="en-bloc"><h3>Note</h3><p>${esc(x.note)}</p></section>` : ""}
    ${coach ? "" : `<div class="en-outils">${connus.length ? `<button type="button" class="btn plein" data-refaire="${x.id}">Refaire</button>` : ""}${perdus.length ? "" : `<button type="button" class="btn" data-ouvrir="${x.id}">Corriger</button>`}<button type="button" class="lien" data-suppr="${x.id}">Supprimer</button></div>`}`;
}

// ------------------------------------------------------------------ écrire un exercice (coach, admin)
const ED_VIDE = { id: null, titre: "", secteur: "Putting", geste: "reussite", choix: "prox", lignes: "", tours: 10, ordre: "ligne", obj: 70, cible: "", pct: 10, min: 20, unite: "", resume: "", aide: "", conds: [] };
const cleEd = () => `gn-entrainement-ed-${Compte.moi?.id || "anon"}`;
function ed() { if (!etat.ed) etat.ed = { ...ED_VIDE, ...(jsonLs(cleEd()) || {}) }; return etat.ed; }
const lireDistance = (t) => { const m = /(\d+(?:[.,]\d+)?)\s*m(?![a-zé])/i.exec(t); return m ? parseFloat(m[1].replace(",", ".")) : undefined; };
function exDepuisEd(x = ed()) {
  const unique = ["coups", "match", "ressenti"].includes(x.geste);
  const lignes = x.lignes.split("\n").map((t) => t.trim()).filter(Boolean).slice(0, 18).map((t) => ({ t: t.slice(0, 80), d: lireDistance(t) }));
  const e = { id: x.id || "coach-" + uuid().slice(0, 8), titre: x.titre.trim().slice(0, 60) || "Exercice sans nom", secteur: x.secteur, geste: x.geste, source: "coach", brouillon: true,
    lignes: lignes.length ? lignes : [{ t: "Situation 1" }], resume: x.resume.trim().slice(0, 200), aide: x.aide.split("\n").map((t) => t.trim()).filter(Boolean).slice(0, 8),
    min: Math.max(5, Math.min(180, +x.min || 15)), conds: [...x.conds] };
  if (x.geste === "zone") e.choix = x.choix;
  if (x.geste === "mesure") { e.n = Math.max(1, Math.min(20, +x.tours || 5)); e.unite = x.unite.trim().slice(0, 10); e.lignes = e.lignes.slice(0, 1); }
  else { e.tours = unique ? 1 : Math.max(1, Math.min(20, +x.tours || 1)); e.ordre = x.ordre; }
  if (x.geste === "reussite" && +x.obj > 0) e.obj = Math.min(100, +x.obj);
  if (x.cible && ["reussite", "zone"].includes(x.geste)) e.cible = x.cible === "fixe" ? { mode: "fixe", pct: Math.max(1, Math.min(50, +x.pct || 10)) } : { mode: x.cible };
  return preparer(e);
}
function erreursEd(x = ed()) {
  const E = [], n = x.lignes.split("\n").filter((t) => t.trim()).length;
  if (!x.titre.trim()) E.push("Donne un nom à l'exercice.");
  if (!n) E.push("Écris au moins une situation (une par ligne).");
  if (n > 18) E.push("18 situations au plus : les suivantes sont ignorées.");
  if (x.cible === "index" || x.cible === "fixe") { const sans = x.lignes.split("\n").filter((t) => t.trim() && lireDistance(t) == null).length; if (sans) E.push(`${sans} situation${sans > 1 ? "s" : ""} sans distance en mètres (« 15 m ») : la cible ne peut pas y être calculée.`); }
  if (["reussite", "zone"].includes(x.geste) && !["coups", "match", "ressenti"].includes(x.geste) && (+x.tours < 1 || +x.tours > 20)) E.push("Entre 1 et 20 balles par situation.");
  return E;
}
function vueEcrire() {
  if (!ecrivain()) return `<div class="en-bloc en-vide"><p><b>Réservé aux coachs.</b></p><p class="meta">L'écriture d'exercices sera ouverte aux joueurs plus tard.</p></div>`;
  const x = ed(), opt = (v, l, cur) => `<option value="${esc(v)}" ${String(cur) === String(v) ? "selected" : ""}>${esc(l)}</option>`;
  const lignesN = x.geste === "coups" ? "Les trous, un par ligne (situation de chaque trou)" : x.geste === "match" ? "Les défis, un par ligne (avec leurs seuils)" : x.geste === "ressenti" ? "Les variantes, une par ligne" : x.geste === "mesure" ? "Ce qu'on mesure (une ligne)" : "Les situations, une par ligne (« 15 m rough »)";
  return `<h2>Écrire un exercice</h2>
    <p class="en-note" style="margin:0">Tes exercices restent dans ton compte : tu peux les essayer et les mettre dans tes séances. Pour les donner à tes joueurs, envoie-les à GolfNexus (« Copier la fiche ») : le partage direct arrive avec la prochaine étape. <a href="aide.html#coach">Notice détaillée</a></p>
    <div class="en-ed">
      <section class="en-bloc en-groupe">
        <label class="en-champ">1 · Nom<input id="ed-titre" maxlength="60" value="${esc(x.titre)}" placeholder="Ex. : Chips à cible 10 / 15 / 20 m"></label>
        <label class="en-champ">2 · Secteur<select id="ed-secteur">${Object.keys(SECTEURS).map((s) => opt(s, s, x.secteur)).join("")}</select></label>
        <div class="en-champ"><span>3 · À chaque balle, le joueur touche…</span>
          <div class="en-gestes" role="radiogroup" aria-label="Façon de noter">${Object.entries(GESTES).map(([k, g]) => `<button type="button" role="radio" aria-checked="${x.geste === k}" data-ed-geste="${k}">
            <b>${esc(g.nom)}</b><span class="en-mini">${exemple(k).map((t) => `<i>${esc(t)}</i>`).join("")}</span><small>${esc(g.aide)}</small></button>`).join("")}</div></div>
        ${x.geste === "zone" ? `<div class="en-champ"><span>Quelles zones ?</span>
          <div class="en-gestes en-zones" role="radiogroup" aria-label="Zones proposées">${ZONES.map((z) => `<button type="button" role="radio" aria-checked="${x.choix === z}" data-ed-choix="${z}">
            <b>${esc(CHOIX[z].t)}</b><span class="en-mini">${CHOIX[z].L.map((o) => `<i>${esc(o.court)}</i>`).join("")}</span></button>`).join("")}</div></div>` : ""}
        <label class="en-champ">4 · ${lignesN}<textarea id="ed-lignes" rows="5" placeholder="10 m bon lie&#10;15 m rough&#10;20 m en montée">${esc(x.lignes)}</textarea></label>
        <div class="en-2col">
          <label class="en-champ" ${["coups", "match", "ressenti"].includes(x.geste) ? "hidden" : ""}>5 · ${x.geste === "mesure" ? "Nombre de mesures" : "Balles par situation"}<input id="ed-tours" type="number" min="1" max="20" value="${esc(x.tours)}"></label>
          <label class="en-champ" ${["reussite", "zone"].includes(x.geste) ? "" : "hidden"}>Ordre des balles<select id="ed-ordre">${opt("ligne", "Situation par situation", x.ordre)}${opt("tour", "En alternance (une balle de chaque)", x.ordre)}</select></label>
          <label class="en-champ" ${x.geste === "mesure" ? "" : "hidden"}>Unité<input id="ed-unite" maxlength="10" value="${esc(x.unite)}" placeholder="mph, m…"></label>
        </div>
        <div class="en-2col">
          <label class="en-champ" ${x.geste === "reussite" ? "" : "hidden"}>Objectif (% réussi)<input id="ed-obj" type="number" min="0" max="100" value="${esc(x.obj)}"></label>
          <label class="en-champ" ${["reussite", "zone"].includes(x.geste) ? "" : "hidden"}>Cible<select id="ed-cible">${opt("", "Pas de cible affichée", x.cible)}${opt("trou", "Le trou", x.cible)}${opt("fixe", "Un % fixe de la distance", x.cible)}${opt("index", "Selon l'index du joueur", x.cible)}</select></label>
          <label class="en-champ" ${x.cible === "fixe" && ["reussite", "zone"].includes(x.geste) ? "" : "hidden"}>Rayon (% de la distance)<input id="ed-pct" type="number" min="1" max="50" value="${esc(x.pct)}"></label>
          <label class="en-champ">Durée (minutes)<input id="ed-min" type="number" min="5" max="180" value="${esc(x.min)}"></label>
        </div>
        <fieldset class="en-champ en-conds-ed"><legend>Conditions à demander au début de la séance</legend>${["v", "f", "p", "w"].map((k) => `<label><input type="checkbox" id="ed-cond-${k}" ${x.conds.includes(k) ? "checked" : ""}> ${CONDITIONS[k].t.toLowerCase()}</label>`).join("")}</fieldset>
        <label class="en-champ">Résumé (une phrase, sur la carte du catalogue)<input id="ed-resume" maxlength="200" value="${esc(x.resume)}"></label>
        <label class="en-champ">Consignes (une par ligne : installation, déroulé, ce qui compte comme réussi)<textarea id="ed-aide" rows="4">${esc(x.aide)}</textarea></label>
        <div id="ed-erreurs" class="en-erreurs" aria-live="polite"></div>
        <div class="en-outils"><button type="button" class="btn plein" data-ed-garder>Enregistrer</button><button type="button" class="btn" data-ed-essayer>Enregistrer et essayer</button>
          <button type="button" class="btn" data-ed-copier>Copier la fiche</button><button type="button" class="lien" data-ed-nouveau>Nouvel exercice</button></div>
        <textarea id="ed-json" class="en-json" rows="4" readonly hidden></textarea>
      </section>
      <section class="en-groupe" id="ed-apercu" aria-label="Aperçu"></section>
    </div>
    ${PERSO.length ? `<section class="en-bloc"><div class="en-feuille-tete"><h3>Mes exercices</h3><span>${PERSO.length} · brouillons</span></div><div class="en-hist">${PERSO.map((e) => `<div class="en-hist-ligne"><span class="en-date"><i class="en-pastille" style="background:${couleur(e.secteur)}"></i>${esc(e.secteur)}</span>
      <span class="en-quoi">${esc(e.titre)}<small>${esc(resumeGeste(e))}</small></span>
      <span class="en-outils" style="margin:0">${etat.confirmer?.type === "oublier-exo" && etat.confirmer.id === e.id ? `<button type="button" class="btn plein" data-ed-oublier-oui="${e.id}">Supprimer</button><button type="button" class="btn" data-confirmer-non>Garder</button>`
        : `<button type="button" class="btn" data-ed-modifier="${e.id}">Modifier</button><button type="button" class="lien" data-ed-oublier="${e.id}">Supprimer</button>`}</span></div>`).join("")}</div></section>` : ""}`;
}
// aperçu : la carte du catalogue, l'écran de saisie (inerte) et la grille imprimée, recalculés à chaque frappe
function majApercu() {
  const a = $("ed-apercu"); if (!a) return;
  const e = exDepuisEd(), s = { conditions: {}, resultats: { [e.id]: vide(e) }, exercices: [e.id] };
  if (e.conds.includes("i")) s.conditions.i = "17";
  const tmp = document.createElement("div"); tmp.innerHTML = vueExo(e, s);
  const saisie = tmp.querySelector(".en-saisie"); saisie?.querySelector(".en-outils")?.remove(); saisie?.querySelector(".en-mode")?.remove();
  a.innerHTML = `<div class="en-bloc"><span class="en-type">Ce que le joueur voit à chaque balle${e.cible?.mode === "index" ? " (cible pour un index 8 à 17)" : ""}</span><div class="en-apercu-ecran" inert>${saisie ? saisie.innerHTML : ""}</div></div>
    <div class="en-bloc en-fiche"><span class="en-type">Carte du catalogue</span><span class="en-type"><i class="en-pastille" style="background:${couleur(e.secteur)}"></i>${esc(e.secteur)} · ${esc(GESTES[e.geste].nom)}</span><h3>${esc(e.titre)}</h3><p>${esc(e.resume || "Résumé à écrire.")}</p><p class="en-note" style="margin:0">${esc(resumeGeste(e))} · ${nbAppuis(e)} appuis · ${e.duree}</p></div>
    <div class="en-bloc"><span class="en-type">Sur la feuille imprimée</span><div class="fp-defile"><div class="fp fp-mini"><div class="fp-ex"><div class="fp-t" style="border-color:${couleur(e.secteur)}"><b>${esc(e.titre)}</b><span>${esc(resumeGeste(e))}</span></div>${e.aide.length ? `<div class="fp-cons">${e.aide.map(esc).join(" ")}</div>` : ""}${papierExo(e, s.conditions)}</div></div></div></div>`;
  const er = erreursEd(); $("ed-erreurs").innerHTML = er.map((t) => `<p>${esc(t)}</p>`).join("");
}
// boutons montrés sur la carte de chaque geste (éditeur)
function exemple(k) {
  if (k === "zone") return CHOIX[ed().choix || "prox"].L.map((o) => o.court);
  if (k === "mesure") return ["95", "102", "…", "OK"];
  return CHOIX[GESTES[k].choix].L.map((o) => o.court);
}
function changerGeste(x, g) {
  x.geste = g;
  const d = { reussite: [10, "ligne"], zone: [5, "tour"], mesure: [5, "ligne"] }[g]; if (d) { x.tours = d[0]; x.ordre = d[1]; }
  lsSet(cleEd(), JSON.stringify(x));
}
function lireEd(id) {
  const x = ed(), el = $(id); if (!el) return false;
  const k = id.slice(3);
  if (k.startsWith("cond-")) { const c = k.slice(5); x.conds = el.checked ? [...new Set([...x.conds, c])] : x.conds.filter((y) => y !== c); }
  else x[k] = el.value;
  lsSet(cleEd(), JSON.stringify(x));
  return k === "cible";   // ces champs changent le formulaire lui-même
}
async function garderEd() {
  const er = erreursEd().filter((t) => !/ignorées|sans distance/.test(t));
  if (er.length) { signaler(er[0]); return null; }
  const e = exDepuisEd(), brut = JSON.parse(JSON.stringify(e));
  for (const k of ["type"]) delete brut[k];
  const L = (Compte.ent().exos || []).filter((x) => x.id !== e.id); L.push(brut);
  const ok = await Compte.setEnt({ exos: L });
  if (!ok) return null;
  ed().id = e.id; lsSet(cleEd(), JSON.stringify(ed())); majPerso(); signaler("Exercice enregistré dans ton compte.");
  return e;
}
function edDepuisExo(e) {
  return { ...ED_VIDE, id: e.id, titre: e.titre, secteur: e.secteur, geste: e.geste, choix: e.choix || e.lignes[0]?.choix || "prox", lignes: e.lignes.map((l) => l.t).join("\n"),
    tours: e.geste === "mesure" ? e.n : e.tours, ordre: e.ordre || "ligne", obj: e.obj || 0, cible: e.cible?.mode || "", pct: e.cible?.pct || 10, min: e.min, unite: e.unite || "",
    resume: e.resume || "", aide: (e.aide || []).join("\n"), conds: (e.conds || []).filter((c) => c !== "i") };
}

// ------------------------------------------------------------------ navigation et événements
function aller(vue, bilan = null, fini = false) { etat.vue = vue; etat.bilan = bilan; etat.fini = fini; etat.apercu = null; etat.fiche = null; etat.confirmer = null; if (location.hash.slice(1) !== vue) history.replaceState(null, "", "#" + vue); rendre(); window.scrollTo(0, 0); }
function lancer(titre, ids, modele, don = null) {
  envoyerAvantChange();
  etat.seance = nouvelleSeance(titre, ids, modele, don); garder(); aller("seance");
}
async function charger() {
  const { data, error } = await sb.from("entrainement_seances").select("*").eq("user_id", Compte.moi.id).order("jour", { ascending: false }).limit(300);
  if (error) { signaler("Lecture des séances impossible : " + error.message); etat.seances = []; return; }
  etat.seances = data || [];
}

const seanceDe = (d) => (d.mienne != null ? (Compte.ent().seances || []).find((y) => y.id === (d.lancerSeance || d.imprimerSeance)) : SEANCES_TYPES.find((y) => y.id === (d.lancerSeance || d.imprimerSeance)));
document.addEventListener("click", async (ev) => {
  const id = ev.target.closest("button")?.id || ev.target.id;
  if (id === "c-sortir" && etat.seance && etat.envoi === "attente") { clearTimeout(etat.minuteur); await envoyer(); }   // dernier appui pas encore parti
  if (nexusClicPanneau(id, rendreCompte)) return;
  if (id === "c-ouvrir") { compte.ouvert = !compte.ouvert; rendreCompte(); return; }
  if (compte.ouvert && !ev.target.closest("#b-pan")) { compte.ouvert = false; rendreCompte(); }
  const t = ev.target.closest("button"); if (!t || !Compte.moi || t.closest("[inert]")) return;
  const d = t.dataset, s = etat.seance;
  if (d.vue === "suivi") { dn.ouvert = null; return ouvrirSuivi(); }
  if (d.vue) return aller(d.vue);
  if (await clicDons(d)) return;
  if (d.lireExo || d.lireSeance) { etat.fiche = { exo: d.lireExo, seance: d.lireSeance, mienne: d.mienne != null, y: scrollY }; etat.confirmer = null; rendre(); window.scrollTo(0, 0); return; }
  if (d.ficheFermer != null) { const y = etat.fiche?.y || 0; etat.fiche = null; etat.confirmer = null; rendre(); window.scrollTo(0, y); return; }   // retour à la même carte
  if (d.filtre) { etat.filtre = d.filtre; return rendre(); }
  if (d.lancerSeance || d.lancerExo) {
    const x = d.lancerSeance ? seanceDe(d) : null; if (d.lancerSeance && !x) return;
    const ids = x ? x.exos.filter(exo) : [d.lancerExo], nouv = x ? [x.titre, ids, d.mienne != null ? "perso" : x.id] : [exo(d.lancerExo).titre, ids, null];
    if (s && !s.terminee && s.exercices.some((i) => (s.resultats[i]?.L || []).some(Boolean))) { etat.confirmer = { type: "remplacer", nouv }; rendre(); window.scrollTo(0, 0); return; }
    return lancer(...nouv);
  }
  if (d.imprimerSeance) { const x = seanceDe(d); if (x) return preparerFeuille(x.titre, x.exos.filter(exo), d.mienne != null ? "perso" : x.id); return; }
  if (d.imprimerCourante != null && s) { await envoyer(); etat.feuille = { ...s }; return aller("feuille"); }
  if (d.imprimerMaintenant != null) { window.print(); return; }
  if (d.reimprimer) { const x = etat.seances.find((y) => y.id === d.reimprimer); if (x) { etat.feuille = x; aller("feuille"); } return; }
  if (d.confirmerOui != null && etat.confirmer?.nouv) { await envoyer(); return lancer(...etat.confirmer.nouv); }
  if (d.confirmerNon != null) { etat.confirmer = null; return rendre(); }
  if (d.histSecteur != null) { etat.histSecteur = d.histSecteur; return rendre(); }
  if (d.apercu) { const x = etat.seances.find((y) => y.id === d.apercu); if (x) { aller("seance"); etat.apercu = x; rendre(); } return; }
  if (d.suppr) { etat.confirmer = { type: "suppr", id: d.suppr }; rendre(); window.scrollTo(0, 0); return; }
  if (d.supprOui) {
    const { data, error } = await sb.from("entrainement_seances").delete().eq("id", d.supprOui).select("id");
    if (error || !data?.length) { signaler("Suppression impossible : " + (error?.message || "séance introuvable, recharge la page")); return; }
    etat.seances = etat.seances.filter((x) => x.id !== d.supprOui);
    if (etat.seance?.id === d.supprOui) { clearTimeout(etat.minuteur); etat.seance = null; lsSet(cleLocale(), ""); }
    signaler("Séance supprimée."); return aller(etat.vue);
  }
  if (d.refaire) { etat.confirmer = { type: "refaire", id: d.refaire }; rendre(); window.scrollTo(0, 0); return; }
  if (d.refaireIci || d.refairePapier) {
    const x = etat.seances.find((y) => y.id === (d.refaireIci || d.refairePapier)), ids = x ? x.exercices.filter(exo) : [];
    if (!ids.length) { signaler("Les exercices de cette séance n'existent plus dans le catalogue."); return; }
    if (d.refairePapier) return preparerFeuille(x.titre, ids, x.modele);
    if (await rangee()) lancer(x.titre, ids, x.modele); return;
  }
  if (d.bilan) { const x = etat.seances.find((y) => y.id === d.bilan); if (x) aller("historique", x); return; }
  if (d.ouvrir) {
    if (s?.id === d.ouvrir) return aller("seance");
    const x = etat.seances.find((y) => y.id === d.ouvrir); if (!x || !(await rangee())) return;
    if (ouvrirSeance(x)) aller("seance"); return;
  }
  // composer
  if (d.compoAjout) { const c = compo(); if (!c.exos.includes(d.compoAjout)) c.exos.push(d.compoAjout); garderCompo(); return rendre(); }
  if (d.compoRetire != null) { compo().exos.splice(+d.compoRetire, 1); garderCompo(); return rendre(); }
  if (d.compoHaut != null || d.compoBas != null) { const L = compo().exos, i = +(d.compoHaut ?? d.compoBas), j = d.compoHaut != null ? i - 1 : i + 1; if (j >= 0 && j < L.length) [L[i], L[j]] = [L[j], L[i]]; garderCompo(); return rendre(); }
  if (d.compoVider != null) { etat.compo = { titre: "Ma séance", exos: [] }; garderCompo(); return rendre(); }
  if (d.compoGo != null) { const c = compo(); if (!c.exos.length) return; if (s && !s.terminee && s.exercices.some((i) => (s.resultats[i]?.L || []).some(Boolean))) await envoyer(); return lancer(c.titre || "Ma séance", c.exos.filter(exo), "perso"); }
  if (d.compoImprimer != null) { const c = compo(); if (c.exos.length) return preparerFeuille(c.titre || "Ma séance", c.exos.filter(exo), "perso"); return; }
  if (d.compoGarder != null) { const c = compo(); if (!c.exos.length) return; const L = (Compte.ent().seances || []).filter((x) => x.id !== c.id); c.id = c.id || "s-" + uuid().slice(0, 8);
    L.push({ id: c.id, titre: (c.titre || "Ma séance").slice(0, 120), exos: [...c.exos] }); if (await Compte.setEnt({ seances: L })) signaler("Séance gardée dans « Mes séances »."); garderCompo(); return rendre(); }
  if (d.compoCharger) { const x = (Compte.ent().seances || []).find((y) => y.id === d.compoCharger); if (x) { etat.compo = { id: x.id, titre: x.titre, exos: [...x.exos] }; garderCompo(); } return rendre(); }
  if (d.compoOublier) { await Compte.setEnt({ seances: (Compte.ent().seances || []).filter((y) => y.id !== d.compoOublier) }); return rendre(); }
  // écrire un exercice
  if (d.edGeste) { changerGeste(ed(), d.edGeste); return rendre(); }
  if (d.edChoix) { ed().choix = d.edChoix; lsSet(cleEd(), JSON.stringify(ed())); return rendre(); }
  if (d.edGarder != null) { if (await garderEd()) rendre(); return; }
  if (d.edEssayer != null) { const e = await garderEd(); if (e) lancer(e.titre, [e.id], null); return; }
  if (d.edCopier != null) { const txt = JSON.stringify(exDepuisEd(), (k, v) => (k === "type" ? undefined : v), 1); const j = $("ed-json"); j.hidden = false; j.value = txt;
    try { await navigator.clipboard.writeText(txt); signaler("Fiche copiée : colle-la dans un e-mail à GolfNexus."); } catch { j.select(); signaler("Sélectionne le texte affiché et copie-le."); } return; }
  if (d.edNouveau != null) { etat.ed = { ...ED_VIDE }; lsSet(cleEd(), JSON.stringify(etat.ed)); return rendre(); }
  if (d.edModifier) { const e = PERSO.find((x) => x.id === d.edModifier); if (e) { etat.ed = edDepuisExo(e); lsSet(cleEd(), JSON.stringify(etat.ed)); rendre(); window.scrollTo(0, 0); } return; }
  if (d.edOublier) { etat.confirmer = { type: "oublier-exo", id: d.edOublier }; return rendre(); }
  if (d.edOublierOui) { await Compte.setEnt({ exos: (Compte.ent().exos || []).filter((x) => x.id !== d.edOublierOui) }); majPerso(); if (etat.ed?.id === d.edOublierOui) etat.ed.id = null; etat.confirmer = null; return rendre(); }
  if (!s) return;
  if (d.exo) { s.cur = d.exo; garder(); rendre(); window.scrollTo(0, 0); return; }
  if (d.condOuvrir != null) { s.condOuvert = true; return rendre(); }
  if (d.condFermer != null) { s.condOuvert = false; return rendre(); }
  if (d.cond) { const ks = [...new Set(s.exercices.flatMap((i) => exo(i).conds))], avant = ks.every((k) => s.conditions[k]); s.conditions[d.cond] = d.v; if (!avant && ks.every((k) => s.conditions[k])) s.condOuvert = false; garder(); return rendre(); }
  if (d.radar) { rc().radar = d.radar === "1"; rc().buf = ""; garder(); return rendre(); }
  if (d.annuler != null) return annuler();
  if (d.aller != null) { rc().k = +d.aller; rc().buf = ""; return rendre(); }
  if (d.ch) return choisir(d.ch === "ok" ? "ok" : +d.ch);
  if (d.zone) return choisir({ c: d.zone });
  if (d.pave) return pave(d.pave);
  if (d.cloturer != null) { s.terminee = true; garder(); }
  if (d.fermerSeance != null || d.cloturer != null) {
    if (!(await rangee())) return rendre();
    const x = s.terminee ? etat.seances.find((y) => y.id === s.id) : null;
    etat.seance = null; lsSet(cleLocale(), ""); return x ? aller("historique", x, true) : aller("seance");
  }
  if (d.supprimer != null) { etat.confirmer = { type: "supprimer" }; return rendre(); }
  if (d.supprimerOui != null) {
    clearTimeout(etat.minuteur);   // un envoi en attente recréerait la séance
    const { error } = await sb.from("entrainement_seances").delete().eq("id", s.id);
    if (error) { signaler("Suppression impossible : " + error.message); return; }
    etat.seances = etat.seances.filter((x) => x.id !== s.id); etat.seance = null; lsSet(cleLocale(), ""); signaler("Séance supprimée."); return aller("seance");
  }
});
document.addEventListener("input", (ev) => {
  const id = ev.target.id;
  if (saisieDons(ev.target)) return;
  if (id === "en-compo-titre") { compo().titre = ev.target.value; garderCompo(); return; }
  if (id === "en-hist-cherche") { etat.histCherche = ev.target.value; $("en-hist-listes").innerHTML = listesHistorique(); return; }
  if (id === "en-note" && etat.seance) { etat.seance.note = ev.target.value; garder(); return; }
  if (id === "en-jour" && etat.seance && ev.target.value) { etat.seance.jour = ev.target.value > AUJ ? AUJ : ev.target.value; garder(); return; }
  if (id.startsWith("ed-") && id !== "ed-json") { if (lireEd(id)) { rendre(); const el = $(id); if (el) el.focus(); } else majApercu(); }
});
document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape" && compte.ouvert) { compte.ouvert = false; rendreCompte(); return; }
  if (ev.ctrlKey || ev.metaKey || ev.altKey || etat.vue !== "seance" || !etat.seance || etat.seance.cur === "bilan") return;
  if (ev.target.closest("input, textarea, select")) return;
  const e = cur(), r = rc(), n = /^[0-9]$/.test(ev.key) ? +ev.key : null, pav = avecPave(e, r);
  if (ev.key === "Backspace") { ev.preventDefault(); if (pav && r.buf) { r.buf = r.buf.slice(0, -1); return rendre(); } return annuler(); }
  if (e.type === "grille" && (ev.key === "ArrowRight" || ev.key === "ArrowLeft")) { r.k = Math.max(0, Math.min(r.L.length - 1, r.k + (ev.key === "ArrowRight" ? 1 : -1))); return rendre(); }
  if (pav) { if (n != null) pave(String(n)); else if (ev.key === "," || ev.key === ".") pave(","); else if (ev.key === "Enter") pave("ok"); return; }
  if (n == null) return;
  if (e.type === "spirale") { if (n === 0) choisir("ok"); else if (n <= 6) choisir(n + 1); return; }
  const C = CHOIX[e.lignes[posJ(e, r.k).i].choix].L; if (n >= 1 && n <= C.length) choisir({ c: C[n - 1].c });
});
// #ressaisir=<id> : le code QR de la feuille imprimée ouvre la séance à recopier
function ressaisirDepuisLien() {
  const m = /ressaisir=([0-9a-f-]{36})/i.exec(location.hash); if (!m) return false;
  const x = etat.seances.find((y) => y.id === m[1].toLowerCase());
  if (!x) { signaler("Feuille introuvable dans ton compte : vérifie que tu es connecté avec le compte qui l'a imprimée."); return false; }
  if (ouvrirSeance(x)) { aller("seance"); return true; }
  return false;
}
window.addEventListener("hashchange", () => {
  if (!demarre) return;
  if (ressaisirDepuisLien()) return;
  const v = location.hash.slice(1); if (VUES.includes(v) && (v !== etat.vue || etat.bilan) && v !== "feuille" && (!RESERVEES.includes(v) || ecrivain())) v === "suivi" ? ouvrirSuivi() : aller(v);
});

let demarre = false;
async function entrer() {
  if (demarre) return;
  demarre = true;
  const { data } = await sb.auth.getSession();
  try { await Compte.connecter(data.session.user); } catch (e) { signaler("Lecture du compte impossible : " + (e.message || e)); }
  majPerso();
  etat.compo = jsonLs(cleCompo());
  document.body.classList.remove("verrou");
  rendreCompte();
  await Promise.all([charger(), chargerDons()]);
  const loc = jsonLs(cleLocale());
  if (loc?.id && loc.exercices?.every((i) => exo(i))) { etat.seance = loc; if (!etat.seances.some((x) => x.id === loc.id) || loc.local) envoyer();
    if (loc.terminee && await rangee()) { etat.seance = null; lsSet(cleLocale(), ""); } }
  if (ressaisirDepuisLien()) return;
  const v = location.hash.slice(1);
  if (v === "suivi" && ecrivain()) return ouvrirSuivi();
  aller(VUES.includes(v) && v !== "feuille" && (!RESERVEES.includes(v) || ecrivain()) ? v : etat.seance ? "seance" : "catalogue");
}
nexusBrancherAccueil();
if (sb) nexusDemarrer(entrer);
