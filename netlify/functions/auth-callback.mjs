import { cookie, getCookie, getUser, isSecure, redirectUri, sessionCookie } from "./_lib/session.mjs";
import { exchangeCode, manageableGuilds, userGet } from "./_lib/discord.mjs";
import { saveWebhook } from "./_lib/webhooks-store.mjs";

const clearState = (req) => cookie("oauth_state", "", { maxAge: 0, secure: isSecure(req) });

const redirect = (req, location, extraCookie) => {
  const headers = new Headers({ Location: location });
  if (extraCookie) headers.append("Set-Cookie", extraCookie);
  headers.append("Set-Cookie", clearState(req));
  return new Response(null, { status: 302, headers });
};

const errorUrl = (page, reason, detail = "") =>
  `${page}?erreur=${encodeURIComponent(reason)}${detail ? `&detail=${encodeURIComponent(detail)}` : ""}`;

export default async (req) => {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const savedState = getCookie(req, "oauth_state");
  const isWebhook = !!savedState && savedState.startsWith("wh_");
  const page = isWebhook || savedState?.startsWith("la_") ? "/admin.html" : "/";
  const fail = (reason, detail) => redirect(req, errorUrl(page, reason, detail));

  if (url.searchParams.get("error")) return fail("connexion_annulee", url.searchParams.get("error"));
  if (!process.env.DISCORD_CLIENT_ID || !process.env.DISCORD_CLIENT_SECRET) return fail("config", "variables_manquantes");
  if (!code || !state || state !== savedState) return fail("etat_invalide");

  const token = await exchangeCode(code, redirectUri(req));
  if (!token.ok) return fail("echange_token", token.error);
  const { access_token, webhook } = token.data;

  const me = await userGet(access_token, "/users/@me");
  if (!me) return fail("profil_discord");

  if (!isWebhook) {
    const user = { id: me.id, username: me.username, name: me.global_name || me.username, avatar: me.avatar };
    // Liste des serveurs que l'utilisateur administre, gardée dans la session pour l'espace admin.
    const guilds = await userGet(access_token, "/users/@me/guilds");
    if (guilds) user.guilds = manageableGuilds(guilds);
    const next = savedState.startsWith("la_") ? "/admin.html" : "/";
    return redirect(req, next, sessionCookie(req, user));
  }

  // Ajout d'un webhook : il faut être l'utilisateur connecté sur le site, et gérer ce serveur (vérifié chez Discord).
  const sessionUser = getUser(req);
  if (!sessionUser || sessionUser.id !== me.id) return fail("autre_compte");
  if (!webhook) return fail("webhook_absent");

  const guilds = (await userGet(access_token, "/users/@me/guilds")) || [];
  const managed = manageableGuilds(guilds, Infinity);
  const guild = managed.find((g) => g.id === webhook.guild_id);
  if (!guild) return fail("serveur_non_gere");

  await saveWebhook({
    id: webhook.id,
    token: webhook.token,
    url: webhook.url,
    name: webhook.name,
    guildId: webhook.guild_id,
    guildName: guild.name,
    guildIcon: guild.icon || null,
    channelId: webhook.channel_id,
    label: "",
    createdAt: new Date().toISOString(),
    createdBy: { id: me.id, name: me.global_name || me.username },
  });
  // On en profite pour rafraîchir la liste des serveurs dans la session.
  const { exp, ...user } = sessionUser;
  user.guilds = manageableGuilds(guilds);
  return redirect(req, "/admin.html?ok=webhook_ajoute", sessionCookie(req, user));
};

export const config = { path: "/api/auth/callback" };
