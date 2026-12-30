import { getStore } from "@netlify/blobs";
import { listEvenements } from "./evenements-store.mjs";

// Le salon Discord où sont publiés tous les évènements d'un serveur, choisi par ses admins dans « Gérer le serveur ».
const reglages = () => getStore({ name: "discord-salon-evenements", consistency: "strong" }); // serveur → ID du salon

// Leurs membres ont besoin du site : un organisateur écrit aux inscrits depuis la page de son évènement.
export const serveursAvecSalon = async () => (await reglages().list()).blobs.map((b) => b.key);

// null si personne ne l'a choisi.
export const salonChoisi = async (serveur) => (await reglages().get(serveur)) || null;
export const saveSalon = (serveur, salon) => reglages().set(serveur, salon);
// Retient le salon proposé d'office, sans remplacer un choix fait entre-temps.
export const retenirSalon = (serveur, salon) => reglages().set(serveur, salon, { onlyIfNew: true });

// Le salon choisi, sinon celui du dernier évènement publié. null s'il n'y en a pas.
export const getSalon = async (serveur) => (await salonChoisi(serveur)) || (await listEvenements(serveur))[0]?.salon || null;
