import { requireLogin } from "./_lib/admin.mjs";
import { accesEvenements } from "./_lib/droits.mjs";
import { botApi, salonsDuBot } from "./_lib/discord.mjs";
import { deleteBrouillon, getBrouillon, listBrouillons, nouvelId, saveBrouillon } from "./_lib/brouillons-store.mjs";
import { classer, commence, estId, lireTextes, messageEvenement } from "./_lib/evenements.mjs";
import {
  getEvenement, getInscrits, getOnglet, getVersionBot, listEvenements, saveEvenement, VIDE,
} from "./_lib/evenements-store.mjs";
import { changerImages, effacerImages } from "./_lib/images-evenement.mjs";
import { avecOrganisateurs, lireOrganisateurs } from "./_lib/organisateurs.mjs";
import { lireAvance, SANS_AVANCE } from "./_lib/questions.mjs";
import { effacerOrganisation } from "./_lib/organisation-store.mjs";
import { suivreOnglet, vueOnglet } from "./_lib/onglet-discord.mjs";
import { codeDiscord, enPublication, publier } from "./_lib/publication.mjs";
import { getSalon, retenirSalon } from "./_lib/salon-evenements.mjs";
import { getSemaine } from "./_lib/semaine-store.mjs";
import { envoiDuSite } from "./_lib/images.mjs";
import { rediger } from "./_lib/textes.mjs";
import { getTextes, reglagesMessages } from "./_lib/textes-store.mjs";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// Évènements d'un serveur Discord, pour ses admins et les rôles choisis. Un évènement commence en brouillon, invisible dans Discord.
// Il est publié sur demande, ou à l'heure prévue (publier-evenements.mjs). Le site publie et modifie le message avec le compte du bot ;
// le bot du NAS le voit passer, prend l'évènement en charge et renvoie les inscrits (voir bot-evenements.mjs).
// GET    /api/evenements/:serveur                  { bot, botAJour, ongletPermis, suivi, salon, semaine, evenements, aide }
//   aide : la ligne sous un évènement dans Discord, pour l'aperçu
//   suivi : { roles, fils } : le bot a la permission sur le serveur ; filsSalon : aussi dans le salon des évènements
//   salon : { id, nom, prive }, celui de tous les évènements du serveur ; null s'il reste à choisir, ou si ce membre ne le voit pas
// POST   /api/evenements/:serveur                  { titre, description, debut, fin, places, questions, quotas, faction, onglet, organisateurs, publierLe } crée un brouillon
//   publierLe : heure de publication, en secondes ; null : pas de publication automatique
//   questions, quotas, faction : le paramétrage avancé, voir lireAvance() dans questions.mjs
//   organisateurs : [id…] de membres du serveur ; sans ce champ, celui qui crée l'évènement
// GET    /api/evenements/:serveur/:message         { evenement, botAJour, aide } ; evenement.discord : { id, erreur } dans l'onglet « Évènements »
//   { publie: ID du message } si c'était un brouillon, publié depuis
// PATCH  /api/evenements/:serveur/:message         { titre, description, debut, fin, places, questions, quotas, faction } et/ou { ordre: [id…] } et/ou { onglet: true | false } et/ou { organisateurs: [id…] }
//   brouillon : pas d'ordre, mais { publierLe }
// DELETE /api/evenements/:serveur/:message         annule, ou efface un brouillon
// POST   /api/evenements/:serveur/:message/publier publie un brouillon tout de suite ; { evenement }, ou { publie } s'il l'était déjà
// PUT    /api/evenements/:serveur/:message/image   formulaire { image, couverture, carre, composition }, avec seulement les images qui changent
// DELETE /api/evenements/:serveur/:message/image   retire les trois ; avec ?format=image, couverture ou carre : celle-là seulement
//   image : celle du message dans le salon. couverture : la même au format des évènements Discord (5:2). carre : celle du planning de la semaine.
//   composition : ce que l'éditeur du site relit pour modifier l'image plus tard ; { image, couverture, carre }, sans celles envoyées toutes faites.
const CHAMPS = ["titre", "description", "debut", "fin", "places", ...Object.keys(SANS_AVANCE)];
const DUREE_MAX = 24 * 3600; // le site demande une heure de fin, pas une date
const VERSION_BOT = 12; // première version du bot qui connaît toutes les nouveautés du site

function lireChamps(body) {
  const { champs, error } = lireTextes(body);
  if (error) return { error };
  const { debut, fin } = body; // en secondes
  if (!Number.isInteger(debut) || debut > 4e9) return { error: "evenement_date" };
  if (commence({ debut })) return { error: "evenement_passe" };
  if (!Number.isInteger(fin) || fin <= debut || fin > debut + DUREE_MAX) return { error: "evenement_fin" };
  const avance = lireAvance(body); // avec des places par rôle, il donne aussi le maximum
  if (avance.error) return avance;
  return { champs: { ...champs, debut, fin, ...avance.champs } };
}

// Un changement sans ces champs les garde. Une page ouverte avant leur arrivée ne les envoie pas.
const reglagesDe = ({ places, questions, quotas, faction }) => ({ places, questions, quotas, faction });

