// Panneau « Images » d'un évènement ou d'un modèle : les trois formats, l'éditeur et l'envoi d'une image toute faite.
import { $, erreur } from "/common.js";
import { ouvrirEditeur, recadrer } from "/editeur-image.js";
import { exporter, lireFichier, reduire, TYPES_IMAGES } from "/images-commun.js";

const IMAGE_MAX = 4 * 1024 * 1024;
const ENVOI_MAX = 4.2 * 1024 * 1024; // un peu moins que la limite du site, voir _lib/images.mjs

// Pendant un envoi, le bouton ne peut pas être cliqué une deuxième fois.
export async function avec(bouton, action) {
  bouton.disabled = true;
  try { await action(); } finally { bouton.disabled = false; }
}

// Image toute faite, sans passer par l'éditeur. Un GIF part tel quel, pour rester animé.
async function preparer(fichier) {
  if (fichier.type === "image/gif" && fichier.size > IMAGE_MAX) throw new Error("image_trop_lourde");
  const source = await lireFichier(fichier);
  const reduite = reduire(source, 1600, "#2b2d31"); // fond des messages Discord, derrière une image transparente
  const body = new FormData();
  const image = fichier.type === "image/gif" ? fichier : await exporter(reduite);
  const [couverture, carre] = await Promise.all([recadrer(reduite, "couverture"), recadrer(reduite, "carre")]);
  body.append("image", image);
  body.append("couverture", couverture);
  // Un gros GIF ne laisse pas la place : le planning recadrera l'image lui-même.
  if (image.size + couverture.size + carre.size < ENVOI_MAX) body.append("carre", carre);
  return body;
}
async function preparerCarre(fichier) {
  const body = new FormData();
  body.append("carre", await recadrer(await lireFichier(fichier), "carre"));
  return body;
}

// sujet() : { titre, debut, composition } de l'objet affiché. envoyer(options, message) enregistre et renvoie
// un code d'erreur, ou null. Renvoie montrer({ image, couverture, carre, composition }, estFerme).
export function installerImages(panneau, { aide, sujet, envoyer }) {
  panneau.innerHTML = `
    <div id="apercus" class="images-evenement" hidden>
      <figure id="bloc-salon">
        <figcaption>Message dans le salon</figcaption>
        <img id="image" alt="Image du message dans le salon">
      </figure>
      <figure id="bloc-couverture">
        <figcaption>Évènement Discord</figcaption>
        <img id="couverture" alt="Image au format des évènements Discord">
        <p class="muted petit"><a id="telecharger" download="couverture.jpg">Télécharger cette image</a></p>
      </figure>
      <figure id="bloc-carre">
        <figcaption>Planning de la semaine</figcaption>
        <img id="carre" alt="Image carrée pour le planning de la semaine">
      </figure>
    </div>
    <p id="sans-image" class="muted"></p>
    <div id="image-actions" class="actions-evenement">
      <button id="image-editer" class="btn discord petit" type="button"></button>
      <label class="btn secondaire petit choisir-image"><span id="image-libelle">Envoyer une image toute faite</span>
        <input id="fichier" class="visually-hidden" type="file" accept="${TYPES_IMAGES}">
      </label>
      <label class="btn secondaire petit choisir-image"><span id="carre-libelle">Envoyer une image carrée</span>
        <input id="fichier-carre" class="visually-hidden" type="file" accept="${TYPES_IMAGES}">
      </label>
      <button id="image-retirer" class="btn secondaire petit" type="button">Retirer l'image</button>
    </div>
    <p id="aide-carre" class="muted petit">L'image carrée sert de fond dans le planning de la semaine. Celle que tu envoies est remplacée si tu changes ensuite l'image de l'évènement.</p>`;
  $("sans-image").textContent = aide;

  $("image-editer").addEventListener("click", ({ currentTarget }) => avec(currentTarget, () =>
    ouvrirEditeur(sujet(), (body) => envoyer({ method: "PUT", body }, "Image enregistrée."))));

  const brancherEnvoi = (champ, libelle, enFormulaire, message, accepter = () => true) => champ.addEventListener("change", async () => {
    const [fichier] = champ.files;
    if (!fichier) return;
    if (!accepter()) {
      champ.value = "";
      return;
    }
    const texte = libelle.textContent;
    libelle.textContent = "Envoi…";
    await avec(champ, async () => {
      const code = await enFormulaire(fichier).then((body) => envoyer({ method: "PUT", body }, message), (err) => err.message);
      if (code) erreur(code);
    });
    libelle.textContent = texte;
    champ.value = "";
  });
  brancherEnvoi($("fichier"), $("image-libelle"), preparer, "Image ajoutée.", () =>
    !sujet().composition || confirm("Remplacer l'image créée dans l'éditeur ? Ses textes et ses icônes seront perdus."));
  brancherEnvoi($("fichier-carre"), $("carre-libelle"), preparerCarre, "Image carrée ajoutée.");

  $("image-retirer").addEventListener("click", ({ currentTarget }) => avec(currentTarget, async () => {
    const code = await envoyer({ method: "DELETE" }, "Image retirée.");
    if (code) erreur(code);
  }));

  return ({ image, couverture, carre, composition }, estFerme = false) => {
    $("apercus").hidden = !image && !carre;
    $("bloc-salon").hidden = !image;
    if (image) $("image").src = image;
    $("bloc-couverture").hidden = !couverture;
    if (couverture) $("couverture").src = $("telecharger").href = couverture;
    $("bloc-carre").hidden = !carre;
    if (carre) $("carre").src = carre;
    $("sans-image").hidden = !!image;
    $("image-actions").hidden = $("aide-carre").hidden = estFerme;
    $("image-editer").textContent = composition ? "Modifier l'image" : "Créer l'image";
    $("image-retirer").hidden = !image && !carre;
  };
}
