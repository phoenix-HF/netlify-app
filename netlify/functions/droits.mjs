import { canManageGuild, requireLogin } from "./_lib/admin.mjs";
import { botApi } from "./_lib/discord.mjs";
import { accesEvenements, getRoles, saveRoles } from "./_lib/droits.mjs";
import { estId } from "./_lib/evenements.mjs";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// GET /api/droits/:serveur         { evenements } : l'utilisateur peut-il gérer les évènements de ce serveur ?
// GET /api/droits/:serveur/roles   { roles: [{ id, nom, couleur, choisi }] } pour les admins ; roles null si le bot ne peut pas les lire
// PUT /api/droits/:serveur/roles   { roles: [id…] } choisit les rôles qui gèrent les évènements (admins)
async function lireRoles(serveur) {
  const res = await botApi("GET", `/guilds/${serveur}/roles`).catch(() => null);
  if (!res?.ok) {
    console.error("Échec lecture des rôles du serveur", serveur, res?.status);
    return null;
  }
  return (await res.json())
    .filter((r) => r.id !== serveur && !r.tags?.bot_id) // ni @everyone, ni le rôle propre à un bot
    .filter((r) => !(r.mentionable && r.permissions === "0" && /^\d\d\/\d\d /.test(r.name))) // ni les rôles temporaires des évènements (bot/suivi.py)
    .sort((a, b) => b.position - a.position)
    .map((r) => ({ id: r.id, nom: r.name, couleur: r.color ? `#${r.color.toString(16).padStart(6, "0")}` : null }));
}

export default async (req, context) => {
  const { user, response } = requireLogin(req);
  if (response) return response;
  const { serveur } = context.params;
  if (!estId(serveur)) return json({ error: "serveur_inconnu" }, 404);

  if (!new URL(req.url).pathname.endsWith("/roles")) {
    if (req.method !== "GET") return json({ error: "methode" }, 405);
    return json({ evenements: !!(await accesEvenements(user, serveur)) });
  }
  if (!canManageGuild(user, serveur)) return json({ error: "droits_reserves" }, 403);
  if (!["GET", "PUT"].includes(req.method)) return json({ error: "methode" }, 405);
  // Un autre site ne peut pas envoyer de JSON sans pré-vérification CORS.
  if (req.method === "PUT" && !(req.headers.get("content-type") || "").includes("application/json")) return json({ error: "json_attendu" }, 415);

  const roles = await lireRoles(serveur);
  if (req.method === "GET") {
    const choisis = await getRoles(serveur);
    return json({ roles: roles && roles.map((r) => ({ ...r, choisi: choisis.includes(r.id) })) });
  }
  if (!roles) return json({ error: "roles_indisponibles" }, 502);
  const voulus = (await req.json().catch(() => null))?.roles;
  if (!Array.isArray(voulus) || !voulus.every((id) => roles.some((r) => r.id === id))) return json({ error: "role_inconnu" }, 400);
  await saveRoles(serveur, [...new Set(voulus)]);
  return json({ ok: true });
};

export const config = { path: ["/api/droits/:serveur", "/api/droits/:serveur/roles"] };
