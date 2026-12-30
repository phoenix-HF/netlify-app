import { getStore } from "@netlify/blobs";

// Les personnages que chacun a archivés : ils ne sont plus proposés sur « Mes inscriptions ». Rangé sous l'ID Discord : ["<royaume>/<id>"…].
// À part du compte Battle.net, qui est remplacé en entier à chaque actualisation.
const store = () => getStore({ name: "personnages-archives", consistency: "strong" });

export const getArchives = async (discordId) => (await store().get(discordId, { type: "json" })) || [];
export const effacerArchives = (discordId) => store().delete(discordId);

// Renvoie la nouvelle liste, ou null si trop de changements arrivent en même temps.
export async function changerArchive(discordId, cle, archive) {
  for (let essai = 0; essai < 5; essai++) {
    const lu = await store().getWithMetadata(discordId, { type: "json" });
    const autres = (lu?.data || []).filter((c) => c !== cle);
    const archives = archive ? [...autres, cle] : autres;
    const { modified } = await store().setJSON(discordId, archives, lu ? { onlyIfMatch: lu.etag } : { onlyIfNew: true });
    if (modified) return archives;
  }
  return null;
}

// Efface les listes de ceux qui n'ont plus de compte sur le site. comptes : l'ensemble des ID Discord qui en ont un.
export async function purgeArchives(comptes) {
  const { blobs } = await store().list();
  for (const { key } of blobs) if (!comptes.has(key)) await store().delete(key);
}
