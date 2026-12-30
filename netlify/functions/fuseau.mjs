import { canManageGuild, guildRole, requireLogin } from "./_lib/admin.mjs";
import { botApi } from "./_lib/discord.mjs";
import { classer, commence, estId, messageEvenement } from "./_lib/evenements.mjs";
import { getInscrits, listEvenements } from "./_lib/evenements-store.mjs";
import { FUSEAUX, getFuseau, saveFuseau } from "./_lib/fuseaux.mjs";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// GET /api/fuseau/:serveur   { fuseau, nom, choix: { fuseau: nom } }, pour tous les membres
// PUT /api/fuseau/:serveur   { fuseau }, pour les admins
export default async (req, context) => {
  const { user, response } = requireLogin(req);
  if (response) return response;
  const { serveur } = context.params;
  if (!estId(serveur) || !guildRole(user, serveur)) return json({ error: "serveur_inconnu" }, 403);
  const montrer = (fuseau) => json({ fuseau, nom: FUSEAUX[fuseau], choix: FUSEAUX });
  if (req.method === "GET") return montrer(await getFuseau(serveur));
  if (req.method !== "PUT") return json({ error: "methode" }, 405);
  if (!canManageGuild(user, serveur)) return json({ error: "droits_reserves" }, 403);
  // Un autre site ne peut pas envoyer de JSON sans pré-vérification CORS.
  if (!(req.headers.get("content-type") || "").includes("application/json")) return json({ error: "json_attendu" }, 415);
  const { fuseau } = (await req.json().catch(() => null)) || {};
  if (typeof fuseau !== "string" || !Object.hasOwn(FUSEAUX, fuseau)) return json({ error: "fuseau_inconnu" }, 400);
  if (fuseau !== (await getFuseau(serveur))) {
    await saveFuseau(serveur, fuseau);
    await refaireMessages(serveur, fuseau);
  }
  return montrer(fuseau);
};

// Les heures écrites dans Discord suivent. Discord n'accepte que quelques modifications d'affilée dans un salon :
// le site refait les messages des prochains évènements, et le bot, prévenu par ces changements, refait tous les autres.
const PAR_LE_SITE = 4;
async function refaireMessages(serveur, fuseau) {
  const prochains = (await listEvenements(serveur)).filter((e) => e.etat === "ouvert" && !commence(e))
    .sort((a, b) => a.debut - b.debut).slice(0, PAR_LE_SITE);
  await Promise.all(prochains.map(async (e) => {
    const contenu = messageEvenement({ ...e, fuseau }, classer(e, await getInscrits(serveur, e.message)));
    const res = await botApi("PATCH", `/channels/${e.salon}/messages/${e.message}`, contenu).catch(() => null);
    if (!res?.ok) console.error("Message non refait après un changement de fuseau", e.message, res?.status);
  }));
}

export const config = { path: "/api/fuseau/:serveur" };
