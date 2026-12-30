import { canManageGuild, requireLogin } from "./_lib/admin.mjs";
import { estId } from "./_lib/evenements.mjs";
import { getVersionBot } from "./_lib/evenements-store.mjs";
import { refaireMessages } from "./_lib/refaire-messages.mjs";
import { MESSAGES, VARIABLES } from "./_lib/textes.mjs";
import { getTextes, saveTexte } from "./_lib/textes-store.mjs";
import { variablesDe } from "../../public/textes-commun.js";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// Textes des messages du bot, pour les admins du serveur.
// GET /api/textes/:serveur   { messages, variables, textes: { id: texte changé }, botAJour }
// PUT /api/textes/:serveur   { id, texte } enregistre un texte ; texte null : revient à celui d'origine. Renvoie { textes }
const MAX = 1000; // laisse de la place aux variables et aux mentions : un message Discord a 2000 caractères
const VERSION_BOT = 7; // première version du bot qui connaît ces textes

export default async (req, context) => {
  const { user, response } = requireLogin(req);
  if (response) return response;
  const { serveur } = context.params;
  if (!estId(serveur) || !canManageGuild(user, serveur)) return json({ error: "droits_reserves" }, 403);
  if (req.method === "GET") {
    const [textes, version] = await Promise.all([getTextes(serveur), getVersionBot()]);
    return json({ messages: [...MESSAGES.values()], variables: VARIABLES, textes, max: MAX, botAJour: version >= VERSION_BOT });
  }
  if (req.method !== "PUT") return json({ error: "methode" }, 405);
  // Un autre site ne peut pas envoyer de JSON sans pré-vérification CORS.
  if (!(req.headers.get("content-type") || "").includes("application/json")) return json({ error: "json_attendu" }, 415);

  const body = (await req.json().catch(() => null)) || {};
  const message = MESSAGES.get(body.id);
  if (!message) return json({ error: "texte_inconnu" }, 404);
  let texte = null;
  if (body.texte !== null) {
    texte = String(body.texte ?? "").replace(/\r\n?/g, "\n").trim();
    if (!texte) return json({ error: "texte_vide" }, 400);
    if (texte.length > MAX) return json({ error: "texte_trop_long" }, 400);
    const utilisees = variablesDe(texte);
    if (!utilisees.every((v) => message.variables.includes(v))) return json({ error: "texte_variable" }, 400);
    if (message.requise && !utilisees.includes(message.requise)) return json({ error: "texte_requise" }, 400);
    if (texte === message.texte) texte = null; // suivra le texte d'origine s'il change un jour
  }
  const textes = await saveTexte(serveur, message.id, texte);
  if (!textes) return json({ error: "texte_occupe" }, 409);
  if (message.id === "evenement_aide") await refaireMessages(serveur);
  return json({ textes });
};

export const config = { path: "/api/textes/:serveur" };
