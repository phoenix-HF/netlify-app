// Image du planning de la semaine, dessinée dans la fenêtre « Publier la semaine » : une case par jour, remplie
// avec les évènements puis modifiable. À 7 jours ou moins, la grande case porte un thème, sans jour.
import { $, erreur } from "/common.js";
import { compositionsDe } from "/compositions.js";
import { chargerOutils, couperLignes, ouvrirChoix, policeCss } from "/editeur-image.js";
import { murale } from "/fuseau.js";
import { adresseImage, exporter } from "/images-commun.js";

const [LARGEUR, HAUTEUR] = [2000, 1600];
const GRILLE = { x: 327, y: 21, l: 1651, h: 1539, dx: 22, dy: 26, rayon: 34 };
const LOGO = { x: 150, y: 1333, taille: 322 };
const LOGO_PHOENIX = "/planning/phoenix-hf.png";
const COULEURS = { dates: "#f2ad4d", textes: "#fde3c8" };
// Le dégradé du modèle, du coin en bas à gauche vers le haut à droite.
const DEGRADE = [[0, "#461248"], [.19, "#4d1548"], [.25, "#631d48"], [.315, "#792547"], [.36, "#8a2b47"], [.41, "#9a3147"],
  [.5, "#b94e4c"], [.55, "#c96551"], [.625, "#e2895a"], [.7, "#f3a566"], [.75, "#f5af75"], [.85, "#fac296"], [1, "#ffd6b6"]];
const borner = (n, min, max) => Math.min(max, Math.max(min, n));

// ---- Dessin ----

// Le cadre de chaque case : la première est deux fois plus large, puis des lignes de 3 au plus, qui prennent toute la largeur.
function cadresDe(nombre) {
  const reste = nombre - 2;
  const lignes = Math.ceil(reste / 3);
  const h = (GRILLE.h - lignes * GRILLE.dy) / (lignes + 1);
  const tiers = (GRILLE.l - 2 * GRILLE.dx) / 3;
  const cadres = [
    { x: GRILLE.x, y: GRILLE.y, l: 2 * tiers + GRILLE.dx, h },
    { x: GRILLE.x + 2 * (tiers + GRILLE.dx), y: GRILLE.y, l: tiers, h },
  ];
  for (let i = 0; i < lignes; i++) {
    const n = Math.floor(reste / lignes) + (i < reste % lignes ? 1 : 0);
    const l = (GRILLE.l - (n - 1) * GRILLE.dx) / n;
    for (let j = 0; j < n; j++) cadres.push({ x: GRILLE.x + j * (l + GRILLE.dx), y: GRILLE.y + (i + 1) * (h + GRILLE.dy), l, h });
  }
  return cadres;
}

function ecrire(ctx, texte, x, y, taille, couleur = COULEURS.textes, angle = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.font = policeCss("lexend", taille);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = taille * 0.22;
  ctx.strokeStyle = "#000";
  ctx.strokeText(texte, 0, 0);
  ctx.fillStyle = couleur;
  ctx.fillText(texte, 0, 0);
  ctx.restore();
}
// Écrit une ligne, réduite si elle dépasse la largeur.
function ecrireLigne(ctx, texte, x, y, taille, max, couleur) {
  ctx.font = policeCss("lexend", taille);
  ecrire(ctx, texte, x, y, taille * Math.min(1, max / Math.max(1, ctx.measureText(texte).width)), couleur);
}

const PAS = 1.32; // hauteur d'une ligne du titre, en tailles de texte
function dessinerTitre(ctx, { titre, taille }, { x, y, l, h }) {
  const texte = titre.trim();
  if (!texte) return;
  const max = l * 0.93;
  // Deux lignes par évènement, ou celles qui ont été tapées.
  const lignesMax = Math.max(2 * texte.split(" + ").length, texte.split("\n").length);
  let px = 68 * taille;
  let lignes;
  // À peine trop long pour une ligne : un peu plus petit, plutôt qu'un mot seul en dessous.
  ctx.font = policeCss("lexend", px);
  const largeur = ctx.measureText(texte).width;
  if (!texte.includes("\n") && largeur > max && largeur * 0.9 <= max) px *= (max / largeur) * 0.99;
  for (; ; px -= 2) {
    ctx.font = policeCss("lexend", px);
    lignes = couperLignes(ctx, texte, max);
    const tient = lignes.length <= lignesMax && lignes.length * px * PAS <= h - 110 && lignes.every((t) => ctx.measureText(t).width <= max);
    if (tient || px <= 22) break;
  }
  const bas = y + h - 50;
  lignes.forEach((t, i) => ecrire(ctx, t, x + l / 2, bas - (lignes.length - 1 - i) * px * PAS, px));
}

