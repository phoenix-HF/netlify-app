// Panneau « Images » d'un évènement ou d'un modèle : les deux formats, l'éditeur et l'envoi d'une image toute faite.
import { $, erreur } from "/common.js";
import { couvertureDe, ouvrirEditeur } from "/editeur-image.js";
import { exporter, lireFichier, reduire, TYPES_IMAGES } from "/images-commun.js";

const IMAGE_MAX = 4 * 1024 * 1024;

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
  body.append("image", fichier.type === "image/gif" ? fichier : await exporter(reduite));
  body.append("couverture", await couvertureDe(reduite));
  return body;
}

// sujet() : { titre, debut, composition } de l'objet affiché. envoyer(options, message) enregistre et renvoie
// un code d'erreur, ou null. Renvoie montrer({ image, couverture, composition }, estFerme).
export function installerImages(panneau, { aide, sujet, envoyer }) {
  panneau.innerHTML = `
    <div id="apercus" class="images-evenement" hidden>
      <figure>
        <figcaption>Message dans le salon</figcaption>
        <img id="image" alt="Image du message dans le salon">
      </figure>
      <figure id="bloc-couverture">
        <figcaption>Évènement Discord</figcaption>
        <img id="couverture" alt="Image au format des évènements Discord">
        <p class="muted petit"><a id="telecharger" download="couverture.jpg">Télécharger cette image</a></p>
      </figure>
    </div>
    <p id="sans-image" class="muted"></p>
    <div id="image-actions" class="actions-evenement">
      <button id="image-editer" class="btn discord petit" type="button"></button>
      <label class="btn secondaire petit choisir-image"><span id="image-libelle">Envoyer une image toute faite</span>
        <input id="fichier" class="visually-hidden" type="file" accept="${TYPES_IMAGES}">
      </label>
      <button id="image-retirer" class="btn secondaire petit" type="button">Retirer l'image</button>
    </div>`;
  $("sans-image").textContent = aide;

  $("image-editer").addEventListener("click", ({ currentTarget }) => avec(currentTarget, () =>
    ouvrirEditeur(sujet(), (body) => envoyer({ method: "PUT", body }, "Image enregistrée."))));

  $("fichier").addEventListener("change", async ({ currentTarget: champ }) => {
    const [fichier] = champ.files;
    if (!fichier) return;
    if (sujet().composition && !confirm("Remplacer l'image créée dans l'éditeur ? Ses textes et ses icônes seront perdus.")) {
      champ.value = "";
      return;
    }
    const texte = $("image-libelle").textContent;
    $("image-libelle").textContent = "Envoi…";
    await avec(champ, async () => {
      const code = await preparer(fichier)
        .then((body) => envoyer({ method: "PUT", body }, "Image ajoutée."), (err) => err.message);
      if (code) erreur(code);
    });
    $("image-libelle").textContent = texte;
    champ.value = "";
  });

  $("image-retirer").addEventListener("click", ({ currentTarget }) => avec(currentTarget, async () => {
    const code = await envoyer({ method: "DELETE" }, "Image retirée.");
    if (code) erreur(code);
  }));

  return ({ image, couverture, composition }, estFerme = false) => {
    $("apercus").hidden = !image;
    if (image) $("image").src = image;
    $("bloc-couverture").hidden = !couverture;
    if (couverture) $("couverture").src = $("telecharger").href = couverture;
    $("sans-image").hidden = !!image;
    $("image-actions").hidden = estFerme;
    $("image-editer").textContent = composition ? "Modifier l'image" : "Créer l'image";
    $("image-retirer").hidden = !image;
  };
}
