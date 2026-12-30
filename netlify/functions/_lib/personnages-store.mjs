import { getStore } from "@netlify/blobs";
import { getAccount } from "./battlenet-store.mjs";
import { finDe } from "./evenements.mjs";
import { getEvenement } from "./evenements-store.mjs";
import { classeParNom } from "./questions.mjs";

// Le personnage WoW que chaque inscrit amène à un évènement, choisi par lui sur la page « Mes inscriptions ».
// Rangé sous serveur/message/membre/rang : un inscrit peut venir avec plusieurs personnages, chacun a son rang.
// { cle } : un personnage de son compte Battle.net, relu là-bas à chaque fois. Rien n'est copié : délier le compte ou le laisser expirer l'efface aussi d'ici.
// { nom, royaume } : écrit à la main par celui qui n'a pas relié Battle.net.
const choix = () => getStore({ name: "discord-evenements-personnages", consistency: "strong" });
const prefixe = (...morceaux) => `${morceaux.join("/")}/`;

export const clePersonnage = (c) => `${c.realmSlug}/${c.id}`;

export const saveChoix = ({ serveur, message }, membre, rang, valeur) => {
  const cle = `${serveur}/${message}/${membre}/${rang}`;
  return valeur ? choix().setJSON(cle, valeur) : choix().delete(cle);
};

// { "<membre>:<rang>": choix } d'un évènement, ou d'un seul de ses inscrits.
export async function listChoix({ serveur, message }, membre) {
  const s = choix();
  const { blobs } = await s.list({ prefix: membre ? prefixe(serveur, message, membre) : prefixe(serveur, message) });
  const lus = await Promise.all(blobs.map(async ({ key }) => [key.split("/").slice(2).join(":"), await s.get(key, { type: "json" })]));
  return Object.fromEntries(lus.filter(([, valeur]) => valeur));
}

// Un nom de personnage va dans une macro : des lettres seulement, et un royaume sans retour à la ligne ni barre oblique.
export function lirePersonnage({ nom, royaume }) {
  const propre = (v) => String(v ?? "").normalize("NFC").replace(/[’`]/g, "'").replace(/\s+/g, " ").trim();
  const [n, r] = [propre(nom), propre(royaume)];
  if (!/^\p{L}{2,12}$/u.test(n) || !/^\p{L}[\p{L}\p{N}' ()-]{1,39}$/u.test(r)) return null;
  return { nom: n[0].toUpperCase() + n.slice(1).toLowerCase(), royaume: r };
}

// Ce que les pages montrent d'un choix, ou null si son personnage n'est plus dans le compte.
export function montrerChoix(valeur, account) {
  if (!valeur?.cle) return valeur || null;
  const c = account?.characters?.find((p) => clePersonnage(p) === valeur.cle);
  if (!c) return null;
  const classe = classeParNom(c.class);
  return { cle: valeur.cle, nom: c.name, royaume: c.realm, niveau: c.level, faction: c.faction, classe: c.class, idClasse: classe?.id || null, icone: classe?.icone || null };
}

// Les personnages choisis pour un évènement, pour ses organisateurs : { "<membre>:<rang>": { nom, royaume, classe, icone… } }.
export async function personnagesChoisis(e) {
  const lus = Object.entries(await listChoix(e));
  const membres = [...new Set(lus.filter(([, v]) => v.cle).map(([cle]) => cle.split(":")[0]))];
  const comptes = new Map(await Promise.all(membres.map(async (id) => [id, await getAccount(id)])));
  return Object.fromEntries(lus.map(([cle, v]) => [cle, montrerChoix(v, comptes.get(cle.split(":")[0]))]).filter(([, v]) => v));
}

// Efface les choix un mois après la fin de l'évènement.
const GARDE_MS = 30 * 24 * 60 * 60 * 1000;
export async function purgeChoix() {
  const s = choix();
  const { blobs } = await s.list();
  const toutes = blobs.map((b) => b.key);
  let removed = 0;
  for (const id of new Set(toutes.map((cle) => cle.split("/").slice(0, 2).join("/")))) {
    const e = await getEvenement(...id.split("/"));
    if (e && finDe(e) * 1000 + GARDE_MS > Date.now()) continue;
    const cles = toutes.filter((cle) => cle.startsWith(`${id}/`));
    await Promise.all(cles.map((cle) => s.delete(cle)));
    removed += cles.length;
  }
  return removed;
}
