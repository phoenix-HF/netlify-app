import { isConfigured } from "./_lib/battlenet.mjs";
import { getAccount } from "./_lib/battlenet-store.mjs";
import { noterCompte } from "./_lib/comptes-store.mjs";
import { estId, estLeBot } from "./_lib/evenements.mjs";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// Réservé au bot du NAS (voir estLeBot).
// PUT /api/bot/comptes/:membre   { nom } : ce membre vient de s'inscrire à un évènement, son compte est créé s'il n'en a pas.
//     Renvoie { proposer } : true si le bot doit lui proposer de relier Battle.net, une seule fois par personne.
export default async (req, context) => {
  if (!estLeBot(req)) return json({ error: "bot_inconnu" }, 401);
  if (req.method !== "PUT") return json({ error: "methode" }, 405);
  const { membre } = context.params;
  if (!estId(membre)) return json({ error: "membre_invalide" }, 400);
  const nom = String((await req.json().catch(() => null))?.nom || "").slice(0, 100);
  const proposer = isConfigured() && !(await getAccount(membre));
  const { propose } = await noterCompte(membre, { nom, origine: "evenement", proposer });
  return json({ proposer: propose });
};

export const config = { path: "/api/bot/comptes/:membre" };
