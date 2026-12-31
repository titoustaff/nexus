// Séances données : le coach donne une séance à des joueurs ou à des équipes, avec une date limite (31/12/2026).
// Tables entrainement_dons*, fonctions entrainement_donner / entrainement_mes_dons (supabase/entrainement-dons.sql).
// Chargé avant app.js ; ses fonctions s'en servent une fois la page démarrée.
"use strict";
let DONNES = [];   // exercices de coach reçus avec une séance donnée : utilisables, mais hors du catalogue
const dn = { recus: [], envoyes: [], cibles: [], refus: [], seances: [], equipes: [], joueurs: [], form: null, filtre: "cours", cherche: "", ouvert: null, retirer: false };
const cleDons = () => `gn-entrainement-dons-${Compte.moi?.id || "anon"}`;
const enRetard = (d) => !!d.avant_le && d.avant_le < AUJ;

// un exercice venu d'un autre compte : seulement les champs connus, bornés
function exoRecu(x) {
  if (!x || !/^[a-z0-9~-]{3,60}$/i.test(x.id || "") || !GESTES[x.geste] || !SECTEURS[x.secteur] || !Array.isArray(x.lignes) || !x.lignes.length) return null;
  const t = (v, n) => String(v ?? "").slice(0, n), num = (v, a, b, d) => Math.max(a, Math.min(b, Number.isFinite(+v) ? +v : d));
  const e = { id: x.id, titre: t(x.titre, 60) || "Exercice", secteur: x.secteur, geste: x.geste, source: "coach", resume: t(x.resume, 200), aide: (Array.isArray(x.aide) ? x.aide : []).slice(0, 8).map((a) => t(a, 300)),
    min: num(x.min, 5, 180, 15), conds: (Array.isArray(x.conds) ? x.conds : []).filter((c) => CONDITIONS[c]),
    lignes: x.lignes.slice(0, 18).map((l) => ({ t: t(l?.t, 80), d: Number.isFinite(l?.d) ? l.d : undefined })) };
  if (x.geste === "zone") { if (!CHOIX[x.choix]) return null; e.choix = x.choix; }
  if (x.geste === "mesure") { e.n = num(x.n, 1, 20, 5); e.unite = t(x.unite, 10).replace(/[<>&"']/g, ""); }
  else { e.tours = Math.round(num(x.tours, 1, 20, 1)); e.ordre = x.ordre === "ligne" ? "ligne" : "tour"; }
  if (+x.obj > 0) e.obj = num(x.obj, 1, 100, 70);
  if (["trou", "index", "fixe"].includes(x.cible?.mode)) e.cible = { mode: x.cible.mode, ...(x.cible.mode === "fixe" ? { pct: num(x.cible.pct, 1, 50, 10) } : {}) };
  return preparer(e);
}
function majDonnes() {
  const vus = new Map();
  for (const d of [...dn.recus, ...dn.envoyes]) for (const x of d.exos || []) { const e = exoRecu(x); if (e) vus.set(e.id, e); }
  DONNES = [...vus.values()];
}
// l'exercice du coach part avec la séance, figé : son identifiant porte une empreinte du contenu (modifié ensuite = autre exercice)
function figer(e) {
  const x = JSON.parse(JSON.stringify({ titre: e.titre, secteur: e.secteur, geste: e.geste, choix: e.choix, lignes: e.lignes.map((l) => ({ t: l.t, d: l.d })), tours: e.tours, ordre: e.ordre, n: e.n, unite: e.unite, obj: e.obj, cible: e.cible,
    resume: e.resume, aide: e.aide, min: e.min, conds: e.conds }));
  let h = 5381; for (const c of JSON.stringify(x)) h = ((h * 33) ^ c.codePointAt(0)) >>> 0;
  return { id: `${e.id.split("~")[0]}~${h.toString(36)}`, ...x };
}

// ------------------------------------------------------------------ joueur : « Demandé par ton coach » (À faire)
async function chargerDons() {
  const { data, error } = await sb.rpc("entrainement_mes_dons");
  if (error) dn.recus = jsonLs(cleDons()) || [];   // hors réseau : ce qui était déjà reçu reste faisable
  else { dn.recus = data || []; lsSet(cleDons(), JSON.stringify(dn.recus)); }
  majDonnes();
}
const seanceDuDon = (d) => { const L = etat.seances.filter((s) => s.don_id === d.id); if (etat.seance?.don_id === d.id && !L.some((s) => s.id === etat.seance.id)) L.push(etat.seance); return L.find((s) => s.terminee) || L[0] || null; };
const donRecu = (id) => dn.recus.find((d) => d.id === id);
const donsAFaire = () => dn.recus.filter((d) => d.recu && !d.refus && !seanceDuDon(d)?.terminee && !(etat.seance && etat.seance.don_id === d.id));
const quand = (d) => (d.avant_le ? `<span class="en-quand ${enRetard(d) ? "en-tard" : ""}">${enRetard(d) ? "en retard · c'était pour le" : "avant le"} ${fmtDate(d.avant_le)}</span>` : "");
function vueDonsRecus() {
  const L = donsAFaire(), R = dn.recus.filter((d) => d.recu && d.refus && !seanceDuDon(d)?.terminee);
  if (!L.length && !R.length) return "";
  const rx = etat.confirmer?.type === "don-refus" ? donRecu(etat.confirmer.id) : null;
  return `<section class="en-bloc en-dons"><div class="en-feuille-tete"><h3>Demandé par ton coach</h3><span>${pl(L.length, "séance")}</span></div><div class="en-hist">${L.map((d) => {
    const s = seanceDuDon(d), papier = s && aRessaisir(s);
    if (rx?.id === d.id) return `<div class="en-don-non"><label class="en-champ">Pourquoi tu ne peux pas faire « ${esc(d.titre)} » ? (facultatif, ton coach le lira)<input id="dn-refus-mot" maxlength="300" placeholder="ex. blessé au poignet"></label>
      <div class="en-outils"><button type="button" class="btn plein" data-don-refus-oui="${d.id}">Prévenir mon coach</button><button type="button" class="btn" data-confirmer-non>Annuler</button></div></div>`;
    return `<div class="en-hist-ligne"><span class="en-date">${pl(d.exercices.length, "exo")}</span>
      <span class="en-quoi">${esc(d.titre)} ${quand(d)}<small>${esc(d.coach)}${s ? papier ? " · feuille imprimée, à ressaisir" : " · commencée" : ""}</small>${d.mot ? `<small class="en-mot">« ${esc(d.mot)} »</small>` : ""}</span>
      <span class="en-outils"><button type="button" class="btn" data-don-voir="${d.id}">Voir</button>${s ? `${papier ? `<button type="button" class="btn" data-reimprimer="${s.id}">Réimprimer</button>` : ""}<button type="button" class="btn plein" data-ouvrir="${s.id}">${papier ? "Ressaisir" : "Reprendre"}</button>`
        : `<button type="button" class="btn" data-don-imprimer="${d.id}">Imprimer</button><button type="button" class="btn plein" data-don-faire="${d.id}">Commencer</button>`}<button type="button" class="lien" data-don-refus="${d.id}">Je ne peux pas</button></span></div>`; }).join("")}
    ${R.map((d) => `<div class="en-hist-ligne en-pale"><span class="en-date">refusée</span><span class="en-quoi">${esc(d.titre)}<small>tu as prévenu ton coach${d.refus_mot ? ` : « ${esc(d.refus_mot)} »` : ""}</small></span>
      <span class="en-outils"><button type="button" class="lien" data-don-revenir="${d.id}">Finalement, je peux</button></span></div>`).join("")}</div></section>`;
}

// ------------------------------------------------------------------ coach : donner
async function chargerEnvois() {
  const [D, C, R, E, J] = await Promise.all([sb.from("entrainement_dons").select("*").order("cree_le", { ascending: false }).limit(300), sb.from("entrainement_don_cibles").select("don_id,joueur_id,equipe_id").limit(5000),
    sb.from("entrainement_don_refus").select("don_id,joueur_id,mot").limit(5000), sb.from("equipes").select("id,nom,equipe_joueurs(joueur_id,ajoute_le)").order("nom"), sb.rpc("mes_joueurs")]);
  const err = [D, C, R, E, J].find((x) => x.error)?.error; if (err) { signaler("Lecture des séances données impossible : " + err.message); return false; }
  Object.assign(dn, { envoyes: D.data || [], cibles: C.data || [], refus: R.data || [], equipes: E.data || [], joueurs: (J.data || []).filter((j) => j.statut === "accepte").sort((a, b) => nomJ(a).localeCompare(nomJ(b), "fr")) });
  const S = dn.envoyes.length ? await sb.from("entrainement_seances").select("*").in("don_id", dn.envoyes.map((d) => d.id)).order("modifie_le", { ascending: false }).limit(5000) : { data: [] };
  if (S.error) { signaler("Lecture des résultats impossible : " + S.error.message); return false; }
  dn.seances = S.data || []; majDonnes(); return true;
}
const nomJ = (j) => j.nom || j.libelle || j.licence || "Joueur";
async function ouvrirDonner(titre, exos) {
  const ids = exos.filter(exo); if (!ids.length) return;
  if (!(await chargerEnvois())) return;
  dn.form = { titre: titre || "Séance", exos: ids, equipes: [], joueurs: [], avant: "", mot: "", cherche: "", cat: "", envoi: false };
  aller("donner");
}
const membres = (id) => (dn.equipes.find((e) => e.id === id)?.equipe_joueurs || []).map((x) => x.joueur_id);
const destinataires = (f) => [...new Set([...f.joueurs, ...f.equipes.flatMap(membres)])];
function listeJoueurs() {
  const f = dn.form, mots = plier(f.cherche).split(" ").filter(Boolean), parEq = new Set(f.equipes.flatMap(membres));
  const L = dn.joueurs.filter((j) => (!f.cat || j.categorie === f.cat) && mots.every((m) => plier(nomJ(j) + " " + (j.licence || "")).includes(m)));
  return L.length ? L.map((j) => `<label class="en-jou"><input type="checkbox" data-dn-joueur="${esc(j.joueur_id)}" ${parEq.has(j.joueur_id) || f.joueurs.includes(j.joueur_id) ? "checked" : ""} ${parEq.has(j.joueur_id) ? "disabled" : ""}><span>${esc(nomJ(j))}<small>${esc([j.categorie, parEq.has(j.joueur_id) ? "par son équipe" : ""].filter(Boolean).join(" · "))}</small></span></label>`).join("") : `<p class="en-note">Aucun joueur.</p>`;
}
const texteDonner = () => { const n = destinataires(dn.form).length; return n ? `Donner à ${pl(n, "joueur")}` : dn.form.equipes.length ? "Donner à l'équipe" : "Choisis à qui la donner"; };
function vueDonner() {
  const f = dn.form; if (!f) return `<div class="en-bloc en-vide"><p><b>Compose d'abord une séance.</b></p><button type="button" class="btn plein" data-vue="composer">Composer</button></div>`;
  const E = f.exos.map(exo).filter(Boolean), cats = [...new Set(dn.joueurs.map((j) => j.categorie).filter(Boolean))].sort();
  return `<div class="en-outils" style="margin:0"><button type="button" class="btn" data-vue="composer">← Composer</button></div><h2>Donner une séance</h2>
    <div class="en-compo"><section class="en-bloc en-groupe"><h3 style="margin:0">À qui ?</h3>
      ${dn.equipes.length ? `<div class="en-puces" role="group" aria-label="Équipes">${dn.equipes.map((e) => `<button type="button" class="en-puce" aria-pressed="${f.equipes.includes(e.id)}" data-dn-equipe="${esc(e.id)}">${esc(e.nom)} (${e.equipe_joueurs.length})</button>`).join("")}</div><p class="en-note" style="margin:0">Un joueur qui rejoint l'équipe plus tard recevra aussi la séance.</p>` : `<p class="en-note" style="margin:0">Pas encore d'équipe : tu peux en créer dans <a href="../club/#equipes">Club</a>.</p>`}
      ${dn.joueurs.length ? `<input type="search" class="en-cherche" id="dn-cherche" placeholder="Chercher un joueur" aria-label="Chercher un joueur" value="${esc(f.cherche)}">
      ${cats.length > 1 ? `<div class="en-puces" role="group" aria-label="Catégories">${["", ...cats].map((c) => `<button type="button" class="en-puce" aria-pressed="${f.cat === c}" data-dn-cat="${esc(c)}">${esc(c || "Tous")}</button>`).join("")}</div>` : ""}
      <div class="en-jous" id="dn-joueurs">${listeJoueurs()}</div>` : `<p class="en-note">Tu ne suis encore aucun joueur : invite-les dans <a href="../club/#invitations">Club</a>.</p>`}</section>
    <section class="en-bloc en-groupe"><h3 style="margin:0">Quoi, et pour quand ?</h3>
      <label class="en-champ">Nom de la séance<input id="dn-titre" maxlength="120" value="${esc(f.titre)}"></label>
      <ol class="en-liste">${E.map((e) => `<li><i class="en-pastille" style="background:${couleur(e.secteur)}"></i><span><b>${esc(e.titre)}</b><small>${esc(resumeGeste(e))} · ${e.duree}</small></span></li>`).join("")}</ol>
      <label class="en-champ">À faire avant le (facultatif)<input type="date" id="dn-avant" min="${AUJ}" value="${esc(f.avant)}"></label>
      <label class="en-champ">Un mot pour eux (facultatif)<textarea id="dn-mot" rows="3" maxlength="500" placeholder="ex. Concentre-toi sur le dosage">${esc(f.mot)}</textarea></label>
      <div class="en-outils"><button type="button" class="btn plein" id="dn-envoyer" data-dn-envoyer ${f.equipes.length || f.joueurs.length ? "" : "disabled"}>${texteDonner()}</button></div></section></div>`;
}
function majBoutonDonner() { const b = $("dn-envoyer"), f = dn.form; if (b) { b.textContent = texteDonner(); b.disabled = f.envoi || !(f.equipes.length || f.joueurs.length); } }
async function envoyerDon() {
  const f = dn.form; if (!f || f.envoi) return;
  if (!f.titre.trim()) { signaler("Donne un nom à la séance."); return; }
  if (f.avant && f.avant < AUJ) { signaler("La date limite est déjà passée."); return; }
  f.envoi = true; majBoutonDonner();
  const exos = [], ids = f.exos.map((id) => { const e = exo(id); if (e.source !== "coach") return id; const x = figer(e); exos.push(x); return x.id; });
  const { error } = await sb.rpc("entrainement_donner", { p_titre: f.titre.trim(), p_exercices: ids, p_exos: exos, p_avant: f.avant || null, p_mot: f.mot.trim() || null, p_joueurs: f.joueurs, p_equipes: f.equipes });
  f.envoi = false;
  if (error) { signaler("Séance non donnée : " + error.message); majBoutonDonner(); return; }
  dn.form = null; signaler("Séance donnée : tes joueurs la voient dans « À faire »."); ouvrirSuivi();
}

// ------------------------------------------------------------------ coach : suivi
async function ouvrirSuivi() { aller("suivi"); if (await chargerEnvois() && etat.vue === "suivi") rendre(); }
// un joueur par ligne : destinataires d'aujourd'hui (équipes comprises), plus ceux partis qui l'ont commencée ou faite
function etatsDon(d) {
  const C = dn.cibles.filter((c) => c.don_id === d.id), S = dn.seances.filter((s) => s.don_id === d.id), ids = new Set();
  for (const c of C) if (c.joueur_id) ids.add(c.joueur_id); else for (const m of dn.equipes.find((e) => e.id === c.equipe_id)?.equipe_joueurs || []) if (!d.avant_le || String(m.ajoute_le).slice(0, 10) <= d.avant_le) ids.add(m.joueur_id);
  for (const s of S) ids.add(s.user_id);
  const ORDRE = { retard: 0, attente: 1, cours: 2, refus: 3, faite: 4 };
  return [...ids].map((id) => {
    const L = S.filter((s) => s.user_id === id), s = L.find((x) => x.terminee) || L[0], refus = dn.refus.find((r) => r.don_id === d.id && r.joueur_id === id), j = dn.joueurs.find((x) => x.joueur_id === id);
    const e = s?.terminee ? "faite" : refus ? "refus" : enRetard(d) ? "retard" : s && !aRessaisir(s) ? "cours" : "attente";
    return { id, nom: j ? nomJ(j) : "Joueur suivi par un autre coach", s, refus, e, tard: e === "faite" && d.avant_le && s.jour > d.avant_le };
  }).sort((a, b) => ORDRE[a.e] - ORDRE[b.e] || a.nom.localeCompare(b.nom, "fr"));
}
const LIB_ETAT = { faite: "faite", refus: "ne peut pas", retard: "en retard", cours: "commencée", attente: "pas commencée" };
function resumeDon(L) {
  const n = (e) => L.filter((x) => x.e === e).length;
  return [`<b>${n("faite")} faite${n("faite") > 1 ? "s" : ""} sur ${L.length}</b>`, n("retard") && `<span class="en-tard">${n("retard")} en retard</span>`, n("refus") && `${n("refus")} ne peu${n("refus") > 1 ? "vent" : "t"} pas`].filter(Boolean).join(" · ");
}
const pourQui = (d) => dn.cibles.filter((c) => c.don_id === d.id).map((c) => (c.equipe_id ? dn.equipes.find((e) => e.id === c.equipe_id)?.nom : nomJ(dn.joueurs.find((j) => j.joueur_id === c.joueur_id) || {}))).filter(Boolean).join(", ") || "—";
function listeSuivi() {
  const mots = plier(dn.cherche).split(" ").filter(Boolean);
  const L = dn.envoyes.map((d) => ({ d, L: etatsDon(d) })).filter(({ d, L }) => { const finie = L.length && L.every((x) => ["faite", "refus"].includes(x.e));
    return (dn.filtre === "tout" || (dn.filtre === "retirees" ? !!d.clos_le : !d.clos_le && (dn.filtre === "retard" ? L.some((x) => x.e === "retard") : dn.filtre === "finies" ? finie : !finie))) && mots.every((m) => plier([d.titre, pourQui(d), ...L.map((x) => x.nom)].join(" ")).includes(m)); });
  return L.length ? `<section class="en-bloc"><div class="en-hist">${L.map(({ d, L }) => `<div class="en-hist-ligne"><span class="en-date">${fmtDate(String(d.cree_le).slice(0, 10))}</span>
      <span class="en-quoi">${esc(d.titre)} ${d.clos_le ? `<span class="en-brouillon">retirée</span>` : d.avant_le ? `<span class="en-quand">avant le ${fmtDate(d.avant_le)}</span>` : ""}<small>${esc(pourQui(d))}</small><small>${resumeDon(L)}</small></span>
      <span class="en-outils"><button type="button" class="btn" data-dn-ouvrir="${d.id}">Suivre</button></span></div>`).join("")}</div></section>` : `<div class="en-bloc en-vide"><p><b>Aucune séance ici.</b></p></div>`;
}
function vueSuivi() {
  const d = dn.ouvert && dn.envoyes.find((x) => x.id === dn.ouvert);
  if (d) return vueSuiviDon(d);
  if (!dn.envoyes.length) return `<h2>Suivi de mes joueurs</h2><div class="en-bloc en-vide"><p><b>Aucune séance donnée pour l'instant.</b></p><p class="meta">Compose une séance, puis « Donner à… » un joueur ou une équipe. Tu verras ici qui l'a faite, et avec quels résultats.</p><button type="button" class="btn plein" data-vue="composer">Composer une séance</button></div>`;
  return `<h2>Suivi de mes joueurs</h2><input type="search" class="en-cherche" id="dn-suivi-cherche" placeholder="Chercher une séance, un joueur, une équipe" aria-label="Chercher une séance, un joueur, une équipe" value="${esc(dn.cherche)}">
    <div class="en-puces" role="group" aria-label="Filtrer">${[["cours", "En cours"], ["retard", "En retard"], ["finies", "Terminées"], ["retirees", "Retirées"], ["tout", "Toutes"]].map(([k, l]) => `<button type="button" class="en-puce" aria-pressed="${dn.filtre === k}" data-dn-filtre="${k}">${l}</button>`).join("")}</div>
    <div class="en-hist-listes" id="dn-suivi">${listeSuivi()}</div>`;
}
function vueSuiviDon(d) {
  const L = etatsDon(d);
  return `<div class="en-outils" style="margin:0"><button type="button" class="btn" data-dn-fermer>← Suivi</button></div>
    <div class="en-feuille-tete"><h2>${esc(d.titre)}</h2><span>${esc(pourQui(d))} · donnée le ${fmtDate(String(d.cree_le).slice(0, 10))}</span></div>
    <section class="en-bloc"><p style="margin:0">${resumeDon(L)}</p><p class="en-note">${d.exercices.map((id) => esc(exo(id)?.titre || "exercice retiré")).join(" · ")}</p>${d.mot ? `<p class="en-note">« ${esc(d.mot)} »</p>` : ""}
      ${d.clos_le ? `<p class="en-note"><b>Séance retirée.</b> Ceux qui l'ont commencée peuvent encore la finir.</p>` : dn.retirer ? `<div class="en-outils"><span>Retirer cette séance ? Elle disparaît chez ceux qui ne l'ont pas commencée.</span><button type="button" class="btn plein" data-dn-retirer-oui="${d.id}">Retirer</button><button type="button" class="btn" data-dn-retirer-non>Garder</button></div>`
        : `<div class="en-outils"><label class="en-jour">À faire avant le <input type="date" id="dn-date" value="${esc(d.avant_le || "")}"></label><button type="button" class="btn" data-dn-date="${d.id}">Changer la date</button><button type="button" class="lien" data-dn-retirer>Retirer la séance</button></div>`}</section>
    <section class="en-bloc"><div class="en-hist">${L.map((x) => { const p = x.s?.terminee ? x.s.exercices.map((id) => x.s.scores?.[id]?.principal && `<small>${esc(exo(id)?.titre || "exercice")} : ${esc(x.s.scores[id].principal.txt)} ${pastille(x.s.scores[id].principal.niv)}</small>`).filter(Boolean).join("") : "";
      return `<div class="en-hist-ligne en-suivi"><span class="en-etat en-e-${x.e}">${LIB_ETAT[x.e]}</span><span class="en-quoi">${esc(x.nom)}${x.s?.terminee ? `<small>le ${fmtDate(x.s.jour)}${x.tard ? ", après la date" : ""}</small>` : ""}${x.refus && x.e === "refus" ? `<small>${x.refus.mot ? `« ${esc(x.refus.mot)} »` : "sans explication"}</small>` : ""}${p}</span>
        <span class="en-outils">${x.s?.terminee ? `<button type="button" class="btn" data-dn-bilan="${x.s.id}">Bilan</button>` : ""}</span></div>`; }).join("") || `<p class="en-note">Aucun joueur dans cette équipe pour l'instant.</p>`}</div></section>`;
}

// ------------------------------------------------------------------ clics et saisies (appelés par app.js) ; true = traité
async function clicDons(d) {
  if (d.donVoir) { const x = donRecu(d.donVoir); if (x) { aller("seance"); etat.apercu = { ...x, don: x, scores: {}, resultats: {} }; rendre(); } return true; }
  if (d.donFaire || d.donImprimer) {
    const x = donRecu(d.donFaire || d.donImprimer); if (!x) return true;
    if (x.exercices.some((id) => !exo(id))) { signaler("Un exercice de cette séance n'est pas lisible : préviens ton coach."); return true; }
    if (d.donImprimer) await preparerFeuille(x.titre, x.exercices, null, x.id); else if (await rangee()) lancer(x.titre, x.exercices, null, x.id);
    return true;
  }
  if (d.donRefus) { etat.confirmer = { type: "don-refus", id: d.donRefus }; etat.apercu = null; rendre(); $("dn-refus-mot")?.focus(); return true; }
  if (d.donRefusOui || d.donRevenir) {
    const id = d.donRefusOui || d.donRevenir, mot = $("dn-refus-mot")?.value.trim() || null;
    const { error } = d.donRefusOui ? await sb.from("entrainement_don_refus").insert({ don_id: id, mot }) : await sb.from("entrainement_don_refus").delete().eq("don_id", id);
    if (error) { signaler("Réponse non envoyée : " + error.message); return true; }
    const x = donRecu(id); if (x) { x.refus = !!d.donRefusOui; x.refus_mot = d.donRefusOui ? mot : null; lsSet(cleDons(), JSON.stringify(dn.recus)); }
    etat.confirmer = null; rendre(); return true;
  }
  if (!ecrivain()) return false;
  if (d.compoDonner != null) { await ouvrirDonner(compo().titre, compo().exos); return true; }
  if (d.donnerSeance) { const x = d.mienne != null ? (Compte.ent().seances || []).find((y) => y.id === d.donnerSeance) : SEANCES_TYPES.find((y) => y.id === d.donnerSeance); if (x) await ouvrirDonner(x.titre, x.exos); return true; }
  const f = dn.form;
  if (f && d.dnEquipe) { f.equipes = f.equipes.includes(d.dnEquipe) ? f.equipes.filter((x) => x !== d.dnEquipe) : [...f.equipes, d.dnEquipe]; rendre(); return true; }
  if (f && d.dnCat != null) { f.cat = d.dnCat; rendre(); return true; }
  if (d.dnEnvoyer != null) { await envoyerDon(); return true; }
  if (d.dnFiltre) { dn.filtre = d.dnFiltre; rendre(); return true; }
  if (d.dnOuvrir) { dn.ouvert = d.dnOuvrir; dn.retirer = false; rendre(); window.scrollTo(0, 0); return true; }
  if (d.dnFermer != null) { if (etat.bilan) { etat.bilan = null; } else dn.ouvert = null; dn.retirer = false; rendre(); return true; }
  if (d.dnBilan) { etat.bilan = dn.seances.find((s) => s.id === d.dnBilan) || null; rendre(); window.scrollTo(0, 0); return true; }
  if (d.dnRetirer != null || d.dnRetirerNon != null) { dn.retirer = d.dnRetirer != null; rendre(); return true; }
  if (d.dnRetirerOui || d.dnDate) {
    const id = d.dnRetirerOui || d.dnDate, champs = d.dnRetirerOui ? { clos_le: new Date().toISOString() } : { avant_le: $("dn-date").value || null };
    const { data, error } = await sb.from("entrainement_dons").update(champs).eq("id", id).select("id");
    if (error || !data?.length) { signaler("Changement impossible : " + (error?.message || "séance introuvable")); return true; }
    Object.assign(dn.envoyes.find((x) => x.id === id), champs); dn.retirer = false; signaler(d.dnRetirerOui ? "Séance retirée." : "Date changée."); rendre(); return true;
  }
  return false;
}
function saisieDons(el) {
  const f = dn.form;
  if (el.id === "dn-suivi-cherche") { dn.cherche = el.value; $("dn-suivi").innerHTML = listeSuivi(); return true; }
  if (!f) return false;
  if (el.dataset.dnJoueur) { f.joueurs = el.checked ? [...f.joueurs, el.dataset.dnJoueur] : f.joueurs.filter((x) => x !== el.dataset.dnJoueur); majBoutonDonner(); return true; }
  if (el.id === "dn-cherche") { f.cherche = el.value; $("dn-joueurs").innerHTML = listeJoueurs(); return true; }
  const k = { "dn-titre": "titre", "dn-avant": "avant", "dn-mot": "mot" }[el.id]; if (k) { f[k] = el.value; return true; }
  return false;
}
