// Éditeur des images d'un évènement : un fond, des textes et des icônes, posés sur les deux formats de Discord et sur l'image carrée du planning.
// Il s'ouvre sur un format, ou sur les trois pour les créer ensemble. Ensuite, chaque image a sa propre composition.
import { $, erreur, texteErreur } from "/common.js";
import { compositionsDe } from "/compositions.js";
import { formatDate } from "/fuseau.js";
import { adresseImage, adresseLogo, ajouter, exporter, FORMATS, lireBibliotheque, TYPES_IMAGES } from "/images-commun.js";

const POLICES = {
  lexend: { nom: "Ronde", css: "800 100px Lexend" },
  lilita: { nom: "Bande dessinée", css: "400 100px Lilita" },
  fredoka: { nom: "Bulle", css: "700 100px Fredoka" },
  cinzel: { nom: "Médiévale", css: "800 100px Cinzel" },
};
const TAILLES = { texte: { min: 0.04, max: 0.4 }, icone: { min: 0.06, max: 1 } };
const LARGEUR_TEXTE = 0.94; // part de la largeur qu'une ligne peut prendre
const NOMS_FORMATS = Object.keys(FORMATS);
const borner = (n, min, max) => Math.min(max, Math.max(min, n));

// ---- Dessin. Positions et tailles sont des parts de la largeur et de la hauteur, donc valables à toute résolution. ----

export function couperLignes(ctx, texte, max) {
  return texte.split("\n").flatMap((ligne) => {
    const lignes = [""];
    for (const mot of ligne.split(/\s+/)) {
      const essai = lignes.at(-1) ? `${lignes.at(-1)} ${mot}` : mot;
      if (lignes.at(-1) && ctx.measureText(essai).width > max) lignes.push(mot);
      else lignes[lignes.length - 1] = essai;
    }
    return lignes;
  });
}

export const policeCss = (nom, taille) => (POLICES[nom] || POLICES.lexend).css.replace("100px", `${taille}px`);

function dessinerTexte(ctx, calque, { x, y, taille }, L, H) {
  const px = taille * H;
  ctx.font = policeCss(calque.police, px);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = px * 0.2;
  const lignes = couperLignes(ctx, calque.texte, L * LARGEUR_TEXTE);
  const pas = px * 1.15;
  const haut = y * H - ((lignes.length - 1) * pas) / 2;
  if (calque.contour) {
    ctx.strokeStyle = calque.contour;
    lignes.forEach((l, i) => ctx.strokeText(l, x * L, haut + i * pas));
  }
  ctx.fillStyle = calque.couleur;
  lignes.forEach((l, i) => ctx.fillText(l, x * L, haut + i * pas));
  const l = Math.max(px, ...lignes.map((t) => ctx.measureText(t).width)) + px * 0.2;
  const h = lignes.length * pas;
  return { x: x * L - l / 2, y: y * H - h / 2, l, h };
}

// Dessine la composition et renvoie le cadre occupé par chaque calque. images : adresse → image chargée.
function dessiner(ctx, format, { fond, calques }, images) {
  const { largeur: L, hauteur: H } = FORMATS[format];
  const image = images.get(fond.adresse);
  if (image) {
    const { zoom, x, y } = fond[format];
    const e = Math.max(L / image.width, H / image.height) * zoom;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, (L - image.width * e) * x, (H - image.height * e) * y, image.width * e, image.height * e);
  } else {
    const degrade = ctx.createLinearGradient(0, H, L, 0);
    for (const [i, c] of ["#3a1048", "#a83a4a", "#f2a25c"].entries()) degrade.addColorStop(i / 2, c);
    ctx.fillStyle = degrade;
    ctx.fillRect(0, 0, L, H);
  }
  return calques.map((c) => {
    const pose = c[format];
    if (!pose.visible) return null;
    if (c.type === "texte") return c.texte.trim() ? dessinerTexte(ctx, c, pose, L, H) : null;
    const icone = images.get(c.adresse);
    if (!icone) return null;
    const e = (pose.taille * H) / Math.max(icone.width, icone.height);
    const cadre = { x: pose.x * L - (icone.width * e) / 2, y: pose.y * H - (icone.height * e) / 2, l: icone.width * e, h: icone.height * e };
    ctx.drawImage(icone, cadre.x, cadre.y, cadre.l, cadre.h);
    return cadre;
  });
}

