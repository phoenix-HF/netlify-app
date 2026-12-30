// Partagé par la bibliothèque d'images, l'éditeur et la page d'un évènement.
import { api, serveur } from "/common.js";

// salon : l'image du message dans un salon. couverture : celle d'un évènement Discord, que Discord coupe en 5:2.
// carre : le fond d'une case du planning de la semaine, qui y écrit lui-même le jour et le titre.
// cle : le nom de cette image dans un évènement, voir compositions.js.
export const FORMATS = {
  salon: { cle: "image", nom: "Message dans le salon", largeur: 1280, hauteur: 720 },
  couverture: { cle: "couverture", nom: "Évènement Discord", largeur: 1600, hauteur: 640 },
  carre: { cle: "carre", nom: "Planning de la semaine", largeur: 1080, hauteur: 1080 },
};
export const TYPES_IMAGES = "image/jpeg,image/png,image/gif,image/webp";

const adresse = `/api/bibliotheque/${serveur?.id}`;
export const adresseImage = (genre, id, vignette = false) => `${adresse}/${genre}/${id}${vignette ? "?vignette" : ""}`;
export const adresseLogo = ({ logo, iconeServeur }) =>
  (logo ? adresseImage("icones", logo) : iconeServeur ? `${adresse}/icone-discord?v=${serveur.icon}` : null);

export const lireBibliotheque = () => api(adresse);
export const renommer = (genre, id, nom) => api(adresseImage(genre, id), { method: "PATCH", body: { nom } });
export const supprimer = (genre, id) => api(adresseImage(genre, id), { method: "DELETE" });
export const choisirLogo = (id) => api(`${adresse}/logo`, { method: "PUT", body: { id } });

export const lireFichier = (fichier) => createImageBitmap(fichier).catch(() => { throw new Error("image_invalide"); });

export async function exporter(toile, type = "image/jpeg") {
  const image = await new Promise((fini) => toile.toBlob(fini, type, 0.88));
  if (!image) throw new Error("image_invalide");
  return image;
}

// Copie réduite d'une image. fond : couleur mise derrière une image transparente, pour un JPEG.
export function reduire(source, max, fond) {
  const echelle = Math.min(1, max / Math.max(source.width, source.height));
  const toile = document.createElement("canvas");
  toile.width = Math.max(1, Math.round(source.width * echelle));
  toile.height = Math.max(1, Math.round(source.height * echelle));
  const dessin = toile.getContext("2d");
  if (fond) {
    dessin.fillStyle = fond;
    dessin.fillRect(0, 0, toile.width, toile.height);
  }
  dessin.imageSmoothingQuality = "high";
  dessin.drawImage(source, 0, 0, toile.width, toile.height);
  return toile;
}

// Ajoute un fichier à la bibliothèque. Une icône garde sa transparence.
export async function ajouter(genre, fichier) {
  const source = await lireFichier(fichier);
  const icone = genre === "icones";
  const version = (max) => exporter(reduire(source, max, icone ? null : "#2b2d31"), icone ? "image/png" : "image/jpeg");
  const body = new FormData();
  body.append("nom", fichier.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "));
  body.append("image", await version(icone ? 640 : 1920));
  body.append("vignette", await version(icone ? 160 : 480));
  source.close();
  return (await api(`${adresse}/${genre}`, { method: "POST", body })).image;
}
