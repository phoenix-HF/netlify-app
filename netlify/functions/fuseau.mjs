import { canManageGuild, guildRole, requireLogin } from "./_lib/admin.mjs";
import { estId } from "./_lib/evenements.mjs";
import { FUSEAUX, getFuseau, saveFuseau } from "./_lib/fuseaux.mjs";
import { refaireMessages } from "./_lib/refaire-messages.mjs";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// GET /api/fuseau/:serveur   { fuseau, nom, choix: { fuseau: nom } }, pour tous les membres
// PUT /api/fuseau/:serveur   { fuseau }, pour les admins
export default async (req, context) => {
  const { user, response } = requireLogin(req);
  if (response) return response;
  const { serveur } = context.params;
  if (!estId(serveur) || !guildRole(user, serveur)) return json({ error: "serveur_inconnu" }, 403);
  const montrer = (fuseau) => json({ fuseau, nom: FUSEAUX[fuseau], choix: FUSEAUX });
  if (req.method === "GET") return montrer(await getFuseau(serveur));
  if (req.method !== "PUT") return json({ error: "methode" }, 405);
  if (!canManageGuild(user, serveur)) return json({ error: "droits_reserves" }, 403);
  // Un autre site ne peut pas envoyer de JSON sans pré-vérification CORS.
  if (!(req.headers.get("content-type") || "").includes("application/json")) return json({ error: "json_attendu" }, 415);
  const { fuseau } = (await req.json().catch(() => null)) || {};
  if (typeof fuseau !== "string" || !Object.hasOwn(FUSEAUX, fuseau)) return json({ error: "fuseau_inconnu" }, 400);
  if (fuseau !== (await getFuseau(serveur))) {
    await saveFuseau(serveur, fuseau);
    await refaireMessages(serveur);
  }
  return montrer(fuseau);
};

export const config = { path: "/api/fuseau/:serveur" };
