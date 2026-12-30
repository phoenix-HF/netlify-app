import { requireLogin } from "./_lib/admin.mjs";
import { accesEvenements } from "./_lib/droits.mjs";
import { botApi, salonsDuBot } from "./_lib/discord.mjs";
import { classer, commence, estId, lireTextes, messageEvenement } from "./_lib/evenements.mjs";
import {
  getEvenement, getInscrits, getOnglet, getVersionBot, listEvenements, saveEvenement, VIDE,
} from "./_lib/evenements-store.mjs";
import { effacerImages, recevoirImages, SANS_IMAGES } from "./_lib/images-evenement.mjs";
import { avecOrganisateurs, lireOrganisateurs } from "./_lib/organisateurs.mjs";
import { suivreOnglet, vueOnglet } from "./_lib/onglet-discord.mjs";
import { envoiDuSite } from "./_lib/images.mjs";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// Évènements d'un serveur Discord, pour ses admins. Le site publie et modifie le message avec le compte du bot ;
// le bot du NAS le voit passer, prend l'évènement en charge et renvoie les inscrits (voir bot-evenements.mjs).
// GET    /api/evenements/:serveur                  { bot, botAJour, ongletPermis, salons, evenements }
// POST   /api/evenements/:serveur                  { titre, description, debut, places, onglet, organisateurs, salon } publie
//   organisateurs : [id…] de membres du serveur ; sans ce champ, celui qui crée l'évènement
// GET    /api/evenements/:serveur/:message         { evenement, botAJour } ; evenement.discord : { id, erreur } dans l'onglet « Évènements »
// PATCH  /api/evenements/:serveur/:message         { titre, description, debut, places } et/ou { ordre: [id…] } et/ou { onglet: true | false } et/ou { organisateurs: [id…] }
// DELETE /api/evenements/:serveur/:message         annule
// PUT    /api/evenements/:serveur/:message/image   formulaire { image, couverture, composition } ; DELETE les retire
//   image : celle du message dans le salon. couverture : la même au format des évènements Discord (5:2).
//   composition : ce que l'éditeur du site relit pour modifier l'image plus tard ; absente si l'image a été envoyée toute faite.
const CHAMPS = ["titre", "description", "debut", "places"];
const VERSION_BOT = 2; // première version du bot qui connaît le maximum, les numéros et l'image

function lireChamps(body) {
  const { champs, error } = lireTextes(body);
  if (error) return { error };
  const { debut } = body; // en secondes
  if (!Number.isInteger(debut) || debut > 4e9) return { error: "evenement_date" };
  if (commence({ debut })) return { error: "evenement_passe" };
  return { champs: { ...champs, debut } };
}

function lireOrdre(ids, ancien) {
  if (!Array.isArray(ids) || ids.length > 2000 || !ids.every(estId)) return { error: "evenement_ordre" };
  // Toujours plus grand que le précédent : le bot n'applique que les classements plus récents que le sien.
  return { champs: { ordre: { numero: Math.max(Date.now(), (ancien.ordre?.numero || 0) + 1), ids: [...new Set(ids)] } } };
}

async function erreurDiscord(res) {
  console.error("Échec évènement Discord", res.status, await res.text());
  if (res.status === 401) return json({ error: "bot_jeton" }, 502);
  if (res.status === 403) return json({ error: "bot_sans_acces" }, 502);
  return json({ error: `discord_${res.status}` }, 502);
}