function nouvelleToile(format) {
  const toile = document.createElement("canvas");
  toile.width = FORMATS[format].largeur;
  toile.height = FORMATS[format].hauteur;
  return toile;
}

const cadrage = () => ({ x: 0.5, y: 0.5, zoom: 1 });
const fondVide = (image = null) => ({ image, ...Object.fromEntries(NOMS_FORMATS.map((f) => [f, cadrage()])) });

// Une image envoyée toute faite, recadrée au centre pour un autre format.
export function recadrer(image, format) {
  const toile = nouvelleToile(format);
  dessiner(toile.getContext("2d"), format, { fond: { ...fondVide(), adresse: "fond" }, calques: [] }, new Map([["fond", image]]));
  return exporter(toile);
}

// ---- Fenêtre de l'éditeur ----

document.body.insertAdjacentHTML("beforeend", `
  <dialog id="editeur" class="dialogue dialogue-editeur" aria-labelledby="editeur-titre">
    <div class="dialogue-entete">
      <h2 id="editeur-titre"></h2>
      <button id="editeur-fermer" class="fermer" type="button" aria-label="Fermer">×</button>
    </div>
    <div class="editeur">
      <div class="editeur-toiles">
        ${NOMS_FORMATS.map((f) => `
        <figure id="figure-${f}" class="format-${f}">
          <figcaption>${FORMATS[f].nom}</figcaption>
          <canvas id="toile-${f}" width="${FORMATS[f].largeur}" height="${FORMATS[f].hauteur}" tabindex="0"
            aria-label="${FORMATS[f].nom}. Flèches du clavier pour déplacer l'élément choisi."></canvas>
        </figure>`).join("")}
        <p class="muted petit">Clique sur un élément pour le choisir, puis glisse-le. Glisse le fond pour le recadrer. <span id="editeur-aide-formats">Chaque format garde ses propres positions.</span> <span id="editeur-aide-carre">Le planning écrit lui-même le jour et le titre : son image n'a que le fond, sauf si tu coches un élément pour elle.</span></p>
      </div>
      <div class="editeur-panneau">
        <section>
          <h3>Éléments</h3>
          <ul id="calques" class="calques"></ul>
          <div class="actions-evenement">
            <button id="ajouter-texte" class="btn secondaire petit" type="button">+ Texte</button>
            <button id="ajouter-logo" class="btn secondaire petit" type="button">+ Logo</button>
            <button id="ajouter-icone" class="btn secondaire petit" type="button">+ Icône</button>
          </div>
        </section>
        <section id="proprietes" class="formulaire"></section>
      </div>
    </div>
    <p id="editeur-erreur" class="erreur partage-etat" role="alert"></p>
    <div class="partage-actions">
      <button id="editeur-enregistrer" class="btn discord" type="button">Enregistrer</button>
      <button id="editeur-annuler" class="btn secondaire" type="button">Annuler</button>
    </div>
  </dialog>
  <dialog id="choix-image" class="dialogue dialogue-choix" aria-labelledby="choix-titre">
    <form method="dialog" class="dialogue-entete">
      <h2 id="choix-titre"></h2>
      <button class="fermer" aria-label="Fermer">×</button>
    </form>
    <div class="filtres">
      <input id="choix-recherche" type="search" placeholder="Rechercher…" aria-label="Rechercher une image">
      <label class="btn discord petit choisir-image"><span id="choix-libelle">Envoyer une image</span>
        <input id="choix-fichier" class="visually-hidden" type="file" accept="${TYPES_IMAGES}">
      </label>
    </div>
    <p id="choix-erreur" class="erreur partage-etat" role="alert"></p>
    <p id="choix-vide" class="muted"></p>
    <ul id="choix-liste" class="vignettes"></ul>
    <p class="muted petit">Une image envoyée ici reste dans la <a href="/bibliotheque" target="_blank">bibliothèque</a>, où tu peux la renommer ou la supprimer.</p>
  </dialog>`);

