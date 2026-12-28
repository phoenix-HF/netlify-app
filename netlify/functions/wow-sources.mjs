import { requireLogin } from "./_lib/admin.mjs";
import { isConfigured } from "./_lib/battlenet.mjs";
import { getSources, SOURCE_TYPES } from "./_lib/wow-sources.mjs";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// GET /api/wow/sources/:type   moyen d'obtention de chaque élément : mounts, toys ou pets.
// Tant que remaining > 0, rappeler pour lire le lot suivant.
export default async (req, context) => {
  const { response } = requireLogin(req);
  if (response) return response;
  if (req.method !== "GET") return json({ error: "methode" }, 405);
  const { type } = context.params;
  if (!SOURCE_TYPES.includes(type)) return json({ error: "introuvable" }, 404);
  if (!isConfigured()) return json({ error: "battlenet_config" }, 503);
  const data = await getSources(type);
  return data ? json(data) : json({ error: "sources_indisponibles" }, 502);
};

export const config = { path: "/api/wow/sources/:type" };