// Où tombe l'image dans la case : elle la couvre toujours en entier.
function placer(image, { cadrage }, { l, h }) {
  const e = Math.max(l / image.naturalWidth, h / image.naturalHeight) * cadrage.zoom;
  const [largeur, hauteur] = [image.naturalWidth * e, image.naturalHeight * e];
  return { l: largeur, h: hauteur, resteX: l - largeur, resteY: h - hauteur };
}

function dessinerCase(ctx, c, cadre) {
  const { x, y, l, h } = cadre;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, l, h, GRILLE.rayon);
  ctx.clip();
  const image = images.get(c.image);
  if (image) {
    const p = placer(image, c, cadre);
    ctx.drawImage(image, x + p.resteX * c.cadrage.x, y + p.resteY * c.cadrage.y, p.l, p.h);
  } else {
    const fond = ctx.createLinearGradient(x, y + h, x + l, y);
    fond.addColorStop(0, "#1d0b26");
    fond.addColorStop(1, "#5b2350");
    ctx.fillStyle = fond;
    ctx.fillRect(x, y, l, h);
  }
  if (c.jour.trim()) ecrireLigne(ctx, c.jour.trim(), x + l / 2, y + 60, 68, l * 0.93);
  if (c.zzz) {
    for (const [dx, dy, taille, angle] of [[.69, .51, 108, .17], [.675, .725, 86, -.16], [.637, .907, 68, .12]]) {
      ecrire(ctx, "Z", x + dx * l, y + dy * h, taille, COULEURS.textes, angle);
    }
  }
  dessinerTitre(ctx, c, cadre);
  ctx.restore();
}

function dessinerPlanning(ctx) {
  const fond = ctx.createLinearGradient(0, HAUTEUR, HAUTEUR, 0);
  for (const [place, couleur] of DEGRADE) fond.addColorStop(place, couleur);
  ctx.fillStyle = fond;
  ctx.fillRect(0, 0, LARGEUR, HAUTEUR);
  ctx.imageSmoothingQuality = "high";

  ecrireLigne(ctx, plan.haut, 160, 137, 104, 285, COULEURS.dates);
  if (plan.haut.trim() && plan.bas.trim()) ecrire(ctx, "-", 160, 284, 104, COULEURS.dates);
  ecrireLigne(ctx, plan.bas, 160, 430, 104, 285, COULEURS.dates);

  const halo = ctx.createRadialGradient(LOGO.x, LOGO.y, 0, LOGO.x, LOGO.y, 300);
  halo.addColorStop(0, "#1a0a20d9");
  halo.addColorStop(.45, "#1a0a20b0");
  halo.addColorStop(1, "#1a0a2000");
  ctx.fillStyle = halo;
  ctx.fillRect(0, LOGO.y - 300, 450, 567);
  const logo = images.get(adresseDuLogo());
  if (logo) {
    const e = LOGO.taille / Math.max(logo.naturalWidth, logo.naturalHeight);
    const [l, h] = [logo.naturalWidth * e, logo.naturalHeight * e];
    ctx.drawImage(logo, LOGO.x - l / 2, LOGO.y - h / 2, l, h);
  }
  cadres = cadresDe(plan.cases.length);
  plan.cases.forEach((c, i) => dessinerCase(ctx, c, cadres[i]));
}

// ---- Contenu : { logo, haut, bas, datesTouchees, theme, decorTouche, cases } ----
// Une case : { cle, jour, titre, zzz, image, cadrage, taille, touchee }. cle : « 2027-01-05 », ou « theme ».
// touchee : modifiée à la main, elle ne suit plus les évènements.

const images = new Map(); // adresse → image chargée, ou null si elle n'existe plus
let plan;
let source; // { depart, fin, evenements } : ce qui remplit les cases
let decor = { logo: null, repos: null };
let bibliotheque;
const commences = new Map(); // semaine → son planning, pour garder ce qui a été modifié si la fenêtre se ferme
let cadres = [];
let choisie = null; // la case en cours de réglage ; null : les dates et le logo

const cleJour = (date) => date.toLocaleDateString("sv-SE");
const nomJour = new Intl.DateTimeFormat("fr-BE", { weekday: "long", day: "numeric" });
const dateCourte = new Intl.DateTimeFormat("fr-BE", { day: "2-digit", month: "2-digit" });
const majuscule = (texte) => texte[0].toUpperCase() + texte.slice(1);
const cadrageCentre = () => ({ x: 0.5, y: 0.5, zoom: 1 });
const adresseDuLogo = () => plan.logo || (bibliotheque?.logo ? adresseImage("icones", bibliotheque.logo) : LOGO_PHOENIX);

