// Partagé par les listes (wow.js) et les fiches (fiche.js) : montures, mascottes, jouets et housing.
import { api, erreur } from "/common.js";
import { EXTENSIONS } from "/extensions.js";

export const COLLECTIONS = {
  "/mascottes": {
    type: "pets", titre: "Mascottes", tousTitre: "Toutes les mascottes",
    details: (p) => [p.nombre > 1 && `× ${p.nombre}`, p.level && `Niveau ${p.level}`, p.quality],
  },
  "/jouets": { type: "toys", titre: "Jouets", tousTitre: "Tous les jouets", details: () => [] },
  "/montures": { type: "mounts", titre: "Montures", tousTitre: "Toutes les montures", details: () => [] },
  "/housing": {
    type: "decor", titre: "Housing", tousTitre: "Toutes les décorations",
    details: (d) => [d.quantity > 1 && `× ${d.quantity}`],
  },
};

export const nomElement = (item) => item.name || `Sans nom (n° ${item.id})`;

// Noms plus courts que ceux de Blizzard, pour le sous-menu. Posés à l'affichage : la mise à jour du catalogue ne les efface pas.
const NOMS_COURTS = { PETSTORE: "Boutique", TCG: "Jeu de cartes" };

// Catalogue du jeu, rempli par scripts/maj-data.mjs. Sans lui, on montre au moins ce qui est obtenu.
export async function lireCatalogue(type) {
  const catalogue = await api(`/data/${type}.json`).catch(() => { erreur("catalogue_indisponible"); return { items: [] }; });
  for (const code in NOMS_COURTS) if (catalogue.sources?.[code]) catalogue.sources[code] = NOMS_COURTS[code];
  return catalogue;
}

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
  if (item.image.startsWith("objets/")) img.className = "icone"; // jouets et décorations : une petite icône, pas un rendu
  img.loading = "lazy";
  img.alt = "";
  img.src = `/data/images/${item.image}.webp`;
  cadre.replaceChildren(img);
}

// Icônes des extensions d'un élément, dans l'ordre de sortie.
export function iconesExtensions(tags = []) {
  return EXTENSIONS.filter((e) => tags.includes(e.id)).map((e) => {
    if (e.image) {
      const img = document.createElement("img");
      img.className = `extension-icone extension-${e.id}`;
      img.src = `/images/extensions/${e.image}`;
      img.alt = img.title = e.nom;
      return img;
    }
    const badge = document.createElement("span");
    badge.className = "extension";
    badge.textContent = e.nom;
    return badge;
  });
}
