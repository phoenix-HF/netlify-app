import { canManageGuild, requireLogin } from "./_lib/admin.mjs";
import { getSalonAnniversaires, saveSalonAnniversaires } from "./_lib/anniversaires-store.mjs";
import { salonsDuBot } from "./_lib/discord.mjs";
import { estId } from "./_lib/evenements.mjs";
import { getSalonPlanning, saveSalonPlanning } from "./_lib/planning-store.mjs";
import { getSalonSanta, saveSalonSanta } from "./_lib/secret-santa-store.mjs";
import { getSalon, saveSalon } from "./_lib/salon-evenements.mjs";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// Salon où sont publiés les évènements, celui de l'image du planning de la semaine celui des anniversaires et celui du Secret Santa, pour les admins du serveur.
// GET /api/salon-evenements/:serveur   { bot, salon, planning, anniversaires, santa, salons: [{ id, nom, prive, fichiers }] } ; salon, planning, anniversaires ou santa null si aucun n'est choisi ou s'il n'est plus utilisable
// PUT /api/salon-evenements/:serveur   { salon } ne change rien aux évènements déjà publiés ; { planning }, { anniversaires } ou { santa } : null pour ne plus rien y envoyer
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
    const [salon, planning, anniversaires, santa] = await Promise.all([getSalon(serveur), getSalonPlanning(serveur), getSalonAnniversaires(serveur), getSalonSanta(serveur)]);
    return json({ bot, salon: utilisable(salon) ? salon : null, planning: utilisable(planning) ? planning : null, anniversaires: utilisable(anniversaires) ? anniversaires : null, santa: utilisable(santa) ? santa : null, salons });
  }
  const body = (await req.json().catch(() => null)) || {};
  if ("planning" in body && !body.planning) {
    await saveSalonPlanning(serveur, null);
    return json({ planning: null });
  }
  if ("anniversaires" in body && !body.anniversaires) {
    await saveSalonAnniversaires(serveur, null);
    return json({ anniversaires: null });
  }
  if ("santa" in body && !body.santa) {
    await saveSalonSanta(serveur, null);
    return json({ santa: null });
  }
  if (bot !== "ok") return json({ error: `bot_${bot}` }, 502);
  if ("planning" in body) {
    if (!utilisable(body.planning)) return json({ error: "evenement_salon" }, 400);
    if (!salons.find((s) => s.id === body.planning).fichiers) return json({ error: "planning_permission" }, 400);
    await saveSalonPlanning(serveur, body.planning);
    return json({ planning: body.planning });
  }
  if ("anniversaires" in body) {
    if (!utilisable(body.anniversaires)) return json({ error: "evenement_salon" }, 400);
    await saveSalonAnniversaires(serveur, body.anniversaires);
    return json({ anniversaires: body.anniversaires });
  }
  if ("santa" in body) {
    if (!utilisable(body.santa)) return json({ error: "evenement_salon" }, 400);
    await saveSalonSanta(serveur, body.santa);
    return json({ santa: body.santa });
  }
  const { salon } = body;
  if (!utilisable(salon)) return json({ error: "evenement_salon" }, 400);
  await saveSalon(serveur, salon);
  return json({ salon });
};

export const config = { path: "/api/salon-evenements/:serveur" };
