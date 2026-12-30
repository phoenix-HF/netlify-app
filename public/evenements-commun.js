// Partagé par la liste des évènements et la page d'un évènement.
import { texteErreur } from "/common.js";

export const quand = new Intl.DateTimeFormat("fr-BE", { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
const jourHeure = new Intl.DateTimeFormat("fr-BE", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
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

// Les présents au-delà du maximum sont en liste d'attente.
export function repartir(e, presents = e.inscrits.present) {
  const retenus = e.places ? presents.slice(0, e.places) : presents;
  return { retenus, attente: presents.slice(retenus.length), compte: e.places ? `${retenus.length}/${e.places}` : `${retenus.length}` };
}

// Blocs « Peut-être (2) : Mira, Thrallou » d'une liste dl.reponses.
export const blocsReponses = (blocs) => blocs.map(([nom, compte, membres]) => {
  const div = document.createElement("div");
  const dt = document.createElement("dt");
  const dd = document.createElement("dd");
  dt.textContent = `${nom} (${compte})`;
  dd.textContent = membres.map(nomMembre).join(", ") || "Personne";
  div.append(dt, dd);
  return div;
});

// Heure locale au format du champ datetime-local.
export function pourChamp(secondes) {
  const d = new Date(secondes * 1000);
  return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export const lireFormulaire = (f) => ({
  titre: f.titre.value,
  description: f.description.value,
  debut: Math.floor(new Date(f.debut.value) / 1000),
  places: f.places.value ? Number(f.places.value) : null,
  onglet: f.onglet.checked,
});

// L'heure de publication choisie, en secondes ; null si le champ est vide.
export const lirePublication = (f) => (f.publierLe.value ? Math.floor(new Date(f.publierLe.value) / 1000) : null);

export const lienOnglet = (serveur, id) => `https://discord.com/events/${serveur}/${id}`;
export const lienPermission = (serveur) => `/api/admin/invite-bot?guild_id=${serveur}`;
export const SANS_PERMISSION = "Le bot n'a pas la permission « Créer des évènements » sur ce serveur.";

export const BOT_ANCIEN = "Le bot du NAS n'a pas encore la version qui gère le maximum, les numéros, l'ordre et l'image. Tes réglages sont gardés et s'appliqueront après sa mise à jour. Pour la faire tout de suite : Planificateur de tâches du NAS, « Mise à jour du bot », Exécuter.";
