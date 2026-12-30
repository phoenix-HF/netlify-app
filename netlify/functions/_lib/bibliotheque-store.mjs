import { getStore } from "@netlify/blobs";

// Bibliothèques d'images d'un serveur Discord, rangées sous serveur/genre/id, avec { type, nom } en métadonnées.
// La vignette est la version réduite, affichée dans les listes.
const images = () => getStore({ name: "discord-bibliotheque", consistency: "strong" });
const vignettes = () => getStore({ name: "discord-bibliotheque-vignettes", consistency: "strong" });
const reglages = () => getStore({ name: "discord-bibliotheque-reglages", consistency: "strong" });
const cle = (serveur, genre, id) => `${serveur}/${genre}/${id}`;

export async function listImages(serveur, genre) {
  const { blobs } = await images().list({ prefix: `${serveur}/${genre}/` });
  const lues = await Promise.all(blobs.map(async ({ key }) => {
    const m = await images().getMetadata(key);
    return m && { id: key.split("/")[2], nom: m.metadata.nom, ajout: m.metadata.ajout };
  }));
  return lues.filter(Boolean).sort((a, b) => b.ajout - a.ajout);
}
export async function compterImages(serveur, genre) {
  return (await images().list({ prefix: `${serveur}/${genre}/` })).blobs.length;
}

export async function saveImage(serveur, genre, id, { image, vignette, nom }) {
  await vignettes().set(cle(serveur, genre, id), vignette.contenu, { metadata: { type: vignette.type } });
  await images().set(cle(serveur, genre, id), image.contenu, { metadata: { type: image.type, nom, ajout: Date.now() } });
}
export async function getImage(serveur, genre, id, vignette) {
  const image = await (vignette ? vignettes() : images()).getWithMetadata(cle(serveur, genre, id), { type: "arrayBuffer" });
  return image && { contenu: image.data, type: image.metadata.type };
}
export async function renommerImage(serveur, genre, id, nom) {
  const image = await images().getWithMetadata(cle(serveur, genre, id), { type: "arrayBuffer" });
  if (!image) return false;
  await images().set(cle(serveur, genre, id), image.data, { metadata: { ...image.metadata, nom } });
  return true;
}
export async function deleteImage(serveur, genre, id) {
  await images().delete(cle(serveur, genre, id));
  await vignettes().delete(cle(serveur, genre, id));
}

// Logo de la communauté : l'ID d'une icône de la bibliothèque, ou null pour l'icône du serveur Discord.
export const getLogo = async (serveur) => (await reglages().get(serveur, { type: "json" }))?.logo || null;
export const saveLogo = (serveur, logo) => reglages().setJSON(serveur, { logo });
