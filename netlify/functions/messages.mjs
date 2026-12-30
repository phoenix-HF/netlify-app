import { guildRole, requireLogin } from "./_lib/admin.mjs";
import { salonsDuBot } from "./_lib/discord.mjs";
import { accesEvenements } from "./_lib/droits.mjs";
import { classer, commence, ecrireHeure, ecrireMoment, estId, finDe } from "./_lib/evenements.mjs";
import { getEvenement, getInscrits, listEvenements } from "./_lib/evenements-store.mjs";
import { enClair, envoyerMp } from "./_lib/mp.mjs";
import { rediger } from "./_lib/textes.mjs";
import { reglagesMessages } from "./_lib/textes-store.mjs";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// Messages privés aux inscrits d'un évènement publié. Ouvert à ceux qui gèrent les évènements, et aux organisateurs
// pour leurs évènements : c'est leur seul droit ici, ils ne peuvent rien modifier.
// GET  /api/messages/:serveur            { evenements } organisés par ce membre, pas encore finis
// GET  /api/messages/:serveur/:message   { evenement } avec ses inscrits, en lecture seule
// POST /api/messages/:serveur/:message   { type: "rappel" | "perso", texte, ids } écrit à ces inscrits ; { echecs: [{ id, raison }] }
//   Le navigateur envoie les destinataires par petits groupes : Netlify limite la durée d'un appel, et l'avancement se voit.
const PAR_APPEL = 5;
const TEXTE_MAX = 1400; // le message entier doit tenir en 2000 caractères
const MESSAGE_MAX = 2000;
const PAUSE_MS = 400;

const organise = (user, e) => (e.organisateurs ? e.organisateurs.some((o) => o.id === user.id) : e.createur === user.id);

async function peutEcrire(user, e) {
  if (!guildRole(user, e.serveur)) return false;
  if (organise(user, e)) return true;
  const acces = await accesEvenements(user, e.serveur);
  if (acces !== "role") return acces === "admin";
  return (await salonsDuBot(e.serveur, user.id)).salons.some((s) => s.id === e.salon);
}

// Le modèle du serveur, rempli pour un destinataire. Même « heure » que ecrire_heure() dans bot/dates.py.
function composer({ type, texte }, e, user, enAttente) {
  const quand = {
    titre: enClair(e.titre), date: ecrireMoment(e), heure: ecrireHeure(e.debut, e.fuseau),
    lien: `https://discord.com/channels/${e.serveur}/${e.salon}/${e.message}`,
  };
  if (type === "perso") return rediger("mp_envoi_perso", e.textes, { ...quand, expediteur: enClair(user.name), message: texte });
  return rediger("mp_envoi_rappel", e.textes, { ...quand, attente: enAttente ? "Tu es en liste d'attente." : "" });
}

export default async (req, context) => {
  const { user, response } = requireLogin(req);
  if (response) return response;
  const { serveur, message } = context.params;
  if (!estId(serveur) || !guildRole(user, serveur)) return json({ error: "evenement_introuvable" }, 404);

  if (!message) {
    if (req.method !== "GET") return json({ error: "methode" }, 405);
    const miens = (await listEvenements(serveur)).filter((e) => organise(user, e) && e.etat === "ouvert" && finDe(e) * 1000 > Date.now());
    return json({ evenements: miens.sort((a, b) => a.debut - b.debut).map(({ message: id, titre, debut, fin }) => ({ message: id, titre, debut, fin })) });
  }

  const e = estId(message) ? await getEvenement(serveur, message) : null;
  if (!e || !(await peutEcrire(user, e))) return json({ error: "evenement_introuvable" }, 404);
  const inscrits = classer(e, await getInscrits(serveur, message));
  if (req.method === "GET") {
    const { salon, titre, debut, fin, etat, places, questions = [], quotas = null, faction = null } = e;
    return json({ evenement: { serveur, message, salon, titre, debut, fin, etat, places, questions, quotas, faction, inscrits } });
  }
  if (req.method !== "POST") return json({ error: "methode" }, 405);
  // Un autre site ne peut pas envoyer de JSON sans pré-vérification CORS.
  if (!(req.headers.get("content-type") || "").includes("application/json")) return json({ error: "json_attendu" }, 415);

  const body = (await req.json().catch(() => null)) || {};
  const { type, ids } = body;
  const texte = String(body.texte || "").trim();
  if (!["rappel", "perso"].includes(type) || !Array.isArray(ids) || !ids.length || ids.length > PAR_APPEL) return json({ error: "mp_invalide" }, 400);
  if (type === "perso" && !texte) return json({ error: "mp_vide" }, 400);
  if (texte.length > TEXTE_MAX) return json({ error: "mp_trop_long" }, 400);
  if (type === "rappel" && (e.etat !== "ouvert" || commence(e))) return json({ error: "evenement_ferme" }, 409);

  const echecs = [];
  const aEcrire = { ...e, ...(await reglagesMessages(serveur)) };
  // Vérifié avant le premier envoi : tous les messages d'un appel ont presque la même longueur.
  if (composer({ type, texte }, aEcrire, user, true).length > MESSAGE_MAX) return json({ error: "mp_trop_long" }, 400);
  let ralentir = false;
  for (const [i, id] of [...new Set(ids)].entries()) {
    const enAttente = inscrits.attente.some((m) => m.id === id);
    // Seulement des inscrits : ce bouton n'écrit pas à n'importe qui.
    if (!enAttente && ![...inscrits.present, ...inscrits.incomplet].some((m) => m.id === id)) { echecs.push({ id, raison: "parti" }); continue; }
    if (ralentir) { echecs.push({ id, raison: "attente" }); continue; }
    if (i) await new Promise((suite) => setTimeout(suite, PAUSE_MS));
    const raison = await envoyerMp(id, composer({ type, texte }, aEcrire, user, enAttente));
    if (raison) echecs.push({ id, raison });
    ralentir = raison === "attente";
  }
  return json({ echecs });
};

export const config = { path: ["/api/messages/:serveur", "/api/messages/:serveur/:message"] };
