import { canManageGuild, requireLogin } from "./_lib/admin.mjs";
import { botApi, salonsDuBot } from "./_lib/discord.mjs";
import { commence, estId, MAX, messageEvenement } from "./_lib/evenements.mjs";
import { getEvenement, getInscrits, listEvenements, saveEvenement, VIDE } from "./_lib/evenements-store.mjs";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// Évènements d'un serveur Discord, pour ses admins. Le site publie et modifie le message avec le compte du bot ;
// le bot du NAS le voit passer, prend l'évènement en charge et renvoie les inscrits (voir bot-evenements.mjs).
// GET    /api/evenements/:serveur            { bot, salons, evenements }
// POST   /api/evenements/:serveur            { titre, description, debut, salon } publie
// PATCH  /api/evenements/:serveur/:message   { titre, description, debut } modifie
// DELETE /api/evenements/:serveur/:message   annule
function lireChamps(body) {
  const titre = String(body.titre || "").trim();
  const description = String(body.description || "").trim();
  const debut = body.debut; // secondes
  if (!titre) return { error: "evenement_sans_titre" };
  if (titre.length > MAX.titre || description.length > MAX.description) return { error: "evenement_trop_long" };
  if (!Number.isInteger(debut) || debut > 4e9) return { error: "evenement_date" };
  if (commence({ debut })) return { error: "evenement_passe" };
  return { champs: { titre, description, debut } };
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
  if (!estId(serveur) || !canManageGuild(user, serveur)) return json({ error: "evenements_reserves" }, 403);

  if (req.method === "GET" && !message) {
    const [{ bot, salons }, liste] = await Promise.all([salonsDuBot(serveur), listEvenements(serveur)]);
    const evenements = await Promise.all(liste.map(async (e) => ({ ...e, inscrits: await getInscrits(serveur, e.message) })));
    return json({ bot, salons, evenements });
  }

  // Un autre site ne peut pas envoyer de JSON sans pré-vérification CORS.
  if (req.method !== "DELETE" && !(req.headers.get("content-type") || "").includes("application/json")) {
    return json({ error: "json_attendu" }, 415);
  }
  const body = req.method === "DELETE" ? {} : (await req.json().catch(() => null)) || {};

  if (req.method === "POST" && !message) {
    const { champs, error } = lireChamps(body);
    if (error) return json({ error }, 400);
    const { bot, salons } = await salonsDuBot(serveur);
    if (bot !== "ok") return json({ error: `bot_${bot}` }, 502);
    // Vérifie aussi que le salon est bien sur ce serveur.
    if (!salons.some((s) => s.id === body.salon)) return json({ error: "evenement_salon" }, 400);

    const evenement = { serveur, salon: body.salon, createur: user.id, ...champs, etat: "ouvert" };
    const res = await botApi("POST", `/channels/${evenement.salon}/messages`, messageEvenement(evenement, VIDE));
    if (!res.ok) return erreurDiscord(res);
    evenement.message = (await res.json()).id;
    try {
      await saveEvenement(evenement);
    } catch (err) {
      await botApi("DELETE", `/channels/${evenement.salon}/messages/${evenement.message}`);
      throw err;
    }
    return json({ evenement: { ...evenement, inscrits: VIDE } }, 201);
  }

  const ancien = estId(message) ? await getEvenement(serveur, message) : null;
  if (!ancien) return json({ error: "evenement_introuvable" }, 404);
  if (req.method !== "PATCH" && req.method !== "DELETE") return json({ error: "methode" }, 405);
  if (ancien.etat !== "ouvert" || commence(ancien)) return json({ error: "evenement_ferme" }, 409);

  const { champs, error } = req.method === "DELETE" ? { champs: { etat: "annule" } } : lireChamps(body);
  if (error) return json({ error }, 400);
  const evenement = { ...ancien, ...champs };
  const inscrits = await getInscrits(serveur, message);
  // Enregistré avant de toucher au message : c'est sa modification qui prévient le bot.
  await saveEvenement(evenement);
  const res = await botApi("PATCH", `/channels/${evenement.salon}/messages/${message}`, messageEvenement(evenement, inscrits));
  if (res.status === 404) {
    // Le message a été supprimé dans Discord.
    await saveEvenement({ ...evenement, etat: "annule" });
    if (req.method === "PATCH") return json({ error: "evenement_supprime" }, 410);
  } else if (!res.ok) {
    await saveEvenement(ancien);
    return erreurDiscord(res);
  }
  return json({ evenement: { ...evenement, inscrits } });
};

export const config = { path: ["/api/evenements/:serveur", "/api/evenements/:serveur/:message"] };
