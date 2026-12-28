import { getStore } from "@netlify/blobs";
import { appToken, region, staticGet } from "./battlenet.mjs";
import { getCatalogue } from "./wow-catalogue.mjs";

// Moyen d'obtention (vendeur, butin, quête…) de chaque monture, jouet et mascotte.
// Blizzard ne le donne que dans la fiche de chaque élément, soit des milliers d'appels au total.
// On les lit donc par lots, gardés dans Netlify Blobs et partagés entre tous les utilisateurs :
// chaque appel de getSources() avance d'un lot, et seul le premier visiteur attend.
const FICHES = { mounts: "mount", toys: "toy", pets: "pet" };
export const SOURCE_TYPES = Object.keys(FICHES);

const BATCH = 300;
const PARALLEL = 16;
const MIN_CALL_MS = 250; // 16 appels toutes les 250 ms au plus : sous la limite Blizzard de 100 par seconde
const MAX_AGE_MS = 28 * 24 * 60 * 60 * 1000; // relu chaque mois
const store = () => getStore({ name: "wow-sources", consistency: "strong" });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Renvoie { labels: { VENDOR: "Vendeur" }, sources: { id: "VENDOR" | null }, remaining, progressed },
// ou null si le catalogue n'est pas disponible. null pour un élément : Blizzard ne précise pas sa source.
export async function getSources(type) {
  const catalogue = await getCatalogue(type);
  if (!catalogue) return null;

  const key = `${region()}-${type}`;
  const saved = await store().get(key, { type: "json" });
  const data = saved && Date.now() - Date.parse(saved.startedAt) < MAX_AGE_MS
    ? saved : { startedAt: new Date().toISOString(), labels: {}, sources: {} };

  const pending = catalogue.map((c) => c.id).filter((id) => !(id in data.sources));
  const queue = pending.slice(0, BATCH);
  let read = 0;
  const token = queue.length ? await appToken() : null;
  if (token) {
    await Promise.all(Array.from({ length: PARALLEL }, async () => {
      while (queue.length) {
        const id = queue.shift();
        const [res] = await Promise.all([staticGet(token, `/data/wow/${FICHES[type]}/${id}`), pause(MIN_CALL_MS)]);
        // 404 : pas de fiche. Les autres erreurs sont réessayées au prochain lot.
        if (!res.ok && res.status !== 404) continue;
        const source = res.ok ? res.data.source : null;
        data.sources[id] = source?.type || null;
        if (source?.type && source.name) data.labels[source.type] = source.name;
        read++;
      }
    }));
    if (read) await store().setJSON(key, data);
  }
  if (pending.length && !read) console.error("Échec lecture moyens d'obtention", type);
  return { labels: data.labels, sources: data.sources, remaining: pending.length - read, progressed: read > 0 };
}
