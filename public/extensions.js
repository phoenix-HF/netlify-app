// Extensions du jeu, dans l'ordre de sortie : tags que le propriétaire du site pose sur les éléments.
// L'id est enregistré dans les corrections : ne pas le changer. Lu aussi par netlify/functions/corrections.mjs.
// image : fichier de /images/extensions/ (icônes de Wowhead) ; sans image, un badge avec le nom.
export const EXTENSIONS = [
  { id: "classic", nom: "Classic" },
  { id: "bc", nom: "The Burning Crusade", image: "bc.gif" },
  { id: "wotlk", nom: "Wrath of the Lich King", image: "wotlk.gif" },
  { id: "cataclysm", nom: "Cataclysm", image: "cataclysm.gif" },
  { id: "mop", nom: "Mists of Pandaria", image: "mop.png" },
  { id: "wod", nom: "Warlords of Draenor", image: "wod.png" },
  { id: "legion", nom: "Legion", image: "legion.png" },
  { id: "bfa", nom: "Battle for Azeroth", image: "bfa.png" },
  { id: "shadowlands", nom: "Shadowlands", image: "shadowlands.png" },
  { id: "dragonflight", nom: "Dragonflight", image: "dragonflight.png" },
  { id: "tww", nom: "The War Within", image: "tww.png" },
  { id: "midnight", nom: "Midnight", image: "midnight.png" },
];
