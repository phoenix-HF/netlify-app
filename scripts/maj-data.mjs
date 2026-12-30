// Remplit public/data/ avec le catalogue du jeu lu chez Blizzard : montures, jouets, mascottes, décorations de logis (housing) et hauts faits.
// Télécharge aussi les images des montures et des mascottes, et les icônes des jouets, des décorations et des hauts faits,
// dans public/data/images/.
// Une image déjà là est gardée.
// Les pages lisent ces fichiers, le site n'appelle donc jamais Blizzard pour le catalogue.
// Lancé chaque matin par .github/workflows/maj-data.yml. S'arrête tout de suite si le patch est celui de
// public/data/patch.json, sauf avec --forcer. À la main :
//   npm install --no-save sharp
//   BATTLENET_CLIENT_ID=… BATTLENET_CLIENT_SECRET=… node scripts/maj-data.mjs --forcer
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { lireEtapes } from "./etapes.mjs";
import { appToken, isConfigured, staticGet } from "../netlify/functions/_lib/battlenet.mjs";

const DOSSIER = process.env.DATA_DIR || new URL("../public/data/", import.meta.url).pathname;
const IMAGES = `${DOSSIER}/images`;
const IMAGE = { width: 480, height: 360 };
const FOND_IMAGE = "#1a1a1a"; // celui des rendus de Blizzard
const PARALLELE = 16;
// Blizzard accepte 100 appels par seconde et 36 000 par heure, puis répond 429. Une lecture complète en demande environ 27 000.
const ECART_MS = 15; // entre deux appels : 67 par seconde au plus
const ATTENTE_LIMITE_MS = Number(process.env.ATTENTE_LIMITE_MS) || 60000; // pause de tous les appels après un 429
const FIN_ATTENTES = Date.now() + 30 * 60000; // au-delà, on abandonne : la tâche GitHub est coupée à 45 minutes
const ESSAIS = 4;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Catégories racines « Tours de force » et « Héritage » : surtout des hauts faits qu'on ne peut plus obtenir.
const RACINES_RETIREES = new Set([81, 15234]);

if (!isConfigured()) {
  console.error("Il manque BATTLENET_CLIENT_ID ou BATTLENET_CLIENT_SECRET.");
  process.exit(1);
}
const token = await appToken();
if (!token) throw new Error("Battle.net refuse les identifiants.");

// Attend son tour : les appels partent un par un, espacés de ECART_MS, et aucun ne part pendant une pause.
let prochain = 0;
async function monTour() {
  for (;;) {
    const depart = Math.max(Date.now(), prochain);
    prochain = depart + ECART_MS;
    await pause(depart - Date.now());
    if (Date.now() >= finPause) return;
    prochain = Math.max(prochain, finPause);
  }
}

// Limite d'appels atteinte : tout s'arrête un moment, puis reprend là où on en était.
let finPause = 0;
function limiteAtteinte(chemin) {
  if (Date.now() < finPause) return; // réponse d'un appel parti avant la pause
  if (Date.now() > FIN_ATTENTES) throw new Error(`${chemin} : limite d'appels de Blizzard toujours atteinte, à relancer dans une heure.`);
  finPause = Date.now() + ATTENTE_LIMITE_MS;
  console.log(`Limite d'appels de Blizzard atteinte, pause de ${ATTENTE_LIMITE_MS / 1000} s.`);
}

// Lit une adresse, avec plusieurs essais. null si elle n'existe pas (404), erreur si Blizzard ne répond pas.
async function lire(chemin, langue) {
  for (let essai = 1; ;) {
    await monTour();
    const res = await staticGet(token, chemin, langue);
    if (res.ok) return res.data;
    if (res.status === 404) return null;
    if (res.status === 429) {
      limiteAtteinte(chemin);
      continue;
    }
    if (essai === ESSAIS) throw new Error(`${chemin} : ${res.error}`);
    await pause(1000 * essai++);
  }
}

// Applique fn à chaque élément, plusieurs à la fois.
async function pourChacun(elements, fn) {
  const file = [...elements];
  await Promise.all(Array.from({ length: PARALLELE }, async () => {
    while (file.length) await fn(file.shift());
  }));
}

