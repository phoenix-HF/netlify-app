import { canManageGuild, requireLogin } from "./_lib/admin.mjs";
import { salonsDuBot } from "./_lib/discord.mjs";
import { estId } from "./_lib/evenements.mjs";
import { getSalon, saveSalon } from "./_lib/salon-evenements.mjs";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// Salon où sont publiés les évènements, pour les admins du serveur.
// GET /api/salon-evenements/:serveur   { bot, salon, salons: [{ id, nom, prive }] } ; salon null si aucun n'est choisi ou s'il n'est plus utilisable
// PUT /api/salon-evenements/:serveur   { salon } ne change rien aux évènements déjà publiés
export default async (req, context) => {
  const { user, response } = requireLogin(req);
  if (response) return response;
  const { serveur } = context.params;
  if (!estId(serveur) || !canManageGuild(user, serveur)) return json({ error: "droits_reserves" }, 403);
  if (!["GET", "PUT"].includes(req.method)) return json({ error: "methode" }, 405);
  // Un autre site ne peut pas envoyer de JSON sans pré-vérification CORS.
  if (req.method === "PUT" && !(req.headers.get("content-type") || "").includes("application/json")) return json({ error: "json_attendu" }, 415);

  const { bot, salons } = await salonsDuBot(serveur);
  const utilisable = (id) => salons.some((s) => s.id === id);
  if (req.method === "GET") {
    const salon = await getSalon(serveur);
    return json({ bot, salon: utilisable(salon) ? salon : null, salons });
  }
  if (bot !== "ok") return json({ error: `bot_${bot}` }, 502);
  const salon = (await req.json().catch(() => null))?.salon;
  if (!utilisable(salon)) return json({ error: "evenement_salon" }, 400);
  await saveSalon(serveur, salon);
  return json({ salon });
};

export const config = { path: "/api/salon-evenements/:serveur" };
