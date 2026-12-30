import { botApi } from "./discord.mjs";
import { classer, commence, messageEvenement } from "./evenements.mjs";
import { getInscrits, listEvenements } from "./evenements-store.mjs";
import { reglagesMessages } from "./textes-store.mjs";

// Un réglage du serveur a changé ce qui est écrit sous ses évènements. Discord n'accepte que quelques modifications d'affilée
// dans un salon : le site refait les messages des prochains évènements, et le bot, prévenu par ces changements, refait tous les autres.
const PAR_LE_SITE = 4;
export async function refaireMessages(serveur) {
  const [evenements, reglages] = await Promise.all([listEvenements(serveur), reglagesMessages(serveur)]);
  const prochains = evenements.filter((e) => e.etat === "ouvert" && !commence(e)).sort((a, b) => a.debut - b.debut).slice(0, PAR_LE_SITE);
  await Promise.all(prochains.map(async (e) => {
    const contenu = messageEvenement({ ...e, ...reglages }, classer(e, await getInscrits(serveur, e.message)));
    const res = await botApi("PATCH", `/channels/${e.salon}/messages/${e.message}`, contenu).catch(() => null);
    if (!res?.ok) console.error("Message non refait après un changement de réglage", e.message, res?.status);
  }));
}
