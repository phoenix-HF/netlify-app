import crypto from "node:crypto";
import { requireLogin } from "./_lib/admin.mjs";
import { nouvelId } from "./_lib/brouillons-store.mjs";
import { botApi, salonsDuBot } from "./_lib/discord.mjs";
import { accesEvenements } from "./_lib/droits.mjs";
import { estId } from "./_lib/evenements.mjs";
import { deleteImage, getVersionBot, saveImage } from "./_lib/evenements-store.mjs";
import { envoiDuSite, lireFormulaire } from "./_lib/images.mjs";
import { codeDiscord, enPublication } from "./_lib/publication.mjs";
import { publierSondage } from "./_lib/publication-sondages.mjs";
import { lireSondage, messageSondage } from "./_lib/sondages.mjs";
import { deleteSondage, getSalonSondages, getSondage, getVotes, listSondages, saveSondage } from "./_lib/sondages-store.mjs";
import { rediger } from "./_lib/textes.mjs";
import { getTextes } from "./_lib/textes-store.mjs";
import { etatDe } from "../../public/sondages-regles.js";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// Sondages d'un serveur Discord, pour ceux qui gèrent ses évènements. On vote dans Discord avec des réactions : le bot du NAS les compte (voir bot-sondages.mjs).
// GET    /api/sondages/:serveur              { bot, botAJour, salon: { id, nom, reactions } | null, aide, sondages } ; chaque sondage a ses votes
// POST   /api/sondages/:serveur              { question, options, publierLe, fin } crée un brouillon, programmé s'il a une date de publication
// GET    /api/sondages/:serveur/:id          comme la liste, avec { sondage }
// PATCH  /api/sondages/:serveur/:id          les mêmes champs ; une fois publié, seulement { fin }
// DELETE /api/sondages/:serveur/:id          efface un brouillon. Les autres restent dans l'historique.
// POST   /api/sondages/:serveur/:id/publier | terminer | annuler
// PUT    /api/sondages/:serveur/:id/image    formulaire { image }, avant la publication ; DELETE la retire
const VERSION_BOT = 13; // première version du bot qui compte les votes
const ACTIONS = ["publier", "terminer", "annuler", "image"];

const montrer = async ({ enPublication: verrou, ...s }) => ({ ...s, votes: s.message ? await getVotes(s.serveur, s.id) : [] });
const effacerImage = (url) => url && deleteImage(url.split("/").pop());

// Change un sondage publié, puis sa carte. C'est la modification du message qui prévient le bot.
async function changerPublie({ sondage: ancien, etag }, champs) {
  const nouveau = { ...ancien, ...champs };
  const suite = await saveSondage(nouveau, etag);
  if (!suite) return json({ error: "sondage_change" }, 409);
  const res = await botApi("PATCH", `/channels/${ancien.salon}/messages/${ancien.message}`, messageSondage(nouveau, await getVotes(ancien.serveur, ancien.id))).catch(() => null);
  if (res?.status === 404) { // le message a été supprimé dans Discord
    const annule = { ...nouveau, etat: "annule", clos: true };
    await saveSondage(annule, suite);
    return champs.etat === "annule" ? json({ sondage: await montrer(annule) }) : json({ error: "sondage_supprime" }, 410);
  }
  if (!res?.ok) {
    await saveSondage(ancien, suite);
    return json({ error: res ? await codeDiscord(res) : "bot_erreur" }, 502);
  }
  return json({ sondage: await montrer(nouveau) });
}

async function changerImage(req, { sondage, etag }) {
  let image = null;
  if (req.method === "PUT") {
    const { images, error, status } = await lireFormulaire(req, ["image"]);
    if (error || !images.image) return json({ error: error || "image_invalide" }, status || 400);
    const nom = crypto.randomUUID();
    await saveImage(nom, images.image.contenu, images.image.type);
    image = `${new URL(req.url).origin}/api/images-evenements/${nom}`; // Discord vient la chercher à cette adresse
  }
  const nouveau = { ...sondage, image };
  const enregistre = await saveSondage(nouveau, etag);
  await effacerImage(enregistre ? sondage.image : image);
  return enregistre ? json({ sondage: await montrer(nouveau) }) : json({ error: "sondage_change" }, 409);
}

