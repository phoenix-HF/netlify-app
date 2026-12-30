import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";
import { salonChoisi } from "./salon-evenements.mjs";

// Évènements pas encore publiés dans Discord, rangés sous serveur/id. Ils sont à part : le bot ne les voit jamais.
// Un brouillon a les champs d'un évènement, avec etat "brouillon", et son id à la place de l'ID du message (« message »).
// En plus : publierLe (en secondes, ou null), erreur (dernier refus de Discord) et enPublication (voir publication.mjs).
// Une fois publié, il ne reste que { publie: ID du message, salon, le }, pour renvoyer vers la page de l'évènement.
const brouillons = () => getStore({ name: "discord-evenements-brouillons", consistency: "strong" });
const cle = (serveur, id) => `${serveur}/${id}`;
// Un brouillon suit le salon des évènements du serveur, même changé après sa création.
const suivreSalon = (b, salon) => (salon && b.etat === "brouillon" ? { ...b, salon } : b);

// Même forme qu'un ID Discord : l'adresse d'un brouillon ressemble à celle d'un évènement.
export const nouvelId = () => (((BigInt(Date.now()) - 1420070400000n) << 22n) | BigInt(crypto.randomInt(2 ** 22))).toString();

// { brouillon, etag }, ou null. L'etag sert à n'enregistrer que si personne n'a changé le brouillon entre-temps.
export async function getBrouillon(serveur, id) {
  const [lu, salon] = await Promise.all([brouillons().getWithMetadata(cle(serveur, id), { type: "json" }), salonChoisi(serveur)]);
  return lu?.data && !lu.data.supprime ? { brouillon: suivreSalon(lu.data, salon), etag: lu.etag } : null;
}

const ecrire = async (serveur, id, donnees, etag) => {
  const { modified, etag: nouveau } = await brouillons().setJSON(cle(serveur, id), donnees, etag ? { onlyIfMatch: etag } : { onlyIfNew: true });
  return modified ? nouveau : null;
};
// Renvoie le nouvel etag, ou null si le brouillon a changé entre-temps.
export const saveBrouillon = (b, etag = null) => ecrire(b.serveur, b.message, b, etag);
export const marquerPublie = ({ serveur, message, salon }, publie, etag) =>
  ecrire(serveur, message, { publie, salon, le: Date.now() }, etag);

// Marqué avant d'être effacé : une publication qui commence au même moment s'arrête.
export async function deleteBrouillon({ serveur, message }, etag) {
  if (!(await ecrire(serveur, message, { supprime: true, le: Date.now() }, etag))) return false;
  await brouillons().delete(cle(serveur, message));
  return true;
}

async function lireTous(serveur) {
  const { blobs } = await brouillons().list(serveur ? { prefix: `${serveur}/` } : {});
  return Promise.all(blobs.map(async ({ key }) => ({ key, b: await brouillons().get(key, { type: "json" }) })));
}
export async function listBrouillons(serveur) {
  const [tous, salon] = await Promise.all([lireTous(serveur), salonChoisi(serveur)]);
  return tous.map(({ b }) => b).filter((b) => b?.etat === "brouillon").map((b) => suivreSalon(b, salon));
}

// Le renvoi vers l'évènement publié n'est utile qu'aux pages encore ouvertes.
const RENVOI_MS = 7 * 24 * 60 * 60 * 1000;

// Les brouillons de tous les serveurs ; efface au passage les renvois devenus inutiles.
export async function listEtPurger() {
  const tous = await lireTous();
  await Promise.all(tous.filter(({ b }) => b?.le && Date.now() - b.le > RENVOI_MS).map(({ key }) => brouillons().delete(key)));
  return tous.map(({ b }) => b).filter((b) => b?.etat === "brouillon");
}
