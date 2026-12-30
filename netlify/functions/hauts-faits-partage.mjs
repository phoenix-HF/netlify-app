import { fileURLToPath } from "node:url";
import { canManageGuild, guildRole, requireLogin } from "./_lib/admin.mjs";
import { getAccount } from "./_lib/battlenet-store.mjs";
import { executeWebhook } from "./_lib/discord.mjs";
import { imageHautsFaits } from "./_lib/image-hauts-faits.mjs";
import { getDernierPartage, getSalonJoueurs, saveDernierPartage, saveSalonJoueurs } from "./_lib/partage-store.mjs";
import { rediger } from "./_lib/textes.mjs";
import { getTextes } from "./_lib/textes-store.mjs";
import { getWebhook } from "./_lib/webhooks-store.mjs";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// Partage par un joueur de ses derniers hauts faits, en image. Le joueur ne choisit pas le texte (les admins, si) : tous les membres peuvent partager.
// GET  /api/hauts-faits/image?ids=6,7        l'image (PNG), pour l'aperçu et le téléchargement
// GET  /api/hauts-faits/partage/:serveur     { salon: { id, nom } } : là où vont les partages, null si les admins n'ont rien choisi
// PUT  /api/hauts-faits/partage/:serveur     { salon } choisit ce salon, vide pour fermer les partages (admins du serveur)
// POST /api/hauts-faits/partage/:serveur     { ids } envoie l'image dans ce salon (membres et admins du serveur)
// Chemin calculé ici et pas dans _lib : Netlify fond les modules de _lib dans ce fichier, qui garde sa place.
const POLICE = fileURLToPath(new URL("./_assets/Marcellus-Regular.ttf", import.meta.url));
const DERNIERS = 5; // comme sur la page des hauts faits
const ATTENTE_MS = 2 * 60 * 1000; // entre deux partages d'un même joueur

let catalogue = null; // gardé en mémoire : un déploiement relance la fonction, donc relit le fichier
async function lireCatalogue(origin) {
  if (!catalogue) {
    const res = await fetch(`${origin}/data/achievements.json`);
    if (!res.ok) throw new Error(`Catalogue des hauts faits : http_${res.status}`);
    catalogue = new Map((await res.json()).items.map((i) => [i.id, i]));
  }
  return catalogue;
}

async function lireIcone(origin, image) {
  const res = image && await fetch(`${origin}/data/images/${image}.webp`).catch(() => null);
  return res?.ok ? Buffer.from(await res.arrayBuffer()) : null;
}

// Les hauts faits demandés, seulement parmi les derniers du joueur. Renvoie { choisis } ou { error, status }.
async function choisir(user, ids, origin) {
  const account = await getAccount(user.id);
  if (!account) return { error: "battlenet_non_relie", status: 404 };
  const derniers = (account.achievements?.items || []).slice(0, DERNIERS); // du plus récent au plus ancien
  const retenus = derniers.filter((h) => ids.includes(h.id));
  if (!retenus.length) return { error: "haut_fait_a_choisir", status: 400 };
  const connus = await lireCatalogue(origin);
  return {
    choisis: await Promise.all(retenus.map(async ({ id, name }) => {
      const fiche = connus.get(id);
      return { name: fiche?.name || name || `Haut fait n° ${id}`, points: fiche?.points || 0, icone: await lireIcone(origin, fiche?.image) };
    })),
  };
}

const sansStyle = (texte) => texte.replace(/[\\*_~`|<>@#[\]()]/g, "\\$&");

async function salonDe(serveur) {
  const id = await getSalonJoueurs(serveur);
  const webhook = id && await getWebhook(id);
  return webhook && webhook.guildId === serveur ? webhook : null;
}

export default async (req, context) => {
  const { user, response } = requireLogin(req);
  if (response) return response;
  const { origin, searchParams, pathname } = new URL(req.url);

  if (pathname === "/api/hauts-faits/image") {
    if (req.method !== "GET") return json({ error: "methode" }, 405);
    const { choisis, error, status } = await choisir(user, (searchParams.get("ids") || "").split(",").map(Number), origin);
    if (error) return json({ error }, status);
    return new Response(await imageHautsFaits(choisis, POLICE), { headers: { "Content-Type": "image/png", "Cache-Control": "no-store" } });
  }

  const { serveur } = context.params;
  if (!guildRole(user, serveur)) return json({ error: "serveur_inconnu" }, 403);
  if (req.method === "GET") {
    const salon = await salonDe(serveur);
    return json({ salon: salon && { id: salon.id, nom: salon.label || (salon.channelName ? `#${salon.channelName}` : `Salon ${salon.channelId}`) } });
  }
  if (req.method !== "PUT" && req.method !== "POST") return json({ error: "methode" }, 405);
  // Un autre site ne peut pas envoyer de JSON sans pré-vérification CORS.
  if (!(req.headers.get("content-type") || "").includes("application/json")) return json({ error: "json_attendu" }, 415);
  const body = (await req.json().catch(() => null)) || {};

  if (req.method === "PUT") {
    if (!canManageGuild(user, serveur)) return json({ error: "partage_reserve" }, 403);
    const id = String(body.salon || "");
    if (id && (await getWebhook(id))?.guildId !== serveur) return json({ error: "introuvable" }, 404);
    await saveSalonJoueurs(serveur, id);
    return json({ ok: true });
  }

  const webhook = await salonDe(serveur);
  if (!webhook) return json({ error: "partage_ferme" }, 409);
  if (Date.now() - await getDernierPartage(user.id) < ATTENTE_MS) return json({ error: "partage_trop_rapide" }, 429);
  const { choisis, error, status } = await choisir(user, Array.isArray(body.ids) ? body.ids : [], origin);
  if (error) return json({ error }, status);

  const res = await executeWebhook(webhook, {
    content: rediger("partage_joueur", await getTextes(serveur), {
      pseudo: sansStyle(user.name), hauts_faits: choisis.length > 1 ? "ses derniers hauts faits" : "son haut fait",
    }),
    allowed_mentions: { parse: [] }, // un pseudo ne doit prévenir personne
    attachments: [{ id: 0, description: choisis.map((h) => h.name).join(", ").slice(0, 1000) }],
  }, { nom: "hauts-faits.png", type: "image/png", contenu: await imageHautsFaits(choisis, POLICE) });
  if (res.status === 404) return json({ error: "webhook_supprime_sur_discord" }, 410);
  if (!res.ok) {
    console.error("Échec partage hauts faits", res.status, await res.text());
    return json({ error: `discord_${res.status}` }, 502);
  }
  await saveDernierPartage(user.id);
  return json({ ok: true });
};

export const config = { path: ["/api/hauts-faits/image", "/api/hauts-faits/partage/:serveur"] };
