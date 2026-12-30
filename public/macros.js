// Macros d'invitation World of Warcraft, une ligne « /inv Nom-Royaume » par personnage.
// Le jeu coupe une macro à 255 caractères. Les lettres accentuées sont comptées double, au cas où il compte en octets.
export const MACRO_MAX = 255;
const GROUPE = 4; // au-delà, avec celui qui invite, le groupe doit devenir un raid

const taille = (texte) => new TextEncoder().encode(texte).length;

// Entre royaumes, le jeu écrit le nom du royaume sans espace ni tiret : « Kirin Tor » donne KirinTor, « Azjol-Nerub » AzjolNerub.
export const adresseJeu = ({ nom, royaume }) => `${nom}-${royaume.replace(/[\s-]/g, "")}`;

// persos : [{ nom, royaume }], sans celui qui invite. Renvoie { raid, macros: [texte…] }.
// Pour un raid, la première macro n'invite que 4 personnes : tant qu'il n'est pas converti, un groupe n'en accepte pas plus.
export function faireMacros(persos) {
  const lignes = [...new Set(persos.map((p) => `/inv ${adresseJeu(p)}`))];
  const raid = lignes.length > GROUPE;
  const macros = [];
  let courante = [];
  for (const ligne of lignes) {
    const pleine = taille([...courante, ligne].join("\n")) > MACRO_MAX || (raid && !macros.length && courante.length === GROUPE);
    if (pleine) { macros.push(courante); courante = []; }
    courante.push(ligne);
  }
  if (courante.length) macros.push(courante);
  return { raid, macros: macros.map((m) => m.join("\n")) };
}
