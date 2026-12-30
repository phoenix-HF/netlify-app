import { listEtPurger } from "./_lib/brouillons-store.mjs";
import { commence } from "./_lib/evenements.mjs";
import { publier } from "./_lib/publication.mjs";
import { publierSondage } from "./_lib/publication-sondages.mjs";
import { listSuivis } from "./_lib/sondages-store.mjs";

// Toutes les 5 minutes : publie les brouillons dont l'heure de publication est arrivée, dans l'ordre des évènements.
// Un refus de Discord est noté sur le brouillon, et retenté au passage suivant tant que l'évènement n'a pas commencé.
// Puis les sondages programmés, de la même façon, jusqu'à la fin de leur vote.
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
  const sondages = (await listSuivis())
    .filter((s) => s.etat === "brouillon" && s.publierLe * 1000 <= debut && s.fin * 1000 > debut)
    .sort((a, b) => !!a.erreur - !!b.erreur || a.publierLe - b.publierLe);
  for (const s of sondages) {
    if (Date.now() - debut > TEMPS_MAX) break;
    const { error } = await publierSondage(s.serveur, s.id).catch((err) => { console.error(err); return { error: "exception" }; });
    console.log("Sondage prévu", s.serveur, s.id, error || "publié");
  }
};

export const config = { schedule: "*/5 * * * *" };
