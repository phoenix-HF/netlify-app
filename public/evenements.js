// Page « Évènements » : évènements à venir, antérieurs et modèles, en liste, en cartes ou sur un calendrier.
// L'admin y crée un évènement, puis ouvre sa page de gestion (evenement.js).
import { $, api, erreur, estAdmin, serveur, texteErreur, user } from "/common.js";
import { blocsReponses, BOT_ANCIEN, ferme, lienDiscord, lienPermission, lireFormulaire, pourChamp, quand, repartir, SANS_PERMISSION, titreComplet } from "/evenements-commun.js";
import { adresseModeles, imagesDuModele, momentHabituel, prochaineDate } from "/modeles-commun.js";

const adresse = `/api/evenements/${serveur?.id}`;
let evenements = [];
let modeles = [];
let salons = [];
let ongletPermis = false;

// ---- Filtre (dans l'adresse) et affichage (retenu dans le navigateur) ----

const VIDES = {
  "a-venir": "Aucun évènement à venir.",
  anterieurs: "Aucun évènement antérieur.",
  modeles: "Aucun modèle pour le moment. Tu peux aussi en faire un depuis la page d'un évènement.",
};
const VUES = ["cartes", "liste", "calendrier"];
let filtre = "a-venir";
let vue = VUES.find((v) => v === localStorage.getItem("vue-evenements")) || VUES[0];
let mois = null; // premier jour du mois affiché ; null : à choisir selon le filtre

const ouvrirAdresse = (filtreVoulu) => { filtre = filtreVoulu in VIDES ? filtreVoulu : "a-venir"; mois = null; };
ouvrirAdresse(location.hash.slice(1));

for (const b of $("filtres").children) {
  b.addEventListener("click", () => {
    ouvrirAdresse(b.dataset.filtre);
    history.replaceState(null, "", `#${filtre}`);
    afficherPage();
  });
}
for (const b of $("vues").children) {
  b.addEventListener("click", () => {
    vue = b.dataset.vue;
    localStorage.setItem("vue-evenements", vue);
    afficherPage();
  });
}

function choisis() {
  if (filtre === "modeles") return modeles;
  // Un évènement annulé est avec les antérieurs, même si sa date n'est pas passée.
  return filtre === "a-venir"
    ? evenements.filter((e) => !ferme(e)).sort((a, b) => a.debut - b.debut)
    : evenements.filter(ferme).sort((a, b) => b.debut - a.debut);
}

function afficherPage() {
  const pourModeles = filtre === "modeles";
  // Un modèle n'a pas de date : pas de calendrier.
  const vueActive = pourModeles && vue === "calendrier" ? VUES[0] : vue;
  for (const b of $("filtres").children) b.setAttribute("aria-pressed", b.dataset.filtre === filtre);
  for (const b of $("vues").children) {
    b.setAttribute("aria-pressed", b.dataset.vue === vueActive);
    b.hidden = pourModeles && b.dataset.vue === "calendrier";
  }
  const elements = choisis();
  $("intro-modeles").hidden = !pourModeles;
  $("aucun").hidden = elements.length > 0;
  $("aucun").textContent = VIDES[filtre];
  for (const v of VUES) $(v).hidden = v !== vueActive || !elements.length;
  $("cartes").replaceChildren(...(vueActive === "cartes" ? elements.map((e) => rendu("modele", e)) : []));
  $("liste").replaceChildren(...(vueActive === "liste" ? elements.map((e) => rendu("ligne", e)) : []));
  if (vueActive === "calendrier" && elements.length) afficherCalendrier(elements);
}

// ---- Liste et cartes ----

const nomSalon = (id) => {
  const salon = salons.find((s) => s.id === id);
  return salon ? `#${salon.nom}` : "";
};

