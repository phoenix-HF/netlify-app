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
// Un brouillon n'a jamais eu lieu : il n'est pas antérieur, même si sa date est passée.
export const anterieur = (e) => ferme(e) && !estBrouillon(e);
export const titreComplet = (e) => ({ annule: "[Annulé] ", brouillon: "[Brouillon] " }[e.etat] || "") + e.titre;
export const lienDiscord = (e) => `https://discord.com/channels/${e.serveur}/${e.salon}/${e.message}`;
export const nomMembre = (m) => m.nom || "Membre";

export const organises = (e) => (e.organisateurs?.length ? `Organisé par ${e.organisateurs.map(nomMembre).join(", ")}` : "");

// Où en est la publication d'un brouillon.
export function etatPublication(e) {
  if (ferme(e)) return "Sa date est passée : change-la pour pouvoir le publier.";
  if (e.erreur) return `Discord a refusé la publication. ${texteErreur(e.erreur)}`;
  if (!e.publierLe) return "Pas de publication prévue.";
  return e.publierLe * 1000 > Date.now() ? `Publication prévue le ${jourHeure.format(e.publierLe * 1000)}.` : "Publication dans quelques minutes.";
}

// Ce que montre la carte d'un évènement, en blocs pour montrerReponses(), comme dans Discord : en colonnes si l'évènement demande le rôle ou la faction.
export function groupes(e) {
  const { compte, present, colonnes, sansReponse, attente } = e.inscrits.tableau;
  return [
    ...(colonnes ? [{ nom: "Présents", compte }, ...colonnes.map((c) => ({ ...c, colonne: true }))] : [{ nom: "Présent", compte, lignes: present }]),
    ...[sansReponse, attente].filter((g) => g.lignes.length),
  ];
}

export const images = (icones, texte) => icones.map((nom) =>
  Object.assign(document.createElement("img"), { src: `/icones-jeu/${nom}.png`, alt: "", title: texte, width: 20, height: 20 }));

// Les personnages d'un inscrit, avec leurs icônes et leurs noms. Sans réponse à montrer : « ×2 », ou rien.
export function details(m) {
  if (!m.persos?.length) return m.nombre ? [m.nombre] : [];
  return m.persos.map(({ icones, texte }) => {
    const span = Object.assign(document.createElement("span"), { className: "personnage" });
    span.append(...images(icones, ""), texte);
    return span;
  });
}

// Comme sur la carte Discord : les icônes devant le nom. Le détail se lit en passant dessus.
function inscrit(m) {
  const ligne = Object.assign(document.createElement("div"), { className: "personnage" });
  ligne.append(...(m.persos || []).flatMap(({ role, icones, texte }) => [role, ...images(icones, texte)]), [nomMembre(m), m.nombre].filter(Boolean).join(" "));
  return ligne;
}

// Remplit une liste dl.reponses. blocs : [{ nom, compte, lignes, colonne }] ; sans lignes, le titre seul.
export function montrerReponses(dl, blocs) {
  dl.dataset.colonnes = blocs.filter((b) => b.colonne).length;
  dl.replaceChildren(...blocs.map(({ nom, compte, lignes, colonne, icone }) => {
    const div = document.createElement("div");
    const dt = document.createElement("dt");
    dt.append(...images(icone ? [icone] : [], ""), `${nom} (${compte})`);
    div.append(dt);
    if (!lignes) return div;
    const dd = document.createElement("dd");
    if (lignes.length && (colonne || lignes.some((m) => m.persos?.length))) dd.append(...lignes.map(inscrit));
    else dd.textContent = lignes.map((m) => [nomMembre(m), m.nombre].filter(Boolean).join(" ")).join(", ") || "Personne";
    div.classList.toggle("colonne", !!colonne);
    div.append(dd);
    return div;
  }));
}

// Le début choisi, « 2027-01-15T21:00 », ou "" s'il manque le jour ou l'heure.
const lireDebut = (f) => (f.jour.value && f.heure.value ? `${f.jour.value}T${f.heure.value}` : "");
// L'heure de fin choisie : la première fois où il est cette heure après le début, donc le lendemain après minuit.
function lireFin(debut, heure) {
  const jour = debut.slice(0, 10);
  const fin = versSecondes(`${jour}T${heure}`);
  return fin > versSecondes(debut) ? fin : versSecondes(`${plusJours(jour, 1)}T${heure}`);
}
const DUREE = 3 * 3600; // proposée d'office
export const heureFin = (e) => pourChamp(e.fin || e.debut + DUREE).slice(11);
export function proposerDebut(f, debut) {
  [f.jour.value, f.heure.value] = debut ? debut.split("T") : ["", ""];
}
// Tant que l'heure de fin n'a pas été choisie, elle suit le début.
export function proposerFin(f, fin = "") {
  f.fin.dataset.choisie = fin ? "oui" : "";
  const [h, m] = f.heure.value.split(":");
  f.fin.value = fin || (m ? `${String((Number(h) + DUREE / 3600) % 24).padStart(2, "0")}:${m}` : "");
}
export function suivreDebut(f) {
  f.fin.addEventListener("input", () => { f.fin.dataset.choisie = "oui"; });
  f.heure.addEventListener("input", () => { if (!f.fin.dataset.choisie) proposerFin(f); });
}
// « Durée totale : 3 h 30, jusqu'au lendemain. », ou "" s'il manque une heure.
export function ecrireDuree(f) {
  if (!f.heure.value || !f.fin.value) return "";
  // Sans jour, celui d'aujourd'hui ne sert qu'au calcul.
  const debut = lireDebut(f) || `${pourChamp(Date.now() / 1000).slice(0, 10)}T${f.heure.value}`;
  const minutes = Math.round((lireFin(debut, f.fin.value) - versSecondes(debut)) / 60);
  const [h, m] = [Math.floor(minutes / 60), minutes % 60];
  const duree = !h ? `${m} min` : `${h} h${m ? ` ${String(m).padStart(2, "0")}` : ""}`;
  return `Durée totale : ${duree}${f.fin.value <= f.heure.value ? ", jusqu'au lendemain" : ""}.`;
}

export const lireFormulaire = (f) => ({
  titre: f.titre.value,
  description: f.description.value,
  debut: versSecondes(lireDebut(f)),
  fin: lireFin(lireDebut(f), f.fin.value),
  places: f.places.value ? Number(f.places.value) : null,
  onglet: f.onglet.checked,
});

// L'heure de publication choisie, en secondes ; null si le champ est vide.
export const lirePublication = (f) => (f.publierLe.value ? versSecondes(f.publierLe.value) : null);

export const lienOnglet = (serveur, id) => `https://discord.com/events/${serveur}/${id}`;
export const lienPermission = (serveur) => `/api/admin/invite-bot?guild_id=${serveur}`;
export const SANS_PERMISSION = "Le bot n'a pas la permission « Créer des évènements » sur ce serveur.";

export const BOT_ANCIEN = "Le bot du NAS n'a pas encore la dernière version : certaines nouveautés s'appliqueront après sa mise à jour. Pour la faire tout de suite : Planificateur de tâches du NAS, « Mise à jour du bot », Exécuter.";
