import origine from "../../../bot/messages.json" with { type: "json" };
import { remplacer } from "../../../public/textes-commun.js";

// Textes des messages du bot. Ceux d'origine sont dans bot/messages.json, que le bot lit aussi.
// Un serveur ne garde que ceux que ses admins ont changés : { id: texte }. Sans texte à lui, un message suit celui d'origine.
export const MESSAGES = new Map(origine.messages.map((m) => [m.id, m]));
export const { variables: VARIABLES } = origine;

// Le message prêt à envoyer. S'il ne reste rien du texte du serveur, celui d'origine part.
export function rediger(id, textes, valeurs = {}) {
  const { texte } = MESSAGES.get(id);
  return remplacer(textes[id] || texte, valeurs) || remplacer(texte, valeurs);
}
