import crypto from "node:crypto";
import { cookie, isSecure } from "./_lib/session.mjs";
import { requireLogin } from "./_lib/admin.mjs";
import { authorizeUrl, isConfigured } from "./_lib/battlenet.mjs";

// /api/battlenet/connect : l'utilisateur connecté avec Discord relie (ou actualise) son compte Battle.net.
// Sans session (lien reçu en message privé), il passe d'abord par Discord, puis revient ici.
export default async (req) => {
  const { user } = requireLogin(req);
  if (!user) return new Response(null, { status: 302, headers: { Location: "/api/auth/login?suite=battlenet" } });
  if (!isConfigured()) return new Response(null, { status: 302, headers: { Location: "/?erreur=battlenet_config" } });

  // Le state porte l'ID Discord : le retour doit se faire avec le même utilisateur. Avec ?suite=inscriptions, il revient sur cette page.
  const suite = new URL(req.url).searchParams.get("suite") === "inscriptions" ? "_inscriptions" : "";
  const state = `${user.id}_${crypto.randomBytes(16).toString("hex")}${suite}`;
  return new Response(null, {
    status: 302,
    headers: {
      Location: authorizeUrl(req, state),
      "Set-Cookie": cookie("battlenet_state", state, { maxAge: 600, secure: isSecure(req) }),
    },
  });
};

export const config = { path: "/api/battlenet/connect" };
