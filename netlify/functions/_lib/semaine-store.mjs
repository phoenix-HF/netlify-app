import { getStore } from "@netlify/blobs";

// Jours de la semaine utilisés par « Publier la semaine », par serveur : { premier, dernier }, de 0 (dimanche) à 6.
// Deux fois le même jour : du mardi au mardi suivant, compris.
const semaines = () => getStore({ name: "discord-semaines", consistency: "strong" });
const DEFAUT = { premier: 1, dernier: 0 }; // du lundi au dimanche

export const estJour = (j) => Number.isInteger(j) && j >= 0 && j <= 6;
export const getSemaine = async (serveur) => (await semaines().get(serveur, { type: "json" })) || DEFAUT;
export const saveSemaine = (serveur, semaine) => semaines().setJSON(serveur, semaine);
