import { anniversairesDes, garderAnniversaire, getSalonAnniversaires, getSouhait, saveSouhait, serveursAnniversaires } from "./_lib/anniversaires-store.mjs";
import { botApi } from "./_lib/discord.mjs";
import { getFuseau } from "./_lib/fuseaux.mjs";
import { rediger } from "./_lib/textes.mjs";
import { getTextes } from "./_lib/textes-store.mjs";

// Souhaite les anniversaires du jour dans le salon choisi par chaque serveur, à 00 h 05 dans son fuseau (ils sont tous à l'heure ronde).
// Les passages suivants de la journée rattrapent un échec, ou une date donnée le jour même ; un souhait déjà fait ne repart pas.
const TEMPS_MAX = 20 * 1000; // Netlify arrête la fonction après 30 secondes : le reste part au passage suivant
const REPOS_JOURS = 30; // changer sa date ne permet pas d'être fêté tous les jours

export const dateLocale = (ms, timeZone) => new Date(ms).toLocaleDateString("sv-SE", { timeZone }); // « 2027-01-05 »

// Les anniversaires fêtés ce jour-là. Ceux du 29 février le sont le 28 les années sans 29.
export function datesFetees(date) {
  const [annee, mois, jour] = date.split("-").map(Number);
  const bissextile = new Date(Date.UTC(annee, 1, 29)).getUTCMonth() === 1;
  return [{ mois, jour }, ...(mois === 2 && jour === 28 && !bissextile ? [{ mois: 2, jour: 29 }] : [])];
}

const recent = (souhait, date) => !!souhait && (Date.parse(date) - Date.parse(souhait)) / 86400000 < REPOS_JOURS;

// Renvoie "fait", "deja", "absent" (plus sur ce serveur), "attente" (Discord demande de ralentir) ou "erreur".
async function souhaiter({ serveur, salon, textes, date }, { id, annee }) {
  const avant = await getSouhait(serveur, id);
  if (recent(avant, date)) return "deja";
  const appel = (...args) => botApi(...args).catch((err) => { console.error("Discord ne répond pas", err); return null; });
  const membre = await appel("GET", `/guilds/${serveur}/members/${id}`);
  if (membre?.status === 404) return "absent";
  if (!membre?.ok) return membre?.status === 429 ? "attente" : "erreur";
  await saveSouhait(serveur, id, date); // avant l'envoi : mieux vaut un souhait manqué que deux
  const res = await appel("POST", `/channels/${salon}/messages`, {
    content: rediger("anniversaire", textes, { membre: `<@${id}>`, age: annee ? String(Number(date.slice(0, 4)) - annee) : "" }).slice(0, 2000),
    allowed_mentions: { users: [id] },
  });
  if (res?.ok) { await garderAnniversaire(id); return "fait"; }
  await saveSouhait(serveur, id, avant); // retenté au passage suivant
  console.error("Anniversaire non souhaité", serveur, res?.status);
  return res?.status === 429 ? "attente" : "erreur";
}

export default async () => {
  if (!process.env.DISCORD_BOT_TOKEN?.trim()) return;
  const debut = Date.now();
  let faits = 0;
  for (const serveur of await serveursAnniversaires()) {
    const date = dateLocale(debut, await getFuseau(serveur));
    const personnes = await anniversairesDes(datesFetees(date));
    if (!personnes.length) continue;
    const [salon, textes] = await Promise.all([getSalonAnniversaires(serveur), getTextes(serveur)]);
    if (!salon) continue;
    for (const personne of personnes) {
      if (Date.now() - debut > TEMPS_MAX) { console.log("Anniversaires : la suite au prochain passage"); return; }
      const resultat = await souhaiter({ serveur, salon, textes, date }, personne);
      if (resultat === "attente") { console.log("Anniversaires : Discord demande d'attendre"); return; }
      if (resultat === "fait") faits++;
    }
  }
  if (faits) console.log("Anniversaires souhaités :", faits);
};

export const config = { schedule: "5,20,35,50 * * * *" };
