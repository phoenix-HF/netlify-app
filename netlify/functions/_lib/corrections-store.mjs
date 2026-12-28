import { getStore } from "@netlify/blobs";

// Corrections du propriétaire sur le catalogue du jeu, à part de public/data : la mise à jour du matin
// ne les touche pas. Un seul document, car les listes ont besoin de tout d'un coup :
// { sources: { "perso-…": nom }, mounts: { id: correction }, toys: {…}, pets: {…}, decor: {…} }
// correction : { source?, detail?, archived?, tags? }, sans les champs non modifiés.
export const TYPES = ["mounts", "toys", "pets", "decor"];
const CLE = "catalogue";
const ESSAIS = 4;
const store = () => getStore({ name: "corrections", consistency: "strong" });
const vide = () => ({ sources: {}, mounts: {}, toys: {}, pets: {}, decor: {} });

export async function getCorrections() {
  return { ...vide(), ...(await store().get(CLE, { type: "json" })) };
}

// Une catégorie perso n'existe que tant qu'un élément l'utilise.
function retirerSourcesInutiles(doc) {
  const utiles = new Set(TYPES.flatMap((t) => Object.values(doc[t]).map((c) => c.source)));
  for (const id of Object.keys(doc.sources)) if (!utiles.has(id)) delete doc.sources[id];
}

// Applique modifier(doc) au document et l'enregistre. Recommence si un autre onglet l'a changé entre-temps.
export async function updateCorrections(modifier) {
  const s = store();
  for (let essai = 1; essai <= ESSAIS; essai++) {
    const actuel = await s.getWithMetadata(CLE, { type: "json" });
    const doc = { ...vide(), ...actuel?.data };
    modifier(doc);
    retirerSourcesInutiles(doc);
    const { modified } = await s.setJSON(CLE, doc, actuel ? { onlyIfMatch: actuel.etag } : { onlyIfNew: true });
    if (modified) return doc;
  }
  throw new Error("Corrections modifiées en même temps, abandon.");
}
