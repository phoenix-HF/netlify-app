import crypto from "node:crypto";
import { requireLogin } from "./_lib/admin.mjs";
import { accesEvenements } from "./_lib/droits.mjs";
import { estId, lireTextes } from "./_lib/evenements.mjs";
import { effacerImages, recevoirImages, SANS_IMAGES } from "./_lib/images-evenement.mjs";
import { envoiDuSite } from "./_lib/images.mjs";
import { lireAvance } from "./_lib/questions.mjs";
import { lireOrganisateurs } from "./_lib/organisateurs.mjs";
import { deleteModele, getModele, listModeles, saveModele } from "./_lib/modeles-store.mjs";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// Modèles d'évènement d'un serveur Discord, pour ses admins. Rien n'est publié dans Discord :
// le navigateur s'en sert pour remplir un nouvel évènement (voir evenements.mjs).
// GET    /api/modeles/:serveur             { modeles }
// POST   /api/modeles/:serveur             { titre, description, places, questions, quotas, faction, onglet, organisateurs, jour, heure, heureFin }
//   organisateurs : [id…] ; vide, ce sera celui qui utilise le modèle.
//   jour : 0 (dimanche) à 6, ou null. heure, heureFin : "21:00", ou null.
// GET    /api/modeles/:serveur/:id         { modele }
// PATCH  /api/modeles/:serveur/:id         les mêmes champs, tous
// DELETE /api/modeles/:serveur/:id
// PUT    /api/modeles/:serveur/:id/image   formulaire { image, couverture, carre, composition }, ou { carre } seul ; DELETE les retire
const MAX_MODELES = 50;

function lireModele(body) {
  const { champs, error } = lireTextes(body);
  if (error) return { error };
  const { jour = null, heure = null, heureFin = null } = body;
  if (jour !== null && !(Number.isInteger(jour) && jour >= 0 && jour <= 6)) return { error: "modele_moment" };
  const valable = (h) => h === null || (typeof h === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(h));
  if (!valable(heure) || !valable(heureFin)) return { error: "modele_moment" };
  const avance = lireAvance(body);
  if (avance.error) return avance;
  return { champs: { ...champs, ...avance.champs, onglet: body.onglet === true, jour, heure, heureFin } };
}

export default async (req, context) => {
  const { user, response } = requireLogin(req);
  if (response) return response;
  const { serveur, id } = context.params;
  if (!estId(serveur) || !(await accesEvenements(user, serveur))) return json({ error: "evenements_reserves" }, 403);
  const { method } = req;
  const pourImage = !!id && new URL(req.url).pathname.endsWith("/image");
  if (!(pourImage ? ["PUT", "DELETE"] : id ? ["GET", "PATCH", "DELETE"] : ["GET", "POST"]).includes(method)) {
    return json({ error: "methode" }, 405);
  }

  // Un autre site ne peut pas envoyer de JSON sans pré-vérification CORS ; envoiDuSite() s'occupe du formulaire.
  const type = req.headers.get("content-type") || "";
  if (!["GET", "DELETE"].includes(method) && !(pourImage ? envoiDuSite(req) : type.includes("application/json"))) {
    return json({ error: "json_attendu" }, 415);
  }
  const corps = ["POST", "PATCH"].includes(method) ? (await req.json().catch(() => null)) || {} : null;
  const lu = corps ? lireModele(corps) : {};
  if (lu.error) return json({ error: lu.error }, 400);

  if (!id) {
    const modeles = await listModeles(serveur);
    if (method === "GET") return json({ modeles });
    if (modeles.length >= MAX_MODELES) return json({ error: "modeles_pleins" }, 409);
    const equipe = await lireOrganisateurs(corps.organisateurs ?? [], serveur);
    if (equipe.error) return json({ error: equipe.error }, 400);
    const modele = { id: crypto.randomUUID(), ...lu.champs, ...equipe.champs, ...SANS_IMAGES };
    await saveModele(serveur, modele);
    return json({ modele }, 201);
  }

  const ancien = /^[0-9a-f-]{36}$/.test(id) ? await getModele(serveur, id) : null;
  if (!ancien) return json({ error: "modele_introuvable" }, 404);
  if (method === "GET") return json({ modele: ancien });
  if (method === "DELETE" && !pourImage) {
    await deleteModele(serveur, id);
    await effacerImages(ancien);
    return json({ ok: true });
  }

  let { champs } = lu;
  if (pourImage) {
    const recu = method === "PUT" ? await recevoirImages(req) : { champs: SANS_IMAGES };
    if (recu.error) return json({ error: recu.error }, recu.status);
    champs = recu.champs;
  } else {
    const equipe = await lireOrganisateurs(corps.organisateurs ?? [], serveur, ancien.organisateurs);
    if (equipe.error) return json({ error: equipe.error }, 400);
    champs = { ...champs, ...equipe.champs };
  }
  const modele = { ...ancien, ...champs };
  await saveModele(serveur, modele);
  if (pourImage) await effacerImages(ancien, modele);
  return json({ modele });
};

export const config = {
  path: ["/api/modeles/:serveur", "/api/modeles/:serveur/:id", "/api/modeles/:serveur/:id/image"],
};
