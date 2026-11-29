"use strict";
// Catalogue d'Entraînement : des DONNÉES. L'écran de saisie, la feuille (écran et papier), le score et le niveau se construisent
// à partir d'elles (décision 16/11 : un exercice = des données). Vocabulaire : exercice → séance (exercices enchaînés, mêmes
// conditions) → programme (plus tard).
// 29/11 : six GESTES de saisie (décision utilisateur) : réussi / raté, zone, coups par trou, match, mesure, ressenti.
// Un appui = une balle (ou un trou, un défi, une variante) ; totaux, %, médianes et niveaux sont calculés par l'appli.
// Exercices écrits par GolfNexus et par le coach (éditeur « Écrire un exercice »), ouverts aux joueurs plus tard.
//
// Un exercice :
//   id, titre, secteur (SECTEURS), geste (GESTES), choix (jeu de boutons, pour le geste « zone »), source ("ffgolf" | "golfnexus" | "coach")
//   lignes : [{ t: "3 m droite-gauche", d: 3 (distance en m, pour la cible), choix?, niv?, med? }]   une ligne = une situation
//   tours  : balles par situation (1 pour coups, match et ressenti : une ligne = un trou, un défi, une variante)
//   ordre  : "tour" (une balle de chaque situation, puis on recommence : protocoles ffgolf) | "ligne" (toutes les balles d'une situation, puis la suivante)
//   score  : "points" | "dispersion" | "reussite" | "coups" | "match" | "ressenti" (déduit du geste si absent)
//   obj    : objectif en % de réussite (geste réussi / raté)
//   cible  : { mode: "trou" | "fixe" | "index", pct } : rayon de réussite (« fixe » = pct % de la distance, « index » = selon l'index du joueur)
//   conds  : conditions demandées une fois par séance (CONDITIONS) ; min : durée en minutes ; duree : texte affiché
//   resume : une phrase ; aide : les consignes, une par puce ; brouillon : true tant que le coach ne l'a pas validé

const NIVEAUX = ["Meilleur pro PGA", "Pro PGA moyen", "Meilleur amateur", "Golfeur 80", "Golfeur 90", "Golfeur 100-110"];

// Secteurs : nom affiché et couleur (frise de la séance, feuille imprimée)
const SECTEURS = { Putting: "#3d8fd1", Chipping: "#3fa35b", Bunker: "#c9a227", Wedging: "#e39a3b", "Long jeu": "#8c6cc9", "Mises en jeu": "#e0715f", Mental: "#2bb3c0", Parcours: "#7a8a80" };

