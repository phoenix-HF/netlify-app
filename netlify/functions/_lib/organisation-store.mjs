import { getStore } from "@netlify/blobs";

// Ce que les organisateurs préparent sur le site pour un évènement, rangé sous serveur/message/partie. Discord et le bot ne le voient jamais.
// groupes : { groupes: [{ taille, membres: ["<id>:<rang du personnage>"…], chef }] }, chef : un des membres, ou null. notes et feedback : { texte, par, le }.
// Chaque partie est à part, avec son etag : deux personnes ne s'effacent pas l'une l'autre.
export const PARTIES = ["groupes", "notes", "feedback"];
const organisations = () => getStore({ name: "discord-evenements-organisation", consistency: "strong" });
const cle = ({ serveur, message }, partie) => `${serveur}/${message}/${partie}`;

// { ...contenu, version }, version null si rien n'est encore enregistré.
export async function getPartie(e, partie) {
  const lu = await organisations().getWithMetadata(cle(e, partie), { type: "json" });
  return lu ? { ...lu.data, version: lu.etag } : { version: null };
}

// Renvoie la nouvelle version, ou null si quelqu'un a enregistré entre-temps.
export async function savePartie(e, partie, contenu, version) {
  const { modified, etag } = await organisations().setJSON(cle(e, partie), contenu, version ? { onlyIfMatch: version } : { onlyIfNew: true });
  return modified ? etag : null;
}

// Un brouillon publié change d'ID : ses notes le suivent.
export async function suivreNotes(brouillon, message) {
  const { version, ...notes } = await getPartie(brouillon, "notes");
  if (version) await savePartie({ ...brouillon, message }, "notes", notes, null);
}

export const effacerOrganisation = (e) => Promise.all(PARTIES.map((partie) => organisations().delete(cle(e, partie))));
