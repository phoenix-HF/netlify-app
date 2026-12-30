import { getStore } from "@netlify/blobs";

// Évènements, rangés sous serveur/message. La définition (titre, date, état) et les inscrits sont séparés :
// le site écrit la première, le bot les seconds, sans s'effacer l'un l'autre.
const definitions = () => getStore({ name: "discord-evenements", consistency: "strong" });
const inscriptions = () => getStore({ name: "discord-evenements-inscrits", consistency: "strong" });
const onglets = () => getStore({ name: "discord-evenements-onglet", consistency: "strong" });
const bot = () => getStore({ name: "discord-bot", consistency: "strong" });
const images = () => getStore({ name: "discord-evenements-images", consistency: "strong" });
const cle = (serveur, message) => `${serveur}/${message}`;

export const VIDE = { present: [], attente: [], incomplet: [], absent: [] };

export const getEvenement = (serveur, message) => definitions().get(cle(serveur, message), { type: "json" });
export const saveEvenement = (e) => definitions().setJSON(cle(e.serveur, e.message), e);
export const getInscrits = async (serveur, message) =>
  (await inscriptions().get(cle(serveur, message), { type: "json" })) || VIDE;
export const saveInscrits = (serveur, message, inscrits) => inscriptions().setJSON(cle(serveur, message), inscrits);

// Ce que montre l'onglet « Évènements » de Discord (voir onglet-discord.mjs).
export const getOnglet = async (serveur, message) => (await onglets().get(cle(serveur, message), { type: "json" })) || {};
export const saveOnglet = (serveur, message, etat) => onglets().setJSON(cle(serveur, message), etat);

// Images des évènements : { contenu, type } rangés sous un nom au hasard.
export const saveImage = (nom, contenu, type) => images().set(nom, contenu, { metadata: { type } });
export const deleteImage = (nom) => images().delete(nom);
export async function getImage(nom) {
  const image = await images().getWithMetadata(nom, { type: "arrayBuffer" });
  return image && { contenu: image.data, type: image.metadata.type };
}

// Version du bot, lue à chacun de ses appels : elle dit s'il connaît les nouveautés du site.
export const getVersionBot = async () => Number(await bot().get("version")) || 0;
export async function saveVersionBot(version) {
  if ((await getVersionBot()) !== version) await bot().set("version", String(version));
}

// Les emojis du bot pour les icônes du jeu : { icône: ID }.
export const getEmojis = async () => (await bot().get("emojis", { type: "json" })) || {};
export const saveEmojis = (emojis) => bot().setJSON("emojis", emojis);

// Les 100 derniers évènements publiés, d'un serveur ou de tous : un ID de message Discord grandit avec le temps.
export async function listEvenements(serveur) {
  const s = definitions();
  const { blobs } = await s.list(serveur ? { prefix: `${serveur}/` } : {});
  const id = ({ key }) => BigInt(key.split("/")[1]);
  const recents = blobs.sort((a, b) => (id(a) < id(b) ? 1 : -1)).slice(0, 100);
  return (await Promise.all(recents.map((b) => s.get(b.key, { type: "json" })))).filter(Boolean);
}