// Jeux de boutons (un bouton = un résultat) : p = points ; v = valeur (mètres au milieu de la zone, ou coups) ;
// max = borne haute de la zone (mesure radar) ; bon = compte comme réussite ; trois = 3 putts.
const CHOIX = {
  putts: { t: "Putts (barème ffgolf)", bon: "1er putt à 3 pieds (0,90 m) ou moins", L: [
    { c: "p1", t: "1 putt", p: 5, court: "1", bon: 1 },
    { c: "in", t: "2 putts, le 1er dans les 3 pieds", p: 1, court: "2●", bon: 1 },
    { c: "out", t: "2 putts, le 1er dehors", p: 0, court: "2○" },
    { c: "p3", t: "3 putts et +", p: -3, court: "3+", trois: 1 }] },
  chip: { t: "Chipping (barème ffgolf)", bon: "à 6 pieds (1,80 m) ou moins", L: [
    { c: "in", t: "Dans le trou", p: 5, court: "●", bon: 1 },
    { c: "z6", t: "6 pieds ou moins (1,80 m)", p: 2, court: "≤6", bon: 1 },
    { c: "z12", t: "6 à 12 pieds (1,80 à 3,60 m)", p: 1, court: "≤12" },
    { c: "vert", t: "Plus de 12 pieds, sur le green", p: 0, court: ">12" },
    { c: "hors", t: "Hors du green (plus de 10 m)", p: -1, court: "hors" }] },
  wedge: { t: "Wedging (distance au drapeau)", bon: "sur le green (10 m)", L: [
    { c: "w3", t: "3 m ou moins", v: 2, max: 3, court: "≤3", bon: 1 },
    { c: "w5", t: "3 à 5 m", v: 4, max: 5, court: "≤5", bon: 1 },
    { c: "w7", t: "5 à 7 m", v: 6, max: 7, court: "≤7", bon: 1 },
    { c: "w10", t: "7 à 10 m, sur le green", v: 8.5, max: 10, court: "≤10", bon: 1 },
    { c: "hors", t: "Hors du green (plus de 10 m)", v: 13, max: 1e9, court: "hors" }] },
  fer: { t: "Fers (distance au drapeau)", bon: "sur le green (10 m)", L: [
    { c: "f5", t: "5 m ou moins", v: 3.5, max: 5, court: "≤5", bon: 1 },
    { c: "f10", t: "5 à 10 m, sur le green", v: 7.5, max: 10, court: "≤10", bon: 1 },
    { c: "f20", t: "10 à 20 m", v: 15, max: 20, court: "≤20" },
    { c: "f30", t: "20 à 30 m", v: 25, max: 30, court: "≤30" },
    { c: "f99", t: "Plus de 30 m", v: 35, max: 1e9, court: ">30" }] },
  drive: { t: "Drive (fairway, côté du raté)", bon: "fairway touché", L: [
    { c: "fc", t: "Fairway, 7 m ou moins de l'axe", court: "FW●", bon: 1 },
    { c: "fb", t: "Fairway, 7 à 15 m de l'axe", court: "FW", bon: 1 },
    { c: "g", t: "Hors fairway à gauche", court: "G" },
    { c: "d", t: "Hors fairway à droite", court: "D" }] },
  prox: { t: "Proximité en pas (rentré → plus de 3 pas)", bon: "à 1 pas ou moins", L: [
    { c: "in", t: "Rentré", p: 3, court: "R", bon: 1 },
    { c: "x1", t: "1 pas ou moins", p: 2, court: "≤1", bon: 1 },
    { c: "x2", t: "1 à 2 pas", p: 1, court: "≤2" },
    { c: "x3", t: "2 à 3 pas", p: 0, court: "≤3" },
    { c: "x9", t: "Plus de 3 pas", p: -1, court: ">3" }] },
  // jeux propres aux autres gestes (pas au choix dans l'éditeur : le geste les fixe)
  reussite: { t: "Réussi / raté", bon: "réussi", L: [
    { c: "ok", t: "Réussi", court: "✓", bon: 1 },
    { c: "ko", t: "Raté", court: "✗" }] },
  coups: { t: "Coups pour finir", bon: "", L: [
    { c: "1", t: "1", v: 1, court: "1" }, { c: "2", t: "2", v: 2, court: "2" }, { c: "3", t: "3", v: 3, court: "3" },
    { c: "4", t: "4", v: 4, court: "4" }, { c: "5", t: "5 et +", v: 5, court: "5+" }] },
  match: { t: "Match contre Square", bon: "défi gagné", L: [
    { c: "up", t: "Gagné (1 up)", p: 1, court: "G", bon: 1 },
    { c: "sq", t: "Égalité (square)", p: 0, court: "=" },
    { c: "dn", t: "Perdu (1 down)", p: -1, court: "P" }] },
  ressenti: { t: "Ressenti", bon: "ça marche", L: [
    { c: "bien", t: "🙂 Ça marche", court: "🙂", bon: 1 },
    { c: "moyen", t: "😐 Moyen", court: "😐" },
    { c: "mal", t: "🙁 Ça ne marche pas", court: "🙁" }] },
};
// zones proposées au geste « zone » (éditeur)
const ZONES = ["prox", "chip", "putts", "wedge", "fer", "drive"];

