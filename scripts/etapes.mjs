// Étapes d'un haut fait, tirées des « criteria » de Blizzard et réduites à ce que la page affiche.
// Une étape : { id, alt?, name?, total?, div?, unit?, hf?, faction?, min?, steps? }
//   total   compteur à atteindre (50 bandages) ; div : l'API compte en plus petit (pièces de cuivre, centièmes de point)
//   alt     autres numéros de la même étape, quand Blizzard la compte à part pour chaque faction : un seul suffit
//   hf      numéro du haut fait à réaliser
//   steps   sous-étapes, toutes à faire, ou au moins `min` d'entre elles
//   faction ALLIANCE ou HORDE, si l'étape n'est que pour elle

const nettoyer = (texte) => (texte || "").replace(/\s*[\r\n]+\s*/g, " ").trim();

// « Obtenir 25 000 points de vaillance » avec un total de 2 500 000 : l'API compte en centièmes.
function diviseur(critere, texte) {
  if (critere.is_gold) return 10000;
  const nombres = [...texte.matchAll(/\d+(?:[\s\u00a0\u202f]\d{3})*/g)].map(([n]) => Number(n.replace(/\D/g, "")));
  return critere.amount >= 10000 && nombres.includes(critere.amount / 100) && !nombres.includes(critere.amount) ? 100 : 1;
}

function lire(critere, description) {
  const etape = { id: critere.id };
  const nom = nettoyer(critere.description) || nettoyer(critere.achievement?.name);
  if (nom) etape.name = nom;
  if (critere.achievement?.id) etape.hf = critere.achievement.id;
  if (critere.faction?.type) etape.faction = critere.faction.type;

  const enfants = critere.child_criteria || [];
  const auMoins = critere.operator?.type === "COMPLETE_AT_LEAST" ? critere.amount : 0;
  // « Au moins 15 » parmi 3 éléments : c'est un compteur commun, pas une liste.
  if (enfants.length && auMoins <= enfants.length) {
    etape.steps = enfants.map((c) => lire(c, description));
    if (auMoins && auMoins < enfants.length) etape.min = auMoins;
    const [premiere, ...autres] = etape.steps;
    const jumelle = (s) => !s.steps && !s.hf && !s.faction && s.name === premiere.name && s.total === premiere.total;
    if (etape.min === 1 && etape.steps.every(jumelle)) {
      const { min, steps, ...reste } = etape;
      return { ...reste, ...premiere, name: premiere.name || reste.name, alt: autres.map((s) => s.id) };
    }
  } else if (critere.amount > 1) {
    etape.total = critere.amount;
    const div = diviseur(critere, `${nom} ${description}`);
    if (div > 1) etape.div = div;
    if (critere.is_gold) etape.unit = "po";
  }
  return etape;
}

// { min?, steps } ou null s'il n'y a rien de plus à montrer que la description du haut fait.
export function lireEtapes(fiche) {
  if (!fiche?.criteria) return null;
  const racine = lire(fiche.criteria, fiche.description || "");
  let { min, steps = [racine] } = racine;
  while (steps.length === 1 && steps[0].steps && !steps[0].faction) ({ min, steps } = steps[0]);
  const [seule] = steps;
  if (steps.length === 1 && !seule.total && !seule.hf && !seule.steps) return null;
  return { ...(min && { min }), steps };
}
