import { canManageGuild, guildRole, requireLogin } from "./_lib/admin.mjs";
import { botSurServeur, channelName, deleteWebhook, executeWebhook } from "./_lib/discord.mjs";
import { getWebhook, listWebhooks, publicWebhook, removeWebhook, saveWebhook } from "./_lib/webhooks-store.mjs";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// GET    /api/webhooks?serveur=ID     liste des salons connectés (membres et admins du serveur)
// PATCH  /api/webhooks/:id            { label } renomme          (admins du serveur)
// DELETE /api/webhooks/:id            supprime, aussi sur Discord (admins du serveur)
// POST   /api/webhooks/:id/send       { content } envoie un message (admins du serveur)
export default async (req, context) => {
  const { user, response } = requireLogin(req);
  if (response) return response;

  const { id, action } = context.params || {};

  if (!id) {
    if (req.method !== "GET") return json({ error: "methode" }, 405);
    const guildId = new URL(req.url).searchParams.get("serveur");
    const role = guildRole(user, guildId);
    if (!role) return json({ error: "serveur_inconnu" }, 404);
    const webhooks = (await listWebhooks()).filter((w) => w.guildId === guildId);

    // Noms des salons lus par le bot. Un refus (403) veut dire soit que le bot n'est pas sur le serveur,
    // soit qu'il est dessus mais ne voit pas ce salon (salon privé) : on demande à Discord s'il est sur
    // le serveur pour faire la différence. Le dernier nom connu est gardé si le nom ne peut pas être lu.
    const results = await Promise.all(webhooks.map((w) => channelName(w.channelId)));
    let bot = ["non_configure", "jeton"].find((s) => results.some((r) => r.status === s)) || "ok";
    if (bot === "ok" && results.some((r) => r.status === "invisible")) {
      const present = await botSurServeur(guildId);
      if (present === false) bot = "absent";
      else if (present === null) bot = "erreur";
    }
    await Promise.all(webhooks.map((w, i) => {
      const { name } = results[i];
      if (!name || name === w.channelName) return null;
      w.channelName = name;
      return saveWebhook(w);
    }));
    // acces, quand le bot est sur le serveur : "invisible" (il ne voit pas ce salon) ou "supprime"
    // (le salon n'existe plus sur Discord, le webhook ne marche plus).
    const acces = (r) => (bot === "ok" && ["invisible", "supprime"].includes(r.status) ? r.status : null);
    return json({ role, bot, webhooks: webhooks.map((w, i) => ({ ...publicWebhook(w), acces: acces(results[i]) })) });
  }

  // Les écritures exigent du JSON : un autre site ne peut pas l'envoyer sans pré-vérification CORS.
  if (req.method !== "DELETE" && !(req.headers.get("content-type") || "").includes("application/json")) {
    return json({ error: "json_attendu" }, 415);
  }

  const webhook = await getWebhook(id);
  if (!webhook || !canManageGuild(user, webhook.guildId)) return json({ error: "introuvable" }, 404);
  const body = req.method === "DELETE" ? {} : await req.json().catch(() => ({}));

  if (action === "send" && req.method === "POST") {
    const content = String(body.content || "").trim();
    if (!content) return json({ error: "message_vide" }, 400);
    if (content.length > 2000) return json({ error: "message_trop_long" }, 400);
    const res = await executeWebhook(webhook, { content });
    if (res.status === 404) return json({ error: "webhook_supprime_sur_discord" }, 410);
    if (!res.ok) {
      console.error("Échec envoi webhook", res.status, await res.text());
      return json({ error: `discord_${res.status}` }, 502);
    }
    return json({ ok: true });
  }

  if (!action && req.method === "PATCH") {
    webhook.label = String(body.label || "").trim().slice(0, 80);
    await saveWebhook(webhook);
    return json({ webhook: publicWebhook(webhook) });
  }

  if (!action && req.method === "DELETE") {
    const res = await deleteWebhook(webhook);
    if (!res.ok && res.status !== 404) {
      console.error("Échec suppression webhook", res.status, await res.text());
      return json({ error: `discord_${res.status}` }, 502);
    }
    await removeWebhook(id);
    return json({ ok: true });
  }

  return json({ error: "methode" }, 405);
};

export const config = { path: ["/api/webhooks", "/api/webhooks/:id", "/api/webhooks/:id/:action"] };