const editeur = $("editeur");
const toiles = Object.fromEntries(NOMS_FORMATS.map((f) => [f, $(`toile-${f}`)]));
const images = new Map(); // adresse → image chargée, ou null si elle n'existe plus
let bibliotheque;
let composition;
let ouverts = NOMS_FORMATS; // les formats en cours de modification
let choisi = null; // le calque en cours de réglage ; null : le fond
let cadres = {};
let guide = null; // format dont l'élément déplacé est aimanté au centre
let depart = ""; // la composition à l'ouverture, pour savoir s'il y a quelque chose à perdre
let sujet; // { titre, debut } de l'évènement ou du modèle
let enregistrer;

function chargerImage(adresse) {
  if (!adresse || images.has(adresse)) return null;
  const image = new Image();
  image.src = adresse;
  return image.decode().then(() => images.set(adresse, image), () => images.set(adresse, null));
}

// L'adresse des images n'est pas enregistrée : elle se retrouve depuis la bibliothèque.
const adresseCalque = (c) => (c.image === "logo" ? adresseLogo(bibliotheque) : c.image && adresseImage("icones", c.image));
async function preparerImages() {
  const { fond, calques } = composition;
  fond.adresse = fond.image && adresseImage("fonds", fond.image);
  for (const c of calques) if (c.type === "icone") c.adresse = adresseCalque(c);
  await Promise.all([fond, ...calques].map((c) => chargerImage(c.adresse)));
}
const aEnregistrer = () => JSON.stringify(composition, (cle, valeur) => (cle === "adresse" ? undefined : valeur));

function dessinerToiles() {
  for (const format of ouverts) {
    const ctx = toiles[format].getContext("2d");
    const { largeur: L, hauteur: H } = FORMATS[format];
    cadres[format] = dessiner(ctx, format, composition, images);
    const cadre = cadres[format][composition.calques.indexOf(choisi)];
    if (!cadre) continue;
    ctx.save();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#5865f2";
    if (guide === format) { ctx.beginPath(); ctx.moveTo(L / 2, 0); ctx.lineTo(L / 2, H); ctx.stroke(); }
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#fff";
    ctx.strokeRect(cadre.x - 6, cadre.y - 6, cadre.l + 12, cadre.h + 12);
    ctx.setLineDash([14, 10]);
    ctx.strokeStyle = "#5865f2";
    ctx.strokeRect(cadre.x - 6, cadre.y - 6, cadre.l + 12, cadre.h + 12);
    ctx.restore();
  }
}

// ---- Panneau de réglages ----

const el = (nom, props = {}, ...enfants) => {
  const e = Object.assign(document.createElement(nom), props);
  e.append(...enfants);
  return e;
};
const nomCalque = (c) => {
  if (c.type === "texte") return c.texte.trim().split("\n")[0] || "Texte vide";
  if (c.image === "logo") return "Logo de la communauté";
  return bibliotheque.icones.find((i) => i.id === c.image)?.nom || "Icône supprimée";
};

function afficherCalques() {
  const ligne = (c, nom) => {
    const actif = c === choisi;
    const bouton = el("button", { type: "button", className: "calque", textContent: nom });
    bouton.setAttribute("aria-pressed", actif);
    bouton.addEventListener("click", () => choisir(c));
    const li = el("li", {}, bouton);
    if (c) {
      const retirer = el("button", { type: "button", className: "retirer", textContent: "×", title: "Retirer" });
      retirer.setAttribute("aria-label", `Retirer ${nom}`);
      retirer.addEventListener("click", () => {
        composition.calques.splice(composition.calques.indexOf(c), 1);
        choisir(actif ? null : choisi);
      });
      li.append(retirer);
    }
    return li;
  };
  // Le dernier dessiné est au-dessus : il est en haut de la liste.
  $("calques").replaceChildren(...[...composition.calques].reverse().map((c) => ligne(c, nomCalque(c))), ligne(null, "Fond"));
}

function champ(libelle, controle, change) {
  controle.addEventListener("input", () => { change(controle); dessinerToiles(); });
  return el("label", {}, libelle, controle);
}
const curseur = (valeur, min, max) => el("input", { type: "range", min, max, step: 0.005, value: valeur });

