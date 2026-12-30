// Partagé par la liste des évènements et la page d'un évènement.
export const quand = new Intl.DateTimeFormat("fr-BE", { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
export const ferme = (e) => e.etat !== "ouvert" || e.debut * 1000 <= Date.now();
export const titreComplet = (e) => (e.etat === "annule" ? "[Annulé] " : "") + e.titre;
export const lienDiscord = (e) => `https://discord.com/channels/${e.serveur}/${e.salon}/${e.message}`;
export const nomMembre = (m) => m.nom || "Membre";

export const organises = (e) => (e.organisateurs?.length ? `Organisé par ${e.organisateurs.map(nomMembre).join(", ")}` : "");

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

export const lienOnglet = (serveur, id) => `https://discord.com/events/${serveur}/${id}`;
export const lienPermission = (serveur) => `/api/admin/invite-bot?guild_id=${serveur}`;
export const SANS_PERMISSION = "Le bot n'a pas la permission « Créer des évènements » sur ce serveur.";

export const BOT_ANCIEN = "Le bot du NAS n'a pas encore la version qui gère le maximum, les numéros, l'ordre et l'image. Tes réglages sont gardés et s'appliqueront après sa mise à jour. Pour la faire tout de suite : Planificateur de tâches du NAS, « Mise à jour du bot », Exécuter.";
