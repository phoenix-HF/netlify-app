import crypto from "node:crypto";
import { cookie, isSecure, redirectUri } from "./_lib/session.mjs";
import { requireAdmin } from "./_lib/admin.mjs";

// /api/auth/login : connexion classique (scope identify).
// /api/admin/connect-webhook : un admin choisit un serveur et un salon Discord,
// Discord crée un webhook et nous le renvoie (scope webhook.incoming).
// Les deux reviennent sur le même /api/auth/callback ; le préfixe du state indique le cas.
export default async (req) => {
  const isWebhook = new URL(req.url).pathname.startsWith("/api/admin/");
  if (isWebhook) {
    const { response } = requireAdmin(req);
    if (response) return new Response(null, { status: 302, headers: { Location: "/admin.html?erreur=pas_admin" } });
  }

  const state = (isWebhook ? "wh_" : "lg_") + crypto.randomBytes(16).toString("hex");
  const params = new URLSearchParams({
    client_id: process.env.DISCORD_CLIENT_ID,
    redirect_uri: redirectUri(req),
    response_type: "code",
    scope: isWebhook ? "identify guilds webhook.incoming" : "identify",
    state,
  });
  return new Response(null, {
    status: 302,
    headers: {
      Location: `https://discord.com/oauth2/authorize?${params}`,
      "Set-Cookie": cookie("oauth_state", state, { maxAge: 600, secure: isSecure(req) }),
    },
  });
};

export const config = { path: ["/api/auth/login", "/api/admin/connect-webhook"] };
