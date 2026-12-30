import { requireLogin } from "./_lib/admin.mjs";
import { accesEvenements } from "./_lib/droits.mjs";
import { botApi, salonsDuBot } from "./_lib/discord.mjs";
import { estId } from "./_lib/evenements.mjs";
import { envoiDuSite, lireFormulaire } from "./_lib/images.mjs";
import { getDecor, getPlanning, getSalonPlanning, saveDecor, savePlanning } from "./_lib/planning-store.mjs";
import { codeDiscord } from "./_lib/publication.mjs";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// Image du planning d'une semaine, pour ceux qui gèrent les évènements. Le navigateur la dessine (public/planning.js).
// semaine : son premier jour, « 2027-01-05 ».
// GET /api/planning/:serveur/:semaine   { salon: { id, nom, fichiers } | null, decor: { logo, repos }, envoye, planning }
//   envoye : l'image de cette semaine est déjà dans ce salon ; planning : ce qui la dessine, ou null
// PUT /api/planning/:serveur/:semaine   formulaire { image, planning, description } : envoie l'image, ou remplace celle de cette semaine
const PLANNING_MAX = 20000;
const estSemaine = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const adresseImage = (a) => (typeof a === "string" && a.startsWith("/api/") ? a : null);

// Relu seulement par le navigateur : on vérifie que c'est un petit objet JSON, avec des cases.
function lirePlanning(texte) {
  if (typeof texte !== "string" || texte.length > PLANNING_MAX) return null;
  try {
    const p = JSON.parse(texte);
    return Array.isArray(p?.cases) && p.cases.length <= 10 && p.cases.every((c) => c && typeof c === "object") ? p : null;
  } catch { return null; }
}

export default async (req, context) => {
  const { user, response } = requireLogin(req);
  if (response) return response;
  const { serveur, semaine } = context.params;
  if (!estId(serveur) || !(await accesEvenements(user, serveur))) return json({ error: "evenements_reserves" }, 403);
  if (!["GET", "PUT"].includes(req.method)) return json({ error: "methode" }, 405);
  if (!estSemaine(semaine)) return json({ error: "planning_invalide" }, 400);

  const [choisi, ancien, decor] = await Promise.all([getSalonPlanning(serveur), getPlanning(serveur, semaine), getDecor(serveur)]);
  if (req.method === "GET") {
    const salon = choisi ? (await salonsDuBot(serveur)).salons.find((s) => s.id === choisi) : null;
    return json({
      salon: salon ? { id: salon.id, nom: salon.nom, fichiers: salon.fichiers } : null,
      decor, envoye: !!ancien && ancien.salon === choisi, planning: ancien?.planning || null,
    });
  }

  if (!envoiDuSite(req)) return json({ error: "image_invalide" }, 415);
  if (!choisi) return json({ error: "planning_sans_salon" }, 409);
  const { champs, images, error, status } = await lireFormulaire(req, ["image"]);
  if (error) return json({ error }, status);
  const planning = lirePlanning(champs.get("planning"));
  if (!images.image || !planning) return json({ error: "planning_invalide" }, 400);

  const fichier = { ...images.image, nom: `planning-${semaine}.${images.image.type.split("/")[1].replace("jpeg", "jpg")}` };
  // Dans une modification, cette liste remplace aussi l'ancienne image.
  const message = {
    attachments: [{ id: 0, filename: fichier.nom, description: String(champs.get("description") || "").slice(0, 1000) }],
    allowed_mentions: { parse: [] },
  };
  const appeler = (methode, chemin) => botApi(methode, `/channels/${choisi}/messages${chemin}`, message, fichier)
    .catch((err) => { console.error("Échec planning Discord", err); return null; });
  let remplace = ancien?.salon === choisi;
  let res = remplace ? await appeler("PATCH", `/${ancien.message}`) : null;
  if (!remplace || res?.status === 404) { // jamais envoyé ici, ou supprimé dans Discord
    remplace = false;
    res = await appeler("POST", "");
  }
  if (!res) return json({ error: "bot_erreur" }, 502);
  if (!res.ok) return json({ error: res.status === 403 ? "planning_permission" : await codeDiscord(res) }, 502);

  await savePlanning(serveur, semaine, { salon: choisi, message: (await res.json()).id, planning });
  const repos = planning.cases.find((c) => c.zzz && c.image)?.image;
  await saveDecor(serveur, { logo: adresseImage(planning.logo), repos: adresseImage(repos) || decor.repos });
  return json({ remplace });
};

export const config = { path: "/api/planning/:serveur/:semaine" };