// Les six gestes de saisie : nom, jeu de boutons, score par défaut, question posée à chaque appui
const GESTES = {
  reussite: { nom: "Réussi / raté", choix: "reussite", score: "reussite", q: "Dans la cible ?", aide: "Répétition à cible, séries de 10, défis réussis ou ratés." },
  zone: { nom: "Zone", choix: null, score: "points", q: "Où s'est arrêtée la balle ?", aide: "Proximité au trou, barèmes ffgolf, dispersion, couloir de drive." },
  coups: { nom: "Coups par trou", choix: "coups", score: "coups", q: "Combien de coups pour finir ?", aide: "Parcours d'entraînement de 9 ou 18 « trous », une situation par trou." },
  match: { nom: "Match", choix: "match", score: "match", q: "Défi gagné, égalité ou perdu ?", aide: "Match contre « Square » : chaque défi a trois seuils." },
  mesure: { nom: "Mesure", choix: null, score: "mesure", q: "Valeur lue", aide: "Vitesse au radar, distance. Le seul geste où l'on tape un chiffre." },
  ressenti: { nom: "Ressenti", choix: "ressenti", score: "ressenti", q: "Comment ça s'est passé ?", aide: "Séances créatives : un visage par variante, sans score (pas dans Stats)." },
};

// Rayon de réussite selon l'index (livrets d'entraînement : % de la distance) ; au putting, jusqu'à 3 m, la cible est le trou
const CIBLE_INDEX = [["pro", "Pro", 7.5], ["7", "Index 7 ou moins", 10], ["17", "Index 8 à 17", 15], ["28", "Index 18 et plus", 20]];

// Conditions du jour : demandées une fois par séance, seulement celles utiles à ses exercices
const CONDITIONS = {
  v: { t: "Green", L: [["lent", "lent"], ["normal", "normal"], ["rapide", "rapide"]] },
  f: { t: "Fermeté", L: [["mou", "mou"], ["normal", "normal"], ["ferme", "ferme"]] },
  p: { t: "Practice", L: [["herbe", "herbe"], ["tapis", "tapis"]] },
  w: { t: "Vent", L: [["faible", "faible"], ["modere", "modéré"], ["fort", "fort"]] },
  s: { t: "Distances", L: [["G", "garçons"], ["F", "filles"]] },
  i: { t: "Ton niveau (taille de la cible)", L: CIBLE_INDEX.map(([v, l]) => [v, l]) },
};

