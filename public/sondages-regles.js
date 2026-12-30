// Règles et textes des sondages, pour le navigateur et les fonctions Netlify. Les mêmes calculs et textes sont dans bot/sondages.py ; un test compare les cartes.
export const MAX = { question: 240, option: 100, options: 10 };
export const lettre = (i) => String.fromCharCode(65 + i);
export const emoji = (i) => String.fromCodePoint(0x1f1e6 + i); // 🇦, 🇧…
export const longueur = (texte) => [...texte].length; // en caractères, comme Python

export const ETATS = { en_cours: "En cours", programme: "Programmé", brouillon: "Brouillon", termine: "Terminé", annule: "Annulé" };
// L'état montré. Celui enregistré est « brouillon », « ouvert » ou « annule » : le reste vient des dates.
export function etatDe({ etat, publierLe, fin }, maintenant = Date.now() / 1000) {
  if (etat === "brouillon") return publierLe ? "programme" : "brouillon";
  if (etat === "ouvert") return fin > maintenant ? "en_cours" : "termine";
  return "annule";
}

const part = (nombre, total, sur) => (total ? Math.floor((2 * sur * nombre + total) / (2 * total)) : 0); // arrondi

// votes : [[{ id, nom }…]…], une liste par option. Une personne peut être dans plusieurs : les pourcentages sont ceux des votants.
export function calculer(options, votes = []) {
  const listes = options.map((_, i) => votes[i] || []);
  const participants = new Set(listes.flat().map((v) => v.id)).size;
  const meilleur = Math.max(1, ...listes.map((l) => l.length));
  return {
    participants,
    options: options.map((texte, i) => ({
      lettre: lettre(i), emoji: emoji(i), texte, votants: listes[i], nombre: listes[i].length,
      pourcent: part(listes[i].length, participants, 100), blocs: part(listes[i].length, participants, 10), premier: listes[i].length === meilleur,
    })),
  };
}

export const ecrireVotes = (n) => `${n} vote${n > 1 ? "s" : ""}`;
export const ecrireParticipants = (n) => (n ? `${n} participant${n > 1 ? "s" : ""}` : "Aucun vote pour le moment");

// Les votants, coupés pour tenir dans un message Discord (6000 caractères en tout). Leur pseudo ne doit rien mettre en forme.
const NOMS_MAX = 300;
function ecrireNoms(votants) {
  let texte = "";
  for (const [i, { nom }] of votants.entries()) {
    const ajout = (i ? ", " : "") + (nom || "Membre").replace(/[\\*_~`|>#[\]]/g, "\\$&");
    const suite = ` et ${votants.length - i} de plus`;
    if (longueur(texte + ajout + suite) > NOMS_MAX) return texte + suite;
    texte += ajout;
  }
  return texte;
}

// Une option sur la carte Discord : { nom, valeur }. fini : le vote est clos, la réponse en tête est marquée.
export function ecrireOption(o, fini = false) {
  return {
    nom: `${fini && o.premier ? "🏆 " : ""}${o.emoji} ${o.texte}`,
    valeur: `${"▰".repeat(o.blocs)}${"▱".repeat(10 - o.blocs)} **${o.pourcent} %** · ${ecrireVotes(o.nombre)}${o.nombre ? `\n${ecrireNoms(o.votants)}` : ""}`,
  };
}
