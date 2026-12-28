// Partagé par les listes (wow.js) et les fiches (fiche.js) : montures, mascottes et jouets.
import { api, erreur } from "/common.js";
import { EXTENSIONS } from "/extensions.js";

export const COLLECTIONS = {
  "/mascottes": {
    type: "pets", titre: "Mascottes", tousTitre: "Toutes les mascottes",
    details: (p) => [p.nombre > 1 && `× ${p.nombre}`, p.level && `Niveau ${p.level}`, p.quality],
  },
  "/jouets": { type: "toys", titre: "Jouets", tousTitre: "Tous les jouets", details: () => [] },
  "/montures": { type: "mounts", titre: "Montures", tousTitre: "Toutes les montures", details: () => [] },
};

export const nomElement = (item) => item.name || `Sans nom (n° ${item.id})`;

// Catalogue du jeu, rempli par scripts/maj-data.mjs. Sans lui, on montre au moins ce qui est obtenu.
export const lireCatalogue = (type) =>
  api(`/data/${type}.json`).catch(() => { erreur("catalogue_indisponible"); return { items: [] }; });

// Corrections du propriétaire. Sans elles, on montre les valeurs de Blizzard.
export const lireCorrections = (type) =>
  api(`/api/corrections/${type}`).catch(() => { erreur("corrections_indisponibles"); return { sources: {}, items: {}, peutModifier: false }; });

export const corriger = (item, corrections) => ({ ...item, ...corrections.items[item.id] });

// Un seul élément par identifiant : on peut avoir plusieurs fois la même mascotte, on garde la meilleure.
export function regrouper(items) {
  const parId = new Map();
  for (const item of items) {
    const deja = parId.get(item.id);
    const meilleur = deja && (deja.level || 0) >= (item.level || 0) ? deja : item;
    parId.set(item.id, { ...meilleur, nombre: (deja?.nombre || 0) + 1, obtenu: true });
  }
  return parId;
}

export function remplirImage(cadre, item) {
  if (!item.image) {
    cadre.textContent = "Pas d'image";
    return;
  }
  const img = document.createElement("img");
  if (item.image.startsWith("objets/")) img.className = "icone"; // jouets : une petite icône, pas un rendu
  img.loading = "lazy";
  img.alt = "";
  img.src = `/data/images/${item.image}.webp`;
  cadre.replaceChildren(img);
}

// Badges des extensions d'un élément, dans l'ordre de sortie. long : nom complet au lieu de l'abrégé.
export function badgesExtensions(tags = [], long = false) {
  return EXTENSIONS.filter((e) => tags.includes(e.id)).map((e) => {
    const badge = document.createElement("span");
    badge.className = "extension";
    badge.style.background = e.couleur;
    badge.textContent = long ? e.nom : e.court;
    badge.title = e.nom;
    return badge;
  });
}