// type : spirale (séries jusqu'à 6 sur 6) | grille (lignes × tours, un choix par balle) | mesure (valeurs tapées, la meilleure compte)
// lignes[].niv : seuils de points par niveau (plus haut = mieux) ; lignes[].med : seuils de médiane en mètres (plus bas = mieux)
const EXERCICES = [
  // ---------------------------------------------------------------- évaluation ffgolf (protocoles « Groupes de Ligue », tableaux de Mark Broadie)
  { id: "spirale", titre: "Spiral Game", secteur: "Putting", geste: "special", type: "spirale", duree: "5 à 30 min", min: 15, conds: ["v", "w"], source: "ffgolf",
    resume: "6 putts de 2 à 7 pieds (0,60 à 2,10 m) à rentrer d'affilée.",
    aide: ["6 balles en spirale autour d'un trou, de 2 à 7 pieds (60 cm à 2,10 m), une tous les 30 cm.",
      "On les joue de la plus près à la plus loin. Le but : les rentrer toutes les 6 d'affilée.",
      "Un putt raté : on note sa distance et on recommence une série sur un autre trou, dans l'autre sens (10 séries au plus).",
      "Score : le nombre de séries ratées avant de réussir les 6. 0 est le meilleur."],
    niv: [0, 1, 2, 3, 5] },
  { id: "putts-longs", titre: "Putts longs 6/9/12 m", secteur: "Putting", geste: "zone", type: "grille", duree: "25 à 30 min", min: 30, conds: ["v", "w"], source: "ffgolf",
    tours: 10, score: "points",
    resume: "30 putts depuis 6, 9 et 12 m, joués jusqu'au trou. Barème : 1 putt = 5 points, 3 putts = −3.",
    aide: ["3 repères sur un green plat : à 6, 9 et 12 m du trou.",
      "À chaque tour, une balle depuis chaque repère, jouée jusqu'au trou. 10 tours, 30 balles.",
      "Points : 1 putt = 5 · 2 putts avec le 1er fini à 3 pieds (0,90 m) ou moins = 1 · 2 putts avec le 1er plus loin = 0 · 3 putts ou plus = −3."],
    lignes: [{ t: "6 m", choix: "putts", niv: [15, 14, 12, 10, 7] }, { t: "9 m", choix: "putts", niv: [10, 8, 7, 4, 0] },
      { t: "12 m", choix: "putts", niv: [5, 4, 2, -1, -5] }],
    nivTot: [30, 26, 21, 13, 2] },
  { id: "chipping", titre: "Chipping 4 situations", secteur: "Chipping", geste: "zone", type: "grille", duree: "25 à 30 min", min: 30, conds: ["v", "f", "w"], source: "ffgolf",
    tours: 5, score: "points",
    resume: "20 chips : 18 m fairway, 9 m bunker, 27 m fairway, 18 m rough. Points selon la zone d'arrêt.",
    aide: ["Le green est un cercle de 10 m de rayon autour du trou : au-delà, la balle est hors du green.",
      "4 situations jouées l'une après l'autre, 5 tours (20 balles) : 18 m fairway · 9 m bunker à plat (balle posée) · 27 m fairway · 18 m rough moyen. Hors bunker, la balle est droppée.",
      "Zone d'arrêt : dans le trou 5 points · 6 pieds (1,80 m) ou moins 2 · 6 à 12 pieds 1 · plus loin sur le green 0 · hors du green −1."],
    lignes: [{ t: "18 m fairway", choix: "chip", niv: [8, 7, 6, 5, 4] }, { t: "9 m bunker", choix: "chip", niv: [6, 5, 4, 2, 1] },
      { t: "27 m fairway", choix: "chip", niv: [6, 5, 4, 3, 2] }, { t: "18 m rough", choix: "chip", niv: [5, 4, 3, 2, 1] }],
    nivTot: [25, 21, 17, 12, 8] },
  { id: "wedging", titre: "Wedging 55/70/60/90 m", secteur: "Wedging", geste: "zone", type: "grille", duree: "25 à 30 min", min: 30, conds: ["p", "w"], source: "ffgolf",
    tours: 5, score: "dispersion", radar: true,
    resume: "20 balles vers un green de 10 m : 55 m, 70 m, 60 m rough, 90 m. Dispersion autour du drapeau.",
    aide: ["Au practice : 4 cibles, chacune au centre d'un green de 10 m de rayon.",
      "4 situations l'une après l'autre, 5 tours : 55 m fairway · 70 m fairway · 60 m rough moyen · 90 m fairway (balle droppée).",
      "Sans radar : la zone où la balle s'arrête (à 3 m ou moins, 3 à 5 m…). Avec radar : la distance au drapeau en mètres.",
      "Score : la médiane des 5 balles de chaque situation, comparée au tableau ffgolf."],
    lignes: [{ t: "55 m fairway", choix: "wedge", med: [3.0, 3.9, 5.1, 7.5, 9.3] }, { t: "70 m fairway", choix: "wedge", med: [3.6, 4.2, 6.0, 9.9, 11.7] },
      { t: "60 m rough", choix: "wedge", med: [4.8, 6.3, 7.8, 10.8, 13.2] }, { t: "90 m fairway", choix: "wedge", med: [3.9, 4.8, 6.9, 11.1, 13.8] }] },
  { id: "long-jeu", titre: "Long jeu et drive", secteur: "Long jeu", geste: "zone", type: "grille", duree: "30 min", min: 30, conds: ["p", "w", "s"], source: "ffgolf",
    tours: 5, score: "dispersion", radar: true,
    resume: "3 distances de fers vers un green de 10 m, puis des drives sur un fairway de 30 m de large.",
    aide: ["Fers : un green de 10 m de rayon à 110, 140 et 170 m (garçons) ou 95, 120 et 145 m (filles). Drive : un fairway de 30 m de large.",
      "4 situations l'une après l'autre, 5 tours.",
      "Sans radar : la zone d'arrêt. Avec radar : la dispersion au carry en mètres pour les fers.",
      "Score des fers : la médiane des 5 balles, comparée au tableau ffgolf. Drive : fairways touchés, et de quel côté on rate."],
    lignes: [{ t: "110 m", tF: "95 m", choix: "fer", med: [4.5, 5.4, 6.6, 14.1, 17.4] }, { t: "140 m", tF: "120 m", choix: "fer", med: [6.3, 6.9, 8.7, 16.8, 21.9] },
      { t: "170 m", tF: "145 m", choix: "fer", med: [9.3, 10.2, 12.9, 24.6, 32.4] }, { t: "Drive", choix: "drive" }] },
  { id: "vmax", titre: "Vitesse max au drive", secteur: "Long jeu", geste: "mesure", type: "mesure", duree: "10 min", min: 10, conds: ["w"], source: "ffgolf",
    n: 5, unite: "mph",
    resume: "5 drives à pleine vitesse, au moins 1 minute entre chaque. Score : la meilleure vitesse (radar nécessaire).",
    aide: ["5 drives, au moins 1 minute entre chaque balle, en faisant circuler le club le plus vite possible.",
      "À chaque balle, note la vitesse de club lue sur le radar, en mph.", "Score : la meilleure des 5."] },

  // ---------------------------------------------------------------- premier lot GolfNexus (29/11/2026) : brouillons, à valider avec le coach
  { id: "gn-putts-courts", titre: "Putts courts en pente", secteur: "Putting", geste: "reussite", ordre: "ligne", tours: 10, obj: 70, cible: { mode: "trou" },
    min: 20, conds: ["v"], source: "golfnexus", brouillon: true,
    resume: "10 putts à 1 m, 2 m et 3 m, chacun avec une pente différente. Objectif : 70 % rentrés.",
    aide: ["Choisis un trou avec une pente : un repère à 1 m tout droit, un à 2 m qui casse de gauche à droite, un à 3 m de droite à gauche.",
      "Joue les 10 balles du premier repère (2 séries de 5), puis les 10 du suivant.",
      "À chaque putt : rentré = réussi, sinon raté. Routine complète sur chaque balle."],
    lignes: [{ t: "1 m tout droit", d: 1 }, { t: "2 m gauche-droite", d: 2 }, { t: "3 m droite-gauche", d: 3 }] },
  { id: "gn-dosage", titre: "Échelle de dosage 8 / 12 / 15 m", secteur: "Putting", geste: "zone", choix: "prox", ordre: "tour", tours: 5,
    min: 20, conds: ["v", "f"], source: "golfnexus", brouillon: true,
    resume: "15 putts longs en alternant 8, 12 et 15 m. On note à combien de pas du trou la balle s'arrête.",
    aide: ["3 repères à 8, 12 et 15 m d'un même trou.", "Une balle de chaque repère, puis on recommence : 5 tours, 15 balles.",
      "Note où s'arrête la balle : rentrée, à 1 pas ou moins, 1 à 2 pas, 2 à 3 pas, plus de 3 pas. Un pas ≈ 80 cm."],
    lignes: [{ t: "8 m", d: 8 }, { t: "12 m", d: 12 }, { t: "15 m", d: 15 }] },
  { id: "gn-parcours-putting", titre: "Parcours de putting, 9 trous", secteur: "Putting", geste: "coups", tours: 1,
    min: 20, conds: ["v"], source: "golfnexus", brouillon: true,
    resume: "9 situations de putting jouées jusqu'au trou, comme un vrai parcours. Score total, record à battre.",
    aide: ["Une seule balle par trou, jouée jusqu'au fond du trou, routine complète.", "Note le nombre de putts de chaque trou.",
      "Un bon score : 2 putts de moyenne (18). Bats ton record d'une séance à l'autre."],
    lignes: [{ t: "4 m pour le birdie", d: 4 }, { t: "1,5 m pour le par", d: 1.5 }, { t: "8 m en descente", d: 8 }, { t: "2 m gauche-droite", d: 2 },
      { t: "12 m à plat", d: 12 }, { t: "1 m tout droit", d: 1 }, { t: "6 m en montée", d: 6 }, { t: "3 m droite-gauche", d: 3 }, { t: "10 m double pente", d: 10 }] },
  { id: "gn-defis-putting", titre: "Défis de putting sous pression", secteur: "Mental", geste: "reussite", tours: 1, obj: 50,
    min: 30, conds: ["v"], source: "golfnexus", brouillon: true,
    resume: "6 défis à réussir d'affilée, 30 minutes au plus. Réussi ou raté pour chaque défi.",
    aide: ["Chaque défi se joue jusqu'à la réussite, en 5 minutes au plus : au-delà, il est raté.",
      "Un putt raté dans une série fait recommencer la série depuis le début.", "Note réussi ou raté pour chaque défi."],
    lignes: [{ t: "6 putts de suite à 1,20 m" }, { t: "5 putts de suite à 1,50 m" }, { t: "4 putts de suite à 2 m" }, { t: "3 putts de suite à 2,50 m" },
      { t: "2 putts de suite à 3 m" }, { t: "1 putt rentré à 4 m" }] },
  { id: "gn-chips-cible", titre: "Chips à cible 10 / 15 / 20 m", secteur: "Chipping", geste: "reussite", ordre: "ligne", tours: 10, obj: 60, cible: { mode: "index" },
    min: 25, conds: ["f", "i"], source: "golfnexus", brouillon: true,
    resume: "10 chips à 10, 15 et 20 m. La cible autour du trou dépend de ton index.",
    aide: ["Bon lie, sur le fairway ou l'avant-green. Un club au choix, le même pour toute la ligne.",
      "La cible est un cercle autour du trou : son rayon est un % de la distance selon ton niveau (affiché à l'écran et sur la feuille).",
      "Balle arrêtée dans le cercle = réussi. 2 séries de 5 par distance."],
    lignes: [{ t: "10 m bon lie", d: 10 }, { t: "15 m bon lie", d: 15 }, { t: "20 m bon lie", d: 20 }] },
  { id: "gn-approches-prox", titre: "Approches : proximité en pas", secteur: "Chipping", geste: "zone", choix: "prox", ordre: "tour", tours: 5,
    min: 20, conds: ["f"], source: "golfnexus", brouillon: true,
    resume: "15 approches de lies différents, en alternant. On note à combien de pas du trou la balle s'arrête.",
    aide: ["3 situations autour du même green : 12 m en rough, 15 m en montée, 20 m en descente.",
      "Une balle de chaque situation, puis on recommence : 5 tours.", "Rentré, 1 pas ou moins, 1 à 2 pas, 2 à 3 pas, plus de 3 pas."],
    lignes: [{ t: "12 m rough", d: 12 }, { t: "15 m en montée", d: 15 }, { t: "20 m en descente", d: 20 }] },
  { id: "gn-parcours-approches", titre: "Parcours d'approches, 9 trous", secteur: "Chipping", geste: "coups", tours: 1,
    min: 30, conds: ["f"], source: "golfnexus", brouillon: true,
    resume: "9 approches jouées jusqu'au trou (approche + putts). 2 coups = up and down réussi.",
    aide: ["Une balle par trou, jouée jusqu'au fond du trou.", "Note le nombre total de coups : 2 = up and down, 1 = rentrée.",
      "Objectif de départ : 22 coups ou moins."],
    lignes: [{ t: "Chip 10 m bon lie", d: 10 }, { t: "Pitch 25 m par-dessus un bunker", d: 25 }, { t: "Bunker 12 m", d: 12 }, { t: "Rough épais 8 m", d: 8 },
      { t: "Chip 18 m en descente", d: 18 }, { t: "Lob 15 m, peu de green", d: 15 }, { t: "Roulé 20 m depuis l'avant-green", d: 20 },
      { t: "Bunker 20 m", d: 20 }, { t: "Pitch 35 m", d: 35 }] },
  { id: "gn-bunker", titre: "Sorties de bunker 10 / 15 m", secteur: "Bunker", geste: "zone", choix: "chip", ordre: "tour", tours: 5,
    min: 20, conds: ["f"], source: "golfnexus", brouillon: true,
    resume: "10 sorties de bunker à 10 et 15 m, notées avec le barème du chipping ffgolf.",
    aide: ["Balle posée à plat dans le sable.", "Une balle à 10 m, une à 15 m, puis on recommence : 5 tours.",
      "Zone d'arrêt : dans le trou, 1,80 m ou moins, 1,80 à 3,60 m, sur le green, hors du green."],
    lignes: [{ t: "Bunker 10 m", d: 10 }, { t: "Bunker 15 m", d: 15 }] },
  { id: "gn-wedging-cible", titre: "Wedging à cible 40 / 60 / 80 m", secteur: "Wedging", geste: "reussite", ordre: "ligne", tours: 10, obj: 50, cible: { mode: "index" },
    min: 30, conds: ["p", "w", "i"], source: "golfnexus", brouillon: true,
    resume: "10 balles à 40, 60 et 80 m. La cible autour du drapeau dépend de ton index.",
    aide: ["Au practice, un drapeau à 40, 60 et 80 m.", "Le rayon de la cible est un % de la distance selon ton niveau (affiché).",
      "Balle arrêtée dans le cercle = réussi. 2 séries de 5 par distance."],
    lignes: [{ t: "40 m", d: 40 }, { t: "60 m", d: 60 }, { t: "80 m", d: 80 }] },
  { id: "gn-couloir", titre: "Drives dans un couloir de 30 m", secteur: "Mises en jeu", geste: "zone", choix: "drive", ordre: "ligne", tours: 10,
    min: 15, conds: ["p", "w"], source: "golfnexus", brouillon: true,
    resume: "10 drives dans un couloir de 30 m. Fairways touchés et côté du raté.",
    aide: ["Choisis deux repères du practice espacés de 30 m : c'est le fairway.", "Routine complète sur chaque balle, comme au départ d'un trou.",
      "Note : au centre (7 m ou moins de l'axe), sur le fairway, raté à gauche ou à droite."],
    lignes: [{ t: "Drive" }] },
  { id: "gn-trajectoires", titre: "Trajectoires : fade, droit, draw", secteur: "Long jeu", geste: "reussite", ordre: "ligne", tours: 5, obj: 60,
    min: 20, conds: ["p", "w"], source: "golfnexus", brouillon: true,
    resume: "5 balles de chaque trajectoire avec un fer 7. Réussi si la balle prend l'effet demandé et finit dans la cible.",
    aide: ["Fer 7, une cible à 120-140 m.", "5 fades, puis 5 balles droites, puis 5 draws.", "Réussi : la balle a l'effet voulu et finit à 15 m ou moins de la cible."],
    lignes: [{ t: "Fade" }, { t: "Droit" }, { t: "Draw" }] },
  { id: "gn-square", titre: "Match contre Square, 9 défis", secteur: "Mental", geste: "match", tours: 1,
    min: 45, conds: ["v", "f"], source: "golfnexus", brouillon: true,
    resume: "9 défis de petit jeu, chacun avec 3 seuils : gagné (1 up), égalité, perdu (1 down).",
    aide: ["Joue chaque défi comme un trou de match play contre un adversaire imaginaire, « Square ».",
      "Les seuils sont écrits dans le défi : au-dessus du premier, le trou est gagné ; au seuil, égalité ; en dessous, perdu.",
      "Résultat final : « 2 up », « square » ou « 1 down »."],
    lignes: [{ t: "5 putts à 2,50 m : 3+ gagné, 2 égalité" }, { t: "Up and down à 15 m : 2 coups gagné, 3 égalité" },
      { t: "5 chips à 12 m : 3 à 1 pas gagné, 2 égalité" }, { t: "Bunker 15 m : 2 sorties sur 3 à 2 pas gagné, 1 égalité" },
      { t: "Putt de 9 m : rentré gagné, 2 putts égalité" }, { t: "5 putts à 1,50 m : 5 gagné, 4 égalité" },
      { t: "Pitch 30 m : à 1 pas gagné, 2 pas égalité" }, { t: "3 putts de 6 m : 2 dans 1 pas gagné, 1 égalité" },
      { t: "Chip 20 m en descente : à 1 pas gagné, 2 pas égalité" }] },
  { id: "gn-creatif-putting", titre: "Créatif putting, 6 variantes", secteur: "Putting", geste: "ressenti", tours: 1,
    min: 15, conds: [], source: "golfnexus", brouillon: true,
    resume: "5 putts de 3 m par variante. Pas de score : on note ce qui marche.",
    aide: ["Un putt de 3 m sans trop de pente.", "5 balles par variante, en changeant une seule chose.",
      "Après chaque variante, touche un visage. Une note facultative peut s'ajouter au bilan."],
    lignes: [{ t: "Pieds joints" }, { t: "Main droite seule" }, { t: "Main gauche seule" }, { t: "Grip inversé" }, { t: "Yeux fermés" }, { t: "En regardant le trou" }] },
  { id: "gn-creatif-chip", titre: "Créatif chipping, 6 variantes", secteur: "Chipping", geste: "ressenti", tours: 1,
    min: 15, conds: [], source: "golfnexus", brouillon: true,
    resume: "5 chips de 15 m par variante, en changeant de club ou de position. Pas de score.",
    aide: ["Un chip de 15 m en bon lie.", "5 balles par variante.", "Après chaque variante, touche un visage."],
    lignes: [{ t: "Fer 7, roulé" }, { t: "Pitching wedge" }, { t: "Sand wedge, balle haute" }, { t: "Balle en arrière du stance" },
      { t: "Poids sur le pied avant" }, { t: "Le putter depuis l'avant-green" }] },
];

