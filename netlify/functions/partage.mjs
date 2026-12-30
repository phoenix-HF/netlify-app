import { canManageGuild, requireLogin } from "./_lib/admin.mjs";
import { TYPES } from "./_lib/corrections-store.mjs";
import { executeWebhook } from "./_lib/discord.mjs";
import { deleteModele, getModele, saveModele } from "./_lib/partage-store.mjs";
import { getWebhook } from "./_lib/webhooks-store.mjs";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// Partage d'un élément dans un salon Discord connecté (admins du serveur seulement).
// Avec ?type=achievements, GET et PUT concernent le message de base des hauts faits, séparé de celui des autres éléments.
// GET  /api/partage/:serveur   { modele } : message de base du serveur, null s'il n'a jamais été changé
// PUT  /api/partage/:serveur   { texte, titre, message, image } enregistre le message de base, avec ses {variables}
// DELETE /api/partage/:serveur revient au message d'origine
// POST /api/partage/:serveur   { webhook, type, id, texte, titre, message, image } envoie le message, variables déjà remplacées
//      image : nom de l'image dans /data/images, vide pour ne pas en mettre
const DOSSIERS = { mounts: "montures", toys: "jouets", pets: "mascottes", decor: "housing" };
const lienElement = (type, id) => (type === "achievements" ? `/hauts-faits#haut-fait-${id}` : `/${DOSSIERS[type]}/${id}`);
const COULEUR = 0x5865f2;
const MAX = { texte: 2000, titre: 256, message: 4000 }; // limites de Discord (4096 pour le message)

export default async (req, context) => {
  const { user, response } = requireLogin(req);
  if (response) return response;
  const { serveur } = context.params;
  if (!canManageGuild(user, serveur)) return json({ error: "partage_reserve" }, 403);

  const typeModele = new URL(req.url).searchParams.get("type");
  if (req.method === "GET") return json({ modele: await getModele(serveur, typeModele) });
  if (req.method === "DELETE") {
    await deleteModele(serveur, typeModele);
    return json({ ok: true });
  }
  if (req.method !== "PUT" && req.method !== "POST") return json({ error: "methode" }, 405);
  // Un autre site ne peut pas envoyer de JSON sans pré-vérification CORS.
  if (!(req.headers.get("content-type") || "").includes("application/json")) return json({ error: "json_attendu" }, 415);

  const body = (await req.json().catch(() => null)) || {};
  const champs = {};
  for (const [nom, max] of Object.entries(MAX)) {
    champs[nom] = String(body[nom] || "").trim();
    if (champs[nom].length > max) return json({ error: "partage_trop_long" }, 400);
  }
  const { texte, titre, message } = champs;
  if (!titre && !message) return json({ error: "partage_vide" }, 400);

  if (req.method === "PUT") {
    const modele = { ...champs, image: body.image !== false };
    await saveModele(serveur, typeModele, modele);
    return json({ modele });
  }

  const { type, id } = body;
  if (![...TYPES, "achievements"].includes(type) || !Number.isInteger(id) || id < 1) return json({ error: "element_introuvable" }, 404);
  const image = String(body.image || "");
  if (image && !/^((objets|hauts-faits)\/)?[\w-]+$/.test(image)) return json({ error: "element_introuvable" }, 400);

  const webhook = body.webhook ? await getWebhook(String(body.webhook)) : null;
  if (!webhook || webhook.guildId !== serveur) return json({ error: "introuvable" }, 404);

  const { origin } = new URL(req.url);
  const adresse = `${origin}/data/images/${image}.webp`;
  const res = await executeWebhook(webhook, {
    ...(texte && { content: texte }),
    embeds: [{
      ...(titre && { title: titre, url: origin + lienElement(type, id) }),
      ...(message && { description: message }),
      color: COULEUR,
      // Jouets, décorations et hauts faits n'ont qu'une icône de 56 px : en vignette, pas en grand.
      ...(image && (image.includes("/") ? { thumbnail: { url: adresse } } : { image: { url: adresse } })),
    }],
  });
  if (res.status === 404) return json({ error: "webhook_supprime_sur_discord" }, 410);
  if (!res.ok) {
    console.error("Échec partage", res.status, await res.text());
    return json({ error: `discord_${res.status}` }, 502);
  }
  return json({ ok: true });
};

export const config = { path: "/api/partage/:serveur" };
