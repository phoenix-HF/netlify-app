import { isConfigured } from "./_lib/battlenet.mjs";
import { expireLe, getAccount, listAccountIds } from "./_lib/battlenet-store.mjs";
import { DEFAUT, getFuseau } from "./_lib/fuseaux.mjs";
import { getGuildIds } from "./_lib/membres-store.mjs";
import { envoyerMp } from "./_lib/mp.mjs";
import { getRappel, saveRappel } from "./_lib/rappels-store.mjs";
import { rediger } from "./_lib/textes.mjs";
import { getTextes } from "./_lib/textes-store.mjs";

// Chaque soir : prévient en privé ceux dont les données Battle.net seront effacées dans 5 jours, 3 jours ou 1 jour.
// Les passages suivants de la soirée rattrapent les envois ratés ; un rappel déjà parti ne repart pas.
const TEXTE = "mp_battlenet_rappel";
const PALIERS = [1, 3, 5];
const LOT = 10; // comptes lus en même temps
const PAUSE_MS = 300;
const TEMPS_MAX = 20 * 1000; // Netlify arrête la fonction après 30 secondes : le reste part au passage suivant

// Nombre de minuits entre deux instants, dans ce fuseau.
const jour = (ms, timeZone) => Date.parse(new Date(ms).toLocaleDateString("sv-SE", { timeZone }));
const joursEntre = (a, b, timeZone) => Math.round((jour(b, timeZone) - jour(a, timeZone)) / 86400000);

// Le rappel dû : { jours, palier }, ou null. Si un soir a été manqué, le palier part le lendemain avec le bon nombre de jours.
export function rappelDu(account, dernier, maintenant, fuseau = DEFAUT) {
  const jours = joursEntre(maintenant, expireLe(account), fuseau);
  const palier = PALIERS.find((p) => jours <= p);
  if (!palier || (dernier?.updatedAt === account.updatedAt && dernier.palier <= palier)) return null;
  return { jours, palier };
}

// Ce message ne dépend d'aucun serveur : on prend le texte et le fuseau du premier serveur du membre qui a changé ce texte.
async function reglages(id) {
  for (const serveur of await getGuildIds(id)) {
    const textes = await getTextes(serveur);
    if (textes[TEXTE]) return { textes, fuseau: await getFuseau(serveur) };
  }
  return { textes: {}, fuseau: DEFAUT };
}

const enMots = (jours) => (jours <= 0 ? "aujourd'hui" : jours === 1 ? "demain" : `dans ${jours} jours`);

export default async () => {
  if (!process.env.DISCORD_BOT_TOKEN?.trim() || !isConfigured()) return;
  const debut = Date.now();
  const ids = await listAccountIds();
  let envoyes = 0;
  for (let i = 0; i < ids.length; i += LOT) {
    const dus = await Promise.all(ids.slice(i, i + LOT).map(async (id) => {
      const [account, dernier] = await Promise.all([getAccount(id), getRappel(id)]);
      const du = account && rappelDu(account, dernier, debut);
      return du && { id, ...du, updatedAt: account.updatedAt, fin: expireLe(account) };
    }));
    for (const { id, palier, updatedAt, fin } of dus.filter(Boolean)) {
      if (Date.now() - debut > TEMPS_MAX) { console.log("Rappels Battle.net : la suite au prochain passage"); return; }
      const { textes, fuseau } = await reglages(id);
      const texte = rediger(TEXTE, textes, {
        jours: enMots(joursEntre(debut, fin, fuseau)),
        effacement: new Date(fin).toLocaleDateString("fr-BE", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: fuseau }),
      });
      const raison = await envoyerMp(id, texte, { nom: "Actualiser Battle.net", emoji: "🔄", url: `${process.env.URL}/api/battlenet/connect` });
      if (raison === "attente") { console.log("Rappels Battle.net : Discord demande d'attendre"); return; }
      if (raison === "erreur") continue; // retenté au passage suivant
      await saveRappel(id, { updatedAt, palier }); // messages privés bloqués : inutile d'insister avant le prochain rappel
      if (!raison) envoyes++;
      await new Promise((suite) => setTimeout(suite, PAUSE_MS));
    }
  }
  console.log("Rappels Battle.net envoyés :", envoyes);
};

export const config = { schedule: "0 17-19 * * *" };
