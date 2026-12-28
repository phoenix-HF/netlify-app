import { getUser } from "./session.mjs";

// Chaque utilisateur voit les serveurs gardés dans sa session (user.guilds, lus à la connexion).
// Rôle "admin" s'il gère le serveur (il peut éditer), "membre" sinon (lecture seule).
export function guildRole(user, guildId) {
  const g = (user?.guilds || []).find((g) => g.id === guildId);
  if (!g) return null;
  return g.admin === false ? "membre" : "admin"; // les anciennes sessions ne listaient que des serveurs gérés
}

export const canManageGuild = (user, guildId) => guildRole(user, guildId) === "admin";

// Renvoie { user } si connecté, sinon { response } à renvoyer tel quel.
export function requireLogin(req) {
  const user = getUser(req);
  if (!user) return { response: Response.json({ error: "non_connecte" }, { status: 401 }) };
  return { user };
}

// Propriétaire du site : le seul compte Discord qui peut corriger le catalogue du jeu.
// Sans OWNER_DISCORD_ID, personne ne le peut.
export const isOwner = (user) => !!user?.id && user.id === process.env.OWNER_DISCORD_ID?.trim();
