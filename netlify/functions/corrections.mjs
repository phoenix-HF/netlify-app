import { EXTENSIONS } from "../../public/extensions.js";
import { isOwner, requireLogin } from "./_lib/admin.mjs";
import { TYPES, getCorrections, updateCorrections } from "./_lib/corrections-store.mjs";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// GET /api/corrections/:type       corrections du type (mounts, toys, pets ou decor), pour tout utilisateur connecté
// PUT /api/corrections/:type/:id   remplace la correction d'un élément (propriétaire du site seulement)
//     { source, nouvelleSource, detail, archived, tags } ; vide = valeur de Blizzard
const DETAIL_MAX = 2000;
const SOURCE_MAX = 40;

// L'id sert d'ancre dans l'adresse, donc sans accent.
// « Hôtel des ventes » → « perso-hotel-des-ventes » : la même catégorie écrite deux fois n'en fait qu'une.
function idSource(nom) {
  const slug = nom.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return slug && `perso-${slug}`;
}

const vue = (doc, type, user) => ({ sources: doc.sources, items: doc[type], peutModifier: isOwner(user) });

export default async (req, context) => {
  const { user, response } = requireLogin(req);
  if (response) return response;
  const { type, id } = context.params;
  if (!TYPES.includes(type)) return json({ error: "element_introuvable" }, 404);

  if (!id) {
    if (req.method !== "GET") return json({ error: "methode" }, 405);
    return json(vue(await getCorrections(), type, user));
  }

  if (req.method !== "PUT") return json({ error: "methode" }, 405);
  if (!isOwner(user)) return json({ error: "reserve_proprietaire" }, 403);
  // Un autre site ne peut pas envoyer de JSON sans pré-vérification CORS.
  if (!(req.headers.get("content-type") || "").includes("application/json")) return json({ error: "json_attendu" }, 415);
  if (!/^[1-9]\d{0,9}$/.test(id)) return json({ error: "element_introuvable" }, 404);

  const body = (await req.json().catch(() => null)) || {};
  const detail = String(body.detail || "").trim();
  if (detail.length > DETAIL_MAX) return json({ error: "detail_trop_long" }, 400);
  const demandes = Array.isArray(body.tags) ? body.tags : [];
  const tags = EXTENSIONS.map((e) => e.id).filter((e) => demandes.includes(e));

  const nom = String(body.nouvelleSource || "").trim().replace(/\s+/g, " ");
  const source = nom ? idSource(nom) : String(body.source || "");
  if (nom && (!source || nom.length > SOURCE_MAX)) return json({ error: "categorie_invalide" }, 400);
  if (source && !nom && !/^[A-Z_]{1,40}$/.test(source) && !source.startsWith("perso-")) return json({ error: "categorie_invalide" }, 400);

  let sourceInconnue = false;
  const doc = await updateCorrections((d) => {
    sourceInconnue = source.startsWith("perso-") && !nom && !Object.hasOwn(d.sources, source);
    if (sourceInconnue) return;
    if (nom && !Object.hasOwn(d.sources, source)) d.sources[source] = nom;
    const correction = {
      ...(source && { source }), ...(detail && { detail }),
      ...(body.archived === true && { archived: true }), ...(tags.length && { tags }),
    };
    if (Object.keys(correction).length) d[type][id] = correction;
    else delete d[type][id];
  });
  if (sourceInconnue) return json({ error: "categorie_invalide" }, 400);
  return json(vue(doc, type, user));
};

export const config = { path: ["/api/corrections/:type", "/api/corrections/:type/:id"] };
