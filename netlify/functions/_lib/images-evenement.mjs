import crypto from "node:crypto";
import { deleteImage, saveImage } from "./evenements-store.mjs";
import { lireFormulaire } from "./images.mjs";

// Images d'un évènement ou d'un modèle d'évènement : { image, couverture, carre, composition }.
export const SANS_IMAGES = { image: null, couverture: null, carre: null, composition: null };

// La composition n'est relue que par l'éditeur : on vérifie seulement que c'est un petit objet JSON.
function lireComposition(texte) {
  if (typeof texte !== "string" || texte.length > 20000) return null;
  try {
    const c = JSON.parse(texte);
    return c && typeof c === "object" && Array.isArray(c.calques) ? c : null;
  } catch { return null; }
}

// Lit et enregistre les images d'un formulaire. Avec l'image carrée seule, les autres ne changent pas. Renvoie { champs } ou { error, status }.
export async function recevoirImages(req) {
  const { champs: envoi, images, error, status } = await lireFormulaire(req, ["image", "couverture", "carre"]);
  if (error) return { error, status };
  const carreSeul = !images.image && !!images.carre;
  if (!images.image && !carreSeul) return { error: "image_invalide", status: 400 };
  const { origin } = new URL(req.url);
  if (carreSeul) delete images.couverture;
  const champs = carreSeul ? {} : { ...SANS_IMAGES, composition: lireComposition(envoi.get("composition")) };
  for (const [cle, { contenu, type }] of Object.entries(images)) {
    const nom = crypto.randomUUID();
    await saveImage(nom, contenu, type);
    champs[cle] = `${origin}/api/images-evenements/${nom}`; // Discord vient la chercher à cette adresse
  }
  return { champs };
}

// Efface les images d'un évènement, sauf celles que garde sa nouvelle version.
export const effacerImages = ({ image, couverture, carre }, garde = {}) =>
  Promise.all([image, couverture, carre].filter((url) => url && ![garde.image, garde.couverture, garde.carre].includes(url))
    .map((url) => deleteImage(url.split("/").pop())));
