import { requireLogin } from "./_lib/admin.mjs";
import { deleteAnniversaire, getAnniversaire, saveAnniversaire, serveursAnniversaires } from "./_lib/anniversaires-store.mjs";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// L'anniversaire de l'utilisateur connecté, visible par lui seul sur le site.
// GET    /api/anniversaire   { anniversaire: { jour, mois, annee } | null, serveurs } ; serveurs : ID des siens qui ont un salon des anniversaires
// PUT    /api/anniversaire   { jour, mois, annee } ; annee facultative
// DELETE /api/anniversaire
const AGE_MIN = 13; // âge minimum pour avoir un compte Discord
const AGE_MAX = 120;

// La date vérifiée, ou null. Sans année, le 29 février est accepté.
export function lireAnniversaire(corps, maintenant = new Date()) {
  const { jour, mois } = corps || {};
  const annee = corps?.annee || null;
  if (![jour, mois, annee ?? 2000].every(Number.isInteger)) return null;
  if (annee !== null && (annee < maintenant.getUTCFullYear() - AGE_MAX || annee > maintenant.getUTCFullYear() - AGE_MIN)) return null;
  const date = new Date(Date.UTC(annee ?? 2000, mois - 1, jour));
  return date.getUTCMonth() === mois - 1 && date.getUTCDate() === jour ? { jour, mois, annee } : null;
}

export default async (req) => {
  const { user, response } = requireLogin(req);
  if (response) return response;
  if (req.method === "GET") {
    const [a, actifs] = await Promise.all([getAnniversaire(user.id), serveursAnniversaires()]);
    return json({
      anniversaire: a && { jour: a.jour, mois: a.mois, annee: a.annee },
      serveurs: (user.guilds || []).map((g) => g.id).filter((id) => actifs.includes(id)),
    });
  }
  if (req.method === "DELETE") {
    await deleteAnniversaire(user.id);
    return json({ anniversaire: null });
  }
  if (req.method !== "PUT") return json({ error: "methode" }, 405);
  // Un autre site ne peut pas envoyer de JSON sans pré-vérification CORS.
  if (!(req.headers.get("content-type") || "").includes("application/json")) return json({ error: "json_attendu" }, 415);
  const anniversaire = lireAnniversaire(await req.json().catch(() => null));
  if (!anniversaire) return json({ error: "anniversaire_invalide" }, 400);
  await saveAnniversaire(user.id, anniversaire);
  return json({ anniversaire });
};

export const config = { path: "/api/anniversaire" };
