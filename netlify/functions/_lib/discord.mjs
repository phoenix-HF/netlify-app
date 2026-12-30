export const UA = "DiscordBot (https://github.com/phoenix-HF/netlify-app, 1.0)";
const API = "https://discord.com/api/v10";

// Échange le code OAuth2 contre un token. Renvoie { ok, data } ou { ok: false, error }.
export async function exchangeCode(code, redirectUri) {
  const res = await fetch(`${API}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": UA },
    body: new URLSearchParams({
      client_id: process.env.DISCORD_CLIENT_ID,
      client_secret: process.env.DISCORD_CLIENT_SECRET,
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
    }),
  });
  const text = await res.text();
  if (!res.ok) {
    console.error("Échec échange token Discord", res.status, text, "redirect_uri =", redirectUri);
    let error = `http_${res.status}`;
    try { error = JSON.parse(text).error || error; } catch {}
    return { ok: false, error };
  }
  return { ok: true, data: JSON.parse(text) };
}

// Appel GET avec le token de l'utilisateur.
export async function userGet(accessToken, path) {
  const res = await fetch(`${API}${path}`, {
    headers: { Authorization: `Bearer ${accessToken}`, "User-Agent": UA },
  });
  if (!res.ok) {
    console.error("Échec appel Discord", path, res.status, await res.text());
    return null;
  }
  return res.json();
}

// Un message et son fichier joint, en formulaire. fetch pose lui-même le Content-Type.
function avecFichier(body, { nom, type, contenu }) {
  const envoi = new FormData();
  envoi.append("payload_json", JSON.stringify(body));
  envoi.append("files[0]", new Blob([contenu], { type }), nom);
  return envoi;
}

// Envoie un message via un webhook, avec un fichier joint si besoin : { nom, type, contenu }. Renvoie la réponse fetch.
export function executeWebhook(webhook, body, fichier) {
  const headers = { "User-Agent": UA };
  let envoi = JSON.stringify(body);
  if (fichier) envoi = avecFichier(body, fichier);
  else headers["Content-Type"] = "application/json";
  return fetch(`${API}/webhooks/${webhook.id}/${webhook.token}?wait=true`, { method: "POST", headers, body: envoi });
}

// Supprime le webhook côté Discord (le token du webhook suffit).
export function deleteWebhook(webhook) {
  return fetch(`${API}/webhooks/${webhook.id}/${webhook.token}`, {
    method: "DELETE",
    headers: { "User-Agent": UA },
  });
}

// Peut-il gérer ce serveur ? Propriétaire, Administrateur ou « Gérer les webhooks ».
const ADMINISTRATOR = 1n << 3n;
const MANAGE_WEBHOOKS = 1n << 29n;
export function canManage(g) {
  const p = BigInt(g.permissions || 0);
  return !!g.owner || (p & ADMINISTRATOR) !== 0n || (p & MANAGE_WEBHOOKS) !== 0n;
}

// Serveurs gardés dans la session : ceux que l'utilisateur gère (rôle admin) et ceux où
// l'appli est active (au moins un salon connecté), où il est simple membre.
export function sessionGuilds(guilds, activeIds = new Set(), max = 25) {
  return (guilds || [])
    .map((g) => ({ ...g, admin: canManage(g) }))
    .filter((g) => g.admin || activeIds.has(g.id))
    .sort((a, b) => (a.admin === b.admin ? a.name.localeCompare(b.name, "fr") : a.admin ? -1 : 1))
    .slice(0, max) // le cookie de session est limité à ~4 Ko
    .map((g) => ({ id: g.id, name: g.name, icon: g.icon, admin: g.admin }));
}

// Nom d'un salon. Le webhook ne donne que l'ID du salon : pour lire son nom, il faut le bot
// de l'appli (variable DISCORD_BOT_TOKEN) présent sur le serveur, avec accès au salon.
// Renvoie { name } si trouvé, sinon { status } :
//   "non_configure" (pas de jeton), "jeton" (jeton refusé), "invisible" (403 : le bot ne voit pas ce salon,
//   ou n'est pas sur le serveur, à départager avec botSurServeur), "supprime" (404 : salon effacé), "erreur".
export async function channelName(channelId) {
  if (!process.env.DISCORD_BOT_TOKEN?.trim()) return { status: "non_configure" };
  const res = await botApi("GET", `/channels/${channelId}`).catch(() => null);
  if (!res) return { status: "erreur" };
  if (res.ok) return { name: (await res.json()).name };
  const code = (await res.json().catch(() => ({}))).code;
  if (res.status === 401) return { status: "jeton" };
  if (res.status === 404 || code === 10003) return { status: "supprime" }; // Unknown Channel
  if (res.status === 403) return { status: "invisible" }; // Missing Access
  console.error("Échec lecture salon", channelId, res.status, code);
  return { status: "erreur" };
}

// Le bot est-il membre du serveur ? true, false, ou null si Discord ne répond pas.
export async function botSurServeur(guildId) {
  const res = await botApi("GET", `/guilds/${guildId}`).catch(() => null);
  if (!res) return null;
  if (res.ok) return true;
  if (res.status === 403 || res.status === 404) return false;
  console.error("Échec lecture du serveur", guildId, res.status);
  return null;
}

// Appel à l'API Discord avec le compte du bot, avec un fichier joint si besoin : { nom, type, contenu }. Renvoie la réponse fetch.
// Si Discord demande d'attendre quelques secondes (429), l'appel est refait une fois.
const ATTENTE_MAX = 5;
export async function botApi(method, path, body, fichier) {
  const envoyer = () => fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN?.trim()}`,
      "User-Agent": UA,
      ...(body && !fichier && { "Content-Type": "application/json" }),
    },
    body: fichier ? avecFichier(body, fichier) : body && JSON.stringify(body),
  });
  const res = await envoyer();
  const attente = res.status === 429 ? Number(res.headers.get("retry-after")) || 1 : Infinity;
  if (attente > ATTENTE_MAX) return res;
  await new Promise((suite) => setTimeout(suite, attente * 1000));
  return envoyer();
}

