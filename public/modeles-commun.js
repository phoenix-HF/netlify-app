// Modèles d'évènement : partagé par la liste des évènements, la page d'un évènement et celle d'un modèle.
import { serveur } from "/common.js";
import { imagePour } from "/editeur-image.js";

export const adresseModeles = `/api/modeles/${serveur?.id}`;
export const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];

// Prochaine date qui convient au modèle, en secondes ; null s'il n'a ni jour ni heure.
// Un jour sans heure est proposé à 20 h.
export function prochaineDate({ jour, heure }) {
  if (jour === null && !heure) return null;
  const [h, m] = (heure || "20:00").split(":").map(Number);
  const d = new Date();
  d.setHours(h, m, 0, 0);
  while (d <= new Date() || (jour !== null && d.getDay() !== jour)) d.setDate(d.getDate() + 1);
  return Math.floor(d / 1000);
}

// Date proposée pour dupliquer un évènement : le même jour de la semaine et la même heure, une semaine plus tard ou la prochaine fois.
export function dateSuivante(debut) {
  const d = new Date(debut * 1000);
  do d.setDate(d.getDate() + 7); while (d <= new Date());
  return Math.floor(d / 1000);
}

// « Le mercredi à 21:00 » : le moment habituel d'un modèle, ou "".
export function momentHabituel({ jour, heure, heureFin }) {
  const quand = [jour !== null && `le ${JOURS[jour]}`, heure && `à ${heure}${heureFin ? ` – ${heureFin}` : ""}`].filter(Boolean).join(" ");
  return quand && quand[0].toUpperCase() + quand.slice(1);
}

// Formulaire avec une copie des images d'un évènement ou d'un modèle, pour l'enregistrer sur un autre.
export async function copierImages({ image, couverture, composition }) {
  const body = new FormData();
  for (const [nom, adresse] of Object.entries({ image, couverture })) {
    if (!adresse) continue;
    const res = await fetch(new URL(adresse).pathname);
    if (!res.ok) throw new Error("image_modele");
    body.append(nom, await res.blob());
  }
  if (composition) body.append("composition", JSON.stringify(composition));
  return body;
}

// Images d'un modèle pour un nouvel évènement, avec son jour et son titre. Renvoie { body, aVerifier } :
// aVerifier si l'image n'a pas pu être redessinée, et montre donc peut-être l'ancien jour.
export async function imagesDuModele(modele, evenement) {
  const body = modele.composition && (await imagePour(modele.composition, evenement).catch(() => null));
  return body ? { body } : { body: await copierImages(modele), aVerifier: !!modele.composition };
}
