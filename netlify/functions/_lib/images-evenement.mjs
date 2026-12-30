import crypto from "node:crypto";
import { deleteImage, saveImage } from "./evenements-store.mjs";
import { lireFormulaire } from "./images.mjs";

// Images d'un évènement ou d'un modèle d'évènement : { image, couverture, composition }.
export const SANS_IMAGES = { image: null, couverture: null, composition: null };

// La composition n'est relue que par l'éditeur : on vérifie seulement que c'est un petit objet JSON.
function lireComposition(texte) {
  if (typeof texte !== "string" || texte.length > 20000) return null;
  try {
    const c = JSON.parse(texte);
    return c && typeof c === "object" && Array.isArray(c.calques) ? c : null;
  } catch { return null; }
}

// Lit et enregistre les images d'un formulaire. Renvoie { champs } ou { error, status }.
export async function recevoirImages(req) {
  const { champs: envoi, images, error, status } = await lireFormulaire(req, ["image", "couverture"]);
  if (error) return { error, status };
  if (!images.image) return { error: "image_invalide", status: 400 };
  const { origin } = new URL(req.url);
  const champs = { ...SANS_IMAGES, composition: lireComposition(envoi.get("composition")) };
  for (const [cle, { contenu, type }] of Object.entries(images)) {
    const nom = crypto.randomUUID();
    await saveImage(nom, contenu, type);
    champs[cle] = `${origin}/api/images-evenements/${nom}`; // Discord vient la chercher à cette adresse
  }
  return { champs };
}

export const effacerImages = ({ image, couverture }) =>
  Promise.all([image, couverture].filter(Boolean).map((url) => deleteImage(url.split("/").pop())));
