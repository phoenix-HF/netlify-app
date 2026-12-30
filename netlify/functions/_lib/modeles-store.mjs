import { getStore } from "@netlify/blobs";

// Modèles d'évènement, rangés sous serveur/id. Leurs images sont avec celles des évènements (evenements-store.mjs).
const modeles = () => getStore({ name: "discord-evenements-modeles", consistency: "strong" });
const cle = (serveur, id) => `${serveur}/${id}`;

export const getModele = (serveur, id) => modeles().get(cle(serveur, id), { type: "json" });
export const saveModele = (serveur, modele) => modeles().setJSON(cle(serveur, modele.id), modele);
export const deleteModele = (serveur, id) => modeles().delete(cle(serveur, id));

export async function listModeles(serveur) {
  const { blobs } = await modeles().list({ prefix: `${serveur}/` });
  const lus = await Promise.all(blobs.map((b) => modeles().get(b.key, { type: "json" })));
  return lus.filter(Boolean).sort((a, b) => a.titre.localeCompare(b.titre, "fr"));
}
