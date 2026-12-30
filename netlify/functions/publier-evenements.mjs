import { listEtPurger } from "./_lib/brouillons-store.mjs";
import { commence } from "./_lib/evenements.mjs";
import { publier } from "./_lib/publication.mjs";

// Toutes les 5 minutes : publie les brouillons dont l'heure de publication est arrivée, dans l'ordre des évènements.
// Un refus de Discord est noté sur le brouillon, et retenté au passage suivant tant que l'évènement n'a pas commencé.
const TEMPS_MAX = 20 * 1000; // Netlify arrête la fonction après 30 secondes : le reste part au passage suivant

export default async () => {
  const debut = Date.now();
  const prets = (await listEtPurger())
    .filter((b) => b.publierLe && b.publierLe * 1000 <= debut && !commence(b))
    // Ceux que Discord a déjà refusés passent après, pour ne pas retarder les autres.
    .sort((a, b) => !!a.erreur - !!b.erreur || a.debut - b.debut);
  for (const b of prets) {
    if (Date.now() - debut > TEMPS_MAX) break;
    const { error } = await publier(b.serveur, b.message).catch((err) => { console.error(err); return { error: "exception" }; });
    console.log("Publication prévue", b.serveur, b.message, error || "faite");
  }
};

export const config = { schedule: "*/5 * * * *" };
