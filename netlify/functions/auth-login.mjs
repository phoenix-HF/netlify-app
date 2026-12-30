import crypto from "node:crypto";
import { cookie, isSecure, redirectUri } from "./_lib/session.mjs";
import { canManageGuild, requireLogin } from "./_lib/admin.mjs";

// /api/auth/login : connexion classique (scopes identify et guilds). Avec ?suite=battlenet, on relie Battle.net juste après.
// /api/admin/connect-webhook : un admin choisit un serveur et un salon Discord,
// Discord crée un webhook et nous le renvoie (scope webhook.incoming).
// Les deux reviennent sur le même /api/auth/callback ; le préfixe du state indique le cas.
export default async (req) => {
  const url = new URL(req.url);
  const isWebhook = url.pathname.startsWith("/api/admin/");
  if (isWebhook) {
    const { user } = requireLogin(req);
    if (!user) return new Response(null, { status: 302, headers: { Location: "/api/auth/login" } });
  }

  // Préfixe du state : wh_ = ajout de webhook, bn_ = connexion puis Battle.net, in_ = connexion puis « Mes inscriptions », ss_<serveur>_<id>_ = connexion puis le Secret Santa, lg_ = connexion.
  const [santaServeur, santa] = ["serveur", "santa"].map((nom) => (/^\d{15,20}$/.test(url.searchParams.get(nom)) ? url.searchParams.get(nom) : ""));
  const suite = url.searchParams.get("suite");
  const state = (isWebhook ? "wh_" : suite === "secret-santa" ? `ss_${santaServeur}_${santa}_` : ({ battlenet: "bn_", inscriptions: "in_" })[suite] || "lg_") + crypto.randomBytes(16).toString("hex");
  const params = new URLSearchParams({
    client_id: process.env.DISCORD_CLIENT_ID,
    redirect_uri: redirectUri(req),
    response_type: "code",
    scope: isWebhook ? "identify guilds webhook.incoming" : "identify guilds",
    state,
  });
  // Serveur présélectionné dans la fenêtre Discord (bouton « Connecter » d'un serveur de la liste).
  const guildId = url.searchParams.get("guild_id");
  if (isWebhook && guildId) {
    const { user } = requireLogin(req);
    if (!canManageGuild(user, guildId)) return new Response(null, { status: 302, headers: { Location: `/serveur.html?serveur=${encodeURIComponent(guildId)}&erreur=serveur_non_gere#canaux` } });
    params.set("guild_id", guildId);
  }
  return new Response(null, {
    status: 302,
    headers: {
      Location: `https://discord.com/oauth2/authorize?${params}`,
      "Set-Cookie": cookie("oauth_state", state, { maxAge: 600, secure: isSecure(req) }),
    },
  });
};

export const config = { path: ["/api/auth/login", "/api/admin/connect-webhook"] };
