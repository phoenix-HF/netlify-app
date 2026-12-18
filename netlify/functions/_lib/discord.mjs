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

// Envoie un message via un webhook. Renvoie la réponse fetch.
export function executeWebhook(webhook, body) {
  return fetch(`${API}/webhooks/${webhook.id}/${webhook.token}?wait=true`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": UA },
    body: JSON.stringify(body),
  });
}

// Supprime le webhook côté Discord (le token du webhook suffit).
export function deleteWebhook(webhook) {
  return fetch(`${API}/webhooks/${webhook.id}/${webhook.token}`, {
    method: "DELETE",
    headers: { "User-Agent": UA },
  });
}

// Serveurs où l'utilisateur peut créer des webhooks : propriétaire, Administrateur ou Gérer les webhooks.
const ADMINISTRATOR = 1n << 3n;
const MANAGE_WEBHOOKS = 1n << 29n;
export function manageableGuilds(guilds, max = 20) {
  return (guilds || [])
    .filter((g) => {
      const p = BigInt(g.permissions || 0);
      return g.owner || (p & ADMINISTRATOR) !== 0n || (p & MANAGE_WEBHOOKS) !== 0n;
    })
    .sort((a, b) => a.name.localeCompare(b.name, "fr"))
    .slice(0, max) // le cookie de session est limité à ~4 Ko
    .map((g) => ({ id: g.id, name: g.name, icon: g.icon, owner: !!g.owner }));
}