// Une carte ou une ligne, pour un évènement ou un modèle.
function rendu(gabarit, e) {
  const li = $(gabarit).content.firstElementChild.cloneNode(true);
  const q = (s) => li.querySelector(s);
  const carte = gabarit === "modele";
  if (carte) {
    q("img").hidden = !e.image;
    if (e.image) q("img").src = e.image;
    q(".description").textContent = e.description;
  }
  q(".salon").textContent = nomSalon(e.salon);
  if (!e.message) {
    q("h3").textContent = e.titre;
    q(".quand").textContent = momentHabituel(e);
    const places = e.places ? `${e.places} inscrits au maximum` : "Sans limite d'inscrits";
    if (carte) q(".reponses").replaceWith(Object.assign(document.createElement("p"), { className: "muted petit", textContent: places }));
    else q(".compte-reponses").textContent = places;
    const utiliser = document.createElement("button");
    utiliser.type = "button";
    utiliser.className = "btn discord petit";
    utiliser.textContent = "Utiliser";
    utiliser.setAttribute("aria-label", `Créer un évènement avec le modèle ${e.titre}`);
    utiliser.disabled = $("creer").hidden;
    utiliser.addEventListener("click", () => ouvrirCreation(e.id));
    q(".gerer").replaceWith(utiliser);
    q(".voir").replaceWith(Object.assign(document.createElement("a"), {
      className: "btn secondaire petit", href: `/evenements/modeles/${e.id}`, textContent: "Modifier",
    }));
    return li;
  }
  q("h3").textContent = titreComplet(e);
  q(".quand").textContent = quand.format(e.debut * 1000);
  const { retenus, attente, compte } = repartir(e);
  const { peut_etre: peutEtre, absent } = e.inscrits;
  const reponses = [
    ["Présent", compte, retenus],
    ["Peut-être", peutEtre.length, peutEtre],
    ["Absent", absent.length, absent],
    ...(attente.length ? [["Liste d'attente", attente.length, attente]] : []),
  ];
  if (carte) q(".reponses").append(...blocsReponses(reponses));
  else q(".compte-reponses").textContent = reponses.map(([nom, nombre]) => `${nom} : ${nombre}`).join(" · ");
  q(".voir").href = lienDiscord(e);
  q(".gerer").href = `/evenements/${e.message}${ferme(e) ? "#inscriptions" : ""}`;
  q(".gerer").textContent = ferme(e) ? "Voir les inscrits" : "Gérer";
  return li;
}

// ---- Calendrier : un mois, du lundi au dimanche ----

const nomMois = new Intl.DateTimeFormat("fr-BE", { month: "long", year: "numeric" });
const nomJour = new Intl.DateTimeFormat("fr-BE", { weekday: "long", day: "numeric", month: "long" });
const heureCourte = new Intl.DateTimeFormat("fr-BE", { hour: "2-digit", minute: "2-digit" });
const debutMois = (date, decalage = 0) => new Date(date.getFullYear(), date.getMonth() + decalage, 1);

$("jours-semaine").append(...["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."]
  .map((j) => Object.assign(document.createElement("span"), { textContent: j })));
$("mois-avant").addEventListener("click", () => { mois = debutMois(mois, -1); afficherCalendrier(choisis()); });
$("mois-apres").addEventListener("click", () => { mois = debutMois(mois, 1); afficherCalendrier(choisis()); });
$("mois-actuel").addEventListener("click", () => { mois = debutMois(new Date()); afficherCalendrier(choisis()); });

