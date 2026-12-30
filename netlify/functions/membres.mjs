import { requireLogin } from "./_lib/admin.mjs";
import { accesEvenements } from "./_lib/droits.mjs";
import { estId } from "./_lib/evenements.mjs";
import { chercherMembres } from "./_lib/organisateurs.mjs";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// GET /api/membres/:serveur?q=mir   { membres: [{ id, nom }] } : dix membres au plus dont le pseudo commence par ce texte.
// Pour les admins du serveur, qui choisissent les organisateurs d'un évènement.
export default async (req, context) => {
  const { user, response } = requireLogin(req);
  if (response) return response;
  const { serveur } = context.params;
  if (!estId(serveur) || !(await accesEvenements(user, serveur))) return json({ error: "evenements_reserves" }, 403);
  if (req.method !== "GET") return json({ error: "methode" }, 405);
  const texte = (new URL(req.url).searchParams.get("q") || "").trim().slice(0, 32);
  if (!texte) return json({ membres: [] });
  const membres = await chercherMembres(serveur, texte);
  return membres ? json({ membres }) : json({ error: "membres_indisponibles" }, 502);
};

export const config = { path: "/api/membres/:serveur" };
