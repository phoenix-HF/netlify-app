// Page « Évènements » : évènements à venir, antérieurs et modèles, en liste, en cartes ou sur un calendrier.
// L'admin y crée un évènement, puis ouvre sa page de gestion (evenement.js).
import { $, afficher, api, erreur, estAdmin, gereEvenements, serveur, texteErreur, user } from "/common.js";
import { installerOrganisateurs } from "/choix-organisateurs.js";
import { compositionModele } from "/editeur-image.js";
import { blocsReponses, BOT_ANCIEN, estBrouillon, etatPublication, ferme, lienDiscord, lienPermission, lireFormulaire, lirePublication, organises, pourChamp, quand, repartir, SANS_PERMISSION, titreComplet } from "/evenements-commun.js";
import { adresseModeles, dateSuivante, imagesDuModele, momentHabituel, prochaineDate } from "/modeles-commun.js";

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
  $("cartes").replaceChildren(...(vueActive === "cartes" ? elements.map((e) => rendu("modele", e)) : []));
  $("liste").replaceChildren(...(vueActive === "liste" ? elements.map((e) => rendu("ligne", e)) : []));
  if (vueActive === "calendrier") afficherCalendrier(elements);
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
  q(".organises").textContent = organises(e);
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
    utiliser.addEventListener("click", () => ouvrirCreation({ modele: e.id }));
    const modifier = q(".gerer");
    modifier.href = `/evenements/modeles/${e.id}`;
    if (carte) Object.assign(modifier, { className: "btn secondaire petit", textContent: "Modifier" });
    else modifier.setAttribute("aria-label", `Paramètres du modèle ${e.titre}`);
    modifier.before(utiliser);
    q(".voir").remove();
    q(".dupliquer").remove();
    return li;
  }
  q("h3").textContent = titreComplet(e);
  q(".quand").textContent = quand.format(e.debut * 1000);
  const brouillon = estBrouillon(e);
  if (brouillon) {
    // Pas encore dans Discord : ni réponses, ni lien.
    if (carte) q(".reponses").replaceWith(Object.assign(document.createElement("p"), { className: "muted petit", textContent: etatPublication(e) }));
    else q(".compte-reponses").textContent = etatPublication(e);
    q(".voir").remove();
  } else {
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
    q(".voir").setAttribute("aria-label", `Voir ${e.titre} dans Discord`);
  }
  q(".dupliquer").disabled = $("creer").hidden;
  q(".dupliquer").setAttribute("aria-label", `Dupliquer ${e.titre}`);
  q(".dupliquer").addEventListener("click", () => ouvrirCreation({ copie: e }));
  if (carte) {
    const fini = ferme(e) && !brouillon;
    q(".gerer").href = `/evenements/${e.message}${fini ? "#inscriptions" : ""}`;
    q(".gerer").textContent = fini ? "Voir les inscrits" : "Gérer";
  } else {
    q(".gerer").href = `/evenements/${e.message}#parametres`;
    q(".gerer").setAttribute("aria-label", `Paramètres de ${e.titre}`);
  }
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
  mois ??= debutMois(elements.length ? new Date(elements[0].debut * 1000) : new Date());
  const texte = nomMois.format(mois);
  $("mois").textContent = texte[0].toUpperCase() + texte.slice(1);
  const parJour = Map.groupBy([...elements].sort((a, b) => a.debut - b.debut), (e) => new Date(e.debut * 1000).toDateString());
  const fin = debutMois(mois, 1);
  const cases = [];
  const aujourdhui = new Date().setHours(0, 0, 0, 0);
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
const cleOnglet = () => `onglet-evenements-${formulaire.salon.value}`;
const salonPrive = () => !!salons.find((s) => s.id === formulaire.salon.value)?.prive;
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
formulaire.salon.addEventListener("change", () => { if (!modeleChoisi()) proposerOnglet(); else aiderOnglet(); });
formulaire.onglet.addEventListener("change", aiderOnglet);

const organisateurs = installerOrganisateurs($("organisateurs"));
let copie = null; // l'évènement à dupliquer
let jourVoulu = null; // le jour cliqué dans le calendrier, « 2027-01-15 »
// Ce qui remplit le formulaire : un modèle, l'évènement à dupliquer, ou rien.
const modeleChoisi = () => modeles.find((m) => m.id === formulaire.modele.value) || copie;

// Date de départ, au format du champ. Un jour cliqué garde l'heure habituelle du modèle, ou 20 h.
function dateDeDepart(modele) {
  if (jourVoulu) {
    const voulue = `${jourVoulu}T${modele?.heure || "20:00"}`;
    // Aujourd'hui, si cette heure est passée : la prochaine heure pleine, ou à choisir s'il est trop tard.
    if (new Date(voulue) > new Date()) return voulue;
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
  formulaire.debut.min = pourChamp(Date.now() / 1000);
  $("formulaire-erreur").textContent = "";
  $("aide-image").textContent = modele?.image
    ? "Son image sera reprise, avec le jour et le titre de cet évènement si elle vient de l'éditeur."
    : "Tu pourras créer son image juste après.";
  const salon = [modele?.salon, localStorage.getItem(`salon-evenements-${serveur.id}`)].find((s) => salons.some((x) => x.id === s));
  if (salon) formulaire.salon.value = salon;
  organisateurs.montrer(modele?.organisateurs?.length ? modele.organisateurs : [{ id: user.id, nom: user.name }]);
  formulaire.debut.value = dateDeDepart(modele);
  if (!modele) return proposerOnglet();
  formulaire.titre.value = modele.titre;
  formulaire.description.value = modele.description;
  formulaire.places.value = modele.places || "";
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
  const body = { ...lireFormulaire(formulaire), salon: formulaire.salon.value, organisateurs: organisateurs.ids(), publierLe: lirePublication(formulaire) };
  const modele = modeleChoisi();
  bouton.disabled = true;
  $("formulaire-erreur").textContent = "";
  try {
    const { evenement } = await api(adresse, { method: "POST", body });
    localStorage.setItem(`salon-evenements-${serveur.id}`, body.salon);
    if (!modele) localStorage.setItem(cleOnglet(), body.onglet ? "oui" : "non");
    const refus = modele?.image ? await ajouterImage(modele, evenement) : null;
    location.href = `/evenements/${evenement.message}?${refus ? `erreur=${refus}` : "ok=brouillon_cree"}#images`;
  } catch (err) {
    $("formulaire-erreur").textContent = texteErreur(err.message);
    bouton.disabled = false;
  }
});

