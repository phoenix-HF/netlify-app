import { getStore } from "@netlify/blobs";
import { guildRole } from "./admin.mjs";
import { botApi, salonsDuBot } from "./discord.mjs";

// Qui peut gérer les évènements d'un serveur : ses admins, et les membres qui ont un des rôles Discord choisis par eux
// dans « Gérer le serveur ». Ces rôles ne donnent rien d'autre.
const reglages = () => getStore({ name: "discord-droits", consistency: "strong" }); // serveur → { evenements: [id de rôle] }
const membres = () => getStore({ name: "discord-droits-membres", consistency: "strong" }); // serveur/membre → { roles, le }

export const getRoles = async (serveur) => (await reglages().get(serveur, { type: "json" }))?.evenements || [];
export const saveRoles = (serveur, evenements) =>
  (evenements.length ? reglages().setJSON(serveur, { evenements }) : reglages().delete(serveur));
export const serveursAvecRoles = async () => (await reglages().list()).blobs.map((b) => b.key);

// Une page fait beaucoup d'appels (une par vignette) : les rôles lus chez Discord servent une minute,
// et jusqu'à dix si Discord ne répond pas. Un rôle retiré cesse donc de compter après une minute.
const FRAIS = 60 * 1000;
const SECOURS = 10 * 60 * 1000;

async function rolesDuMembre(serveur, id) {
  const cle = `${serveur}/${id}`;
  const connu = await membres().get(cle, { type: "json" });
  const age = connu ? Date.now() - connu.le : Infinity;
  if (age < FRAIS) return connu.roles;
  const res = await botApi("GET", `/guilds/${serveur}/members/${id}`).catch(() => null);
  if (res?.ok) {
    const { roles } = await res.json();
    await membres().setJSON(cle, { roles, le: Date.now() });
    return roles;
  }
  if (res?.status === 404) { // plus sur le serveur
    await membres().delete(cle);
    return [];
  }
  console.error("Échec lecture des rôles", res?.status);
  return age < SECOURS ? connu.roles : [];
}

// "admin", "role" ou null.
export async function accesEvenements(user, serveur) {
  const role = guildRole(user, serveur);
  if (role !== "membre") return role;
  const choisis = await getRoles(serveur);
  if (!choisis.length) return null;
  const siens = await rolesDuMembre(serveur, user.id);
  return choisis.some((r) => siens.includes(r)) ? "role" : null;
}

export const organise = (user, e) => (e.organisateurs ? e.organisateurs.some((o) => o.id === user.id) : e.createur === user.id);

// Écrire aux inscrits d'un évènement et les retirer : ceux qui gèrent les évènements, et ses organisateurs.
export async function gereInscrits(user, e) {
  if (!guildRole(user, e.serveur)) return false;
  if (organise(user, e)) return true;
  const acces = await accesEvenements(user, e.serveur);
  if (acces !== "role") return acces === "admin";
  return (await salonsDuBot(e.serveur, user.id)).salons.some((s) => s.id === e.salon);
}

// Les rôles des membres ne servent que quelques minutes.
export async function purgeRolesMembres() {
  const { blobs } = await membres().list();
  await Promise.all(blobs.map(({ key }) => membres().delete(key)));
}
