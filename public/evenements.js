// Page « Évènements » : évènements à venir, antérieurs et modèles, en liste, en cartes ou sur un calendrier.
// L'admin y crée un évènement, puis ouvre sa page de gestion (evenement.js).
import { $, afficher, api, BOT_INDISPONIBLE, erreur, estAdmin, estProprietaire, gereEvenements, serveur, texteErreur, user } from "/common.js";
import { installerOrganisateurs } from "/choix-organisateurs.js";
import { compositionModele } from "/editeur-image.js";
import { installerAvance, recherche as compositionVoulue } from "/parametrage-avance.js";
import { montrerReponses, BOT_ANCIEN, dateEtHeures, estBrouillon, etatPublication, ferme, groupes, heureFin, heures, lienDiscord, lienPermission, lireFormulaire, lirePublication, nomMembre, organises, proposerFin, SANS_PERMISSION, suivreDebut, titreComplet } from "/evenements-commun.js";
import { formatDate, maintenant, murale, pourChamp, versSecondes } from "/fuseau.js";
import { actualiserPlanning, formulairePlanning, ouvrirPlanning } from "/planning.js";
import { adresseModeles, dateSuivante, imagesDuModele, JOURS, momentHabituel, prochaineDate } from "/modeles-commun.js";

const adresse = `/api/evenements/${serveur?.id}`;
let evenements = [];
let modeles = [];
let salon = null; // celui de tous les évènements : { id, nom, prive }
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

// ---- Recherche par nom, par date et par organisateur ----

const recherche = $("recherche");
const simplifier = (texte) => texte.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase(); // « evenement » trouve « Évènement »
// Le calendrier a déjà ses mois, et un modèle n'a pas de date.
const dateFiltrable = () => filtre !== "modeles" && vue !== "calendrier";

function retenus(elements) {
  const nom = simplifier(recherche.nom.value.trim());
  const organisateur = recherche.organisateur.value;
  const [du, au] = dateFiltrable() ? [recherche.du.value, recherche.au.value] : ["", ""];
  return elements.filter((e) => {
    const jour = (du || au) && pourChamp(e.debut).slice(0, 10);
    return simplifier(e.titre).includes(nom) && (!du || jour >= du) && (!au || jour <= au)
      && (!organisateur || e.organisateurs?.some((o) => o.id === organisateur));
  });
}
function proposerOrganisateurs() {
  const choisi = recherche.organisateur.value;
  const connus = new Map([...evenements, ...modeles].flatMap((e) => e.organisateurs || []).map((o) => [o.id, o.nom]));
  const tries = [...connus].sort(([, a], [, b]) => a.localeCompare(b, "fr"));
  recherche.organisateur.replaceChildren(new Option("Tous", ""), ...tries.map(([id, nom]) => new Option(nom, id)));
  recherche.organisateur.value = connus.has(choisi) ? choisi : "";
}
recherche.addEventListener("input", () => afficherPage());
recherche.addEventListener("submit", (e) => e.preventDefault());
recherche.addEventListener("reset", () => setTimeout(() => { afficherPage(); recherche.nom.focus(); })); // une fois les champs vidés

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
  const tous = choisis();
  const elements = retenus(tous);
  for (const l of recherche.querySelectorAll(".date")) l.hidden = !dateFiltrable();
  $("effacer").hidden = ![...new FormData(recherche).values()].some(Boolean);
  $("intro-modeles").hidden = !pourModeles;
  $("aucun").hidden = elements.length > 0;
  $("aucun").textContent = tous.length ? "Rien ne correspond à ta recherche." : VIDES[filtre];
  // Le calendrier reste affiché même vide : on y crée un évènement en cliquant sur un jour.
  for (const v of VUES) $(v).hidden = v !== vueActive || (!elements.length && v !== "calendrier");
  $("cartes").replaceChildren(...(vueActive === "cartes" ? elements.map(carte) : []));
  $("lignes").replaceChildren(...(vueActive === "liste" ? elements.map(ligne) : []));
  if (vueActive === "calendrier") afficherCalendrier(elements);
}

// ---- Liste et cartes ----