function reglagesFond() {
  const { fond } = composition;
  const perdu = fond.image && !images.get(fond.adresse);
  const nom = fond.image ? (perdu ? "Cette image n'est plus dans la bibliothèque." : bibliotheque.fonds.find((f) => f.id === fond.image)?.nom) : "Dégradé aux couleurs du Phoenix.";
  const choix = el("button", { type: "button", className: "btn discord petit", textContent: fond.image ? "Changer le fond" : "Choisir ou envoyer un fond" });
  choix.addEventListener("click", () => ouvrirChoix("fonds", async (id) => {
    composition.fond = fondVide(id);
    await preparerImages();
    choisir(null);
  }));
  const actions = el("div", { className: "actions-evenement" }, choix);
  if (fond.image) {
    const retirer = el("button", { type: "button", className: "btn secondaire petit", textContent: "Retirer" });
    retirer.addEventListener("click", () => {
      composition.fond = fondVide();
      choisir(null);
    });
    actions.append(retirer);
  }
  return [
    el("h3", { textContent: "Fond" }), el("p", { className: "muted petit", textContent: nom || "" }), actions,
    ...(fond.image && !perdu ? ouverts.map((f) =>
      champ(ouverts.length > 1 ? `Zoom : ${FORMATS[f].nom}` : "Zoom", curseur(fond[f].zoom, 1, 3), (c) => { fond[f].zoom = Number(c.value); })) : []),
  ];
}

function reglagesCalque(c) {
  const blocs = [el("h3", { textContent: c.type === "texte" ? "Texte" : nomCalque(c) })];
  if (c.type === "texte") {
    const texte = el("textarea", { rows: 2, maxLength: 300, value: c.texte });
    blocs.push(champ("Contenu", texte, () => { c.texte = texte.value; afficherCalques(); }));
    const police = el("select", {}, ...Object.entries(POLICES).map(([id, p]) => new Option(p.nom, id, false, id === c.police)));
    const contour = el("input", { type: "checkbox", checked: !!c.contour });
    const couleurContour = el("input", { type: "color", value: c.contour || "#000000", disabled: !c.contour });
    const changerContour = () => { c.contour = contour.checked ? couleurContour.value : null; couleurContour.disabled = !contour.checked; };
    const caseContour = champ("", contour, changerContour);
    caseContour.className = "case";
    caseContour.append("Contour");
    blocs.push(
      champ("Police", police, () => { c.police = police.value; }),
      el("div", { className: "couleurs" },
        champ("Couleur", el("input", { type: "color", value: c.couleur }), (i) => { c.couleur = i.value; }),
        caseContour, champ("Couleur du contour", couleurContour, changerContour)),
    );
  } else if (c.image === "logo") {
    blocs.push(el("p", { className: "muted petit" }, "C'est l'icône du serveur Discord, ou celle choisie dans la ",
      el("a", { href: "/bibliotheque", target: "_blank", textContent: "bibliothèque" }), "."));
  }
  const { min, max } = TAILLES[c.type];
  blocs.push(el("p", { className: "muted petit", textContent: ouverts.length > 1 ? "Taille dans chaque format. Décoche un format pour ne pas y afficher cet élément." : "Règle la taille de cet élément, ou décoche-le pour ne pas l'afficher." }));
  for (const f of ouverts) {
    const taille = curseur(c[f].taille, min, max);
    taille.disabled = !c[f].visible;
    taille.setAttribute("aria-label", `Taille : ${FORMATS[f].nom}`);
    const visible = champ("", el("input", { type: "checkbox", checked: c[f].visible }), (i) => { c[f].visible = i.checked; taille.disabled = !i.checked; });
    visible.className = "case";
    visible.append(ouverts.length > 1 ? FORMATS[f].nom : "Afficher");
    taille.addEventListener("input", () => { c[f].taille = Number(taille.value); dessinerToiles(); });
    blocs.push(el("div", { className: "format-calque" }, visible, taille));
  }
  return blocs;
}

function choisir(calque) {
  choisi = calque;
  afficherCalques();
  $("proprietes").replaceChildren(...(calque ? reglagesCalque(calque) : reglagesFond()));
  dessinerToiles();
}

// ---- Déplacement à la souris, au doigt et au clavier ----