// Version du jeu des données de Blizzard. Elle figure dans leurs liens : …?namespace=static-11.2.5_62213-eu
async function patchActuel() {
  const lien = (await lire("/data/wow/mount/index"))?._links?.self?.href || "";
  const [, patch, build] = lien.match(/static-([\d.]+)_(\d+)-/) || [];
  if (!patch) throw new Error(`Version du jeu introuvable dans « ${lien} ».`);
  return { patch, build: Number(build) };
}

async function index(type, cle, langue) {
  const data = await lire(`/data/wow/${type}/index`, langue);
  return (data?.[cle] || []).map(({ id, name }) => ({ id, name }));
}

// Entrées de travail oubliées par Blizzard : « [PH] Brown Cat Mount », « [DNT] Storm Pet Boss ».
const DE_TEST = /[[(](PH|DNT|DND)[\])]/i;

// Blizzard liste des entrées sans nom : on prend leur nom anglais s'il existe, sinon on les retire.
async function nommer(items, type, cle) {
  items = items.filter((i) => !DE_TEST.test(i.name));
  if (items.every((i) => i.name)) return items;
  const anglais = new Map((await index(type, cle, "en_US")).map((i) => [i.id, i.name]));
  return items.map((i) => ({ ...i, name: i.name || anglais.get(i.id) })).filter((i) => i.name && !DE_TEST.test(i.name));
}

// Nom de l'image d'un élément, sans extension. Les montures et les mascottes ont une apparence en 3D ;
// les jouets et les décorations n'ont que l'icône de leur objet. undefined s'il n'y a rien.
async function nomImage(type, fiche) {
  if (type === "decor") return fiche?.items?.id && `objets/${fiche.items.id}`;
  if (type === "toy") return fiche?.media?.id && `objets/${fiche.media.id}`;
  const creature = type === "pet" ? fiche?.creature?.id && await lire(`/data/wow/creature/${fiche.creature.id}`) : fiche;
  return creature?.creature_displays?.[0]?.id.toString();
}

// Blizzard n'a pas de type de source pour les décorations : il cite les hauts faits, quêtes ou recettes qui les donnent.
// On en déduit la catégorie, avec les codes des autres listes. Rien n'est dit des vendeurs et du butin :
// ces deux catégories sont ajoutées pour que le propriétaire puisse les choisir dans les fiches.
const SOURCES_DECOR = [
  ["achievements", { type: "ACHIEVEMENT", name: "Haut fait" }],
  ["quests", { type: "QUEST", name: "Quête" }],
  ["recipes", { type: "PROFESSION", name: "Métier" }],
];
const SOURCES_DECOR_EN_PLUS = { DROP: "Butin", VENDOR: "Vendeur" };
function sourceDecor(fiche) {
  const citees = [fiche?.source].flat();
  return SOURCES_DECOR.find(([cle]) => citees.some((s) => s?.[cle]?.length))?.[1];
}

// Montures, jouets, mascottes et décorations. Le moyen d'obtention n'est que dans la fiche de chaque élément.
async function collection(type, cle) {
  const items = await nommer(await index(type, cle), type, cle);
  const sources = type === "decor" ? { ...SOURCES_DECOR_EN_PLUS } : {};
  await pourChacun(items, async (item) => {
    const fiche = await lire(`/data/wow/${type}/${item.id}`);
    item.image = await nomImage(type, fiche);
    const source = type === "decor" ? sourceDecor(fiche) : fiche?.source;
    if (!source?.type) return;
    item.source = source.type;
    sources[source.type] = source.name || source.type;
  });
  return { sources: Object.fromEntries(Object.entries(sources).sort()), items };
}

// Blizzard laisse beaucoup de vide autour de la créature : on le coupe, puis on la centre dans l'image.
async function recadrer(jpeg) {
  const { data, info } = await sharp(jpeg).trim({ background: FOND_IMAGE, threshold: 12 }).png().toBuffer({ resolveWithObject: true });
  // Agrandie deux fois au plus, sinon les petites créatures seraient floues.
  const echelle = Math.min(2, (IMAGE.width - 24) / info.width, (IMAGE.height - 24) / info.height);
  const creature = await sharp(data).resize({ width: Math.max(1, Math.round(info.width * echelle)) }).toBuffer();
  return sharp({ create: { ...IMAGE, channels: 3, background: FOND_IMAGE } })
    .composite([{ input: creature }]).webp({ quality: 75 }).toBuffer();
}