const dateCourte = formatDate({ weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" }); // jeudi 31/12/2026
const heureCourte = formatDate({ hour: "2-digit", minute: "2-digit" });
const cloner = (gabarit) => {
  const element = $(gabarit).content.firstElementChild.cloneNode(true);
  return [element, (s) => element.querySelector(s)];
};
const estModele = (e) => !e.message;

// Boutons d'un évènement ou d'un modèle, les mêmes dans la liste (icônes) et sur les cartes (textes).
function brancherActions(q, e) {
  if (estModele(e)) {
    const utiliser = Object.assign(document.createElement("button"), { type: "button", className: "btn discord petit", textContent: "Utiliser" });
    utiliser.setAttribute("aria-label", `Créer un évènement avec le modèle ${e.titre}`);
    utiliser.disabled = $("creer").hidden;
    utiliser.addEventListener("click", () => ouvrirCreation({ modele: e.id }));
    q(".gerer").href = `/evenements/modeles/${e.id}`;
    q(".gerer").before(utiliser);
    q(".voir").remove();
    q(".dupliquer").remove();
    return;
  }
  if (estBrouillon(e)) q(".voir").remove(); // pas encore dans Discord
  else {
    q(".voir").href = lienDiscord(e);
    q(".voir").setAttribute("aria-label", `Voir ${e.titre} dans Discord`);
  }
  q(".dupliquer").disabled = $("creer").hidden;
  q(".dupliquer").setAttribute("aria-label", `Dupliquer ${e.titre}`);
  q(".dupliquer").addEventListener("click", () => ouvrirCreation({ copie: e }));
}

function ligne(e) {
  const [tr, q] = cloner("ligne");
  brancherActions(q, e);
  q(".organisateurs-ligne").textContent = (e.organisateurs || []).map(nomMembre).join(", ");
  if (estModele(e)) {
    q(".titre").textContent = e.titre;
    q(".date").textContent = e.jour === null ? "" : JOURS[e.jour];
    q(".heure").textContent = [e.heure, e.heureFin].filter(Boolean).join(" – ");
    q(".compte-reponses").textContent = e.places ? `${e.places} au maximum` : "Sans limite";
    q(".gerer").setAttribute("aria-label", `Paramètres du modèle ${e.titre}`);
    return tr;
  }
  q(".titre").textContent = titreComplet(e);
  q(".date").textContent = dateCourte.format(e.debut * 1000);
  q(".heure").textContent = heures(e);
  q(".gerer").href = `/evenements/${e.message}#parametres`;
  q(".gerer").setAttribute("aria-label", `Paramètres de ${e.titre}`);
  if (estBrouillon(e)) q(".autres").textContent = etatPublication(e);
  else {
    const { compte, attente, colonnes, sansReponse } = e.inscrits.tableau;
    q(".compte-reponses").textContent = `${compte} présent${parseInt(compte, 10) > 1 ? "s" : ""}`;
    q(".autres").textContent = [
      e.quotas && colonnes.map((g) => `${g.nom} ${g.compte}`).join(", "),
      attente.lignes.length && `${attente.compte} en attente`,
      sansReponse.lignes.length && `${sansReponse.compte} en attente de réponse`,
      e.inscrits.absent.length && `${e.inscrits.absent.length} absent${e.inscrits.absent.length > 1 ? "s" : ""}`,
    ].filter(Boolean).join(", ");
  }
  return tr;
}

function carte(e) {
  const [li, q] = cloner("modele");
  brancherActions(q, e);
  q("img").hidden = !e.image;
  if (e.image) q("img").src = e.image;
  q(".description").textContent = e.description;
  q(".organises").textContent = organises(e);
  q(".composition").textContent = compositionVoulue(e);
  q(".composition").hidden = !q(".composition").textContent;
  const remplacerReponses = (texte) =>
    q(".reponses").replaceWith(Object.assign(document.createElement("p"), { className: "muted petit", textContent: texte }));
  if (estModele(e)) {
    q("h3").textContent = e.titre;
    q(".quand").textContent = momentHabituel(e);
    remplacerReponses(e.places ? `${e.places} inscrits au maximum` : "Sans limite d'inscrits");
    Object.assign(q(".gerer"), { className: "btn secondaire petit", textContent: "Modifier" });
    return li;
  }
  q("h3").textContent = titreComplet(e);
  q(".quand").textContent = dateEtHeures(e);
  if (estBrouillon(e)) remplacerReponses(etatPublication(e));
  else montrerReponses(q(".reponses"), groupes(e));
  const fini = ferme(e) && !estBrouillon(e);
  q(".gerer").href = `/evenements/${e.message}${fini ? "#inscriptions" : ""}`;
  q(".gerer").textContent = fini ? "Voir les inscrits" : "Gérer";
  return li;
}

// ---- Calendrier : un mois, du lundi au dimanche. Les jours sont ceux du serveur, voir murale() dans fuseau.js. ----

const nomMois = new Intl.DateTimeFormat("fr-BE", { month: "long", year: "numeric" });
const nomJour = new Intl.DateTimeFormat("fr-BE", { weekday: "long", day: "numeric", month: "long" });
const debutMois = (date, decalage = 0) => new Date(date.getFullYear(), date.getMonth() + decalage, 1);

$("jours-semaine").append(...["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."]
  .map((j) => Object.assign(document.createElement("span"), { textContent: j })));
$("mois-avant").addEventListener("click", () => { mois = debutMois(mois, -1); afficherCalendrier(retenus(choisis())); });
$("mois-apres").addEventListener("click", () => { mois = debutMois(mois, 1); afficherCalendrier(retenus(choisis())); });
$("mois-actuel").addEventListener("click", () => { mois = debutMois(murale()); afficherCalendrier(retenus(choisis())); });

function afficherCalendrier(elements) {
  // S'ouvre sur le mois du prochain évènement, ou du plus récent pour les antérieurs.
  mois ??= debutMois(elements.length ? murale(elements[0].debut) : murale());
  const texte = nomMois.format(mois);
  $("mois").textContent = texte[0].toUpperCase() + texte.slice(1);
  const parJour = Map.groupBy([...elements].sort((a, b) => a.debut - b.debut), (e) => murale(e.debut).toDateString());
  const fin = debutMois(mois, 1);
  const cases = [];
  const aujourdhui = murale().setHours(0, 0, 0, 0);
  const jour = new Date(mois);
  jour.setDate(1 - ((mois.getDay() + 6) % 7));
  let trouves = 0;
  while (jour < fin || cases.length % 7) {
    const duJour = parJour.get(jour.toDateString()) || [];
    const li = document.createElement("li");
    li.classList.toggle("hors-mois", jour.getMonth() !== mois.getMonth());
    li.classList.toggle("vide", !duJour.length);
    if (jour.toDateString() === murale().toDateString()) li.setAttribute("aria-current", "date");
    const date = Object.assign(document.createElement("time"), { dateTime: jour.toLocaleDateString("sv-SE") });
    date.append(
      Object.assign(document.createElement("span"), { className: "numero", textContent: jour.getDate(), ariaHidden: "true" }),
      Object.assign(document.createElement("span"), { className: "complet", textContent: nomJour.format(jour) }),
    );
    const passe = jour < aujourdhui;
    li.classList.toggle("passe", passe);
    if (!passe && !$("creer").hidden) {
      // Le bouton couvre toute la case, sous les évènements.
      const jourVoulu = date.dateTime;
      const creer = Object.assign(document.createElement("button"), { type: "button", className: "creer-jour", textContent: "+", title: "Créer un évènement ce jour" });
      creer.setAttribute("aria-label", `Créer un évènement le ${nomJour.format(jour)}`);
      creer.addEventListener("click", () => ouvrirCreation({ jour: jourVoulu }));
      li.append(creer);
    }
    li.append(date, ...duJour.map((e) => {
      const lien = Object.assign(document.createElement("a"), { href: `/evenements/${e.message}`, title: titreComplet(e) });
      lien.classList.toggle("annule", e.etat === "annule");
      lien.classList.toggle("brouillon", estBrouillon(e));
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
const cleOnglet = () => `onglet-evenements-${salon?.id}`;
const salonPrive = () => !!salon?.prive;
function aiderOnglet() {
  const coche = formulaire.onglet.checked;
  $("onglet-prive").hidden = !coche || !salonPrive();
  $("onglet-permission").hidden = !coche || ongletPermis;
  $("onglet-permission").firstElementChild.textContent = SANS_PERMISSION;
  $("onglet-permission").lastElementChild.hidden = !estAdmin(serveur);
  $("onglet-permission").lastElementChild.href = lienPermission(serveur.id);
}
function proposerOnglet() {
  const dernier = localStorage.getItem(cleOnglet());
  formulaire.onglet.checked = dernier ? dernier === "oui" : !salonPrive();
  aiderOnglet();
}
formulaire.onglet.addEventListener("change", aiderOnglet);

const organisateurs = installerOrganisateurs($("organisateurs"));
const avance = installerAvance($("avance"));
let copie = null; // l'évènement à dupliquer
let jourVoulu = null; // le jour cliqué dans le calendrier, « 2027-01-15 »
// Ce qui remplit le formulaire : un modèle, l'évènement à dupliquer, ou rien.
const modeleChoisi = () => modeles.find((m) => m.id === formulaire.modele.value) || copie;

// Date de départ, au format du champ. Un jour cliqué garde l'heure habituelle du modèle, ou 20 h.
function dateDeDepart(modele) {
  if (jourVoulu) {
    const voulue = `${jourVoulu}T${modele?.heure || "20:00"}`;
    // Aujourd'hui, si cette heure est passée : la prochaine heure pleine, ou à choisir s'il est trop tard.
    if (versSecondes(voulue) * 1000 > Date.now()) return voulue;
    const prochaine = pourChamp(Math.ceil((Date.now() + 1) / 3600000) * 3600);
    return prochaine.startsWith(jourVoulu) ? prochaine : "";
  }
  const debut = modele && (modele.message ? dateSuivante(modele.debut) : prochaineDate(modele));
  return debut ? pourChamp(debut) : "";
}

function remplir() {
  const modele = modeleChoisi();
  const id = formulaire.modele.value;
  formulaire.reset();
  formulaire.modele.value = id;
  formulaire.debut.min = maintenant();
  $("formulaire-erreur").textContent = "";
  $("aide-image").textContent = modele?.image
    ? "Son image sera reprise, avec le jour et le titre de cet évènement si elle vient de l'éditeur."
    : "Tu pourras créer son image juste après.";
  organisateurs.montrer(modele?.organisateurs?.length ? modele.organisateurs : [{ id: user.id, nom: user.name }]);
  avance.montrer(modele || {});
  formulaire.debut.value = dateDeDepart(modele);
  proposerFin(formulaire, modele && (modele.message ? heureFin(modele) : modele.heureFin));
  if (!modele) return proposerOnglet();
  formulaire.titre.value = modele.titre;
  formulaire.description.value = modele.description;
  if (!modele.quotas) formulaire.places.value = modele.places || "";
  formulaire.onglet.checked = !!modele.onglet;
  aiderOnglet();
}
function ouvrirCreation({ modele = "", copie: aCopier = null, jour = null } = {}) {
  copie = aCopier;
  jourVoulu = jour;
  $("dialogue-titre").textContent = copie ? "Dupliquer un évènement" : "Créer un évènement";
  $("choix-modele").hidden = !modeles.length || !!copie;
  formulaire.modele.replaceChildren(new Option("Aucun", ""), ...modeles.map((m) => new Option(m.titre, m.id)));
  formulaire.modele.value = modele;
  remplir();
  $("dialogue-evenement").showModal();
}
suivreDebut(formulaire);
formulaire.modele.addEventListener("change", remplir);
$("creer").addEventListener("click", () => ouvrirCreation());

// Le brouillon est déjà enregistré : un échec est dit sur sa page, où l'image peut être refaite. Renvoie son code, ou null.
async function ajouterImage(modele, evenement) {
  try {
    if (modele.message) modele = { ...modele, composition: compositionModele(modele) };
    const { body, aVerifier } = await imagesDuModele(modele, evenement);
    await api(`${adresse}/${evenement.message}/image`, { method: "PUT", body });
    return aVerifier ? "image_a_verifier" : null;
  } catch { return "image_modele"; }
}

formulaire.addEventListener("submit", async (envoi) => {
  envoi.preventDefault();
  const body = { ...lireFormulaire(formulaire), ...avance.valeurs(), organisateurs: organisateurs.ids(), publierLe: lirePublication(formulaire) };
  const modele = modeleChoisi();
  bouton.disabled = true;
  $("formulaire-erreur").textContent = "";
  try {
    const { evenement } = await api(adresse, { method: "POST", body });
    if (!modele) localStorage.setItem(cleOnglet(), body.onglet ? "oui" : "non");
    const refus = modele?.image || modele?.carre ? await ajouterImage(modele, evenement) : null;
    location.href = `/evenements/${evenement.message}?${refus ? `erreur=${refus}` : "ok=brouillon_cree"}#parametres`;
  } catch (err) {
    $("formulaire-erreur").textContent = texteErreur(err.message);
    bouton.disabled = false;
  }
});

// ---- « Publier la semaine » : les brouillons d'une semaine et l'image de son planning, selon les jours choisis dans « Gérer le serveur » ----

const jourSemaine = formatDate({ weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const jourMois = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "long" });
let semaine = { premier: 1, dernier: 0 }; // jours, 0 pour dimanche
let depart; // premier jour de la semaine affichée
let publicationEnCours = false;
let planning = null; // réponse de /api/planning pour la semaine affichée ; null : pas encore lue, ou illisible

const departDe = (date, decalage = 0) => new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() - semaine.premier + 7) % 7) + decalage * 7);
// Le dernier jour, compris. Le même jour deux fois : jusqu'à la semaine suivante.
const finDe = (debut) => new Date(debut.getFullYear(), debut.getMonth(), debut.getDate() + ((semaine.dernier - semaine.premier + 7) % 7 || 7));
const dansSemaine = (liste, debut) => {
  const fin = finDe(debut);
  const lendemain = new Date(fin.getFullYear(), fin.getMonth(), fin.getDate() + 1);
  return liste.filter((e) => murale(e.debut) >= debut && murale(e.debut) < lendemain);
};
const deLaSemaine = (debut) => dansSemaine(aPublier(), debut);
const aPublier = () => evenements.filter((e) => estBrouillon(e) && !ferme(e)).sort((a, b) => a.debut - b.debut);
const cochees = () => [...$("semaine-liste").querySelectorAll("input:checked:enabled")];

const envoiPlanning = () => $("planning-envoyer").checked && !$("planning-envoyer").disabled;

function compterCochees() {
  const n = cochees().length;
  const quoi = [n && `${n} évènement${n > 1 ? "s" : ""}`, envoiPlanning() && "l'image du planning"].filter(Boolean);
  $("semaine-publier").disabled = !quoi.length || publicationEnCours;
  $("semaine-publier").textContent = publicationEnCours ? "Publication…" : `Publier ${quoi.join(" et ")}${quoi.length ? " " : ""}maintenant`;
}
// Le planning montre les évènements déjà publiés et les brouillons cochés.
const pourPlanning = () => {
  const choisis = new Set([...$("semaine-liste").querySelectorAll("input:checked")].map((c) => c.value));
  return dansSemaine(evenements, depart).filter((e) => (estBrouillon(e) ? choisis.has(e.message) : e.etat !== "annule"))
    .sort((a, b) => a.debut - b.debut);
};
function etatPlanning(lu) {
  planning = lu;
  const salon = lu?.salon;
  const possible = !!salon?.fichiers;
  $("planning-envoyer").disabled = !possible;
  $("planning-envoyer").checked = possible;
  $("planning-envoyer-texte").textContent = salon ? `Envoyer l'image du planning dans #${salon.nom}` : "Envoyer l'image du planning";
  $("planning-etat").replaceChildren(...(!lu ? ["Lecture du salon du planning…"]
    : !salon ? (estAdmin(serveur) ? ["Choisis d'abord son salon dans ", Object.assign(document.createElement("a"), { href: "/serveur.html#canaux", textContent: "Gérer le serveur > Canaux" }), "."]
      : ["Un admin doit d'abord choisir son salon dans « Gérer le serveur »."])
    : !possible ? [texteErreur("planning_permission")]
    : lu.envoye ? ["L'image déjà envoyée pour cette semaine sera remplacée."] : []));
  compterCochees();
}
async function lirePlanning() {
  const semaineLue = depart;
  etatPlanning(null);
  const voulu = () => ({ depart, fin: finDe(depart), evenements: pourPlanning() });
  ouvrirPlanning(voulu(), null);
  try {
    const lu = await api(`/api/planning/${serveur.id}/${depart.toLocaleDateString("sv-SE")}`);
    if (depart !== semaineLue) return;
    etatPlanning(lu);
    ouvrirPlanning(voulu(), lu);
  } catch (err) {
    if (depart === semaineLue) $("planning-etat").textContent = texteErreur(err.message);
  }
}
function afficherSemaine() {
  $("semaine-nom").textContent = `Du ${jourMois.format(depart)} au ${jourMois.format(finDe(depart))}`;
  $("semaine-avant").disabled = publicationEnCours || depart <= departDe(murale());
  $("semaine-apres").disabled = publicationEnCours;
  const choix = deLaSemaine(depart);
  $("semaine-vide").hidden = choix.length > 0;
  $("semaine-liste").replaceChildren(...choix.map((e) => {
    const li = document.createElement("li");
    const label = Object.assign(document.createElement("label"), { className: "case" });
    const textes = document.createElement("span");
    textes.append(
      Object.assign(document.createElement("strong"), { textContent: e.titre }),
      Object.assign(document.createElement("span"), { className: "muted petit", textContent: jourSemaine.format(e.debut * 1000) }),
      Object.assign(document.createElement("span"), { className: "muted petit etat", textContent: etatPublication(e) }),
    );
    label.append(Object.assign(document.createElement("input"), { type: "checkbox", checked: true, value: e.message }), textes);
    li.append(label);
    return li;
  }));
  lirePlanning();
}
$("publier-semaine").addEventListener("click", () => {
  // La première semaine qui a un brouillon ; une semaine plus courte que 7 jours peut en laisser de côté.
  const departs = aPublier().map((e) => departDe(murale(e.debut)));
  depart = departs.find((d) => deLaSemaine(d).length) || departDe(murale());
  afficherSemaine();
  $("dialogue-semaine").showModal();
});
$("semaine-avant").addEventListener("click", () => { depart = departDe(depart, -1); afficherSemaine(); });
$("semaine-apres").addEventListener("click", () => { depart = departDe(depart, 1); afficherSemaine(); });
$("semaine-liste").addEventListener("change", () => { compterCochees(); actualiserPlanning(pourPlanning()); });
$("planning-envoyer").addEventListener("change", compterCochees);

// Un par un, dans l'ordre des dates : les messages se suivent dans le salon, et un refus n'arrête pas les autres.
// L'image part en dernier, seulement si tout est publié : elle n'annonce pas un évènement refusé.
$("semaine").addEventListener("submit", async (envoi) => {
  envoi.preventDefault();
  if (publicationEnCours) return;
  const choisies = cochees();
  const avecPlanning = envoiPlanning();
  if (!choisies.length && !avecPlanning) return;
  publicationEnCours = true;
  $("planning-envoyer").disabled = true;
  for (const c of $("semaine-liste").querySelectorAll("input")) c.disabled = true;
  $("semaine-avant").disabled = $("semaine-apres").disabled = true;
  compterCochees();
  let publies = 0;
  const refuses = [];
  for (const c of choisies) {
    const etat = c.closest("li").querySelector(".etat");
    etat.textContent = "Publication…";
    try {
      await api(`${adresse}/${c.value}/publier`, { method: "POST", body: {} });
      etat.textContent = "Publié dans Discord.";
      publies++;
    } catch (err) {
      etat.textContent = texteErreur(err.message);
      etat.classList.add("erreur");
      refuses.push(c);
    }
  }
  let planningRefuse = null;
  if (avecPlanning && !refuses.length) {
    $("planning-etat").textContent = "Envoi de l'image…";
    try {
      await api(`/api/planning/${serveur.id}/${depart.toLocaleDateString("sv-SE")}`, { method: "PUT", body: await formulairePlanning() });
      afficher("succes", `Planning envoyé dans #${planning.salon.nom}.`);
    } catch (err) { planningRefuse = texteErreur(err.message); }
  }
  publicationEnCours = false;
  await charger().catch(() => {});
  if (publies) afficher("succes", publies > 1 ? `${publies} évènements publiés dans Discord.` : "Évènement publié dans Discord.");
  if (!refuses.length && !planningRefuse) return $("dialogue-semaine").close();
  $("planning-envoyer").disabled = !planning?.salon?.fichiers;
  if (avecPlanning) $("planning-etat").textContent = planningRefuse || "L'image partira quand tous les évènements cochés seront publiés. Décoche ceux que Discord refuse pour l'envoyer sans eux.";
  // Les refusés restent cochés, avec leur raison, pour un nouvel essai. Les publiés restent bloqués.
  for (const c of $("semaine-liste").querySelectorAll("input")) c.disabled = choisies.includes(c) && !refuses.includes(c);
  $("semaine-avant").disabled = depart <= departDe(murale());
  $("semaine-apres").disabled = false;
  compterCochees();
});

const AIDE_BOT = {
  non_configure: "Ajoute DISCORD_BOT_TOKEN sur Netlify, avec le même jeton que dans config.env sur le NAS, puis redéploie le site.",
  jeton: "Discord refuse le jeton enregistré sur Netlify. Mets dans DISCORD_BOT_TOKEN le même jeton que dans config.env sur le NAS, puis redéploie le site.",
  absent: "Le bot n'est pas sur ce serveur. Invite-le, puis recharge la page.",
  erreur: "Discord ne répond pas. Recharge la page dans un instant.",
  sans_salon: estAdmin(serveur || {}) ? "Choisis d'abord le salon où publier les évènements. Le bot doit pouvoir y écrire."
    : "Le salon des évènements n'est pas encore choisi, ou tu ne le vois pas dans Discord. Demande à un admin du serveur.",
};

// Ce que le bot ne peut pas faire autour des évènements, ou "".
function permissionsManquantes({ roles, fils, filsSalon }) {
  const noms = [!roles && "« Gérer les rôles »", !fils && "« Créer des fils publics » et « Envoyer des messages dans les fils »"].filter(Boolean);
  if (noms.length) {
    const sans = [!roles && "le rôle temporaire", !fils && "le fil de discussion et ses rappels"].filter(Boolean).join(", ");
    return `Il manque au bot ${noms.join(", ")} : il ne peut pas créer ${sans}.`;
  }
  return filsSalon ? "" : `Dans #${salon?.nom}, le bot ne peut pas créer de fil. Dans Discord : Modifier le salon > Permissions, autorise-lui « Créer des fils publics » et « Envoyer des messages dans les fils ».`;
}

async function charger() {
  const [data, lus] = await Promise.all([api(adresse), api(adresseModeles).catch(() => null)]);
  ({ evenements, salon, ongletPermis, semaine } = data);
  if (lus) ({ modeles } = lus);
  else erreur("modeles_indisponibles");
  const probleme = data.bot === "ok" ? (salon ? null : "sans_salon") : data.bot;
  $("etat-bot").hidden = !probleme;
  $("etat-bot").firstElementChild.textContent = !estProprietaire && ["non_configure", "jeton"].includes(probleme) ? BOT_INDISPONIBLE : AIDE_BOT[probleme] || "";
  $("inviter-bot").hidden = probleme !== "absent" || !estAdmin(serveur);
  $("choisir-salon").hidden = probleme !== "sans_salon" || !estAdmin(serveur);
  $("inviter-bot").href = lienPermission(serveur.id);
  $("creer").hidden = $("publier-semaine").hidden = !!probleme;
  const manque = permissionsManquantes(data.suivi);
  $("permissions-suivi").hidden = !!probleme || !manque;
  $("permissions-suivi").firstElementChild.textContent = manque;
  $("permissions-suivi").lastElementChild.hidden = !estAdmin(serveur) || (data.suivi.roles && data.suivi.fils);
  $("permissions-suivi").lastElementChild.href = lienPermission(serveur.id);
  $("bot-ancien").hidden = !estProprietaire || !!probleme || data.botAJour || !evenements.some((e) => !ferme(e) && !estBrouillon(e));
  $("bot-ancien").textContent = BOT_ANCIEN;
  if ($("dialogue-evenement").open) aiderOnglet(); // la permission vient peut-être d'être donnée
  proposerOrganisateurs();
  afficherPage();
}

// De retour sur l'onglet, les inscriptions ont pu changer.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && !$("vue").hidden) charger().catch(() => {});
});

if (!user) location.href = "/";
else if (!(await gereEvenements)) {
  $("chargement").hidden = true;
  $("reserve").hidden = false;
  // Un organisateur sans droit de gestion peut écrire aux inscrits de ses évènements.
  const { evenements: miens } = serveur ? await api(`/api/messages/${serveur.id}`).catch(() => ({ evenements: [] })) : { evenements: [] };
  $("organises").hidden = !miens.length;
  $("organises").querySelector("ul").replaceChildren(...miens.map((e) => {
    const li = document.createElement("li");
    li.append(Object.assign(document.createElement("a"), { href: `/evenements/${e.message}`, textContent: e.titre }), `, ${dateEtHeures(e)}`);
    return li;
  }));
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
      if (!$("creer").hidden) ouvrirCreation({ modele: aUtiliser.id });
    }
  } catch { erreur("evenements_indisponibles"); }
  $("chargement").hidden = true;
}