for (const format of NOMS_FORMATS) {
  const toile = toiles[format];
  const { largeur: L, hauteur: H } = FORMATS[format];
  const point = (e) => {
    const r = toile.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * L, y: ((e.clientY - r.top) / r.height) * H };
  };
  const deplacerFond = (dx, dy) => {
    const image = images.get(composition.fond.adresse);
    if (!image) return;
    const f = composition.fond[format];
    const e = Math.max(L / image.width, H / image.height) * f.zoom;
    const [resteX, resteY] = [L - image.width * e, H - image.height * e];
    if (resteX < -1) f.x = borner(f.x + dx / resteX, 0, 1);
    if (resteY < -1) f.y = borner(f.y + dy / resteY, 0, 1);
  };
  let geste = null;
  toile.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    const p = point(e);
    const i = cadres[format].findLastIndex((c) => c && p.x >= c.x && p.x <= c.x + c.l && p.y >= c.y && p.y <= c.y + c.h);
    const calque = composition.calques[i] || null;
    if (calque !== choisi) choisir(calque);
    geste = { p, ...(calque && { x: calque[format].x, y: calque[format].y }) };
    toile.setPointerCapture(e.pointerId);
  });
  toile.addEventListener("pointermove", (e) => {
    if (!geste) return;
    const p = point(e);
    if (choisi) {
      const x = borner(geste.x + (p.x - geste.p.x) / L, 0, 1);
      const aimante = Math.abs(x - 0.5) < 0.012;
      choisi[format].x = aimante ? 0.5 : x;
      choisi[format].y = borner(geste.y + (p.y - geste.p.y) / H, 0, 1);
      guide = aimante ? format : null;
    } else {
      deplacerFond(p.x - geste.p.x, p.y - geste.p.y);
      geste.p = p;
    }
    dessinerToiles();
  });
  const finir = () => { geste = null; guide = null; dessinerToiles(); };
  toile.addEventListener("pointerup", finir);
  toile.addEventListener("pointercancel", finir);
  toile.addEventListener("keydown", (e) => {
    const sens = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!sens) return;
    e.preventDefault();
    const pas = e.shiftKey ? 0.05 : 0.01;
    if (choisi) {
      choisi[format].x = borner(choisi[format].x + sens[0] * pas, 0, 1);
      choisi[format].y = borner(choisi[format].y + sens[1] * pas, 0, 1);
    } else deplacerFond(sens[0] * pas * L, sens[1] * pas * H);
    dessinerToiles();
  });
}

// ---- Choix d'une image dans une bibliothèque ----

const TEXTES = {
  fonds: { titre: "Choisir un fond", vide: "Aucun fond pour le moment. Envoie ta première image." },
  icones: { titre: "Choisir une icône", vide: "Aucune icône pour le moment. Envoie ta première icône, de préférence un PNG transparent." },
};
let choix; // { genre, choisie(id) }

function afficherChoix() {
  const recherche = $("choix-recherche").value.trim().toLocaleLowerCase("fr");
  const toutes = bibliotheque[choix.genre];
  const trouvees = toutes.filter((i) => i.nom.toLocaleLowerCase("fr").includes(recherche));
  $("choix-vide").textContent = !toutes.length ? TEXTES[choix.genre].vide : trouvees.length ? "" : "Aucune image ne porte ce nom.";
  $("choix-liste").className = `vignettes vignettes-${choix.genre}`;
  $("choix-liste").replaceChildren(...trouvees.map((i) => {
    const bouton = el("button", { type: "button" },
      el("img", { src: adresseImage(choix.genre, i.id, true), alt: "", loading: "lazy" }), el("span", { textContent: i.nom }));
    bouton.addEventListener("click", () => retenir(i.id));
    return el("li", {}, bouton);
  }));
}
function retenir(id) {
  $("choix-image").close();
  choix.choisie(id);
}
export function ouvrirChoix(genre, choisie) {
  choix = { genre, choisie };
  $("choix-titre").textContent = TEXTES[genre].titre;
  $("choix-recherche").value = "";
  $("choix-erreur").textContent = "";
  afficherChoix();
  $("choix-image").showModal();
}
$("choix-recherche").addEventListener("input", afficherChoix);
$("choix-fichier").addEventListener("change", async ({ currentTarget: entree }) => {
  const [fichier] = entree.files;
  if (!fichier) return;
  const { genre } = choix;
  entree.disabled = true;
  $("choix-libelle").textContent = "Envoi…";
  $("choix-erreur").textContent = "";
  try {
    const image = await ajouter(genre, fichier);
    bibliotheque[genre].unshift(image);
    if ($("choix-image").open && choix.genre === genre) retenir(image.id);
  } catch (err) { $("choix-erreur").textContent = texteErreur(err.message); }
  entree.disabled = false;
  entree.value = "";
  $("choix-libelle").textContent = "Envoyer une image";
});

