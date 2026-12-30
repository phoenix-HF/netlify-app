import { canManageGuild, requireLogin } from "./_lib/admin.mjs";
import { estId } from "./_lib/evenements.mjs";
import { estJour, getSemaine, saveSemaine } from "./_lib/semaine-store.mjs";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// Pour les admins du serveur. Ceux qui gèrent les évènements lisent la semaine avec la liste (evenements.mjs).
// GET /api/semaine/:serveur   { semaine: { premier, dernier } }
// PUT /api/semaine/:serveur   { premier, dernier } : jours de 0 (dimanche) à 6
export default async (req, context) => {
  const { user, response } = requireLogin(req);
  if (response) return response;
  const { serveur } = context.params;
  if (!estId(serveur) || !canManageGuild(user, serveur)) return json({ error: "semaine_reservee" }, 403);
  if (req.method === "GET") return json({ semaine: await getSemaine(serveur) });
  if (req.method !== "PUT") return json({ error: "methode" }, 405);
  // Un autre site ne peut pas envoyer de JSON sans pré-vérification CORS.
  if (!(req.headers.get("content-type") || "").includes("application/json")) return json({ error: "json_attendu" }, 415);
  const { premier, dernier } = (await req.json().catch(() => null)) || {};
  if (!estJour(premier) || !estJour(dernier)) return json({ error: "semaine_jours" }, 400);
  await saveSemaine(serveur, { premier, dernier });
  return json({ semaine: { premier, dernier } });
};

export const config = { path: "/api/semaine/:serveur" };
