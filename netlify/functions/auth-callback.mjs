import { cookie, getCookie, getUser, isSecure, redirectUri, sessionCookie } from "./_lib/session.mjs";
import { canManage, channelName, exchangeCode, sessionGuilds, userGet } from "./_lib/discord.mjs";
import { noterCompte } from "./_lib/comptes-store.mjs";
import { serveursAvecRoles } from "./_lib/droits.mjs";
import { saveGuilds } from "./_lib/membres-store.mjs";
import { serveursAvecSanta } from "./_lib/secret-santa-store.mjs";
import { serveursAvecSalon } from "./_lib/salon-evenements.mjs";
import { activeGuildIds, saveWebhook } from "./_lib/webhooks-store.mjs";

// Serveurs montrés à leurs simples membres : un salon y est connecté, des évènements y sont publiés, ou il a un Secret Santa.
const serveursActifs = async () => new Set([...await activeGuildIds(), ...await serveursAvecRoles(), ...await serveursAvecSalon(), ...await serveursAvecSanta()]);

// Après la connexion, la page demandée. Le serveur et l'ID du Secret Santa sont dans le state (voir auth-login.mjs).
function pageSuivante(state) {
  const [, serveur, santa] = /^ss_(\d*)_(\d*)_/.exec(state) || [];
  if (serveur !== undefined) return `/secret-santa${santa && `/${santa}`}${serveur && `?serveur=${serveur}`}`;
  return { bn_: "/api/battlenet/connect", in_: "/inscriptions" }[state.slice(0, 3)] || "/";
}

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
  const fail = (reason, detail) => redirect(req, errorUrl(isWebhook ? "/serveur.html" : "/", reason, detail) + (isWebhook ? "#canaux" : ""));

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
    // Serveurs utiles (gérés ou avec l'appli active), gardés dans la session pour la navbar.
    const guilds = await userGet(access_token, "/users/@me/guilds");
    user.guilds = guilds ? sessionGuilds(guilds, await serveursActifs().catch(() => new Set())) : [];
    if (guilds) await saveGuilds(me.id, guilds); // tous ses serveurs, pour les taux d'obtention
    // Un échec ici ne doit pas empêcher de se connecter.
    await noterCompte(me.id, { nom: user.name, origine: "site" }).catch((err) => console.error("Compte non enregistré", err));
    return redirect(req, pageSuivante(savedState), sessionCookie(req, user));
  }

  // Ajout d'un webhook : il faut être l'utilisateur connecté sur le site, et gérer ce serveur (vérifié chez Discord).
  const sessionUser = getUser(req);
  if (!sessionUser || sessionUser.id !== me.id) return fail("autre_compte");
  if (!webhook) return fail("webhook_absent");

  const guilds = (await userGet(access_token, "/users/@me/guilds")) || [];
  const guild = guilds.find((g) => g.id === webhook.guild_id);
  if (!guild || !canManage(guild)) return fail("serveur_non_gere");

  await saveWebhook({
    id: webhook.id,
    token: webhook.token,
    url: webhook.url,
    name: webhook.name,
    guildId: webhook.guild_id,
    guildName: guild.name,
    guildIcon: guild.icon || null,
    channelId: webhook.channel_id,
    channelName: (await channelName(webhook.channel_id)).name || null,
    label: "",
    createdAt: new Date().toISOString(),
    createdBy: { id: me.id, name: me.global_name || me.username },
  });
  // On en profite pour rafraîchir la liste des serveurs.
  await saveGuilds(me.id, guilds);
  const { exp, ...user } = sessionUser;
  user.guilds = sessionGuilds(guilds, await serveursActifs().catch(() => new Set([guild.id])));
  return redirect(req, `/serveur.html?serveur=${guild.id}&ok=webhook_ajoute#canaux`, sessionCookie(req, user));
};

export const config = { path: "/api/auth/callback" };