// ---- Ajout d'éléments ----

const poser = (x, y, taille, yCouverture = y, tailleCouverture = taille) => ({
  salon: { x, y, taille, visible: true }, couverture: { x, y: yCouverture, taille: tailleCouverture, visible: true },
  carre: { x, y, taille, visible: false },
});
// Une composition d'avant l'image carrée : son fond seul, au centre.
function completer(c) {
  c.fond.carre ??= cadrage();
  for (const calque of c.calques) calque.carre ??= { ...calque.salon, visible: false };
  return c;
}
const calqueTexte = (texte, pose) => ({ type: "texte", texte, police: "lexend", couleur: "#fde3c8", contour: "#000000", ...pose });

// Réduit un texte trop long pour qu'il tienne sur deux lignes.
function ajuster(calque) {
  const ctx = toiles.salon.getContext("2d");
  for (const f of NOMS_FORMATS) {
    const { largeur: L, hauteur: H } = FORMATS[f];
    const tient = () => {
      ctx.font = policeCss(calque.police, calque[f].taille * H);
      const lignes = couperLignes(ctx, calque.texte, L * LARGEUR_TEXTE);
      return lignes.length <= 2 && lignes.every((l) => ctx.measureText(l).width <= L * LARGEUR_TEXTE);
    };
    while (calque[f].taille > TAILLES.texte.min && !tient()) calque[f].taille = Math.max(TAILLES.texte.min, calque[f].taille - 0.005);
  }
  return calque;
}

// Jour et titre tels qu'ils sont écrits sur l'image. La composition les retient, pour pouvoir
// les remplacer quand un modèle sert à un autre évènement.
function motsDe({ titre, debut }) {
  const jour = formatDate({ weekday: "long", day: "numeric" }).format(debut * 1000);
  return { titre, jour: jour[0].toUpperCase() + jour.slice(1) };
}
// « Mercredi 3 » ne doit pas être trouvé dans « Mercredi 30 ».
const motif = (mots) => new RegExp(`${mots.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\d)`, "g");
const textes = ({ calques }) => calques.filter((c) => c.type === "texte");

function retenirMots(composition, sujet) {
  for (const [cle, mots] of Object.entries(motsDe(sujet))) {
    if (textes(composition).some((c) => c.texte.search(motif(mots)) >= 0)) composition[cle] = mots;
  }
}
function remplacerMots(composition, sujet) {
  const avant = { titre: composition.titre, jour: composition.jour };
  const apres = motsDe(sujet);
  for (const c of textes(composition)) {
    const texte = c.texte;
    for (const cle of ["titre", "jour"]) if (avant[cle]) c.texte = c.texte.replace(motif(avant[cle]), () => apres[cle]);
    if (c.texte !== texte) ajuster(c);
  }
  Object.assign(composition, apres);
}

// Point de départ : le jour en haut, le titre en bas, le logo dans un coin.
function compositionDeBase(sujet) {
  const { titre, jour } = motsDe(sujet);
  return {
    titre, jour,
    fond: fondVide(),
    calques: [
      ...(adresseLogo(bibliotheque) ? [{ type: "icone", image: "logo", ...poser(0.1, 0.17, 0.24) }] : []),
      ajuster(calqueTexte(jour, poser(0.5, 0.14, 0.13))),
      ajuster(calqueTexte(titre, poser(0.5, 0.78, 0.15))),
    ],
  };
}

async function ajouterCalque(calque) {
  if (ouverts.length === 1) calque[ouverts[0]].visible = true; // même sur l'image carrée
  composition.calques.push(calque);
  await preparerImages();
  choisir(calque);
}
$("ajouter-texte").addEventListener("click", async () => {
  await ajouterCalque(calqueTexte("Nouveau texte", poser(0.5, 0.5, 0.12)));
  $("proprietes").querySelector("textarea").select();
});
$("ajouter-logo").addEventListener("click", () => ajouterCalque({ type: "icone", image: "logo", ...poser(0.1, 0.17, 0.24) }));
$("ajouter-icone").addEventListener("click", () => ouvrirChoix("icones", (id) =>
  ajouterCalque({ type: "icone", image: id, ...poser(0.9, 0.17, 0.24) })));

// ---- Ouverture, fermeture et enregistrement ----

