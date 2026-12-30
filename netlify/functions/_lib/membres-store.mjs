import { getStore } from "@netlify/blobs";

// Serveurs Discord de chaque utilisateur, lus à la connexion : { guilds: [id], updatedAt }, rangé sous son ID Discord.
// Le cookie de session ne suffit pas : il ne dit rien des autres membres, et ne garde que les serveurs utiles à la navbar.
const store = () => getStore({ name: "discord-membres", consistency: "strong" });

const SESSION_MS = 7 * 24 * 60 * 60 * 1000; // après 7 jours il faut se reconnecter, ce qui relit la liste

const document = (guilds) => ({ guilds: guilds.map((g) => g.id), updatedAt: new Date().toISOString() });

// Un échec ici ne doit pas empêcher de se connecter : le joueur manquera seulement au calcul des taux.
export const saveGuilds = (discordId, guilds) =>
  store().setJSON(discordId, document(guilds)).catch((err) => console.error("Serveurs du membre non enregistrés", err));

// Session ouverte avant l'existence de ce magasin : on part des serveurs du cookie, sans remplacer une vraie liste.
export const saveGuildsIfMissing = (user) =>
  store().setJSON(user.id, document(user.guilds || []), { onlyIfNew: true })
    .catch((err) => console.error("Serveurs du membre non enregistrés", err));

export const getGuildIds = async (discordId) => (await store().get(discordId, { type: "json" }))?.guilds || [];

export async function isMember(discordId, guildId) {
  return (await getGuildIds(discordId)).includes(guildId);
}

// Efface la liste de ceux qui n'ont plus de session ni de compte Battle.net : elle ne sert plus à rien.
export async function purgeGuilds(linkedIds) {
  const s = store();
  const { blobs } = await s.list();
  let removed = 0;
  for (const { key } of blobs) {
    if (linkedIds.has(key)) continue;
    const doc = await s.get(key, { type: "json" });
    if (doc && Date.now() - Date.parse(doc.updatedAt) > SESSION_MS) {
      await s.delete(key);
      removed++;
    }
  }
  return removed;
}