const adresseImage = (media, cle) => media?.assets?.find((a) => a.key === cle)?.value;

// Image de Blizzard en WebP : le rendu recadré d'une apparence, ou l'icône d'un objet. false si Blizzard n'en a pas.
// L'adresse des icônes de hauts faits est déjà connue (iconesHautsFaits).
async function telecharger(nom) {
  const objet = nom.startsWith("objets/") && nom.slice("objets/".length);
  const icone = objet || iconesHautsFaits.has(nom);
  const adresse = iconesHautsFaits.get(nom)
    || adresseImage(await lire(objet ? `/data/wow/media/item/${objet}` : `/data/wow/media/creature-display/${nom}`), objet ? "icon" : "zoom");
  if (!adresse) return false;
  for (let essai = 1; ; essai++) {
    try {
      const res = await fetch(adresse, { signal: AbortSignal.timeout(20000) });
      if (res.status === 403 || res.status === 404) return false; // réponses du serveur d'images quand le rendu n'existe pas
      if (!res.ok) throw new Error(`http_${res.status}`);
      const jpeg = Buffer.from(await res.arrayBuffer());
      await writeFile(`${IMAGES}/${nom}.webp`, await (icone ? sharp(jpeg).webp({ quality: 85 }).toBuffer() : recadrer(jpeg)));
      return true;
    } catch (err) {
      if (essai === ESSAIS) throw new Error(`image ${nom} : ${err.message}`);
      await pause(1000 * essai);
    }
  }
}

// Télécharge les images qui manquent et retire celles qui ne servent plus. Une image en échec n'arrête pas
// la mise à jour : la carte reste sans image. Renvoie le nombre d'échecs.
async function images(items) {
  for (const sous of ["objets", "hauts-faits"]) await mkdir(`${IMAGES}/${sous}`, { recursive: true });
  const fichiers = await readdir(IMAGES, { recursive: true });
  const presentes = new Set(fichiers.filter((f) => f.endsWith(".webp")).map((f) => f.slice(0, -".webp".length)));
  const voulues = new Set(items.map((i) => i.image).filter(Boolean));
  const manquantes = [...voulues].filter((nom) => !presentes.has(nom));
  let echecs = 0;
  await pourChacun(manquantes, async (nom) => {
    try {
      if (await telecharger(nom)) presentes.add(nom);
    } catch (err) {
      echecs++;
      console.error(err.message);
    }
  });
  for (const item of items) if (!presentes.has(item.image)) delete item.image;
  const inutiles = [...presentes].filter((nom) => !voulues.has(nom));
  await Promise.all(inutiles.map((nom) => rm(`${IMAGES}/${nom}.webp`)));
  console.log(`images : ${presentes.size - inutiles.length} en tout, ${manquantes.length} demandées, ${echecs} en échec, ${items.filter((i) => !i.image).length} éléments sans image`);
  return echecs;
}

// Étapes des hauts faits, dans un fichier à part que la page ne lit qu'à l'ouverture d'un haut fait : numéro -> étapes.
const etapes = new Map();

// Icônes des hauts faits : nom de l'image -> adresse chez Blizzard. Beaucoup de hauts faits partagent la même.
const iconesHautsFaits = new Map();

