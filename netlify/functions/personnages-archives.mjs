import { requireLogin } from "./_lib/admin.mjs";
import { changerArchive, getArchives } from "./_lib/archives-store.mjs";
import { getAccount } from "./_lib/battlenet-store.mjs";
import { clePersonnage } from "./_lib/personnages-store.mjs";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// Personnages archivés par l'utilisateur connecté, voir archives-store.mjs.
// GET /api/personnages-archives   { archives: ["<royaume>/<id>"…] }
// PUT /api/personnages-archives   { cle, archive: true | false } ; renvoie la même liste, à jour
export default async (req) => {
  const { user, response } = requireLogin(req);
  if (response) return response;
  if (req.method === "GET") return json({ archives: await getArchives(user.id) });
  if (req.method !== "PUT") return json({ error: "methode" }, 405);
  // Un autre site ne peut pas envoyer de JSON sans pré-vérification CORS.
  if (!(req.headers.get("content-type") || "").includes("application/json")) return json({ error: "json_attendu" }, 415);
  const { cle, archive } = (await req.json().catch(() => null)) || {};
  const account = await getAccount(user.id);
  if (!account?.characters.some((c) => clePersonnage(c) === cle)) return json({ error: "personnage_inconnu" }, 400);
  const archives = await changerArchive(user.id, cle, archive === true);
  return archives ? json({ archives }) : json({ error: "texte_occupe" }, 409);
};

export const config = { path: "/api/personnages-archives" };
