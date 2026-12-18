import { getStore } from "@netlify/blobs";

// Les webhooks sont stockés dans Netlify Blobs (pas besoin de base de données).
// Le token du webhook ne sort jamais du serveur : utiliser publicWebhook() pour le navigateur.
const store = () => getStore({ name: "discord-webhooks", consistency: "strong" });

export async function listWebhooks() {
  const s = store();
  const { blobs } = await s.list();
  const items = await Promise.all(blobs.map((b) => s.get(b.key, { type: "json" })));
  return items.filter(Boolean).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

// Serveurs où l'appli est active (au moins un salon connecté).
export async function activeGuildIds() {
  return new Set((await listWebhooks()).map((w) => w.guildId));
}

export const getWebhook = (id) => store().get(id, { type: "json" });
export const saveWebhook = (w) => store().setJSON(w.id, w);
export const removeWebhook = (id) => store().delete(id);

export function publicWebhook(w) {
  const { token, url, ...rest } = w;
  return rest;
}