// L'image carrée. Un évènement d'avant elle prend le fond de son image, ou son image.
const imageDe = ({ carre, image, composition }) => {
  if (carre) return new URL(carre).pathname;
  const fond = compositionsDe(composition).image?.fond.image;
  if (fond) return adresseImage("fonds", fond);
  return image ? new URL(image).pathname : null;
};
const duJour = (cle) => source.evenements.filter((e) => cleJour(murale(e.debut)) === cle);

// Une case telle que les évènements la remplissent. Plusieurs le même jour : l'image du premier, et tous les titres.
function caseDe(cle) {
  const base = { cle, jour: "", titre: "", zzz: false, image: null, cadrage: cadrageCentre(), taille: 1, touchee: false };
  if (cle === "theme") return base;
  const [annee, mois, jour] = cle.split("-").map(Number);
  base.jour = majuscule(nomJour.format(new Date(annee, mois - 1, jour)));
  const evenements = duJour(cle);
  if (!evenements.length) return { ...base, zzz: true, image: decor.repos };
  return { ...base, titre: evenements.map((e) => e.titre).join(" + "), image: imageDe(evenements[0]) };
}
function clesDe({ depart, fin }) {
  const cles = [];
  for (const j = new Date(depart); j <= fin; j.setDate(j.getDate() + 1)) cles.push(cleJour(j));
  return cles;
}
const dates = () => ({ haut: dateCourte.format(source.depart), bas: dateCourte.format(source.fin), datesTouchees: false });

// Refait les cases qui n'ont pas été modifiées à la main.
function remplir() {
  const gardees = new Map(plan.cases.filter((c) => c.touchee).map((c) => [c.cle, c]));
  const cles = clesDe(source);
  plan.cases = [...(plan.theme ? ["theme"] : []), ...cles].map((cle) => gardees.get(cle) || caseDe(cle));
  if (!plan.datesTouchees) Object.assign(plan, dates());
  if (choisie) choisie = plan.cases.find((c) => c.cle === choisie.cle) || null;
}

// Relit un planning déjà envoyé. Ce qui manque ou n'a pas la bonne forme reprend sa valeur d'office.
const texteDe = (t) => (typeof t === "string" ? t.slice(0, 300) : "");
const nombre = (n, min, max, defaut) => (Number.isFinite(n) ? borner(n, min, max) : defaut);
const adresseSure = (a) => (typeof a === "string" && a.startsWith("/api/") ? a : null);
function relire(envoye, theme) {
  if (!envoye) return { logo: adresseSure(decor.logo), theme, haut: "", bas: "", datesTouchees: false, cases: [] };
  return {
    logo: adresseSure(envoye.logo), theme: !!envoye.theme,
    haut: texteDe(envoye.haut), bas: texteDe(envoye.bas), datesTouchees: !!envoye.datesTouchees,
    cases: envoye.cases.filter((c) => c.touchee).map((c) => ({
      cle: String(c.cle), jour: texteDe(c.jour), titre: texteDe(c.titre), zzz: !!c.zzz, image: adresseSure(c.image), touchee: true,
      cadrage: { x: nombre(c.cadrage?.x, 0, 1, .5), y: nombre(c.cadrage?.y, 0, 1, .5), zoom: nombre(c.cadrage?.zoom, 1, 3, 1) },
      taille: nombre(c.taille, .4, 1.6, 1),
    })),
  };
}

async function chargerImages() {
  await Promise.all([adresseDuLogo(), ...plan.cases.map((c) => c.image)].filter((a) => a && !images.has(a)).map((adresse) => {
    const image = new Image();
    image.src = adresse;
    return image.decode().then(() => images.set(adresse, image), () => images.set(adresse, null));
  }));
}

// ---- Fenêtre ----

const toile = $("planning-toile");
toile.width = LARGEUR;
toile.height = HAUTEUR;
const reglages = $("planning-reglages");

function dessiner() {
  const ctx = toile.getContext("2d");
  dessinerPlanning(ctx);
  const cadre = cadres[plan.cases.indexOf(choisie)];
  if (!cadre) return;
  ctx.lineWidth = 12;
  ctx.strokeStyle = "#fff";
  ctx.beginPath();
  ctx.roundRect(cadre.x, cadre.y, cadre.l, cadre.h, GRILLE.rayon);
  ctx.stroke();
  ctx.lineWidth = 6;
  ctx.strokeStyle = "#5865f2";
  ctx.stroke();
}
async function redessiner() {
  dessiner();
  const affiche = plan;
  await chargerImages();
  if (plan === affiche) dessiner();
}

