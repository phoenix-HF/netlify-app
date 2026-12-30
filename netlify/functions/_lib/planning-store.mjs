import { getStore } from "@netlify/blobs";

// Planning de la semaine, l'image envoyée avec « Publier la semaine ».
const salons = () => getStore({ name: "discord-salon-planning", consistency: "strong" }); // serveur → ID du salon
// serveur/semaine → { salon, message, planning } : l'image envoyée, et de quoi la reprendre. semaine : son premier jour, « 2027-01-05 ».
const plannings = () => getStore({ name: "discord-plannings", consistency: "strong" });
// serveur → { logo, repos } : le logo et l'image des jours sans évènement, repris d'une semaine à l'autre
const decors = () => getStore({ name: "discord-plannings-decor", consistency: "strong" });
const cle = (serveur, semaine) => `${serveur}/${semaine}`;

// null si personne ne l'a choisi : le planning n'est alors pas envoyé.
export const getSalonPlanning = async (serveur) => (await salons().get(serveur)) || null;
export const saveSalonPlanning = (serveur, salon) => (salon ? salons().set(serveur, salon) : salons().delete(serveur));

export const getPlanning = (serveur, semaine) => plannings().get(cle(serveur, semaine), { type: "json" });
export const savePlanning = (serveur, semaine, envoi) => plannings().setJSON(cle(serveur, semaine), envoi);
export const getDecor = async (serveur) => (await decors().get(serveur, { type: "json" })) || { logo: null, repos: null };
export const saveDecor = (serveur, decor) => decors().setJSON(serveur, decor);