// ---- « Publier la semaine » : les brouillons d'une semaine, selon les jours choisis dans « Gérer le serveur » ----

const jourSemaine = new Intl.DateTimeFormat("fr-BE", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const jourMois = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "long" });
let semaine = { premier: 1, dernier: 0 }; // jours, 0 pour dimanche
let depart; // premier jour de la semaine affichée
let publicationEnCours = false;

const departDe = (date, decalage = 0) => new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() - semaine.premier + 7) % 7) + decalage * 7);
// Le dernier jour, compris. Le même jour deux fois : jusqu'à la semaine suivante.
const finDe = (debut) => new Date(debut.getFullYear(), debut.getMonth(), debut.getDate() + ((semaine.dernier - semaine.premier + 7) % 7 || 7));
const deLaSemaine = (debut) => {
  const fin = finDe(debut);
  const lendemain = new Date(fin.getFullYear(), fin.getMonth(), fin.getDate() + 1);
  return aPublier().filter((e) => e.debut * 1000 >= debut && e.debut * 1000 < lendemain);
};
const aPublier = () => evenements.filter((e) => estBrouillon(e) && !ferme(e)).sort((a, b) => a.debut - b.debut);
const cochees = () => [...$("semaine-liste").querySelectorAll("input:checked:enabled")];

function compterCochees() {
  const n = cochees().length;
  $("semaine-publier").disabled = !n || publicationEnCours;
  $("semaine-publier").textContent = publicationEnCours ? "Publication…" : n > 1 ? `Publier ${n} évènements maintenant` : n ? "Publier 1 évènement maintenant" : "Publier maintenant";
}
function afficherSemaine() {
  $("semaine-nom").textContent = `Du ${jourMois.format(depart)} au ${jourMois.format(finDe(depart))}`;
  $("semaine-avant").disabled = publicationEnCours || depart <= departDe(new Date());
  $("semaine-apres").disabled = publicationEnCours;
  const choix = deLaSemaine(depart);
  $("semaine-vide").hidden = choix.length > 0;
  $("semaine-publier").hidden = !choix.length;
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
  compterCochees();
}
$("publier-semaine").addEventListener("click", () => {
  // La première semaine qui a un brouillon ; une semaine plus courte que 7 jours peut en laisser de côté.
  const departs = aPublier().map((e) => departDe(new Date(e.debut * 1000)));
  depart = departs.find((d) => deLaSemaine(d).length) || departDe(new Date());
  afficherSemaine();
  $("dialogue-semaine").showModal();
});
$("semaine-avant").addEventListener("click", () => { depart = departDe(depart, -1); afficherSemaine(); });
$("semaine-apres").addEventListener("click", () => { depart = departDe(depart, 1); afficherSemaine(); });
$("semaine-liste").addEventListener("change", compterCochees);

// Un par un, dans l'ordre des dates : les messages se suivent dans le salon, et un refus n'arrête pas les autres.
$("semaine").addEventListener("submit", async (envoi) => {
  envoi.preventDefault();
  if (publicationEnCours) return;
  const choisies = cochees();
  if (!choisies.length) return;
  publicationEnCours = true;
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
  publicationEnCours = false;
  await charger().catch(() => {});
  if (publies) afficher("succes", publies > 1 ? `${publies} évènements publiés dans Discord.` : "Évènement publié dans Discord.");
  if (!refuses.length) return $("dialogue-semaine").close();
  // Les refusés restent cochés, avec leur raison, pour un nouvel essai. Les publiés restent bloqués.
  for (const c of $("semaine-liste").querySelectorAll("input")) c.disabled = choisies.includes(c) && !refuses.includes(c);
  $("semaine-avant").disabled = depart <= departDe(new Date());
  $("semaine-apres").disabled = false;
  compterCochees();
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
  ({ evenements, salons, ongletPermis, semaine } = data);
  if (lus) ({ modeles } = lus);
  else erreur("modeles_indisponibles");
  const probleme = data.bot === "ok" ? (salons.length ? null : "sans_salon") : data.bot;
  $("etat-bot").hidden = !probleme;
  $("etat-bot").firstElementChild.textContent = AIDE_BOT[probleme] || "";
  $("inviter-bot").hidden = probleme !== "absent" || !estAdmin(serveur);
  $("inviter-bot").href = lienPermission(serveur.id);
  $("creer").hidden = $("publier-semaine").hidden = !!probleme;
  $("bot-ancien").hidden = !!probleme || data.botAJour || !evenements.some((e) => !ferme(e) && !estBrouillon(e));
  $("bot-ancien").textContent = BOT_ANCIEN;
  if ($("dialogue-evenement").open) aiderOnglet(); // la permission vient peut-être d'être donnée
  else formulaire.salon.replaceChildren(...salons.map((s) => new Option(`#${s.nom}`, s.id)));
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