const el = (nom, props = {}, ...enfants) => {
  const e = Object.assign(document.createElement(nom), props);
  e.append(...enfants);
  return e;
};
const bouton = (texte, action, className = "btn secondaire petit") => {
  const b = el("button", { type: "button", className, textContent: texte });
  b.addEventListener("click", action);
  return b;
};
const champ = (libelle, controle, change) => {
  controle.addEventListener("input", () => { change(controle); dessiner(); });
  return el("label", {}, libelle, controle);
};
const caseACocher = (libelle, checked, change) => {
  const controle = el("input", { type: "checkbox", checked });
  controle.addEventListener("change", () => change(controle.checked));
  return el("label", { className: "case" }, controle, libelle);
};
const choisirImage = (genre, choisi) => (bibliotheque ? ouvrirChoix(genre, choisi) : erreur("bibliotheque_indisponible"));
const nomCase = (c) => c.jour.trim() || (c.cle === "theme" ? "Thème de la semaine" : "Case sans jour");

function changer(c, champs) {
  Object.assign(c, champs, { touchee: true });
  redessiner();
}
function changerImage(c, image) {
  changer(c, { image, cadrage: cadrageCentre() });
  afficherReglages();
}

function reglagesCase(c) {
  const evenements = duJour(c.cle);
  const titre = el("textarea", { rows: 3, maxLength: 300, value: c.titre });
  const jour = el("input", { maxLength: 60, value: c.jour });
  const curseur = (valeur, min, max) => el("input", { type: "range", min, max, step: 0.02, value: valeur });
  const imagesDuJour = evenements.length > 1 ? evenements.filter(imageDe).map((e) => bouton(e.titre, () => changerImage(c, imageDe(e)))) : [];
  return [
    champ("Jour", jour, () => { c.jour = jour.value; c.touchee = true; afficherChoix(); }),
    champ(c.cle === "theme" ? "Thème" : "Texte", titre, () => { c.titre = titre.value; c.touchee = true; }),
    champ("Taille du texte", curseur(c.taille, .4, 1.6), (i) => { c.taille = Number(i.value); c.touchee = true; }),
    caseACocher("Écrire « Z z z »", c.zzz, (zzz) => changer(c, { zzz })),
    el("div", {}, el("strong", { className: "petit", textContent: "Image" }), el("div", { className: "actions-evenement" },
      bouton(c.image ? "Changer l'image" : "Choisir une image", () => choisirImage("fonds", (id) => changerImage(c, adresseImage("fonds", id))), "btn discord petit"),
      ...(c.image ? [bouton("Retirer", () => changerImage(c, null))] : []))),
    ...(imagesDuJour.length ? [el("div", {}, el("span", { className: "muted petit", textContent: "Ou celle de :" }), el("div", { className: "actions-evenement" }, ...imagesDuJour))] : []),
    ...(c.image ? [champ("Zoom", curseur(c.cadrage.zoom, 1, 3), (i) => { c.cadrage.zoom = Number(i.value); c.touchee = true; })] : []),
    el("div", {}, bouton("Remettre la case de départ", () => {
      c.touchee = false;
      remplir();
      afficher();
    })),
  ];
}
function reglagesDates() {
  const texte = (cle) => {
    const i = el("input", { maxLength: 20, value: plan[cle] });
    return [i, () => { plan[cle] = i.value; plan.datesTouchees = true; }];
  };
  const changerLogo = (logo) => { plan.logo = logo; plan.decorTouche = true; redessiner(); afficherReglages(); };
  return [
    champ("Date du haut", ...texte("haut")),
    champ("Date du bas", ...texte("bas")),
    el("div", {}, el("strong", { className: "petit", textContent: "Logo" }), el("div", { className: "actions-evenement" },
      bouton("Changer le logo", () => choisirImage("icones", (id) => changerLogo(adresseImage("icones", id))), "btn discord petit"),
      ...(plan.logo ? [bouton("Remettre", () => changerLogo(null))] : []))),
    caseACocher("Grande case pour un thème, sans jour", plan.theme, (theme) => { plan.theme = theme; plan.decorTouche = true; remplir(); afficher(); }),
  ];
}