// Salons textuels où le bot peut publier : voir le salon, envoyer des messages, intégrer des liens.
// Renvoie { bot: "ok" | "non_configure" | "jeton" | "absent" | "erreur", salons: [{ id, nom, prive, fils, fichiers, reactions }], onglet, suivi }.
// prive : @everyone ne voit pas ce salon. onglet : le bot peut créer des évènements dans l'onglet « Évènements ».
// suivi : { roles, fils }, permissions du bot sur le serveur ; salon.fils : dans ce salon.
// salon.fichiers : le bot peut y joindre une image. salon.reactions : il peut y mettre les réactions d'un sondage.
const VOIR = 1n << 10n;
const JOINDRE = 1n << 15n;
const REAGIR = (1n << 6n) | (1n << 16n); // ajouter des réactions, voir les anciens messages
const CREER_EVENEMENTS = 1n << 44n;
const GERER_ROLES = 1n << 28n;
const FILS = (1n << 35n) | (1n << 38n); // créer des fils publics, y écrire
const PUBLIER = (1n << 10n) | (1n << 11n) | (1n << 14n);
// pour : ID d'un membre, pour ne garder que les salons qu'il voit.
export async function salonsDuBot(guildId, pour = null) {
  if (!process.env.DISCORD_BOT_TOKEN) return { bot: "non_configure", salons: [] };
  const reponses = await Promise.all(
    [`/guilds/${guildId}`, `/guilds/${guildId}/channels`, `/guilds/${guildId}/members/${process.env.DISCORD_CLIENT_ID?.trim()}`,
      ...(pour ? [`/guilds/${guildId}/members/${pour}`] : [])]
      .map((path) => botApi("GET", path).catch(() => null)),
  );
  const refus = reponses.find((r) => !r?.ok);
  if (refus !== undefined) {
    const status = refus?.status;
    if (status === 401) return { bot: "jeton", salons: [] };
    if (status === 403 || status === 404) return { bot: "absent", salons: [] };
    console.error("Échec lecture des salons", guildId, status);
    return { bot: "erreur", salons: [] };
  }
  const [guild, channels, membre, lecteur] = await Promise.all(reponses.map((r) => r.json()));
  const salons = channels
    .filter((c) => (c.type === 0 || c.type === 5) && (droits(guild, membre, c) & PUBLIER) === PUBLIER)
    .filter((c) => !lecteur || droits(guild, lecteur, c) & VOIR)
    .sort((a, b) => a.position - b.position)
    .map((c) => ({ id: c.id, nom: c.name, prive: !(droits(guild, TOUT_LE_MONDE, c) & VOIR), fils: (droits(guild, membre, c) & FILS) === FILS, fichiers: !!(droits(guild, membre, c) & JOINDRE), reactions: (droits(guild, membre, c) & REAGIR) === REAGIR }));
  const partout = droits(guild, membre, {});
  return { bot: "ok", salons, onglet: !!(partout & CREER_EVENEMENTS), suivi: { roles: !!(partout & GERER_ROLES), fils: (partout & FILS) === FILS } };
}

const TOUT_LE_MONDE = { roles: [], user: {} };

// Permissions d'un membre dans un salon : https://docs.discord.com/developers/topics/permissions
function droits(guild, membre, salon) {
  const roles = [guild.id, ...membre.roles]; // le rôle @everyone a l'ID du serveur
  let p = guild.roles.filter((r) => roles.includes(r.id)).reduce((t, r) => t | BigInt(r.permissions), 0n);
  if (guild.owner_id === membre.user.id || p & ADMINISTRATOR) return ~0n;
  const regles = salon.permission_overwrites || [];
  for (const groupe of [
    regles.filter((o) => o.id === guild.id),
    regles.filter((o) => o.id !== guild.id && roles.includes(o.id)),
    regles.filter((o) => o.id === membre.user.id),
  ]) {
    for (const o of groupe) p &= ~BigInt(o.deny);
    for (const o of groupe) p |= BigInt(o.allow);
  }
  return p;
}
