import { getStore } from "@netlify/blobs";

// Un compte Battle.net par utilisateur, rangé sous son ID Discord. Aucun token Battle.net n'est gardé.
const store = () => getStore({ name: "battlenet-accounts", consistency: "strong" });

// Blizzard impose de rafraîchir ou supprimer les données de joueur sous 30 jours.
const MAX_AGE_MS = 29 * 24 * 60 * 60 * 1000;
export const expireLe = (account) => Date.parse(account.updatedAt) + MAX_AGE_MS;
const isExpired = (account) => Date.now() > expireLe(account);

export async function getAccount(discordId) {
  const account = await store().get(discordId, { type: "json" });
  return account && !isExpired(account) ? account : null;
}

export const saveAccount = (discordId, account) => store().setJSON(discordId, account);
export const removeAccount = (discordId) => store().delete(discordId);

// ID Discord de tous ceux qui ont relié un compte, y compris expiré mais pas encore effacé.
export const listAccountIds = async () => (await store().list()).blobs.map((b) => b.key);

export async function purgeExpiredAccounts() {
  const s = store();
  const { blobs } = await s.list();
  let removed = 0;
  for (const { key } of blobs) {
    const account = await s.get(key, { type: "json" });
    if (account && isExpired(account)) {
      await s.delete(key);
      removed++;
    }
  }
  return removed;
}