function afficherCalendrier(elements) {
  // S'ouvre sur le mois du prochain évènement, ou du plus récent pour les antérieurs.
  mois ??= debutMois(new Date(elements[0].debut * 1000));
  const texte = nomMois.format(mois);
  $("mois").textContent = texte[0].toUpperCase() + texte.slice(1);
  const parJour = Map.groupBy([...elements].sort((a, b) => a.debut - b.debut), (e) => new Date(e.debut * 1000).toDateString());
  const fin = debutMois(mois, 1);
  const cases = [];
  const jour = new Date(mois);
  jour.setDate(1 - ((mois.getDay() + 6) % 7));
  let trouves = 0;
  while (jour < fin || cases.length % 7) {
    const duJour = parJour.get(jour.toDateString()) || [];
    const li = document.createElement("li");
    li.classList.toggle("hors-mois", jour.getMonth() !== mois.getMonth());
    li.classList.toggle("vide", !duJour.length);
    if (jour.toDateString() === new Date().toDateString()) li.setAttribute("aria-current", "date");
    const date = Object.assign(document.createElement("time"), { dateTime: pourChamp(jour / 1000).slice(0, 10) });
    date.append(
      Object.assign(document.createElement("span"), { className: "numero", textContent: jour.getDate(), ariaHidden: "true" }),
      Object.assign(document.createElement("span"), { className: "complet", textContent: nomJour.format(jour) }),
    );
    li.append(date, ...duJour.map((e) => {
      const lien = Object.assign(document.createElement("a"), { href: `/evenements/${e.message}`, title: titreComplet(e) });
      lien.classList.toggle("annule", e.etat === "annule");
      lien.append(Object.assign(document.createElement("strong"), { textContent: heureCourte.format(e.debut * 1000) }), ` ${titreComplet(e)}`);
      return lien;
    }));
    if (!li.classList.contains("hors-mois")) trouves += duJour.length;
    cases.push(li);
    jour.setDate(jour.getDate() + 1);
  }
  $("jours").replaceChildren(...cases);
  $("mois-vide").hidden = trouves > 0;
}

// ---- Création ----

const formulaire = $("formulaire");
const bouton = formulaire.querySelector("[type=submit]");

// L'onglet « Évènements » est visible de tout le serveur : coché d'office, sauf pour un salon privé.
// Le dernier choix fait pour ce salon est repris.
const cleOnglet = () => `onglet-evenements-${formulaire.salon.value}`;
const salonPrive = () => !!salons.find((s) => s.id === formulaire.salon.value)?.prive;
function aiderOnglet() {
  const coche = formulaire.onglet.checked;
  $("onglet-prive").hidden = !coche || !salonPrive();
  $("onglet-permission").hidden = !coche || ongletPermis;
  $("onglet-permission").firstElementChild.textContent = SANS_PERMISSION;
  $("onglet-permission").lastElementChild.href = lienPermission(serveur.id);
}
function proposerOnglet() {
  const dernier = localStorage.getItem(cleOnglet());
  formulaire.onglet.checked = dernier ? dernier === "oui" : !salonPrive();
  aiderOnglet();
}
formulaire.salon.addEventListener("change", () => { if (!modeleChoisi()) proposerOnglet(); else aiderOnglet(); });
formulaire.onglet.addEventListener("change", aiderOnglet);

const modeleChoisi = () => modeles.find((m) => m.id === formulaire.modele.value);
function remplir() {
  const modele = modeleChoisi();
  const id = formulaire.modele.value;
  formulaire.reset();
  formulaire.modele.value = id;
  formulaire.debut.min = pourChamp(Date.now() / 1000);
  $("formulaire-erreur").textContent = "";
  $("aide-image").textContent = modele?.image
    ? "L'image du modèle sera ajoutée, avec le jour et le titre de cet évènement si elle vient de l'éditeur."
    : "Tu pourras créer son image juste après.";
  const salon = [modele?.salon, localStorage.getItem(`salon-evenements-${serveur.id}`)].find((s) => salons.some((x) => x.id === s));
  if (salon) formulaire.salon.value = salon;
  if (!modele) return proposerOnglet();
  formulaire.titre.value = modele.titre;
  formulaire.description.value = modele.description;
  formulaire.places.value = modele.places || "";
  formulaire.onglet.checked = modele.onglet;
  const debut = prochaineDate(modele);
  if (debut) formulaire.debut.value = pourChamp(debut);
  aiderOnglet();
}
function ouvrirCreation(id = "") {
  $("choix-modele").hidden = !modeles.length;
  formulaire.modele.replaceChildren(new Option("Aucun", ""), ...modeles.map((m) => new Option(m.titre, m.id)));
  formulaire.modele.value = id;
  remplir();
  $("dialogue-evenement").showModal();
}
formulaire.modele.addEventListener("change", remplir);
$("creer").addEventListener("click", () => ouvrirCreation());

