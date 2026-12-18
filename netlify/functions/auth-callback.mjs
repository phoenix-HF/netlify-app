import { cookie, getCookie, isSecure, redirectUri, sessionCookie } from "./_lib/session.mjs";

const UA = "DiscordBot (https://github.com/phoenix-HF/netlify-app, 1.0)";

const fail = (req, reason, detail = "") =>
  new Response(null, {
    status: 302,
    headers: {
      Location: `/?erreur=${encodeURIComponent(reason)}${detail ? `&detail=${encodeURIComponent(detail)}` : ""}`,
      "Set-Cookie": cookie("oauth_state", "", { maxAge: 0, secure: isSecure(req) }),
    },
  });

export default async (req) => {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");

  if (url.searchParams.get("error")) return fail(req, "connexion_annulee", url.searchParams.get("error"));
  if (!process.env.DISCORD_CLIENT_ID || !process.env.DISCORD_CLIENT_SECRET) return fail(req, "config", "variables_manquantes");
  if (!code || !state || state !== getCookie(req, "oauth_state")) return fail(req, "etat_invalide");

  // 1. Échange du code contre un token
  const tokenRes = await fetch("https://discord.com/api/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": UA },
    body: new URLSearchParams({
      client_id: process.env.DISCORD_CLIENT_ID,
      client_secret: process.env.DISCORD_CLIENT_SECRET,
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri(req),
    }),
  });
  if (!tokenRes.ok) {
    const text = await tokenRes.text();
    console.error("Échec échange token Discord", tokenRes.status, text, "redirect_uri =", redirectUri(req));
    let errCode = `http_${tokenRes.status}`;
    try { errCode = JSON.parse(text).error || errCode; } catch {}
    return fail(req, "echange_token", errCode);
  }
  const { access_token } = await tokenRes.json();

  // 2. Récupération du profil Discord
  const meRes = await fetch("https://discord.com/api/users/@me", {
    headers: { Authorization: `Bearer ${access_token}`, "User-Agent": UA },
  });
  if (!meRes.ok) {
    console.error("Échec lecture profil Discord", meRes.status, await meRes.text());
    return fail(req, "profil_discord", `http_${meRes.status}`);
  }
  const me = await meRes.json();

  const user = {
    id: me.id,
    username: me.username,
    name: me.global_name || me.username,
    avatar: me.avatar,
  };

  const headers = new Headers({ Location: "/" });
  headers.append("Set-Cookie", sessionCookie(req, user));
  headers.append("Set-Cookie", cookie("oauth_state", "", { maxAge: 0, secure: isSecure(req) }));
  return new Response(null, { status: 302, headers });
};

export const config = { path: "/api/auth/callback" };
