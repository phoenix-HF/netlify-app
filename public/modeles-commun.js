// Modèles d'évènement : partagé par la liste des évènements, la page d'un évènement et celle d'un modèle.
import { serveur } from "/common.js";
import { compositionsDe, IMAGES } from "/compositions.js";
import { chargerOutils, imagePour } from "/editeur-image.js";
import { FORMATS } from "/images-commun.js";
import { maintenant, plusJours, pourChamp, versSecondes } from "/fuseau.js";

export const adresseModeles = `/api/modeles/${serveur?.id}`;
// La page d'un nouvel évènement, vide ou remplie avec un modèle, un évènement à dupliquer ({ copie }) ou un jour. Il est créé quand on l'enregistre.
export const adresseCreation = (depart = {}) => `/evenements/nouveau${Object.keys(depart).length ? `?${new URLSearchParams(depart)}` : ""}`;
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

async function copier(adresse) {
  const res = await fetch(new URL(adresse).pathname);
  if (!res.ok) throw new Error("image_modele");
  return res.blob();
}
export const aDesImages = (e) => IMAGES.some((cle) => e[cle]);

// Formulaire avec une copie des images d'un évènement ou d'un modèle, pour l'enregistrer sur un autre.
export async function copierImages(source) {
  const body = new FormData();
  for (const cle of IMAGES) if (source[cle]) body.append(cle, await copier(source[cle]));
  body.append("composition", JSON.stringify(compositionsDe(source.composition)));
  return body;
}

// Images d'un modèle pour un nouvel évènement, avec son jour et son titre. Renvoie { body, aVerifier } :
// aVerifier si une image n'a pas pu être redessinée, et montre donc peut-être l'ancien jour.
export async function imagesDuModele(modele, evenement) {
  const compositions = compositionsDe(modele.composition);
  const outils = Object.values(compositions).some(Boolean) && (await chargerOutils().catch(() => null));
  const body = new FormData();
  const nouvelles = {};
  let aVerifier = false;
  for (const [format, { cle }] of Object.entries(FORMATS)) {
    const refaite = outils && compositions[cle] && (await imagePour(compositions[cle], format, evenement).catch(() => null));
    if (refaite) {
      body.append(cle, refaite.image);
      nouvelles[cle] = refaite.composition;
    } else if (modele[cle]) {
      body.append(cle, await copier(modele[cle]));
      nouvelles[cle] = compositions[cle];
      aVerifier ||= !!compositions[cle];
    }
  }
  body.append("composition", JSON.stringify(nouvelles));
  return { body, aVerifier };
}