// L'évènement est déjà publié : un échec est dit sur sa page, où l'image peut être refaite. Renvoie son code, ou null.
async function ajouterImage(modele, evenement) {
  try {
    const { body, aVerifier } = await imagesDuModele(modele, evenement);
    await api(`${adresse}/${evenement.message}/image`, { method: "PUT", body });
    return aVerifier ? "image_a_verifier" : null;
  } catch { return "image_modele"; }
}

formulaire.addEventListener("submit", async (envoi) => {
  envoi.preventDefault();
  const body = { ...lireFormulaire(formulaire), salon: formulaire.salon.value };
  const modele = modeleChoisi();
  bouton.disabled = true;
  $("formulaire-erreur").textContent = "";
  try {
    const { evenement } = await api(adresse, { method: "POST", body });
    localStorage.setItem(`salon-evenements-${serveur.id}`, body.salon);
    if (!modele) localStorage.setItem(cleOnglet(), body.onglet ? "oui" : "non");
    const refus = modele?.image ? await ajouterImage(modele, evenement) : null;
    location.href = `/evenements/${evenement.message}?${refus ? `erreur=${refus}` : "ok=evenement_publie"}#images`;
  } catch (err) {
    $("formulaire-erreur").textContent = texteErreur(err.message);
    bouton.disabled = false;
  }
});

const AIDE_BOT = {
  non_configure: "Ajoute DISCORD_BOT_TOKEN sur Netlify, avec le même jeton que dans config.env sur le NAS, puis redéploie le site.",
  jeton: "Discord refuse le jeton enregistré sur Netlify. Mets dans DISCORD_BOT_TOKEN le même jeton que dans config.env sur le NAS, puis redéploie le site.",
  absent: "Le bot n'est pas sur ce serveur. Invite-le, puis recharge la page.",
  erreur: "Discord ne répond pas. Recharge la page dans un instant.",
  sans_salon: "Le bot ne peut publier dans aucun salon. Dans Discord, donne-lui « Voir le salon », « Envoyer des messages » et « Intégrer des liens ».",
};

async function charger() {
  const [data, lus] = await Promise.all([api(adresse), api(adresseModeles).catch(() => null)]);
  ({ evenements, salons, ongletPermis } = data);
  if (lus) ({ modeles } = lus);
  else erreur("modeles_indisponibles");
  const probleme = data.bot === "ok" ? (salons.length ? null : "sans_salon") : data.bot;
  $("etat-bot").hidden = !probleme;
  $("etat-bot").firstElementChild.textContent = AIDE_BOT[probleme] || "";
  $("inviter-bot").hidden = probleme !== "absent";
  $("inviter-bot").href = lienPermission(serveur.id);
  $("creer").hidden = !!probleme;
  $("bot-ancien").hidden = !!probleme || data.botAJour || !evenements.some((e) => !ferme(e));
  $("bot-ancien").textContent = BOT_ANCIEN;
  if ($("dialogue-evenement").open) aiderOnglet(); // la permission vient peut-être d'être donnée
  else formulaire.salon.replaceChildren(...salons.map((s) => new Option(`#${s.nom}`, s.id)));
  afficherPage();
}

// De retour sur l'onglet, les inscriptions ont pu changer.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && !$("vue").hidden) charger().catch(() => {});
});

if (!user) location.href = "/";
else if (!serveur || !estAdmin(serveur)) {
  $("chargement").hidden = true;
  $("reserve").hidden = false;
} else {
  try {
    await charger();
    $("vue").hidden = false;
    // Lien « Utiliser ce modèle » de la page d'un modèle.
    const aUtiliser = modeles.find((m) => location.hash === `#utiliser-${m.id}`);
    if (aUtiliser) {
      history.replaceState(null, "", "#modeles");
      ouvrirAdresse("modeles");
      afficherPage();
      if (!$("creer").hidden) ouvrirCreation(aUtiliser.id);
    }
  } catch { erreur("evenements_indisponibles"); }
  $("chargement").hidden = true;
}
