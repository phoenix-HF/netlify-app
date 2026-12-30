import { getStore } from "@netlify/blobs";

// Le compte de chacun sur le site, rangé sous son ID Discord : { nom, origine, creeLe, vuLe, battlenetProposeLe }.
// Il naît à la première connexion (origine "site") ou à la première inscription à un évènement ("evenement").
// Il ne donne aucun accès : pour entrer, il faut toujours se connecter avec Discord.
const store = () => getStore({ name: "comptes", consistency: "strong" });

const MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;

// Crée le compte ou le met à jour. proposer : note que Battle.net est proposé.
// Renvoie { propose } : true seulement la première fois, même si deux appels arrivent ensemble.
export async function noterCompte(id, { nom, origine, proposer = false }) {
  for (let essai = 0; essai < 3; essai++) {
    const lu = await store().getWithMetadata(id, { type: "json" });
    const maintenant = new Date().toISOString();
    const propose = proposer && !lu?.data.battlenetProposeLe;
    const compte = {
      origine, creeLe: maintenant, ...lu?.data, nom, vuLe: maintenant,
      ...(propose && { battlenetProposeLe: maintenant }),
    };
    const { modified } = await store().setJSON(id, compte, lu ? { onlyIfMatch: lu.etag } : { onlyIfNew: true });
    if (modified) return { propose };
  }
  return { propose: false };
}

export const listComptes = async () => (await store().list()).blobs.map((b) => b.key);

// Efface les comptes sans connexion ni inscription depuis un an.
export async function purgeComptes() {
  const s = store();
  const { blobs } = await s.list();
  let removed = 0;
  for (const { key } of blobs) {
    const compte = await s.get(key, { type: "json" });
    if (compte && Date.now() - Date.parse(compte.vuLe) > MAX_AGE_MS) {
      await s.delete(key);
      removed++;
    }
  }
  return removed;
}
