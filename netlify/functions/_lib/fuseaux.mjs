import { getStore } from "@netlify/blobs";

// Fuseau horaire d'un serveur : celui des heures tapées et affichées sur le site, et des textes envoyés dans Discord.
// Les évènements sont enregistrés en secondes : changer de fuseau ne les déplace pas.
const fuseaux = () => getStore({ name: "discord-fuseaux", consistency: "strong" });
export const DEFAUT = "Europe/Brussels";

export const FUSEAUX = {
  "Europe/Brussels": "Bruxelles-Paris",
  "Europe/London": "Londres",
  "Europe/Lisbon": "Lisbonne",
  "Europe/Athens": "Athènes",
  "Europe/Istanbul": "Istanbul",
  "Africa/Casablanca": "Casablanca",
  "Africa/Algiers": "Alger",
  "Africa/Tunis": "Tunis",
  "Africa/Abidjan": "Abidjan-Dakar",
  "Africa/Kinshasa": "Kinshasa",
  "America/Toronto": "Montréal-New York",
  "America/Chicago": "Winnipeg-Chicago",
  "America/Denver": "Calgary-Denver",
  "America/Vancouver": "Vancouver-Los Angeles",
  "America/Martinique": "Guadeloupe-Martinique",
  "America/Cayenne": "Guyane",
  "America/Miquelon": "Saint-Pierre-et-Miquelon",
  "Indian/Reunion": "La Réunion-Maurice",
  "Indian/Mayotte": "Mayotte-Madagascar",
  "Pacific/Noumea": "Nouvelle-Calédonie",
  "Pacific/Tahiti": "Tahiti",
};

export const getFuseau = async (serveur) => (await fuseaux().get(serveur)) || DEFAUT;
export const saveFuseau = (serveur, fuseau) => fuseaux().set(serveur, fuseau);
