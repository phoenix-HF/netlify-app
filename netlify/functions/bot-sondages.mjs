import { estId, estLeBot } from "./_lib/evenements.mjs";
import { saveVersionBot } from "./_lib/evenements-store.mjs";
import { getSondage, listSuivis, saveSondage, saveVotes } from "./_lib/sondages-store.mjs";
import { etatDe } from "../../public/sondages-regles.js";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// Réservé au bot du NAS (voir estLeBot).
// GET /api/bot/sondages                 { sondages } publiés, tant que le bot n'a pas mis leur carte à jour une dernière fois
// PUT /api/bot/sondages/:serveur/:id    { votes: [[{ id, nom }…]…], clos, supprime } enregistre les votes. Renvoie { sondage, clos }, ou { sondage: null } s'il n'existe plus.
//   clos : la carte finale est affichée ; refusé si le vote est encore ouvert. supprime : le message n'existe plus dans Discord.
export default async (req, context) => {
  if (!estLeBot(req)) return json({ error: "bot_inconnu" }, 401);
  const { serveur, id } = context.params || {};
  await saveVersionBot(Number(req.headers.get("x-bot-version")) || 1);
  if (!serveur) return req.method === "GET" ? json({ sondages: (await listSuivis()).filter((s) => s.message) }) : json({ error: "methode" }, 405);
  if (req.method !== "PUT") return json({ error: "methode" }, 405);

  const body = (await req.json().catch(() => null)) || {};
  for (let essai = 0; essai < 3; essai++) {
    const lu = estId(serveur) && estId(id) ? await getSondage(serveur, id) : null;
    if (!lu?.sondage.message) return json({ sondage: null });
    const { sondage, etag } = lu;
    if (!essai && !sondage.clos && Array.isArray(body.votes)) {
      await saveVotes(serveur, id, sondage.options.map((_, i) => (Array.isArray(body.votes[i]) ? body.votes[i] : [])
        .filter((v) => estId(v?.id)).map((v) => ({ id: v.id, nom: String(v.nom || "").slice(0, 100) }))));
    }
    const supprime = body.supprime === true && etatDe(sondage) === "en_cours";
    const clos = body.supprime === true || (body.clos === true && etatDe(sondage) !== "en_cours");
    if (!clos || sondage.clos) return json({ sondage, clos: !!sondage.clos });
    const nouveau = { ...sondage, ...(supprime && { etat: "annule" }), clos: true };
    if (await saveSondage(nouveau, etag)) return json({ sondage: nouveau, clos: true });
  }
  return json({ error: "sondage_change" }, 409);
};

export const config = { path: ["/api/bot/sondages", "/api/bot/sondages/:serveur/:id"] };
