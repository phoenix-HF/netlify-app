import crypto from "node:crypto";
import { compositionsDe, IMAGES } from "../../../public/compositions.js";
import { deleteImage, saveImage } from "./evenements-store.mjs";
import { lireFormulaire } from "./images.mjs";

// Images d'un évènement ou d'un modèle d'évènement : { image, couverture, carre, composition }.
// composition : { image, couverture, carre }, celle de chaque image, voir public/compositions.js. null si aucune ne vient de l'éditeur.
export const SANS_IMAGES = { image: null, couverture: null, carre: null, composition: null };

// Les compositions ne sont relues que par l'éditeur : on vérifie seulement que ce sont de petits objets JSON.
function lireCompositions(texte) {
  let recu = null;
  if (typeof texte === "string" && texte.length <= 60000) {
    try { recu = JSON.parse(texte); } catch { /* sans composition */ }
  }
  return Object.fromEntries(Object.entries(compositionsDe(recu)).map(([cle, c]) => [cle, Array.isArray(c?.calques) ? c : null]));
}

function changer(ancien, adresses, compositions = {}) {
  const suivantes = compositionsDe(ancien.composition);
  for (const cle of Object.keys(adresses)) suivantes[cle] = compositions[cle] || null;
  return { ...adresses, composition: Object.values(suivantes).some(Boolean) ? suivantes : null };
}

// Applique un PUT ou un DELETE sur les images. Celles qui ne sont pas envoyées ne changent pas. Renvoie { champs } ou { error, status }.
async function recevoirImages(req, ancien) {
  const { champs: envoi, images, error, status } = await lireFormulaire(req, IMAGES);
  if (error) return { error, status };
  if (!Object.keys(images).length) return { error: "image_invalide", status: 400 };
  const { origin } = new URL(req.url);
  const adresses = {};
  for (const [cle, { contenu, type }] of Object.entries(images)) {
    const nom = crypto.randomUUID();
    await saveImage(nom, contenu, type);
    adresses[cle] = `${origin}/api/images-evenements/${nom}`; // Discord vient la chercher à cette adresse
  }
  return { champs: changer(ancien, adresses, lireCompositions(envoi.get("composition"))) };
}
export async function changerImages(req, ancien) {
  if (req.method === "PUT") return recevoirImages(req, ancien);
  const seule = new URL(req.url).searchParams.get("format");
  if (seule === null) return { champs: SANS_IMAGES };
  return IMAGES.includes(seule) ? { champs: changer(ancien, { [seule]: null }) } : { error: "image_invalide", status: 400 };
}

// Efface les images d'un évènement, sauf celles que garde sa nouvelle version.
export const effacerImages = (ancien, garde = {}) => {
  const gardees = IMAGES.map((cle) => garde[cle]);
  return Promise.all(IMAGES.map((cle) => ancien[cle]).filter((url) => url && !gardees.includes(url)).map((url) => deleteImage(url.split("/").pop())));
};