const SEANCES_TYPES = [
  { id: "eval-pc", titre: "Évaluation ffgolf · putting et chipping", exos: ["spirale", "putts-longs", "chipping"], duree: "1 h à 1 h 30",
    resume: "Les 3 exercices de petit jeu de l'évaluation fédérale, enchaînés sous les mêmes conditions." },
  { id: "eval-tout", titre: "Évaluation ffgolf complète", exos: ["spirale", "putts-longs", "chipping", "wedging", "long-jeu", "vmax"], duree: "2 h 30 à 3 h",
    resume: "Les 6 exercices de l'évaluation fédérale. Le wedging et le long jeu se font au practice, la vitesse max demande un radar." },
  { id: "gn-petit-jeu", titre: "Petit jeu en 1 h 30", exos: ["gn-putts-courts", "gn-chips-cible", "gn-parcours-approches", "gn-dosage"], duree: "1 h 30", brouillon: true,
    resume: "Répétition au putting et au chipping, puis un parcours d'approches pour mettre la pression." },
  { id: "gn-match", titre: "Match et pression", exos: ["gn-defis-putting", "gn-square"], duree: "1 h 15", brouillon: true,
    resume: "Des défis à réussir d'affilée, puis un match contre Square." },
];

// Complète un exercice (catalogue ou écrit par le coach) : moteur (type), jeu de boutons, score, ordre
function preparer(e) {
  const g = GESTES[e.geste];
  if (!e.type) e.type = e.geste === "mesure" ? "mesure" : "grille";
  if (e.type === "grille") {
    e.tours = e.tours || 1;
    e.ordre = e.ordre || "tour";
    e.score = e.score || (g ? (e.geste === "zone" && !["putts", "chip", "prox"].includes(e.choix) ? "dispersion" : g.score) : "points");
    for (const l of e.lignes) l.choix = l.choix || (g?.choix) || e.choix || "prox";
  }
  if (e.type === "mesure") { e.n = e.n || 5; e.unite = e.unite || ""; }
  e.conds = e.conds || [];
  if (e.cible?.mode === "index" && !e.conds.includes("i")) e.conds.push("i");
  e.min = e.min || 15;
  e.duree = e.duree || `${e.min} min`;
  e.aide = e.aide || [];
  return e;
}
EXERCICES.forEach(preparer);
