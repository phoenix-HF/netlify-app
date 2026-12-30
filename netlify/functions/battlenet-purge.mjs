import { purgeAnniversaires } from "./_lib/anniversaires-store.mjs";
import { purgeArchives } from "./_lib/archives-store.mjs";
import { listAccountIds, purgeExpiredAccounts } from "./_lib/battlenet-store.mjs";
import { purgeRappels } from "./_lib/rappels-store.mjs";
import { listComptes, purgeComptes } from "./_lib/comptes-store.mjs";
import { purgeRolesMembres } from "./_lib/droits.mjs";
import { purgeGuilds } from "./_lib/membres-store.mjs";
import { purgeChoix } from "./_lib/personnages-store.mjs";
import { purgePartages } from "./_lib/partage-store.mjs";
import { purgeSecretSanta } from "./_lib/secret-santa-store.mjs";

// Chaque jour : efface les comptes non actualisés depuis 29 jours (règle Blizzard : 30 jours max),
// puis les listes de serveurs, les rappels, les heures de partage et les rôles des membres devenues inutiles, les comptes inutilisés depuis un an, et les personnages choisis pour des évènements finis depuis un an.
export default async () => {
  console.log("Comptes Battle.net expirés effacés :", await purgeExpiredAccounts());
  const relies = new Set(await listAccountIds());
  console.log("Listes de serveurs effacées :", await purgeGuilds(relies));
  await purgeRappels(relies);
  console.log("Comptes du site effacés :", await purgeComptes());
  console.log("Personnages d'anciens évènements effacés :", await purgeChoix());
  // Le tirage et les idées cadeaux partent deux mois après l'échange, le reste après un an.
  console.log("Anciens Secret Santa effacés :", await purgeSecretSanta());
  await purgePartages();
  await purgeRolesMembres();
  const comptes = new Set(await listComptes());
  await purgeArchives(comptes);
  // Dates de ceux qui n'ont plus de compte sur le site ni de souhait récent.
  console.log("Anniversaires effacés :", await purgeAnniversaires(comptes));
};

export const config = { schedule: "@daily" };
