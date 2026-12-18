import { cookie, getCookie, isSecure, redirectUri, sessionCookie } from "./_lib/session.mjs";

const fail = (req, reason) =>
  new Response(null, {
    status: 302,
    headers: {
      Location: `/?erreur=${encodeURIComponent(reason)}`,
      "Set-Cookie": cookie("oauth_state", "", { maxAge: 0, secure: isSecure(req) }),
    },
  });

export default async (req) => {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");

  if (url.searchParams.get("error")) return fail(req, "connexion_annulee");
  if (!code || !state || state !== getCookie(req, "oauth_state")) return fail(req, "etat_invalide");

  // 1. Échange du code contre un token
  const tokenRes = await fetch("https://discord.com/api/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.DISCORD_CLIENT_ID,
      client_secret: process.env.DISCORD_CLIENT_SECRET,
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri(req),
    }),
  });
  if (!tokenRes.ok) return fail(req, "echange_token");
  const { access_token } = await tokenRes.json();

  // 2. Récupération du profil Discord
  const meRes = await fetch("https://discord.com/api/users/@me", {
    headers: { Authorization: `Bearer ${access_token}` },
  });
  if (!meRes.ok) return fail(req, "profil_discord");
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
