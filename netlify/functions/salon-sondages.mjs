import { canManageGuild, requireLogin } from "./_lib/admin.mjs";
import { salonsDuBot } from "./_lib/discord.mjs";
import { estId } from "./_lib/evenements.mjs";
import { getSalonSondages, saveSalonSondages } from "./_lib/sondages-store.mjs";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// Salon où sont publiés les sondages, choisi par les admins du serveur.
// GET /api/salon-sondages/:serveur   { salon, salons: [{ id, nom, prive, reactions }] } ; salon null si aucun n'est choisi ou s'il n'est plus utilisable
// PUT /api/salon-sondages/:serveur   { salon } ne change rien aux sondages déjà publiés
export default async (req, context) => {
  const { user, response } = requireLogin(req);
  if (response) return response;
  const { serveur } = context.params;
  if (!estId(serveur) || !canManageGuild(user, serveur)) return json({ error: "droits_reserves" }, 403);
  if (!["GET", "PUT"].includes(req.method)) return json({ error: "methode" }, 405);
  // Un autre site ne peut pas envoyer de JSON sans pré-vérification CORS.
  if (req.method === "PUT" && !(req.headers.get("content-type") || "").includes("application/json")) return json({ error: "json_attendu" }, 415);

  const { bot, salons } = await salonsDuBot(serveur);
  if (req.method === "GET") {
    const choisi = await getSalonSondages(serveur);
    return json({ salon: salons.some((s) => s.id === choisi) ? choisi : null, salons });
  }
  if (bot !== "ok") return json({ error: `bot_${bot}` }, 502);
  const body = (await req.json().catch(() => null)) || {};
  const salon = salons.find((s) => s.id === body.salon);
  if (!salon) return json({ error: "evenement_salon" }, 400);
  if (!salon.reactions) return json({ error: "sondage_permission" }, 400);
  await saveSalonSondages(serveur, salon.id);
  return json({ salon: salon.id });
};

export const config = { path: "/api/salon-sondages/:serveur" };