export default async (req, context) => {
  const { user, response } = requireLogin(req);
  if (response) return response;
  const { serveur, id, action } = context.params;
  const acces = estId(serveur) && (await accesEvenements(user, serveur));
  if (!acces) return json({ error: "sondages_reserves" }, 403);
  if (action && !ACTIONS.includes(action)) return json({ error: "sondage_introuvable" }, 404);
  // Un autre site ne peut pas envoyer de JSON sans pré-vérification CORS ; envoiDuSite() s'occupe du formulaire.
  if (!["GET", "DELETE"].includes(req.method) && !(action === "image" ? envoiDuSite(req) : (req.headers.get("content-type") || "").includes("application/json"))) {
    return json({ error: "json_attendu" }, 415);
  }

  // Un rôle ne donne pas accès aux sondages des salons que ce membre ne voit pas dans Discord.
  const [{ bot, salons }, choisi] = await Promise.all([salonsDuBot(serveur, acces === "admin" ? null : user.id), getSalonSondages(serveur)]);
  const visible = (s) => acces === "admin" || !(s.salon || choisi) || salons.some((salon) => salon.id === (s.salon || choisi));
  const reglages = async () => {
    const [version, textes] = await Promise.all([getVersionBot(), getTextes(serveur)]);
    const salon = salons.find((s) => s.id === choisi);
    return { bot, botAJour: version >= VERSION_BOT, salon: salon ? { id: salon.id, nom: salon.nom, reactions: salon.reactions } : null, aide: rediger("sondage_aide", textes) };
  };

  if (!id) {
    if (req.method === "GET") {
      const sondages = await Promise.all((await listSondages(serveur)).filter(visible).map(montrer));
      return json({ ...(await reglages()), sondages });
    }
    if (req.method !== "POST") return json({ error: "methode" }, 405);
    const { champs, error } = lireSondage((await req.json().catch(() => null)) || {});
    if (error) return json({ error }, 400);
    if (!visible({})) return json({ error: "sondages_reserves" }, 403);
    const sondage = { serveur, id: nouvelId(), ...champs, image: null, etat: "brouillon", createur: { id: user.id, nom: user.name } };
    if (!(await saveSondage(sondage))) return json({ error: "sondage_change" }, 409);
    return json({ sondage: await montrer(sondage) }, 201);
  }

  const lu = estId(id) ? await getSondage(serveur, id) : null;
  if (!lu || !visible(lu.sondage)) return json({ error: "sondage_introuvable" }, 404);
  const { sondage, etag } = lu;
  if (req.method === "GET" && !action) return json({ ...(await reglages()), sondage: await montrer(sondage) });
  const methodes = action === "image" ? ["PUT", "DELETE"] : action ? ["POST"] : ["PATCH", "DELETE"];
  if (!methodes.includes(req.method)) return json({ error: "methode" }, 405);
  const etat = etatDe(sondage);
  if (["termine", "annule"].includes(etat)) return json({ error: "sondage_ferme" }, 409);
  if (enPublication(sondage)) return json({ error: "publication_en_cours" }, 409);
  const body = req.method === "PATCH" ? (await req.json().catch(() => null)) || {} : {};

  if (etat === "en_cours") {
    const maintenant = Math.floor(Date.now() / 1000);
    if (action === "terminer") return changerPublie(lu, { fin: maintenant });
    if (action === "annuler") return changerPublie(lu, { etat: "annule" });
    if (req.method !== "PATCH") return json({ error: "sondage_publie" }, 409);
    if (!Number.isInteger(body.fin) || body.fin > 4e9) return json({ error: "sondage_sans_fin" }, 400);
    if (body.fin <= maintenant) return json({ error: "sondage_fin_passee" }, 400);
    return changerPublie(lu, { fin: body.fin });
  }

  if (action === "image") return changerImage(req, lu);
  if (action === "publier") {
    const { sondage: publie, error, status } = await publierSondage(serveur, id);
    return error ? json({ error }, status) : json({ sondage: await montrer(publie) });
  }
  if (action === "terminer") return json({ error: "sondage_ferme" }, 409);
  if (req.method === "DELETE") {
    if (etat !== "brouillon") return json({ error: "sondage_change" }, 409); // programmé : il s'annule
    await deleteSondage(sondage);
    await effacerImage(sondage.image);
    return json({ ok: true });
  }
  let champs = { etat: "annule" };
  if (req.method === "PATCH") {
    const recu = lireSondage(body, sondage);
    if (recu.error) return json({ error: recu.error }, 400);
    champs = recu.champs;
  }
  const nouveau = { ...sondage, ...champs, erreur: null };
  return (await saveSondage(nouveau, etag)) ? json({ sondage: await montrer(nouveau) }) : json({ error: "sondage_change" }, 409);
};

export const config = { path: ["/api/sondages/:serveur", "/api/sondages/:serveur/:id", "/api/sondages/:serveur/:id/:action"] };
