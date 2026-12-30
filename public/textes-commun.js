// Textes avec des {variables}, pour le navigateur et les fonctions Netlify. Même règle que rediger() dans bot/textes.py.
const VARIABLE = /\{([a-z_]+)\}/gi;

export const variablesDe = (modele) => [...modele.matchAll(VARIABLE)].map((m) => m[1].toLowerCase());

// Remplace les {variables}. Une ligne dont une variable est vide disparaît : pas de « Détail : » sans rien derrière.
export function remplacer(modele, valeurs) {
  const connue = (nom) => Object.hasOwn(valeurs, nom);
  return modele.split("\n")
    .filter((ligne) => variablesDe(ligne).every((nom) => !connue(nom) || valeurs[nom]))
    .join("\n").replace(/\n{3,}/g, "\n\n").trim()
    .replace(VARIABLE, (tout, nom) => (connue(nom.toLowerCase()) ? valeurs[nom.toLowerCase()] : tout));
}
