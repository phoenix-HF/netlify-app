// Modèles d'évènement : partagé par la liste des évènements, la page d'un évènement et celle d'un modèle.
import { serveur } from "/common.js";
import { imagePour } from "/editeur-image.js";
import { maintenant, plusJours, pourChamp, versSecondes } from "/fuseau.js";

export const adresseModeles = `/api/modeles/${serveur?.id}`;
export const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];

// Prochaine date qui convient au modèle, en secondes ; null s'il n'a ni jour ni heure.
// Un jour sans heure est proposé à 20 h.
export function prochaineDate({ jour, heure }) {
  if (jour === null && !heure) return null;
  let date = maintenant().slice(0, 10);
  const debut = () => versSecondes(`${date}T${heure || "20:00"}`);
  while (debut() * 1000 <= Date.now() || (jour !== null && new Date(date).getUTCDay() !== jour)) date = plusJours(date, 1);
  return debut();
}

// Date proposée pour dupliquer un évènement : le même jour de la semaine et la même heure, une semaine plus tard ou la prochaine fois.
export function dateSuivante(debut) {
  let [date, heure] = pourChamp(debut).split("T");
  let suivante;
  do {
    date = plusJours(date, 7);
    suivante = versSecondes(`${date}T${heure}`);
  } while (suivante * 1000 <= Date.now());
  return suivante;
}

// « Le mercredi à 21:00 » : le moment habituel d'un modèle, ou "".
export function momentHabituel({ jour, heure, heureFin }) {
  const quand = [jour !== null && `le ${JOURS[jour]}`, heure && `à ${heure}${heureFin ? ` – ${heureFin}` : ""}`].filter(Boolean).join(" ");
  return quand && quand[0].toUpperCase() + quand.slice(1);
}

// Formulaire avec une copie des images d'un évènement ou d'un modèle, pour l'enregistrer sur un autre.
export async function copierImages({ image, couverture, carre, composition }) {
  const body = new FormData();
  for (const [nom, adresse] of Object.entries({ image, couverture, carre })) {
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
