import { requireLogin } from "./_lib/admin.mjs";
import { botApi } from "./_lib/discord.mjs";
import { gereInscrits } from "./_lib/droits.mjs";
import { classer, commence, estId, messageEvenement } from "./_lib/evenements.mjs";
import { getEvenement, getInscrits, getVersionBot, saveEvenement } from "./_lib/evenements-store.mjs";
import { codeDiscord } from "./_lib/publication.mjs";
import { reglagesMessages } from "./_lib/textes-store.mjs";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// POST /api/retraits/:serveur/:message   { id } retire cette personne des présents ou de la liste d'attente.
// Ouvert à ceux qui gèrent les évènements, et aux organisateurs pour les leurs. Le bot l'apprend par la modification du message :
// il lui écrit, reprend le rôle Discord et propose la place. La personne peut se réinscrire.
const VERSION_BOT = 10; // un bot plus ancien remettrait la personne
const GARDES = 200; // le bot ne lit que ceux qu'il n'a pas encore appliqués

export default async (req, context) => {
  const { user, response } = requireLogin(req);
  if (response) return response;
  const { serveur, message } = context.params;
  // Un autre site ne peut pas envoyer de JSON sans pré-vérification CORS.
  if (!(req.headers.get("content-type") || "").includes("application/json")) return json({ error: "json_attendu" }, 415);
  const ancien = estId(serveur) && estId(message) ? await getEvenement(serveur, message) : null;
  if (!ancien || !(await gereInscrits(user, ancien))) return json({ error: "evenement_introuvable" }, 404);
  if (ancien.etat !== "ouvert" || commence(ancien)) return json({ error: "evenement_ferme" }, 409);
  if ((await getVersionBot()) < VERSION_BOT) return json({ error: "retrait_bot_ancien" }, 409);

  const { id } = (await req.json().catch(() => null)) || {};
  const recus = await getInscrits(serveur, message);
  const avant = classer(ancien, recus);
  if (![...avant.present, ...avant.attente].some((m) => m.id === id)) return json({ error: "retrait_parti" }, 409);

  const retraits = ancien.retraits || [];
  const numero = Math.max(Date.now(), (retraits.at(-1)?.numero || 0) + 1);
  const evenement = { ...ancien, retraits: [...retraits, { id, numero }].slice(-GARDES) };
  const reglages = await reglagesMessages(serveur);
  // Enregistré avant de toucher au message : c'est sa modification qui prévient le bot.
  await saveEvenement(evenement);
  const res = await botApi("PATCH", `/channels/${evenement.salon}/messages/${message}`, messageEvenement({ ...evenement, ...reglages }, classer(evenement, recus)));
  if (!res.ok) {
    await saveEvenement(ancien);
    return json({ error: await codeDiscord(res) }, 502);
  }
  return json({ ok: true });
};

export const config = { path: "/api/retraits/:serveur/:message", method: "POST" };
