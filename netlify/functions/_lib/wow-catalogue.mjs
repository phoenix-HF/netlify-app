import { getStore } from "@netlify/blobs";
import { appToken, region, staticGet } from "./battlenet.mjs";

// Catalogue complet du jeu (tout ce qui existe, obtenu ou non). Il est le même pour tous :
// on le garde dans Netlify Blobs et on le relit chez Blizzard une fois par semaine.
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const store = () => getStore({ name: "wow-catalogue", consistency: "strong" });

const INDEXES = { mounts: "mount", toys: "toy", pets: "pet", achievements: "achievement" };
export const CATALOGUE_TYPES = Object.keys(INDEXES);
const VERSION = "v2"; // à changer quand le contenu du catalogue change, pour ne pas relire l'ancien (et ?v= dans wow.js, pour le cache du navigateur)

// Catégories racines « Tours de force » et « Héritage » : surtout des hauts faits qu'on ne peut plus obtenir.
const RETIRED_ROOTS = new Set([81, 15234]);
const PARALLEL = 10; // Blizzard limite à 100 appels par seconde

async function readIndex(type, token, locale) {
  const { ok, data } = await staticGet(token, `/data/wow/${INDEXES[type]}/index`, locale);
  return ok ? (data[type] || []).map(({ id, name }) => ({ id, name })) : null;
}

// Blizzard liste des entrées sans nom. On prend leur nom anglais s'il existe ; sinon on les retire,
// car elles ne disent rien au joueur et gonflent le total.
async function withNames(type, items, token) {
  if (!items || items.every((i) => i.name)) return items;
  const english = await readIndex(type, token, "en_US");
  if (!english) return null;
  const names = new Map(english.map((i) => [i.id, i.name]));
  const named = items.map((i) => ({ ...i, name: i.name || names.get(i.id) })).filter((i) => i.name);
  const missing = items.filter((i) => !i.name).length;
  console.log(`Catalogue ${type} : ${missing} sans nom français, dont ${items.length - named.length} retirés faute de nom anglais`);
  return named;
}

// L'index des hauts faits mélange ceux des guildes et n'a pas les catégories : on lit donc chaque catégorie.
async function readAchievements(token) {
  const index = await staticGet(token, "/data/wow/achievement-category/index");
  if (!index.ok) return null;
  const guild = new Set((index.data.guild_categories || []).map((c) => c.id));
  const queue = (index.data.categories || []).map((c) => c.id).filter((id) => !guild.has(id));

  const categories = new Map();
  let failed = false;
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    while (queue.length && !failed) {
      const path = `/data/wow/achievement-category/${queue.shift()}`;
      let res = await staticGet(token, path);
      if (!res.ok) res = await staticGet(token, path);
      if (res.ok) categories.set(res.data.id, res.data);
      else failed = true; // un catalogue incomplet ne doit pas être gardé une semaine
    }
  }));
  if (failed) return null;

  const items = new Map();
  for (const category of categories.values()) {
    if (category.is_guild_category) continue;
    let root = category;
    while (root.parent_category && categories.has(root.parent_category.id)) root = categories.get(root.parent_category.id);
    const label = root === category ? category.name : `${root.name} › ${category.name}`;
    for (const { id, name } of category.achievements || []) {
      items.set(id, { id, name, category: label, ...(RETIRED_ROOTS.has(root.id) && { retired: true }) });
    }
  }
  return [...items.values()];
}

// Renvoie la liste, ou null si Blizzard ne répond pas et qu'on n'a rien en réserve.
export async function getCatalogue(type) {
  const key = `${VERSION}-${region()}-${type}`;
  const saved = await store().get(key, { type: "json" });
  if (saved && Date.now() - Date.parse(saved.updatedAt) < MAX_AGE_MS) return saved.items;

  const token = await appToken();
  const raw = token && (type === "achievements" ? await readAchievements(token) : await readIndex(type, token));
  const items = raw && await withNames(type, raw, token);
  if (!items?.length) {
    console.error("Échec lecture catalogue WoW", type);
    return saved?.items || null;
  }
  items.sort((a, b) => a.name.localeCompare(b.name, "fr"));
  await store().setJSON(key, { updatedAt: new Date().toISOString(), items });
  return items;
}
