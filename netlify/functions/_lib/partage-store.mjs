import { getStore } from "@netlify/blobs";

// Message de base des partages, un par serveur Discord : { texte, titre, message, image }, rangé sous l'ID du serveur.
const store = () => getStore({ name: "discord-partage", consistency: "strong" });

export const getModele = (guildId) => store().get(guildId, { type: "json" });
export const saveModele = (guildId, modele) => store().setJSON(guildId, modele);