function lireOrdre(ids, ancien) {
  if (!Array.isArray(ids) || ids.length > 2000 || !ids.every(estId)) return { error: "evenement_ordre" };
  // Toujours plus grand que le précédent : le bot n'applique que les classements plus récents que le sien.
  return { champs: { ordre: { numero: Math.max(Date.now(), (ancien.ordre?.numero || 0) + 1), ids: [...new Set(ids)] } } };
}

// L'heure de publication d'un brouillon. Une heure déjà enregistrée peut être passée, si Discord a refusé la publication.
function lirePublication({ publierLe = null }, debut, ancienne = null) {
  if (publierLe === null) return { champs: { publierLe } };
  if (!Number.isInteger(publierLe) || publierLe > 4e9) return { error: "publication_date" };
  if (publierLe >= debut) return { error: "publication_tardive" };
  if (publierLe !== ancienne && publierLe * 1000 <= Date.now()) return { error: "publication_passee" };
  return { champs: { publierLe } };
}

const lireAide = async (serveur) => rediger("evenement_aide", await getTextes(serveur));

const vueBrouillon = ({ enPublication: verrou, ...b }) => ({ ...b, inscrits: classer(b, VIDE), discord: vueOnglet() });

// Ce qui ne touche que le site : rien n'est encore dans Discord.
async function gererBrouillon(req, { brouillon, etag }, { body, pourImage, pourPublier, version }) {
  const { serveur, message, publie } = brouillon;
  if (publie) return req.method === "GET" || pourPublier ? json({ publie }) : json({ error: "deja_publie" }, 409);
  const montrer = async (b) => json({ evenement: vueBrouillon((await avecOrganisateurs([b], serveur))[0]), botAJour: version >= VERSION_BOT, ...(req.method === "GET" && { aide: await lireAide(serveur) }) });
  if (req.method === "GET") return montrer(brouillon);
  if (pourPublier) {
    const { error, status, ...fait } = await publier(serveur, message);
    if (error) return json({ error }, status);
    return json(fait.publie ? fait : { evenement: { ...fait.evenement, inscrits: classer(fait.evenement, VIDE), discord: fait.discord } });
  }
  if (enPublication(brouillon)) return json({ error: "publication_en_cours" }, 409);
  if (req.method === "DELETE" && !pourImage) {
    if (!(await deleteBrouillon(brouillon, etag))) return json({ error: "evenement_change" }, 409);
    await Promise.all([effacerImages(brouillon), effacerOrganisation(brouillon)]);
    return json({ ok: true });
  }

  let champs;
  if (pourImage) {
    const recu = await changerImages(req, brouillon);
    if (recu.error) return json({ error: recu.error }, recu.status);
    champs = recu.champs;
  } else {
    const lus = [
      ...(CHAMPS.some((c) => c in body) ? [lireChamps({ ...reglagesDe(brouillon), ...body })] : []),
      ...("onglet" in body ? [{ champs: { onglet: body.onglet === true } }] : []),
      ...("organisateurs" in body ? [await lireOrganisateurs(body.organisateurs, serveur, brouillon.organisateurs)] : []),
    ];
    const debut = lus[0]?.champs?.debut ?? brouillon.debut;
    // Vérifiée aussi quand seule la date de l'évènement change.
    lus.push(lirePublication({ publierLe: brouillon.publierLe, ...body }, debut, brouillon.publierLe));
    const error = lus.find((l) => l.error)?.error;
    if (error) return json({ error }, 400);
    champs = Object.assign({ erreur: null }, ...lus.map((l) => l.champs));
  }
  const nouveau = { ...brouillon, ...champs };
  if (!(await saveBrouillon(nouveau, etag))) {
    if (pourImage) await effacerImages(champs);
    return json({ error: "evenement_change" }, 409);
  }
  if (pourImage) await effacerImages(brouillon, nouveau);
  return montrer(nouveau);
}