const fermer = () => {
  if (aEnregistrer() === depart || confirm("Fermer sans enregistrer l'image ?")) editeur.close();
};
$("editeur-fermer").addEventListener("click", fermer);
$("editeur-annuler").addEventListener("click", fermer);
editeur.addEventListener("cancel", (e) => { if (e.target === editeur) { e.preventDefault(); fermer(); } });

$("editeur-enregistrer").addEventListener("click", async ({ currentTarget: bouton }) => {
  bouton.disabled = true;
  $("editeur-erreur").textContent = "";
  try {
    await preparerImages();
    retenirMots(composition, sujet);
    const code = await enregistrer(await formulaireImages(ouverts));
    if (code) throw new Error(code);
    editeur.close();
  } catch (err) { $("editeur-erreur").textContent = texteErreur(err.message); }
  bouton.disabled = false;
});

function rendre(format) {
  const toile = nouvelleToile(format);
  dessiner(toile.getContext("2d"), format, composition, images);
  return exporter(toile);
}
async function formulaireImages(formats) {
  const body = new FormData();
  const fichiers = await Promise.all(formats.map(rendre));
  formats.forEach((f, i) => body.append(FORMATS[f].cle, fichiers[i]));
  const enregistree = JSON.parse(aEnregistrer());
  body.append("composition", JSON.stringify(Object.fromEntries(formats.map((f) => [FORMATS[f].cle, enregistree]))));
  return body;
}

// Lit la bibliothèque et les polices. À faire avant ouvrirChoix().
export async function chargerOutils() {
  [bibliotheque] = await Promise.all([
    lireBibliotheque(), ...Object.values(POLICES).map((p) => document.fonts.load(p.css).catch(() => {})),
  ]);
  images.clear();
  return bibliotheque;
}

// Les compositions d'un évènement, prêtes à servir de modèle : elles savent quels mots sont son jour et son titre.
export function compositionModele(evenement) {
  const copies = structuredClone(compositionsDe(evenement.composition));
  for (const c of Object.values(copies)) if (c) retenirMots(c, evenement);
  return copies;
}

// Redessine une image d'un modèle avec le jour et le titre d'un évènement, sans ouvrir l'éditeur. À faire après chargerOutils().
// Renvoie { image, composition }, ou null si une de ses images n'est plus dans la bibliothèque.
export async function imagePour(compositionDuModele, format, evenement) {
  composition = completer(structuredClone(compositionDuModele));
  remplacerMots(composition, evenement);
  await preparerImages();
  const { fond, calques } = composition;
  const attendues = [...(fond.image ? [fond] : []), ...calques.filter((c) => c.type === "icone")];
  if (!attendues.every((c) => images.get(c.adresse))) return null;
  return { image: await rendre(format), composition: JSON.parse(aEnregistrer()) };
}

// formats : ceux à modifier. envoyer(formulaire) enregistre leurs images et renvoie un code d'erreur, ou null.
export async function ouvrirEditeur(evenement, formats, envoyer) {
  try {
    await chargerOutils();
  } catch { return erreur("bibliotheque_indisponible"); }
  enregistrer = envoyer;
  sujet = evenement;
  ouverts = formats;
  // Une image qui n'a pas de composition commence avec celle d'une autre, s'il y en a une.
  const compositions = compositionsDe(evenement.composition);
  const reprise = compositions[FORMATS[formats[0]].cle] || Object.values(compositions).find(Boolean);
  composition = reprise ? completer(structuredClone(reprise)) : compositionDeBase(evenement);
  depart = aEnregistrer();
  await preparerImages();
  const seul = formats.length === 1;
  $("editeur-titre").textContent = seul ? `Image : ${FORMATS[formats[0]].nom}` : "Images de l'évènement";
  for (const f of NOMS_FORMATS) $(`figure-${f}`).hidden = !formats.includes(f);
  $("editeur-aide-formats").hidden = seul;
  $("editeur-aide-carre").hidden = !formats.includes("carre");
  $("ajouter-logo").disabled = !adresseLogo(bibliotheque);
  $("ajouter-logo").title = adresseLogo(bibliotheque) ? "" : "Le serveur Discord n'a pas d'icône. Choisis un logo dans la bibliothèque.";
  $("editeur-erreur").textContent = "";
  choisir(null);
  editeur.showModal();
}