// L'index des hauts faits mélange ceux des guildes et n'a pas les catégories : on lit chaque catégorie.
async function hautsFaits() {
  const liste = await lire("/data/wow/achievement-category/index");
  const guilde = new Set((liste?.guild_categories || []).map((c) => c.id));
  const categories = new Map();
  await pourChacun((liste?.categories || []).filter((c) => !guilde.has(c.id)), async ({ id }) => {
    const categorie = await lire(`/data/wow/achievement-category/${id}`);
    if (categorie && !categorie.is_guild_category) categories.set(id, categorie);
  });

  const items = new Map();
  const ordre = []; // catégories dans l'ordre du jeu, pour le menu de la page
  for (const categorie of categories.values()) {
    let racine = categorie;
    while (categories.has(racine.parent_category?.id)) racine = categories.get(racine.parent_category.id);
    const category = racine === categorie ? categorie.name : `${racine.name} › ${categorie.name}`;
    ordre.push({ name: category, rang: [racine.display_order ?? 0, racine.id, racine === categorie ? -1 : categorie.display_order ?? 0] });
    for (const { id, name } of categorie.achievements || []) {
      items.set(id, { id, name, category, ...(RACINES_RETIREES.has(racine.id) && { retired: true }) });
    }
  }
  ordre.sort((a, b) => a.rang[0] - b.rang[0] || a.rang[1] - b.rang[1] || a.rang[2] - b.rang[2]);

  // Description, points, récompense et icône ne sont que dans la fiche de chaque haut fait.
  const gardes = await nommer([...items.values()], "achievement", "achievements");
  await pourChacun(gardes, async (item) => {
    const fiche = await lire(`/data/wow/achievement/${item.id}`);
    if (fiche?.description) item.description = fiche.description;
    if (fiche?.points) item.points = fiche.points;
    if (fiche?.reward_description) item.reward = fiche.reward_description;
    const siennes = lireEtapes(fiche);
    if (siennes) {
      item.steps = true;
      etapes.set(item.id, siennes);
    }
    if (!fiche?.media?.id) return;
    const adresse = adresseImage(await lire(`/data/wow/media/achievement/${item.id}`), "icon");
    const nom = adresse?.match(/([\w-]+)\.\w+$/)?.[1].toLowerCase();
    if (!nom) return;
    item.image = `hauts-faits/${nom}`;
    iconesHautsFaits.set(item.image, adresse);
  });
  return { categories: ordre.map((c) => c.name), items: gardes };
}

// Un élément par ligne, trié par numéro : les différences restent lisibles dans Git.
async function enregistrer(nom, { sources, categories, items }) {
  const fichier = `${DOSSIER}/${nom}.json`;
  const avant = await readFile(fichier, "utf8").then((t) => JSON.parse(t).items.length, () => 0);
  // Une liste vide ou très réduite est une panne chez Blizzard, pas un patch.
  if (!items.length || items.length < avant * 0.8) throw new Error(`${nom} : ${items.length} éléments lus, ${avant} avant.`);
  items.sort((a, b) => a.id - b.id);
  const lignes = items.map((i) => JSON.stringify(i)).join(",\n");
  const entete = Object.entries({ sources, categories }).filter(([, v]) => v).map(([cle, v]) => `"${cle}":${JSON.stringify(v)},\n`).join("");
  await writeFile(fichier, `{${entete}"items":[\n${lignes}\n]}\n`);
  console.log(`${nom} : ${items.length} éléments (${avant} avant)`);
}

const fichierPatch = `${DOSSIER}/patch.json`;
const verifie = await readFile(fichierPatch, "utf8").then(JSON.parse, () => null);
const actuel = await patchActuel();
if (verifie?.patch === actuel.patch && verifie.build === actuel.build && !process.argv.includes("--forcer")) {
  console.log(`Toujours le patch ${actuel.patch} (${actuel.build}), rien à faire.`);
  process.exit(0);
}
console.log(`Patch ${actuel.patch} (${actuel.build}), avant : ${verifie ? `${verifie.patch} (${verifie.build})` : "aucun"}.`);

const catalogue = {
  mounts: await collection("mount", "mounts"),
  toys: await collection("toy", "toys"),
  pets: await collection("pet", "pets"),
  decor: await collection("decor", "decor_items"),
  achievements: await hautsFaits(),
};
const echecs = await images([catalogue.mounts, catalogue.toys, catalogue.pets, catalogue.decor, catalogue.achievements].flatMap((c) => c.items));
for (const [nom, contenu] of Object.entries(catalogue)) await enregistrer(nom, contenu);
const lignesEtapes = [...etapes].sort(([a], [b]) => a - b).map(([id, e]) => `"${id}":${JSON.stringify(e)}`);
await writeFile(`${DOSSIER}/etapes.json`, `{\n${lignesEtapes.join(",\n")}\n}\n`);
console.log(`etapes : ${etapes.size} hauts faits`);
// En dernier : si une liste ou une image échoue, le patch reste à vérifier et le prochain passage recommence.
if (!echecs) await writeFile(fichierPatch, `${JSON.stringify(actuel)}\n`);
