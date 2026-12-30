// Fuseau horaire du serveur courant : toutes les heures tapées et affichées sur le site le suivent, où que soit le visiteur.
import { api, erreur, serveur, user } from "/common.js";

const recu = user && serveur && (await api(`/api/fuseau/${serveur.id}`).catch(() => { erreur("fuseau_indisponible"); }));
export const FUSEAU = recu?.fuseau || "Europe/Brussels";
const nom = recu?.nom || "Bruxelles-Paris";

export const formatDate = (options) => new Intl.DateTimeFormat("fr-BE", { ...options, timeZone: FUSEAU });

const horloge = new Intl.DateTimeFormat("en-GB", {
  timeZone: FUSEAU, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
// Des secondes à « 2027-01-15T21:00 », le format du champ datetime-local.
export function pourChamp(secondes) {
  const { year, month, day, hour, minute } = Object.fromEntries(horloge.formatToParts(secondes * 1000).map((p) => [p.type, p.value]));
  return `${year}-${month}-${day}T${hour}:${minute}`;
}

// L'inverse. NaN si le champ est vide.
export function versSecondes(texte) {
  const voulu = Date.parse(`${texte}Z`) / 1000;
  if (Number.isNaN(voulu)) return NaN;
  const decalage = (s) => Date.parse(`${pourChamp(s)}Z`) / 1000 - s;
  // Deux fois : le décalage change aux passages à l'heure d'été et d'hiver.
  return voulu - decalage(voulu - decalage(voulu));
}

export const maintenant = () => pourChamp(Date.now() / 1000);
// Une date dont le jour et l'heure lus dans ce navigateur sont ceux du serveur, pour compter en jours et en mois.
export const murale = (secondes = Date.now() / 1000) => new Date(pourChamp(secondes));
// « 2027-01-31 » et 1 donnent « 2027-02-01 ».
export const plusJours = (jour, n) => new Date(Date.parse(jour) + n * 86400000).toISOString().slice(0, 10);

// Quand l'heure du visiteur n'est pas celle du serveur, la page dit de laquelle il s'agit.
const ici = new Date();
const memeHeure = ici.getHours() === murale().getHours() && ici.getMinutes() === murale().getMinutes();
for (const p of document.querySelectorAll(".fuseau")) {
  p.textContent = `Les heures sont celles du serveur : ${nom}.`;
  p.hidden = memeHeure;
}