export default async (req, context) => {
  const { user, response } = requireLogin(req);
  if (response) return response;
  const { serveur, message } = context.params;
  const acces = estId(serveur) && (await accesEvenements(user, serveur));
  if (!acces) return json({ error: "evenements_reserves" }, 403);
  // Un rôle ne donne pas accès aux salons privés que ce membre ne voit pas dans Discord, ni à leurs évènements.
  const lireSalons = () => salonsDuBot(serveur, acces === "admin" ? null : user.id);
  const pourImage = !!message && new URL(req.url).pathname.endsWith("/image");
  const complet = async (e) => ({ ...e, inscrits: classer(e, await getInscrits(serveur, e.message)) });

  if (req.method === "GET" && !message) {
    const [{ bot, salons, onglet = false }, liste, version] = await Promise.all([lireSalons(), listEvenements(serveur), getVersionBot()]);
    const visibles = acces === "admin" ? liste : liste.filter((e) => salons.some((s) => s.id === e.salon));
    return json({ bot, botAJour: version >= VERSION_BOT, ongletPermis: onglet, salons, evenements: await avecOrganisateurs(await Promise.all(visibles.map(complet)), serveur) });
  }

  // Un autre site ne peut pas envoyer de JSON sans pré-vérification CORS ; envoiDuSite() s'occupe du formulaire.
  const type = req.headers.get("content-type") || "";
  if (!["GET", "DELETE"].includes(req.method) && !(pourImage ? envoiDuSite(req) : type.includes("application/json"))) {
    return json({ error: "json_attendu" }, 415);
  }
  const body = ["POST", "PATCH"].includes(req.method) ? (await req.json().catch(() => null)) || {} : {};

  if (req.method === "POST" && !message) {
    const { champs, error } = lireChamps(body);
    if (error) return json({ error }, 400);
    const { bot, salons } = await lireSalons();
    if (bot !== "ok") return json({ error: `bot_${bot}` }, 502);
    // Vérifie aussi que le salon est bien sur ce serveur.
    if (!salons.some((s) => s.id === body.salon)) return json({ error: "evenement_salon" }, 400);

    const equipe = await lireOrganisateurs(body.organisateurs ?? [user.id], serveur, [{ id: user.id, nom: user.name }]);
    if (equipe.error) return json({ error: equipe.error }, 400);

    const evenement = { serveur, salon: body.salon, createur: user.id, ...champs, ...equipe.champs, onglet: body.onglet === true, etat: "ouvert" };
    const res = await botApi("POST", `/channels/${evenement.salon}/messages`, messageEvenement(evenement, VIDE));
    if (!res.ok) return erreurDiscord(res);
    evenement.message = (await res.json()).id;
    try {
      await saveEvenement(evenement);
    } catch (err) {
      await botApi("DELETE", `/channels/${evenement.salon}/messages/${evenement.message}`);
      throw err;
    }
    return json({ evenement: { ...evenement, inscrits: VIDE, discord: await suivreOnglet(evenement) } }, 201);
  }

  const ancien = estId(message) ? await getEvenement(serveur, message) : null;
  if (!ancien || (acces !== "admin" && !(await lireSalons()).salons.some((s) => s.id === ancien.salon))) return json({ error: "evenement_introuvable" }, 404);
  if (req.method === "GET" && !pourImage) {
    const [[evenement], version, onglet] = await Promise.all([complet(ancien).then((e) => avecOrganisateurs([e], serveur)), getVersionBot(), getOnglet(serveur, message)]);
    return json({ evenement: { ...evenement, discord: vueOnglet(onglet) }, botAJour: version >= VERSION_BOT });
  }
  if (!(pourImage ? ["PUT", "DELETE"] : ["PATCH", "DELETE"]).includes(req.method)) return json({ error: "methode" }, 405);
  if (ancien.etat !== "ouvert" || commence(ancien)) return json({ error: "evenement_ferme" }, 409);

  let champs = {};
  if (pourImage) {
    const recu = req.method === "PUT" ? await recevoirImages(req) : { champs: SANS_IMAGES };
    if (recu.error) return json({ error: recu.error }, recu.status);
    champs = recu.champs;
  } else if (req.method === "DELETE") {
    champs.etat = "annule";
  } else {
    const lus = [
      ...(CHAMPS.some((c) => c in body) ? [lireChamps({ places: ancien.places, ...body })] : []),
      ...("onglet" in body ? [{ champs: { onglet: body.onglet === true } }] : []),
      ...("organisateurs" in body ? [await lireOrganisateurs(body.organisateurs, serveur, ancien.organisateurs)] : []),
      ...("ordre" in body ? [lireOrdre(body.ordre, ancien)] : []),
    ];
    const error = lus.length ? lus.find((l) => l.error)?.error : "evenement_vide";
    if (error) return json({ error }, 400);
    champs = Object.assign({}, ...lus.map((l) => l.champs));
  }

  const evenement = { ...ancien, ...champs };
  const { inscrits } = await complet(evenement);
  // Enregistré avant de toucher au message : c'est sa modification qui prévient le bot.
  await saveEvenement(evenement);
  const res = await botApi("PATCH", `/channels/${evenement.salon}/messages/${message}`, messageEvenement(evenement, inscrits));
  if (res.status === 404) {
    // Le message a été supprimé dans Discord.
    evenement.etat = "annule";
    await saveEvenement(evenement);
    await suivreOnglet(evenement);
    if (req.method !== "DELETE" || pourImage) return json({ error: "evenement_supprime" }, 410);
  } else if (!res.ok) {
    await saveEvenement(ancien);
    await effacerImages(champs);
    return erreurDiscord(res);
  }
  if (pourImage) await effacerImages(ancien);
  const [vu] = await avecOrganisateurs([evenement], serveur);
  return json({ evenement: { ...vu, inscrits, discord: await suivreOnglet(evenement) } });
};

export const config = {
  path: ["/api/evenements/:serveur", "/api/evenements/:serveur/:message", "/api/evenements/:serveur/:message/image"],
};
