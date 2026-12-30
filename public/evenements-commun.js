// Partagé par la liste des évènements et la page d'un évènement.
import { texteErreur } from "/common.js";
import { formatDate, plusJours, pourChamp, versSecondes } from "/fuseau.js";

export const quand = formatDate({ weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
const jourHeure = formatDate({ weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
const heureSeule = formatDate({ hour: "2-digit", minute: "2-digit" });
// « 21:00 – 23:30 », ou « 21:00 » pour un évènement d'avant l'heure de fin.
export const heures = (e) => [e.debut, e.fin].filter(Boolean).map((s) => heureSeule.format(s * 1000)).join(" – ");
export const dateEtHeures = (e) => quand.format(e.debut * 1000) + (e.fin ? ` – ${heureSeule.format(e.fin * 1000)}` : "");
export const estBrouillon = (e) => e.etat === "brouillon"; // pas encore publié dans Discord
export const ferme = (e) => e.etat === "annule" || e.debut * 1000 <= Date.now();
export const titreComplet = (e) => ({ annule: "[Annulé] ", brouillon: "[Brouillon] " }[e.etat] || "") + e.titre;
export const lienDiscord = (e) => `https://discord.com/channels/${e.serveur}/${e.salon}/${e.message}`;
export const nomMembre = (m) => m.nom || "Membre";

export const organises = (e) => (e.organisateurs?.length ? `Organisé par ${e.organisateurs.map(nomMembre).join(", ")}` : "");

// Où en est la publication d'un brouillon.
export function etatPublication(e) {
  if (ferme(e)) return "Jamais publié, et sa date est passée.";
  if (e.erreur) return `Discord a refusé la publication. ${texteErreur(e.erreur)}`;
  if (!e.publierLe) return "Pas de publication prévue.";
  return e.publierLe * 1000 > Date.now() ? `Publication prévue le ${jourHeure.format(e.publierLe * 1000)}.` : "Publication dans quelques minutes.";
}

// Les réponses à un évènement, en blocs pour blocsReponses() : par rôle si l'évènement le demande, et l'attente s'il y en a une.
export function groupes(e) {
  const { tableau, incomplet, absent } = e.inscrits;
  return [
    ...(tableau.roles ? tableau.roles.map((g) => [g.nom, g.compte, g.lignes]) : [["Présent", tableau.compte, tableau.present]]),
    ...(tableau.attente.lignes.length ? [["Liste d'attente", tableau.attente.compte, tableau.attente.lignes]] : []),
    ...(incomplet.length ? [["Rôle à choisir", incomplet.length, incomplet]] : []),
    ["Absent", absent.length, absent],
  ];
}

// Les personnages d'un inscrit, avec leurs icônes. Sans réponse à montrer : « ×2 », ou rien.
export function details(m) {
  if (!m.persos?.length) return m.detail ? [m.detail] : [];
  return m.persos.map(({ icones, texte }) => {
    const span = Object.assign(document.createElement("span"), { className: "personnage" });
    span.append(...icones.map((nom) => Object.assign(document.createElement("img"), { src: `/icones-jeu/${nom}.png`, alt: "", width: 20, height: 20 })), texte);
    return span;
  });
}

// Blocs « Absent (2) : Mira, Thrallou » d'une liste dl.reponses.
export const blocsReponses = (blocs) => blocs.map(([nom, compte, membres]) => {
  const div = document.createElement("div");
  const dt = document.createElement("dt");
  const dd = document.createElement("dd");
  dt.textContent = `${nom} (${compte})`;
  // Avec des réponses aux questions, une ligne par personne.
  if (membres.some((m) => m.detail)) {
    dd.append(...membres.map((m) => {
      const ligne = document.createElement("div");
      ligne.append(Object.assign(document.createElement("strong"), { textContent: nomMembre(m) }), " ", ...details(m));
      return ligne;
    }));
  } else dd.textContent = membres.map(nomMembre).join(", ") || "Personne";
  div.append(dt, dd);
  return div;
});

// L'heure de fin choisie : la première fois où il est cette heure après le début, donc le lendemain après minuit.
function lireFin(debut, heure) {
  const jour = debut.slice(0, 10);
  const fin = versSecondes(`${jour}T${heure}`);
  return fin > versSecondes(debut) ? fin : versSecondes(`${plusJours(jour, 1)}T${heure}`);
}
const DUREE = 3 * 3600; // proposée d'office
export const heureFin = (e) => pourChamp(e.fin || e.debut + DUREE).slice(11);
// Tant que l'heure de fin n'a pas été choisie, elle suit le début.
export function proposerFin(f, fin = "") {
  f.fin.dataset.choisie = fin ? "oui" : "";
  f.fin.value = fin || (f.debut.value ? heureFin({ debut: versSecondes(f.debut.value) }) : "");
}
export function suivreDebut(f) {
  f.fin.addEventListener("input", () => { f.fin.dataset.choisie = "oui"; });
  f.debut.addEventListener("input", () => { if (!f.fin.dataset.choisie) proposerFin(f); });
}

export const lireFormulaire = (f) => ({
  titre: f.titre.value,
  description: f.description.value,
  debut: versSecondes(f.debut.value),
  fin: lireFin(f.debut.value, f.fin.value),
  places: f.places.value ? Number(f.places.value) : null,
  onglet: f.onglet.checked,
});

// L'heure de publication choisie, en secondes ; null si le champ est vide.
export const lirePublication = (f) => (f.publierLe.value ? versSecondes(f.publierLe.value) : null);

export const lienOnglet = (serveur, id) => `https://discord.com/events/${serveur}/${id}`;
export const lienPermission = (serveur) => `/api/admin/invite-bot?guild_id=${serveur}`;
export const SANS_PERMISSION = "Le bot n'a pas la permission « Créer des évènements » sur ce serveur.";

export const BOT_ANCIEN = "Le bot du NAS n'a pas encore la dernière version : certaines nouveautés s'appliqueront après sa mise à jour. Pour la faire tout de suite : Planificateur de tâches du NAS, « Mise à jour du bot », Exécuter.";
