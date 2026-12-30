import { getStore } from "@netlify/blobs";

// Secret Santa de chaque serveur, rangés sous serveur/id.
//   { serveur, id, titre, regles, budget, fin, echange, etat, createur, participants: [{ id, nom }], exclusions: [[id, id]], tirage, salon, message }
//   etat : "ouvert", "tire" ou "annule", voir etatDe(). fin : fin des inscriptions, en secondes. echange : jour des cadeaux, « 2027-12-24 ».
// Le tirage et les idées cadeaux sont à part : une réponse faite avec la définition ne peut pas les laisser échapper.
const definitions = () => getStore({ name: "discord-secret-santa", consistency: "strong" });
const tirages = () => getStore({ name: "discord-secret-santa-tirages", consistency: "strong" }); // serveur/id/tirage → { liens, masques, aPrevenir, bloques }
const souhaits = () => getStore({ name: "discord-secret-santa-souhaits", consistency: "strong" }); // serveur/id/membre → texte
const salons = () => getStore({ name: "discord-salon-secret-santa", consistency: "strong" }); // serveur → ID du salon
const cle = (...morceaux) => morceaux.join("/");

export const getSalonSanta = async (serveur) => (await salons().get(serveur)) || null;
export const saveSalonSanta = (serveur, salon) => (salon ? salons().set(serveur, salon) : salons().delete(serveur));

const lire = async (store, c) => {
  const lu = await store.getWithMetadata(c, { type: "json" });
  return lu?.data ? { data: lu.data, etag: lu.etag } : null;
};
const ecrire = async (store, c, data, etag) => (await store.setJSON(c, data, etag ? { onlyIfMatch: etag } : { onlyIfNew: true })).modified;

export async function getSanta(serveur, id) {
  const lu = await lire(definitions(), cle(serveur, id));
  return lu && { santa: lu.data, etag: lu.etag };
}
// Faux si quelqu'un l'a changé entre-temps.
export const saveSanta = (s, etag = null) => ecrire(definitions(), cle(s.serveur, s.id), s, etag);

export async function listSantas(serveur) {
  const { blobs } = await definitions().list({ prefix: `${serveur}/` });
  const lus = await Promise.all(blobs.map((b) => definitions().get(b.key, { type: "json" })));
  return lus.filter(Boolean).sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? 1 : -1));
}
export const serveursAvecSanta = async () => [...new Set((await definitions().list()).blobs.map((b) => b.key.split("/")[0]))];

export async function getTirage({ serveur, id, tirage }) {
  const lu = tirage && (await lire(tirages(), cle(serveur, id, tirage)));
  return lu ? { tirage: lu.data, etag: lu.etag } : null;
}
export const saveTirage = ({ serveur, id, tirage }, donnees, etag = null) => ecrire(tirages(), cle(serveur, id, tirage), donnees, etag);
export const deleteTirage = async ({ serveur, id, tirage }) => { if (tirage) await tirages().delete(cle(serveur, id, tirage)); };

export const getSouhait = async ({ serveur, id }, membre) => (await souhaits().get(cle(serveur, id, membre))) || "";
export const saveSouhait = ({ serveur, id }, membre, texte) =>
  (texte ? souhaits().set(cle(serveur, id, membre), texte) : souhaits().delete(cle(serveur, id, membre)));

// Le tirage et les idées cadeaux ne servent plus : après une annulation, ou longtemps après l'échange.
export async function effacerSecrets({ serveur, id }) {
  for (const store of [tirages(), souhaits()]) {
    const { blobs } = await store.list({ prefix: cle(serveur, id, "") });
    await Promise.all(blobs.map((b) => store.delete(b.key)));
  }
}

const JOUR_MS = 24 * 60 * 60 * 1000;
export async function purgeSecretSanta() {
  let effaces = 0;
  for (const { key } of (await definitions().list()).blobs) {
    const s = await definitions().get(key, { type: "json" });
    const age = s ? (Date.now() - Date.parse(s.echange)) / JOUR_MS : 0;
    if (age > 60) await effacerSecrets(s);
    if (age > 365) { await definitions().delete(key); effaces++; }
  }
  return effaces;
}