function afficherChoix() {
  const choix = (c, nom) => {
    const b = bouton(nom, () => choisir(c), "calque");
    b.setAttribute("aria-pressed", c === choisie);
    return b;
  };
  $("planning-cases").replaceChildren(choix(null, "Dates et logo"), ...plan.cases.map((c) => choix(c, nomCase(c))));
}
function afficherReglages() {
  reglages.replaceChildren(el("h3", { textContent: choisie ? nomCase(choisie) : "Dates et logo" }), ...(choisie ? reglagesCase(choisie) : reglagesDates()));
}
function choisir(c) {
  choisie = c;
  afficherChoix();
  afficherReglages();
  dessiner();
}
function afficher() {
  afficherChoix();
  afficherReglages();
  redessiner();
}

// Clic pour choisir une case, puis glisser ou flèches du clavier pour recadrer son image.
const point = (e) => {
  const r = toile.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * LARGEUR, y: ((e.clientY - r.top) / r.height) * HAUTEUR };
};
function deplacer(dx, dy) {
  const image = choisie && images.get(choisie.image);
  if (!image) return;
  const { cadrage } = choisie;
  const { resteX, resteY } = placer(image, choisie, cadres[plan.cases.indexOf(choisie)]);
  if (resteX < -1) cadrage.x = borner(cadrage.x + dx / resteX, 0, 1);
  if (resteY < -1) cadrage.y = borner(cadrage.y + dy / resteY, 0, 1);
  choisie.touchee = true;
  dessiner();
}
let geste = null;
toile.addEventListener("pointerdown", (e) => {
  if (e.button || !plan) return;
  geste = point(e);
  const i = cadres.findIndex((c) => geste.x >= c.x && geste.x <= c.x + c.l && geste.y >= c.y && geste.y <= c.y + c.h);
  const c = plan.cases[i] || null;
  if (c !== choisie) choisir(c);
  toile.setPointerCapture(e.pointerId);
});
toile.addEventListener("pointermove", (e) => {
  if (!geste) return;
  const p = point(e);
  if (p.x !== geste.x || p.y !== geste.y) deplacer(p.x - geste.x, p.y - geste.y);
  geste = p;
});
for (const fin of ["pointerup", "pointercancel"]) toile.addEventListener(fin, () => { geste = null; });
toile.addEventListener("keydown", (e) => {
  const sens = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (!sens || !choisie) return;
  e.preventDefault();
  deplacer(sens[0] * 20, sens[1] * 20);
});

// ---- Pour la page des évènements ----

// Prépare le planning d'une semaine. voulu : { depart, fin, evenements } ; lu : la réponse de /api/planning, ou null.
export async function ouvrirPlanning(voulu, lu) {
  source = voulu;
  if (lu) ({ decor } = lu);
  const jours = clesDe(source).length;
  const semaine = cleJour(source.depart);
  const commence = commences.get(semaine);
  const modifie = commence && (commence.datesTouchees || commence.decorTouche || commence.cases.some((c) => c.touchee));
  plan = modifie ? commence : relire(lu?.planning, jours < 8);
  commences.set(semaine, plan);
  choisie = null;
  remplir();
  afficher();
  if (bibliotheque) return;
  try {
    bibliotheque = await chargerOutils(); // les polices et le logo de la communauté
    afficher();
  } catch { erreur("bibliotheque_indisponible"); }
}
// Les évènements ont changé : les cases modifiées à la main ne bougent pas.
export function actualiserPlanning(evenements) {
  source.evenements = evenements;
  remplir();
  afficher();
}
const nomFichier = () => `planning-${cleJour(source.depart)}.jpg`;

async function imagePlanning() {
  await chargerImages();
  const copie = el("canvas", { width: LARGEUR, height: HAUTEUR });
  dessinerPlanning(copie.getContext("2d"));
  return exporter(copie);
}
export async function formulairePlanning() {
  const body = new FormData();
  body.append("image", await imagePlanning());
  body.append("planning", JSON.stringify(plan));
  // Lue par les lecteurs d'écran dans Discord.
  body.append("description", `Planning du ${plan.haut} au ${plan.bas}. ${plan.cases.filter((c) => c.titre.trim() || c.zzz)
    .map((c) => `${nomCase(c)} : ${c.titre.trim().replace(/\s+/g, " ") || "rien de prévu"}`).join(". ")}`);
  return body;
}
$("planning-telecharger").addEventListener("click", async () => {
  try {
    const url = URL.createObjectURL(await imagePlanning());
    el("a", { href: url, download: nomFichier() }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (err) { erreur(err.message); }
});
