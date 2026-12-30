import { getStore } from "@netlify/blobs";
import { listEvenements } from "./evenements-store.mjs";

// Le salon Discord où sont publiés tous les évènements d'un serveur, choisi par ses admins dans « Gérer le serveur ».
const reglages = () => getStore({ name: "discord-salon-evenements", consistency: "strong" }); // serveur → ID du salon

export const saveSalon = (serveur, salon) => reglages().set(serveur, salon);

// Tant qu'aucun n'est choisi : celui du dernier évènement publié. null s'il n'y en a pas.
export async function getSalon(serveur) {
  return (await reglages().get(serveur)) || (await listEvenements(serveur))[0]?.salon || null;
}