export default async (req, context) => {
  const { user, response } = requireLogin(req);
  if (response) return response;
  const { serveur, message } = context.params;
  const acces = estId(serveur) && (await accesEvenements(user, serveur));
  if (!acces) return json({ error: "evenements_reserves" }, 403);
  // Un rôle ne donne pas accès aux salons privés que ce membre ne voit pas dans Discord, ni à leurs évènements.
  const lireSalons = () => salonsDuBot(serveur, acces === "admin" ? null : user.id);
  const { pathname } = new URL(req.url);
  const pourImage = !!message && pathname.endsWith("/image");
  const pourPublier = !!message && pathname.endsWith("/publier");
  const complet = async (e) => ({ ...e, inscrits: classer(e, await getInscrits(serveur, e.message)) });

  if (req.method === "GET" && !message) {
    const [{ bot, salons, onglet = false, suivi = {} }, publies, brouillons, version, idSalon, semaine, aide] = await Promise.all([lireSalons(), listEvenements(serveur), listBrouillons(serveur), getVersionBot(), getSalon(serveur), getSemaine(serveur), lireAide(serveur)]);
    const liste = [...brouillons, ...publies];
    const visibles = acces === "admin" ? liste : liste.filter((e) => salons.some((s) => s.id === e.salon));
    const salon = salons.find((s) => s.id === idSalon) || null;
    return json({ bot, botAJour: version >= VERSION_BOT, ongletPermis: onglet, suivi: { ...suivi, filsSalon: !!salon?.fils }, salon, semaine, aide, evenements: await avecOrganisateurs(await Promise.all(visibles.map((e) => (e.etat === "brouillon" ? vueBrouillon(e) : complet(e)))), serveur) });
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
    const publication = lirePublication(body, champs.debut);
    if (publication.error) return json({ error: publication.error }, 400);
    const [{ bot, salons }, salon] = await Promise.all([lireSalons(), getSalon(serveur)]);
    if (bot !== "ok") return json({ error: `bot_${bot}` }, 502);
    if (!salons.some((s) => s.id === salon)) return json({ error: "salon_a_choisir" }, 409);

    const equipe = await lireOrganisateurs(body.organisateurs ?? [user.id], serveur, [{ id: user.id, nom: user.name }]);
    if (equipe.error) return json({ error: equipe.error }, 400);

    const brouillon = {
      serveur, message: nouvelId(), salon, createur: user.id, ...champs, ...equipe.champs, ...publication.champs,
      onglet: body.onglet === true, etat: "brouillon",
    };
    if (!(await saveBrouillon(brouillon))) return json({ error: "evenement_change" }, 409);
    await retenirSalon(serveur, salon);
    return json({ evenement: vueBrouillon(brouillon) }, 201);
  }

  const lu = estId(message) ? await getBrouillon(serveur, message) : null;
  const ancien = lu ? lu.brouillon : estId(message) ? await getEvenement(serveur, message) : null;
  if (!ancien || (acces !== "admin" && !(await lireSalons()).salons.some((s) => s.id === ancien.salon))) return json({ error: "evenement_introuvable" }, 404);
  const methodes = pourImage ? ["PUT", "DELETE"] : pourPublier ? ["POST"] : ["GET", "PATCH", "DELETE"];
  if (!methodes.includes(req.method)) return json({ error: "methode" }, 405);
  if (lu) return gererBrouillon(req, lu, { body, pourImage, pourPublier, version: await getVersionBot() });
  if (pourPublier) return json({ publie: message });
  if (req.method === "GET") {
    const [[evenement], version, onglet, aide] = await Promise.all([complet(ancien).then((e) => avecOrganisateurs([e], serveur)), getVersionBot(), getOnglet(serveur, message), lireAide(serveur)]);
    return json({ evenement: { ...evenement, discord: vueOnglet(onglet) }, botAJour: version >= VERSION_BOT, aide });
  }
  if (ancien.etat !== "ouvert" || commence(ancien)) return json({ error: "evenement_ferme" }, 409);

  let champs = {};
  if (pourImage) {
    const recu = await changerImages(req, ancien);
    if (recu.error) return json({ error: recu.error }, recu.status);
    champs = recu.champs;
  } else if (req.method === "DELETE") {
    champs.etat = "annule";
  } else {
    const lus = [
      ...(CHAMPS.some((c) => c in body) ? [lireChamps({ ...reglagesDe(ancien), ...body })] : []),
      ...("onglet" in body ? [{ champs: { onglet: body.onglet === true } }] : []),
      ...("organisateurs" in body ? [await lireOrganisateurs(body.organisateurs, serveur, ancien.organisateurs)] : []),
      ...("ordre" in body ? [lireOrdre(body.ordre, ancien)] : []),
    ];
    const error = lus.length ? lus.find((l) => l.error)?.error : "evenement_vide";
    if (error) return json({ error }, 400);
    champs = Object.assign({}, ...lus.map((l) => l.champs));
  }

  const evenement = { ...ancien, ...champs };
  const [{ inscrits }, reglages] = await Promise.all([complet(evenement), reglagesMessages(serveur)]);
  // Enregistré avant de toucher au message : c'est sa modification qui prévient le bot.
  await saveEvenement(evenement);
  const res = await botApi("PATCH", `/channels/${evenement.salon}/messages/${message}`, messageEvenement({ ...evenement, ...reglages }, inscrits));
  if (res.status === 404) {
    // Le message a été supprimé dans Discord.
    evenement.etat = "annule";
    await saveEvenement(evenement);
    await suivreOnglet(evenement);
    if (req.method !== "DELETE" || pourImage) return json({ error: "evenement_supprime" }, 410);
  } else if (!res.ok) {
    await saveEvenement(ancien);
    await effacerImages(champs);
    return json({ error: await codeDiscord(res) }, 502);
  }
  if (pourImage) await effacerImages(ancien, evenement);
  const [vu] = await avecOrganisateurs([evenement], serveur);
  return json({ evenement: { ...vu, inscrits, discord: await suivreOnglet(evenement) } });
};

export const config = {
  path: ["/api/evenements/:serveur", "/api/evenements/:serveur/:message", "/api/evenements/:serveur/:message/image",
    "/api/evenements/:serveur/:message/publier"],
};
