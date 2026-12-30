import { emoji } from "../../../public/sondages-regles.js";
import { botApi, salonsDuBot } from "./discord.mjs";
import { codeDiscord, enPublication } from "./publication.mjs";
import { manque, messageSondage } from "./sondages.mjs";
import { getSalonSondages, getSondage, saveSondage } from "./sondages-store.mjs";
import { rediger } from "./textes.mjs";
import { reglagesMessages } from "./textes-store.mjs";

// Un brouillon ou un sondage programmé part dans le salon des sondages, avec une réaction par option. Le bot du NAS compte ensuite les votes.
// Renvoie { sondage }, ou { error, status }.
export async function publierSondage(serveur, id) {
  const lu = await getSondage(serveur, id);
  if (!lu) return { error: "sondage_introuvable", status: 404 };
  const { sondage } = lu;
  if (sondage.etat !== "brouillon") return { error: "sondage_change", status: 409 };
  const absent = manque({ ...sondage, publierLe: null });
  if (absent) return { error: absent, status: 400 };
  if (enPublication(sondage)) return { error: "publication_en_cours", status: 409 };

  // Deux personnes, ou une personne et l'heure prévue, ne publient pas deux fois : seul le premier pose le verrou.
  const etag = await saveSondage({ ...sondage, enPublication: Date.now() }, lu.etag);
  if (!etag) return { error: "publication_en_cours", status: 409 };
  const echec = async (error) => {
    await saveSondage({ ...sondage, enPublication: null, erreur: error }, etag);
    return { error, status: 502 };
  };
  const [idSalon, { bot, salons }, { fuseau, textes }] = await Promise.all([getSalonSondages(serveur), salonsDuBot(serveur), reglagesMessages(serveur)]);
  if (bot !== "ok") return echec(`bot_${bot}`);
  const salon = salons.find((s) => s.id === idSalon);
  if (!salon) return echec("sondage_sans_salon");
  if (!salon.reactions) return echec("sondage_permission");

  const { enPublication: verrou, erreur, ...reste } = sondage;
  const publie = { ...reste, etat: "ouvert", salon: idSalon, publieLe: Math.floor(Date.now() / 1000), fuseau, aide: rediger("sondage_aide", textes) };
  // Avec ce nonce, Discord renvoie le message déjà envoyé si un essai précédent a été coupé juste après l'envoi.
  const res = await botApi("POST", `/channels/${idSalon}/messages`, { ...messageSondage(publie, []), nonce: id, enforce_nonce: true })
    .catch((err) => { console.error("Échec sondage Discord", err); return null; });
  if (!res) return echec("bot_erreur");
  if (!res.ok) return echec(await codeDiscord(res));
  publie.message = (await res.json()).id;
  await saveSondage(publie, etag);

  // L'une après l'autre, pour garder l'ordre. Le bot remet celles qui manquent.
  for (const i of publie.options.keys()) {
    if (i) await new Promise((suite) => setTimeout(suite, 300)); // Discord en accepte une tous les quarts de seconde
    const reaction = await botApi("PUT", `/channels/${idSalon}/messages/${publie.message}/reactions/${encodeURIComponent(emoji(i))}/@me`).catch(() => null);
    if (!reaction?.ok) { console.error("Réaction non ajoutée", publie.message, i, reaction?.status); break; }
  }
  return { sondage: publie };
}
