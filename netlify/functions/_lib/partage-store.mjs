import { getStore } from "@netlify/blobs";

// Message de base des partages : { texte, titre, message, image }. Un par serveur Discord pour les montures, mascottes,
// jouets et décorations (rangé sous l'ID du serveur), un autre pour les hauts faits, qui n'ont pas les mêmes variables.
const store = () => getStore({ name: "discord-partage", consistency: "strong" });
const cle = (guildId, type) => (type === "achievements" ? `${guildId}-hauts-faits` : guildId);

export const getModele = (guildId, type) => store().get(cle(guildId, type), { type: "json" });
export const deleteModele = (guildId, type) => store().delete(cle(guildId, type));
export const saveModele = (guildId, type, modele) => store().setJSON(cle(guildId, type), modele);

// Partages des joueurs : le salon choisi par les admins de chaque serveur, et l'heure du dernier partage de chaque joueur.
const joueurs = () => getStore({ name: "discord-partage-joueurs", consistency: "strong" });

export const getSalonJoueurs = async (guildId) => (await joueurs().get(`salon/${guildId}`, { type: "json" }))?.webhook || null;
export const saveSalonJoueurs = (guildId, webhook) =>
  (webhook ? joueurs().setJSON(`salon/${guildId}`, { webhook }) : joueurs().delete(`salon/${guildId}`));

export const getDernierPartage = async (discordId) => (await joueurs().get(`dernier/${discordId}`, { type: "json" }))?.le || 0;
export const saveDernierPartage = (discordId) => joueurs().setJSON(`dernier/${discordId}`, { le: Date.now() });

// L'heure du dernier partage ne sert que quelques minutes.
export async function purgePartages() {
  const s = joueurs();
  const { blobs } = await s.list({ prefix: "dernier/" });
  await Promise.all(blobs.map(({ key }) => s.delete(key)));
}
