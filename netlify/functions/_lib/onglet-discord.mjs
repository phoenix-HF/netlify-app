import { botApi } from "./discord.mjs";
import { commence } from "./evenements.mjs";
import { getImage, getOnglet, saveOnglet } from "./evenements-store.mjs";

// L'évènement dans l'onglet « Évènements » du serveur Discord. Le site s'en occupe seul : tout changement passe par lui,
// même fait par une commande du bot. e.onglet dit si l'admin veut l'y voir ; le magasin garde ce que Discord montre :
// { id, contenu, image, erreur }.

const DUREE = 3 * 3600; // Discord exige une heure de fin, que le site ne demande pas
const NOM_MAX = 100;
const DESCRIPTION_MAX = 1000;

const couper = (texte, max) => {
  const lettres = [...texte];
  return lettres.length > max ? `${lettres.slice(0, max - 1).join("")}…` : texte;
};
const lien = (e) => `https://discord.com/channels/${e.serveur}/${e.salon}/${e.message}`;

export function contenuOnglet(e) {
  const inscription = `Pour t'inscrire, réponds avec les boutons ici : ${lien(e)}`;
  const place = DESCRIPTION_MAX - inscription.length - 2;
  return {
    name: couper(e.titre, NOM_MAX),
    description: e.description ? `${couper(e.description, place)}\n\n${inscription}` : inscription,
    scheduled_start_time: new Date(e.debut * 1000).toISOString(),
    scheduled_end_time: new Date((e.debut + DUREE) * 1000).toISOString(),
    entity_type: 3, // ailleurs que dans un salon vocal
    entity_metadata: { location: lien(e) },
    privacy_level: 2,
  };
}

// La couverture (5:2). Une image d'avant l'éditeur n'en a pas : Discord recadre alors celle du message.
async function lireImage(adresse) {
  const image = adresse && (await getImage(adresse.split("/").pop()));
  if (!image || !["image/jpeg", "image/png"].includes(image.type)) return null;
  return `data:${image.type};base64,${Buffer.from(image.contenu).toString("base64")}`;
}

async function appeler(methode, chemin, corps) {
  const res = await botApi(methode, chemin, corps);
  const texte = await res.text();
  let data = null;
  try { data = JSON.parse(texte); } catch {}
  if (!res.ok) console.error("Onglet Évènements de Discord", methode, res.status, texte.slice(0, 500));
  return { ok: res.ok, status: res.status, data };
}
const codeErreur = ({ status }) => (status === 403 ? "permission" : `discord_${status}`);

// Un évènement déjà créé, mais dont l'ID n'a pas pu être enregistré : évite un doublon.
async function retrouver(e, base) {
  const { ok, data } = await appeler("GET", base);
  return ok ? data.find((d) => d.entity_metadata?.location === lien(e) && d.status === 1)?.id : undefined;
}

async function appliquer(e, etat) {
  const base = `/guilds/${e.serveur}/scheduled-events`;
  if (e.etat !== "ouvert" || !e.onglet) {
    if (!etat.id) return {};
    const res = await appeler("DELETE", `${base}/${etat.id}`);
    return res.ok || res.status === 404 ? {} : { ...etat, erreur: codeErreur(res) };
  }
  const corps = contenuOnglet(e);
  const contenu = JSON.stringify(corps);
  const image = e.couverture || e.image || null;
  if (etat.id && !etat.erreur && etat.contenu === contenu && etat.image === image) return etat;

  const id = etat.id || (await retrouver(e, base));
  if (id) {
    const res = await appeler("PATCH", `${base}/${id}`, {
      ...corps, ...((!etat.id || etat.image !== image) && { image: await lireImage(image) }),
    });
    if (res.ok) return { id, contenu, image };
    // 404 : supprimé dans Discord. 180000 : terminé ou annulé dans Discord. On le recrée.
    if (res.status !== 404 && res.data?.code !== 180000) return { ...etat, id, erreur: codeErreur(res) };
  }
  const donnees = await lireImage(image);
  const res = await appeler("POST", base, { ...corps, ...(donnees && { image: donnees }) });
  return res.ok ? { id: res.data.id, contenu, image } : { erreur: codeErreur(res) };
}

// Ce que la page de l'évènement a besoin de savoir.
export const vueOnglet = ({ id = null, erreur = null } = {}) => ({ id, erreur });

// Met l'onglet en accord avec l'évènement. Ne lance jamais d'erreur : l'évènement et ses inscriptions passent avant.
// Un échec est gardé et retenté au prochain changement ou à la prochaine inscription.
export async function suivreOnglet(e) {
  let etat = {};
  try {
    etat = await getOnglet(e.serveur, e.message);
    // Une fois l'heure passée, Discord le démarre et le termine lui-même.
    if (e.etat === "ouvert" && commence(e)) return vueOnglet(etat);
    const nouveau = await appliquer(e, etat);
    if (JSON.stringify(nouveau) !== JSON.stringify(etat)) await saveOnglet(e.serveur, e.message, nouveau);
    return vueOnglet(nouveau);
  } catch (err) {
    console.error("Onglet Évènements de Discord", err);
    return vueOnglet({ ...etat, erreur: "discord_indisponible" });
  }
}
