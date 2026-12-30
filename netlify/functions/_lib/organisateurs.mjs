import { botApi } from "./discord.mjs";
import { estId } from "./evenements.mjs";

// Organisateurs d'un évènement ou d'un modèle : [{ id, nom }]. Le navigateur n'envoie que des ID, le nom vient de Discord.
export const MAX_ORGANISATEURS = 10;

const versMembre = ({ nick, user }) => ({ id: user.id, nom: nick || user.global_name || user.username });

async function lire(chemin) {
  const res = await botApi("GET", chemin).catch(() => null);
  if (res?.ok) return res.json();
  if (res?.status !== 404) console.error("Échec lecture des membres", res?.status);
  return null;
}

async function lireMembre(serveur, id) {
  const membre = await lire(`/guilds/${serveur}/members/${id}`);
  return membre && versMembre(membre);
}

// Membres dont le pseudo commence par ce texte. null si Discord ne répond pas.
export async function chercherMembres(serveur, texte) {
  const membres = await lire(`/guilds/${serveur}/members/search?limit=10&query=${encodeURIComponent(texte)}`);
  return membres && membres.filter((m) => !m.user.bot).map(versMembre);
}

// ids : la liste voulue. connus : les organisateurs déjà enregistrés, gardés même s'ils ont quitté le serveur.
export async function lireOrganisateurs(ids, serveur, connus = []) {
  if (!Array.isArray(ids) || !ids.every(estId)) return { error: "organisateur_introuvable" };
  const uniques = [...new Set(ids)];
  if (uniques.length > MAX_ORGANISATEURS) return { error: "organisateurs_trop" };
  const organisateurs = await Promise.all(uniques.map((id) => connus.find((o) => o.id === id) || lireMembre(serveur, id)));
  return organisateurs.every(Boolean) ? { champs: { organisateurs } } : { error: "organisateur_introuvable" };
}

// Un évènement créé par une commande Discord, ou avant les organisateurs, n'en a pas : c'est alors son créateur.
export async function avecOrganisateurs(evenements, serveur) {
  const createurs = [...new Set(evenements.filter((e) => !e.organisateurs).map((e) => e.createur))];
  const membres = new Map(await Promise.all(createurs.map(async (id) => [id, await lireMembre(serveur, id)])));
  return evenements.map((e) => (e.organisateurs ? e : { ...e, organisateurs: [membres.get(e.createur)].filter(Boolean) }));
}
