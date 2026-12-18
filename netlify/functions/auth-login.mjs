import crypto from "node:crypto";
import { cookie, isSecure, redirectUri } from "./_lib/session.mjs";
import { requireAdmin } from "./_lib/admin.mjs";

// /api/auth/login : connexion classique (scope identify).
// /api/admin/connect-webhook : un admin choisit un serveur et un salon Discord,
// Discord crée un webhook et nous le renvoie (scope webhook.incoming).
// Les deux reviennent sur le même /api/auth/callback ; le préfixe du state indique le cas.
export default async (req) => {
  const url = new URL(req.url);
  const isWebhook = url.pathname.startsWith("/api/admin/");
  if (isWebhook) {
    const { response } = requireAdmin(req);
    if (response) return new Response(null, { status: 302, headers: { Location: "/admin.html?erreur=pas_admin" } });
  }

  // Préfixe du state : wh_ = ajout de webhook, la_ = connexion puis retour à l'espace admin, lg_ = connexion.
  const prefix = isWebhook ? "wh_" : url.searchParams.get("retour") === "admin" ? "la_" : "lg_";
  const state = prefix + crypto.randomBytes(16).toString("hex");
  const params = new URLSearchParams({
    client_id: process.env.DISCORD_CLIENT_ID,
    redirect_uri: redirectUri(req),
    response_type: "code",
    scope: isWebhook ? "identify guilds webhook.incoming" : "identify guilds",
    state,
  });
  // Serveur présélectionné dans la fenêtre Discord (bouton « Connecter » d'un serveur de la liste).
  const guildId = url.searchParams.get("guild_id");
  if (isWebhook && /^\d{5,25}$/.test(guildId || "")) params.set("guild_id", guildId);
  return new Response(null, {
    status: 302,
    headers: {
      Location: `https://discord.com/oauth2/authorize?${params}`,
      "Set-Cookie": cookie("oauth_state", state, { maxAge: 600, secure: isSecure(req) }),
    },
  });
};

export const config = { path: ["/api/auth/login", "/api/admin/connect-webhook"] };
