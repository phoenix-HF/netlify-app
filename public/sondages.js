// Page « Sondages » : tous les sondages du serveur, rangés par état.
import { $, api, erreur, gereEvenements, serveur, user } from "/common.js";
import { adresseSondages, ecrireDates, ecrireRefus, lienDiscord, montrerEtatBot, montrerResultats } from "/sondages-commun.js";
import { calculer, ecrireParticipants, ETATS, etatDe } from "/sondages-regles.js";

const NOMS = { en_cours: "En cours", programme: "Programmés", brouillon: "Brouillons", termine: "Terminés", annule: "Annulés" };
const VIDES = { en_cours: "Aucun sondage en cours.", programme: "Aucun sondage programmé.", brouillon: "Aucun brouillon.", termine: "Aucun sondage terminé.", annule: "Aucun sondage annulé." };
let sondages = [];
let filtre = location.hash.slice(1) in ETATS ? location.hash.slice(1) : null; // dans l'adresse ; null : à choisir

const boutons = Object.entries(NOMS).map(([etat, nom]) => {
  const b = Object.assign(document.createElement("button"), { type: "button" });
  b.addEventListener("click", () => {
    filtre = etat;
    history.replaceState(null, "", `#${etat}`);
    montrer();
  });
  $("filtres").append(b);
  return { etat, nom, b };
});

const date = { en_cours: (s) => s.fin, programme: (s) => s.publierLe }; // le plus proche d'abord ; les autres : le plus récent d'abord
const trier = (liste, etat) => (date[etat] ? liste.sort((a, b) => date[etat](a) - date[etat](b)) : liste);

function carte(s) {
  const li = $("modele").content.firstElementChild.cloneNode(true);
  const q = (c) => li.querySelector(c);
  const etat = etatDe(s);
  q(".image").hidden = !s.image;
  if (s.image) q("img").src = s.image;
  q("h2").textContent = s.question;
  q(".quand").textContent = ecrireDates(s);
  q(".participants").textContent = ecrireRefus(s) || (s.message ? ecrireParticipants(calculer(s.options, s.votes).participants) : "");
  montrerResultats(q(".resultats"), s);
  q(".ouvrir").href = `/sondages/${s.id}`;
  q(".ouvrir").textContent = { en_cours: "Gérer", programme: "Modifier", brouillon: "Modifier" }[etat] || "Voir les résultats";
  if (etat === "annule" && !s.message) q(".ouvrir").textContent = "Voir";
  if (s.message) q(".voir").href = lienDiscord(s);
  else q(".voir").remove();
  q(".dupliquer").href = `/sondages/nouveau?copie=${s.id}`;
  return li;
}

function montrer() {
  const parEtat = Map.groupBy(sondages, (s) => etatDe(s));
  filtre ??= Object.keys(NOMS).find((etat) => parEtat.has(etat)) || "en_cours";
  for (const { etat, nom, b } of boutons) {
    b.textContent = `${nom} (${parEtat.get(etat)?.length || 0})`;
    b.setAttribute("aria-pressed", etat === filtre);
  }
  const liste = trier([...(parEtat.get(filtre) || [])], filtre);
  $("aucun").hidden = liste.length > 0;
  $("aucun").textContent = VIDES[filtre];
  $("cartes").replaceChildren(...liste.map(carte));
}

async function charger() {
  const recu = await api(adresseSondages);
  ({ sondages } = recu);
  montrerEtatBot(recu);
  montrer();
}

// De retour sur l'onglet, les votes ont pu changer.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && !$("vue").hidden) charger().catch(() => {});
});

if (!user) location.href = "/";
else {
  if (!serveur || !(await gereEvenements)) $("reserve").hidden = false;
  else {
    try {
      await charger();
      $("vue").hidden = false;
    } catch { erreur("sondages_indisponibles"); }
  }
  $("chargement").hidden = true;
}
