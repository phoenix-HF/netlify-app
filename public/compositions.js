// Les trois images d'un évènement ou d'un modèle, pour le navigateur et les fonctions Netlify.
// Chacune a sa composition : ce que l'éditeur relit pour la modifier, ou null si elle a été envoyée toute faite.
export const IMAGES = ["image", "couverture", "carre"];

// { image, couverture, carre }. Avant, une seule composition servait aux trois.
export function compositionsDe(composition) {
  const commune = Array.isArray(composition?.calques) ? composition : null;
  return Object.fromEntries(IMAGES.map((cle) => [cle, commune || composition?.[cle] || null]));
}
