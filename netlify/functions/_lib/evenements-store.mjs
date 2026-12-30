import { getStore } from "@netlify/blobs";

// Évènements, rangés sous serveur/message. La définition (titre, date, état) et les inscrits sont séparés :
// le site écrit la première, le bot les seconds, sans s'effacer l'un l'autre.
const definitions = () => getStore({ name: "discord-evenements", consistency: "strong" });
const inscriptions = () => getStore({ name: "discord-evenements-inscrits", consistency: "strong" });
const cle = (serveur, message) => `${serveur}/${message}`;

export const VIDE = { present: [], peut_etre: [], absent: [] };

export const getEvenement = (serveur, message) => definitions().get(cle(serveur, message), { type: "json" });
export const saveEvenement = (e) => definitions().setJSON(cle(e.serveur, e.message), e);
export const getInscrits = async (serveur, message) =>
  (await inscriptions().get(cle(serveur, message), { type: "json" })) || VIDE;
export const saveInscrits = (serveur, message, inscrits) => inscriptions().setJSON(cle(serveur, message), inscrits);

// Les 100 derniers évènements publiés, d'un serveur ou de tous : un ID de message Discord grandit avec le temps.
export async function listEvenements(serveur) {
  const s = definitions();
  const { blobs } = await s.list(serveur ? { prefix: `${serveur}/` } : {});
  const id = ({ key }) => BigInt(key.split("/")[1]);
  const recents = blobs.sort((a, b) => (id(a) < id(b) ? 1 : -1)).slice(0, 100);
  return (await Promise.all(recents.map((b) => s.get(b.key, { type: "json" })))).filter(Boolean);
}
