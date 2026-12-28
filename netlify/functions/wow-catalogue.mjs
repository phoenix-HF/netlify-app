import { requireLogin } from "./_lib/admin.mjs";
import { isConfigured } from "./_lib/battlenet.mjs";
import { CATALOGUE_TYPES, getCatalogue } from "./_lib/wow-catalogue.mjs";

// GET /api/wow/catalogue/:type   tout ce qui existe dans le jeu : mounts, toys, pets ou achievements
export default async (req, context) => {
  const { response } = requireLogin(req);
  if (response) return response;
  if (req.method !== "GET") return Response.json({ error: "methode" }, { status: 405 });
  const { type } = context.params;
  if (!CATALOGUE_TYPES.includes(type)) return Response.json({ error: "introuvable" }, { status: 404 });
  if (!isConfigured()) return Response.json({ error: "battlenet_config" }, { status: 503 });
  const items = await getCatalogue(type);
  if (!items) return Response.json({ error: "catalogue_indisponible" }, { status: 502 });
  return Response.json({ items }, { headers: { "Cache-Control": "private, max-age=3600" } });
};

export const config = { path: "/api/wow/catalogue/:type" };
