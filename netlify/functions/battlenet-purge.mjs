import { purgeExpiredAccounts } from "./_lib/battlenet-store.mjs";

// Chaque jour : efface les comptes non actualisés depuis 29 jours (règle Blizzard : 30 jours max).
export default async () => {
  console.log("Comptes Battle.net expirés effacés :", await purgeExpiredAccounts());
};

export const config = { schedule: "@daily" };
