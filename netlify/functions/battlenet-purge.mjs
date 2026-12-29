import { listAccountIds, purgeExpiredAccounts } from "./_lib/battlenet-store.mjs";
import { purgeGuilds } from "./_lib/membres-store.mjs";
import { purgePartages } from "./_lib/partage-store.mjs";

// Chaque jour : efface les comptes non actualisés depuis 29 jours (règle Blizzard : 30 jours max),
// puis les listes de serveurs et les heures de partage devenues inutiles.
export default async () => {
  console.log("Comptes Battle.net expirés effacés :", await purgeExpiredAccounts());
  console.log("Listes de serveurs effacées :", await purgeGuilds(new Set(await listAccountIds())));
  await purgePartages();
};

export const config = { schedule: "@daily" };
