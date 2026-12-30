import { getBrouillon, marquerPublie, saveBrouillon } from "./brouillons-store.mjs";
import { botApi } from "./discord.mjs";
import { classer, commence, messageEvenement } from "./evenements.mjs";
import { getEvenement, saveEvenement, VIDE } from "./evenements-store.mjs";
import { suivreOnglet } from "./onglet-discord.mjs";
import { suivreNotes } from "./organisation-store.mjs";
import { reglagesMessages } from "./textes-store.mjs";

// Un brouillon devient un évènement : le message part dans le salon, puis l'onglet « Évènements » suit.

const VERROU_MS = 60 * 1000; // une publication interrompue ne bloque pas le brouillon plus longtemps
export const enPublication = (b) => Date.now() - (b.enPublication || 0) < VERROU_MS;

// Le code d'erreur du site pour un refus de Discord.
export async function codeDiscord(res) {
  console.error("Échec évènement Discord", res.status, await res.text());
  if (res.status === 401) return "bot_jeton";
  if (res.status === 403) return "bot_sans_acces";
  return `discord_${res.status}`;
}

// Renvoie { evenement, discord }, { publie } s'il l'était déjà, ou { error, status }.
export async function publier(serveur, id) {
  const lu = await getBrouillon(serveur, id);
  if (!lu) return { error: "evenement_introuvable", status: 404 };
  const { brouillon } = lu;
  if (brouillon.publie) return { publie: brouillon.publie };
  if (commence(brouillon)) return { error: "evenement_passe", status: 400 };
  if (enPublication(brouillon)) return { error: "publication_en_cours", status: 409 };

  const reglages = await reglagesMessages(serveur);
  // Deux personnes, ou une personne et l'heure prévue, ne publient pas deux fois : seul le premier pose le verrou.
  const etag = await saveBrouillon({ ...brouillon, enPublication: Date.now() }, lu.etag);
  if (!etag) return { error: "publication_en_cours", status: 409 };

  const { publierLe, erreur, enPublication: verrou, ...reste } = brouillon;
  const evenement = { ...reste, etat: "ouvert" };
  const echec = async (error) => {
    await saveBrouillon({ ...brouillon, enPublication: null, erreur: error }, etag);
    return { error, status: 502 };
  };
  // Avec ce nonce, Discord renvoie le message déjà envoyé si un essai précédent a été coupé juste après l'envoi.
  const res = await botApi("POST", `/channels/${brouillon.salon}/messages`, {
    ...messageEvenement({ ...evenement, ...reglages }, classer(evenement, VIDE)), nonce: id, enforce_nonce: true,
  }).catch((err) => { console.error("Échec évènement Discord", err); return null; });
  if (!res) return echec("bot_erreur");
  if (!res.ok) return echec(await codeDiscord(res));
  evenement.message = (await res.json()).id;

  // Si le bot l'a déjà repris lors d'un essai coupé, sa version est la bonne.
  const connu = await getEvenement(serveur, evenement.message);
  if (!connu) await saveEvenement(evenement);
  await suivreNotes(brouillon, evenement.message).catch((err) => console.error("Échec copie des notes", err));
  await marquerPublie(brouillon, evenement.message, etag);
  return { evenement: connu || evenement, discord: await suivreOnglet(connu || evenement) };
}
