import { getStore } from "@netlify/blobs";
import { getEmojis, getVersionBot } from "./evenements-store.mjs";
import { getFuseau } from "./fuseaux.mjs";

// Les textes changés par les admins de chaque serveur, voir textes.mjs.
const store = () => getStore({ name: "discord-textes", consistency: "strong" });

export const getTextes = async (serveur) => (await store().get(serveur, { type: "json" })) || {};

// texte null : revient à celui d'origine. Renvoie les textes du serveur, ou null si trop de changements arrivent en même temps.
export async function saveTexte(serveur, id, texte) {
  for (let essai = 0; essai < 3; essai++) {
    const lu = await store().getWithMetadata(serveur, { type: "json" });
    const { [id]: ancien, ...autres } = lu?.data || {};
    const textes = texte === null ? autres : { ...autres, [id]: texte };
    const { modified } = await store().setJSON(serveur, textes, lu ? { onlyIfMatch: lu.etag } : { onlyIfNew: true });
    if (modified) return textes;
  }
  return null;
}

// Ce qu'il faut pour écrire les messages d'un serveur : à joindre à un évènement avant messageEvenement().
export async function reglagesMessages(serveur) {
  const [fuseau, textes, version, emojis] = await Promise.all([getFuseau(serveur), getTextes(serveur), getVersionBot(), getEmojis()]);
  return { fuseau, textes, emojis, botQuestions: version >= 8 }; // botQuestions : le bot connaît le bouton « Mes réponses »
}
