// Règles du Secret Santa partagées par le site et les fonctions Netlify.
export const MAX = { titre: 100, regles: 800, budget: 60, souhait: 1000, participants: 200 };
export const MIN_PARTICIPANTS = 4; // à trois, chacun devine tout le tirage dès qu'il voit le sien
export const MIN_CHOIX = 3; // personnes possibles pour chacun : trop d'exclusions laisseraient deviner le tirage

// "ouvert" (inscriptions), "clos" (inscriptions finies, pas encore de tirage), "tire", "termine" (cadeaux échangés) ou "annule".
// aujourdhui : « 2027-12-24 », dans le fuseau du serveur.
export function etatDe(s, aujourdhui) {
  if (s.etat === "annule") return "annule";
  if (s.etat === "tire") return s.echange < aujourdhui ? "termine" : "tire";
  return s.fin * 1000 <= Date.now() ? "clos" : "ouvert";
}

// Pourquoi le tirage ne peut pas se faire, ou null.
export function empeche(participants, exclusions) {
  if (participants.length < MIN_PARTICIPANTS) return "santa_trop_peu";
  const libres = ({ id }) => participants.length - 1 - exclusions.filter((paire) => paire.includes(id)).length;
  return participants.some((p) => libres(p) < MIN_CHOIX) ? "santa_exclusions" : null;
}
