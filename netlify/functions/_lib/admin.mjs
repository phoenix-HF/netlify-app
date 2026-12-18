import { getUser } from "./session.mjs";

// Tout utilisateur connecté a un espace admin, limité aux serveurs Discord qu'il gère
// (propriétaire, Administrateur ou « Gérer les webhooks »). La liste est lue à la connexion
// et gardée dans la session (user.guilds) ; elle est revérifiée chez Discord à chaque ajout de webhook.

// undefined = session d'avant cette fonction, la liste n'a pas encore été chargée.
export const managedGuildIds = (user) => (user?.guilds || []).map((g) => g.id);

export const canManageGuild = (user, guildId) => managedGuildIds(user).includes(guildId);

export const isAdmin = (user) => !!user && (user.guilds === undefined || user.guilds.length > 0);

// Renvoie { user } si connecté, sinon { response } à renvoyer tel quel.
export function requireLogin(req) {
  const user = getUser(req);
  if (!user) return { response: Response.json({ error: "non_connecte" }, { status: 401 }) };
  return { user };
}
