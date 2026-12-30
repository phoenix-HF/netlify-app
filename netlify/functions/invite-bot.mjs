import { canManageGuild, requireLogin } from "./_lib/admin.mjs";

// /api/admin/invite-bot?guild_id=ID : ajoute le bot de l'appli au serveur (nom des salons, évènements, sondages, planning, fils et rôles temporaires).
// Permissions demandées : les mêmes que PERMISSIONS dans bot/bot.py. Pas de retour vers le site (scope bot seul).
export default async (req) => {
  const guildId = new URL(req.url).searchParams.get("guild_id");
  const { user } = requireLogin(req);
  if (!user) return Response.redirect(new URL("/api/auth/login", req.url), 302);
  if (!canManageGuild(user, guildId)) {
    return Response.redirect(new URL(`/serveur.html?serveur=${encodeURIComponent(guildId || "")}&erreur=serveur_non_gere`, req.url), 302);
  }
  const params = new URLSearchParams({
    client_id: process.env.DISCORD_CLIENT_ID,
    scope: "bot",
    permissions: "17901692243008",
    guild_id: guildId,
    disable_guild_select: "true",
  });
  return Response.redirect(`https://discord.com/oauth2/authorize?${params}`, 302);
};

export const config = { path: "/api/admin/invite-bot" };
