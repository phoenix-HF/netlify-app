import { getStore } from "@netlify/blobs";

// Sondages, rangés sous serveur/id. Le site écrit la définition, le bot les votes, sans s'effacer l'un l'autre.
//   { serveur, id, question, options: [texte…], image, publierLe, fin, etat, createur, salon, message, publieLe, aide, fuseau, erreur, enPublication, clos }
//   etat : "brouillon", "ouvert" (publié) ou "annule" ; « programmé » et « terminé » viennent des dates, voir etatDe().
//   aide et fuseau : ceux du serveur à la publication. clos : le bot a mis la carte à jour pour la dernière fois.
const definitions = () => getStore({ name: "discord-sondages", consistency: "strong" });
const votes = () => getStore({ name: "discord-sondages-votes", consistency: "strong" }); // [[{ id, nom }…]…], une liste par option
// Les sondages à publier ou à suivre dans Discord, pour ne pas relire tout l'historique toutes les 5 minutes.
const suivis = () => getStore({ name: "discord-sondages-suivis", consistency: "strong" });
const salons = () => getStore({ name: "discord-salon-sondages", consistency: "strong" }); // serveur → ID du salon
const cle = (serveur, id) => `${serveur}/${id}`;

export const getSalonSondages = async (serveur) => (await salons().get(serveur)) || null;
export const saveSalonSondages = (serveur, salon) => salons().set(serveur, salon);

const aSuivre = (s) => !s.clos && (s.etat === "brouillon" ? !!s.publierLe : !!s.message);

// { sondage, etag }, ou null. L'etag sert à n'enregistrer que si personne n'a changé le sondage entre-temps.
export async function getSondage(serveur, id) {
  const lu = await definitions().getWithMetadata(cle(serveur, id), { type: "json" });
  return lu?.data ? { sondage: lu.data, etag: lu.etag } : null;
}
// Renvoie le nouvel etag, ou null si le sondage a changé entre-temps.
export async function saveSondage(s, etag = null) {
  const c = cle(s.serveur, s.id);
  // Noté avant, au cas où la fonction s'arrête juste après, et de nouveau après : listSuivis() a pu l'oublier entre les deux.
  const noter = async () => { if (aSuivre(s)) await suivis().set(c, "1"); };
  await noter();
  const { modified, etag: nouveau } = await definitions().setJSON(c, s, etag ? { onlyIfMatch: etag } : { onlyIfNew: true });
  if (modified) await noter();
  return modified ? nouveau : null;
}
export async function deleteSondage({ serveur, id }) {
  await definitions().delete(cle(serveur, id));
  await Promise.all([suivis().delete(cle(serveur, id)), votes().delete(cle(serveur, id))]);
}

export const getVotes = async (serveur, id) => (await votes().get(cle(serveur, id), { type: "json" })) || [];
export const saveVotes = (serveur, id, recus) => votes().setJSON(cle(serveur, id), recus);

// Les 200 derniers sondages créés sur un serveur : un ID grandit avec le temps.
export async function listSondages(serveur) {
  const { blobs } = await definitions().list({ prefix: `${serveur}/` });
  const id = ({ key }) => BigInt(key.split("/")[1]);
  const recents = blobs.sort((a, b) => (id(a) < id(b) ? 1 : -1)).slice(0, 200);
  return (await Promise.all(recents.map((b) => definitions().get(b.key, { type: "json" })))).filter(Boolean);
}

// Ceux à publier ou à suivre, de tous les serveurs. Oublie au passage ceux qui ne le sont plus.
export async function listSuivis() {
  const { blobs } = await suivis().list();
  const lus = await Promise.all(blobs.map(async ({ key }) => {
    const s = await definitions().get(key, { type: "json" });
    if (s && aSuivre(s)) return s;
    await suivis().delete(key);
    return null;
  }));
  return lus.filter(Boolean);
}
