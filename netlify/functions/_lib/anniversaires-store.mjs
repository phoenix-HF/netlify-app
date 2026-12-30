import { getStore } from "@netlify/blobs";

// Date d'anniversaire de chacun, et salon où le bot la souhaite.
//   membres/<ID Discord>          { jour, mois, annee, noteLe } ; annee : null si la personne ne l'a pas donnée
//   jours/<MM-JJ>/<ID Discord>    rien : retrouve les anniversaires d'un jour sans lire tous les autres
//   souhaits/<serveur>/<ID>       date du dernier souhait, « 2027-01-05 »
const store = () => getStore({ name: "anniversaires", consistency: "strong" });
const salons = () => getStore({ name: "discord-salon-anniversaires", consistency: "strong" }); // serveur → ID du salon

const deux = (n) => String(n).padStart(2, "0");
const cleJour = ({ mois, jour }, id = "") => `jours/${deux(mois)}-${deux(jour)}/${id}`;
const cleSouhait = (serveur, id) => `souhaits/${serveur}/${id}`;

// null si personne ne l'a choisi : les anniversaires ne sont alors pas souhaités sur ce serveur.
export const getSalonAnniversaires = async (serveur) => (await salons().get(serveur)) || null;
export const saveSalonAnniversaires = (serveur, salon) => (salon ? salons().set(serveur, salon) : salons().delete(serveur));
export const serveursAnniversaires = async () => (await salons().list()).blobs.map((b) => b.key);

export const getAnniversaire = (id) => store().get(`membres/${id}`, { type: "json" });

export async function saveAnniversaire(id, { jour, mois, annee }) {
  const ancien = await getAnniversaire(id);
  await store().set(cleJour({ mois, jour }, id), "1");
  await store().setJSON(`membres/${id}`, { jour, mois, annee, noteLe: new Date().toISOString() });
  if (ancien && cleJour(ancien) !== cleJour({ mois, jour })) await store().delete(cleJour(ancien, id));
}

// Les souhaits déjà faits restent notés : effacer puis remettre sa date n'en donne pas un deuxième.
export async function deleteAnniversaire(id) {
  const ancien = await getAnniversaire(id);
  await store().delete(`membres/${id}`);
  if (ancien) await store().delete(cleJour(ancien, id));
}

// Ceux qui sont nés un de ces jours, [{ mois, jour }] : [{ id, jour, mois, annee }].
export async function anniversairesDes(dates) {
  const trouves = await Promise.all(dates.map(async (date) => {
    const { blobs } = await store().list({ prefix: cleJour(date) });
    return Promise.all(blobs.map(async ({ key }) => {
      const id = key.split("/").pop();
      const a = await getAnniversaire(id);
      return a && a.jour === date.jour && a.mois === date.mois ? { id, ...a } : null; // la date a pu changer entre-temps
    }));
  }));
  return trouves.flat().filter(Boolean);
}

export const getSouhait = (serveur, id) => store().get(cleSouhait(serveur, id));
export const saveSouhait = (serveur, id, date) => (date ? store().set(cleSouhait(serveur, id), date) : store().delete(cleSouhait(serveur, id)));
// Un souhait réussi garde la date un an de plus : la personne est toujours sur un serveur qui les souhaite.
export const garderAnniversaire = async (id) => {
  const lu = await store().getWithMetadata(`membres/${id}`, { type: "json" });
  if (lu) await store().setJSON(`membres/${id}`, { ...lu.data, noteLe: new Date().toISOString() }, { onlyIfMatch: lu.etag });
};

// Efface les dates de ceux qui n'ont plus de compte sur le site et que le bot n'a pas fêtés depuis 400 jours, et les vieux souhaits.
const MAX_AGE_MS = 400 * 24 * 60 * 60 * 1000;
export async function purgeAnniversaires(comptes) {
  const vieux = (date) => Date.now() - Date.parse(date) > MAX_AGE_MS;
  let removed = 0;
  for (const { key } of (await store().list({ prefix: "membres/" })).blobs) {
    const id = key.slice("membres/".length);
    if (comptes.has(id)) continue;
    const a = await getAnniversaire(id);
    if (a && vieux(a.noteLe)) { await deleteAnniversaire(id); removed++; }
  }
  for (const { key } of (await store().list({ prefix: "souhaits/" })).blobs) {
    const date = await store().get(key);
    if (date && vieux(date)) await store().delete(key);
  }
  return removed;
}
