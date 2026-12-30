// Page d'un évènement (/evenements/:message) : onglets Paramètres, Inscriptions et Images.
import { $, afficher, api, erreur, estAdmin, estProprietaire, gereEvenements, serveur, texteErreur, user } from "/common.js";
import { installerAvance, recherche } from "/parametrage-avance.js";
import { montrerReponses, BOT_ANCIEN, dateEtHeures, details, estBrouillon, etatPublication, ferme, heureFin, lienDiscord, lienOnglet, lienPermission, lireFormulaire, lirePublication, nomMembre, proposerFin, SANS_PERMISSION, titreComplet } from "/evenements-commun.js";
import { pourChamp } from "/fuseau.js";
import { installerOrganisateurs } from "/choix-organisateurs.js";
import { compositionModele } from "/editeur-image.js";
import { adresseModeles, copierImages } from "/modeles-commun.js";
import { ouvrirMp } from "/envoi-mp.js";
import { installerOnglets } from "/onglets.js";
import { avec, installerImages } from "/panneau-images.js";

const adresse = `/api/evenements/${serveur?.id}/${location.pathname.split("/")[2]}`;
const adresseMp = adresse.replace("/evenements/", "/messages/");
const formulaire = $("formulaire");
const organisateurs = installerOrganisateurs($("organisateurs"));
const avance = installerAvance($("avance"));
let evenement;
let presents = []; // l'ordre affiché, pas encore enregistré s'il diffère de celui de l'évènement
let formulaireTouche = false;
let ouvrirOnglet;

const ordreChange = () => presents.some((m, i) => m.id !== evenement.inscrits.present[i]?.id);

function deplacer(de, vers) {
  if (vers < 0 || vers >= presents.length || de === vers) return;
  presents.splice(vers, 0, ...presents.splice(de, 1));
  afficherInscrits();
}

function brancherRetrait(bouton, m, enAttente = false) {
  const nom = nomMembre(m);
  bouton.hidden = ferme(evenement);
  bouton.setAttribute("aria-label", `Retirer ${nom}`);
  bouton.addEventListener("click", () => {
    if (!confirm(`Retirer ${nom} de « ${evenement.titre} » ? ${nom} recevra un message privé et pourra se réinscrire.${enAttente ? "" : " Sa place sera proposée à la liste d'attente."}`)) return;
    avec(bouton, async () => {
      try {
        await api(adresse.replace("/evenements/", "/retraits/"), { method: "POST", body: { id: m.id } });
        afficher("succes", `${nom} n'est plus inscrit.`);
      } catch (err) { erreur(err.message); }
      await recharger().catch(() => {});
    });
  });
}

let glisse = null; // ID du membre en cours de déplacement
function ligne(m, i) {
  const li = $("modele").content.firstElementChild.cloneNode(true);
  const q = (s) => li.querySelector(s);
  const modifiable = gere && !ferme(evenement);
  q(".rang").textContent = i + 1;
  q(".nom").textContent = nomMembre(m);
  q(".detail").append(...details(evenement.inscrits.tableau.present.find((l) => l.id === m.id) || {}));
  for (const [classe, vers, sens] of [[".monter", i - 1, "Monter"], [".descendre", i + 1, "Descendre"]]) {
    const b = q(classe);
    b.hidden = !modifiable;
    b.disabled = vers < 0 || vers >= presents.length;
    b.setAttribute("aria-label", `${sens} ${nomMembre(m)}`);
    b.addEventListener("click", () => {
      deplacer(i, vers);
      // Le bouton a été redessiné : le focus suit le membre déplacé.
      const boutons = $("presents").children[vers];
      (boutons.querySelector(`${classe}:enabled`) || boutons.querySelector("button:enabled"))?.focus();
    });
  }
  brancherRetrait(q(".retirer"), m);
  li.draggable = modifiable;
  li.addEventListener("dragstart", (e) => {
    glisse = m.id;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", nomMembre(m));
    li.classList.add("glisse");
  });
  li.addEventListener("dragend", () => { glisse = null; li.classList.remove("glisse"); });
  li.addEventListener("dragover", (e) => { if (glisse) { e.preventDefault(); li.classList.add("cible"); } });
  li.addEventListener("dragleave", () => li.classList.remove("cible"));
  li.addEventListener("drop", (e) => {
    e.preventDefault();
    li.classList.remove("cible");
    const de = presents.findIndex((x) => x.id === glisse);
    if (de >= 0) deplacer(de, i);
  });
  return li;
}

// La liste d'attente ne se classe pas : la première personne qui clique prend la place.
function ligneAttente(m, i) {
  const li = $("modele").content.firstElementChild.cloneNode(true);
  li.classList.add("en-attente");
  li.querySelector(".rang").textContent = i + 1;
  li.querySelector(".nom").textContent = nomMembre(m);
  li.querySelector(".detail").append(...details(m));
  for (const b of li.querySelectorAll(".monter, .descendre")) b.remove();
  brancherRetrait(li.querySelector(".retirer"), m, true);
  return li;
}

const absents = ({ inscrits: { absent } }) => ({ nom: "Absent", compte: absent.length, lignes: absent });

function afficherInscrits() {
  const { attente, compte, colonnes, sansReponse } = evenement.inscrits.tableau;
  $("nombre-inscrits").textContent = compte;
  $("titre-inscrits").textContent = `Présents (${compte})`;
  $("presents").replaceChildren(...presents.map(ligne));
  $("aucun").hidden = presents.length > 0;
  $("aide-ordre").hidden = !gere || ferme(evenement) || presents.length < 2;
  $("ordre-actions").hidden = !ordreChange();
  $("attente").hidden = !attente.lignes.length;
  $("titre-attente").textContent = `Liste d'attente (${attente.compte})`;
  $("en-attente").replaceChildren(...attente.lignes.map(ligneAttente));
  const { incomplet } = evenement.inscrits;
  $("composition").textContent = recherche(evenement);
  $("composition").hidden = !$("composition").textContent;
  $("colonnes").hidden = !colonnes;
  montrerReponses($("colonnes"), [...(colonnes || []).map((c) => ({ ...c, colonne: true })), ...(sansReponse.lignes.length ? [sansReponse] : [])]);
  $("aide-incomplet").hidden = !incomplet.length;
  montrerReponses($("autres"), [...(incomplet.length ? [{ nom: "Rôle à choisir", compte: incomplet.length, lignes: incomplet }] : []), absents(evenement)]);
}

// Montre l'évènement reçu du serveur, sans effacer ce que l'admin est en train de changer.
function montrer(e, { garderOrdre = false } = {}) {
  const avant = presents;
  evenement = e;
  presents = [...e.inscrits.present];
  if (garderOrdre) {
    const position = new Map(avant.map((m, i) => [m.id, i]));
    presents.sort((a, b) => (position.get(a.id) ?? Infinity) - (position.get(b.id) ?? Infinity) || 0);
  }
  const brouillon = estBrouillon(e);
  const estFerme = ferme(e) && !brouillon; // un brouillon dont la date est passée peut encore changer de date
  document.title = `${e.titre} · Dashboard`;
  $("titre").textContent = titreComplet(e);
  $("quand").textContent = dateEtHeures(e);
  $("voir").hidden = $("envoyer-mp").hidden = brouillon;
  $("voir").href = lienDiscord(e);
  $("publier").hidden = !brouillon || ferme(e);
  $("brouillon").hidden = !brouillon;
  $("brouillon").textContent = brouillon ? `Ce brouillon n'est pas visible dans Discord. ${etatPublication(e)}` : "";
  $("publication").hidden = !brouillon;
  $("aide-horaire").hidden = brouillon || estFerme;
  // Personne ne peut s'inscrire avant la publication.
  const inscriptions = document.querySelector('[data-onglet="inscriptions"]');
  inscriptions.hidden = inscriptions.disabled = brouillon;
  $("annuler").hidden = estFerme;
  $("annuler").textContent = brouillon ? "Supprimer le brouillon" : "Annuler l'évènement";
  $("ferme").hidden = !estFerme;
  $("ferme").textContent = e.etat === "annule" ? "Cet évènement est annulé." : "Cet évènement a commencé, il ne peut plus être modifié.";
  montrerImages(e, estFerme);
  const { id, erreur: refus } = e.discord;
  $("onglet-visible").hidden = !id || !!refus || estFerme;
  if (id) $("onglet-visible").firstElementChild.href = lienOnglet(e.serveur, id);
  $("onglet-erreur").hidden = !refus || estFerme;
  $("onglet-erreur").firstElementChild.textContent = refus === "permission"
    ? `${SANS_PERMISSION} Donne-la, puis réessaie.`
    : "L'onglet « Évènements » de Discord n'est pas à jour : Discord a refusé le changement.";
  $("onglet-permission").hidden = refus !== "permission" || !estAdmin(serveur);
  $("onglet-permission").href = lienPermission(e.serveur);
  if (!formulaireTouche) {
    formulaire.titre.value = e.titre;
    formulaire.debut.value = pourChamp(e.debut);
    proposerFin(formulaire, heureFin(e));
    formulaire.description.value = e.description;
    formulaire.places.value = e.places || "";
    avance.montrer(e);
    formulaire.publierLe.value = e.publierLe ? pourChamp(e.publierLe) : "";
    formulaire.onglet.checked = !!e.onglet;
    organisateurs.montrer(e.organisateurs, estFerme);
  }
  for (const champ of formulaire.elements) champ.disabled = estFerme;
  avance.bloquer(estFerme);
  afficherInscrits();
}

// Envoie un changement, montre le résultat et le dit. Renvoie le code d'erreur, ou null.
async function envoyer(chemin, options, message, garderOrdre = true) {
  try {
    const recu = (await api(adresse + chemin, options)).evenement;
    if (options.apres) options.apres();
    montrer(recu, { garderOrdre: garderOrdre && ordreChange() });
    afficher("succes", message);
    return null;
  } catch (err) { return err.message; }
}

const montrerImages = installerImages($("panneau-images"), {
  aide: "Aucune image. Elle s'affiche en grand sous l'évènement dans Discord.",
  sujet: () => evenement,
  envoyer: (options, message) => envoyer("/image", options, message),
});

$("ordre-annuler").addEventListener("click", () => montrer(evenement));
$("ordre-enregistrer").addEventListener("click", ({ currentTarget }) => avec(currentTarget, async () => {
  const code = await envoyer("", { method: "PATCH", body: { ordre: presents.map((m) => m.id) } }, "Ordre enregistré.", false);
  if (code) erreur(code);
}));

formulaire.addEventListener("input", () => { formulaireTouche = true; });
// Renvoie le code d'erreur, ou null.
async function enregistrer() {
  $("formulaire-erreur").textContent = "";
  const body = { ...lireFormulaire(formulaire), ...avance.valeurs(), organisateurs: organisateurs.ids(), ...(estBrouillon(evenement) && { publierLe: lirePublication(formulaire) }) };
  const code = await envoyer("", { method: "PATCH", body, apres: () => { formulaireTouche = false; } }, estBrouillon(evenement) ? "Brouillon enregistré." : "Évènement modifié.");
  if (code) $("formulaire-erreur").textContent = texteErreur(code);
  return code;
}
formulaire.addEventListener("submit", (envoi) => {
  envoi.preventDefault();
  avec(formulaire.querySelector("[type=submit]"), enregistrer);
});

// Un brouillon publié change d'adresse : elle porte l'ID du message Discord.
const allerAuPublie = (message, suite = "") => location.replace(`/evenements/${message}${suite}`);
$("publier").addEventListener("click", ({ currentTarget }) => {
  if (formulaireTouche && !formulaire.checkValidity()) {
    ouvrirOnglet("parametres");
    formulaire.reportValidity();
    return;
  }
  if (!confirm(`Publier « ${formulaire.titre.value} » dans Discord maintenant ?`)) return;
  avec(currentTarget, async () => {
    // Ce qui vient d'être changé part avec.
    if (formulaireTouche && (await enregistrer())) return ouvrirOnglet("parametres");
    try {
      const { publie, evenement: e } = await api(`${adresse}/publier`, { method: "POST", body: {} });
      allerAuPublie(publie || e.message, "?ok=evenement_publie");
    } catch (err) {
      erreur(err.message);
      await charger().catch(() => {});
    }
  });
});

$("onglet-reessayer").addEventListener("click", ({ currentTarget }) => avec(currentTarget, async () => {
  const code = await envoyer("", { method: "PATCH", body: { onglet: !!evenement.onglet } }, "Nouvel essai fait.");
  if (code) erreur(code);
}));

$("annuler").addEventListener("click", ({ currentTarget }) => {
  if (estBrouillon(evenement)) {
    if (!confirm(`Supprimer le brouillon « ${evenement.titre} » ?`)) return;
    avec(currentTarget, async () => {
      try {
        await api(adresse, { method: "DELETE" });
        location.href = "/evenements?ok=brouillon_supprime";
      } catch (err) { erreur(err.message); }
    });
    return;
  }
  if (!confirm(`Annuler « ${evenement.titre} » ? Les inscriptions seront fermées, et les présents et la liste d'attente prévenus dans Discord.`)) return;
  avec(currentTarget, async () => {
    const code = await envoyer("", { method: "DELETE" }, "Évènement annulé.", false);
    if (code) erreur(code);
  });
});

// Le modèle reprend l'évènement tel qu'il est enregistré. Son jour de la semaine et son heure deviennent le moment habituel.
$("en-modele").addEventListener("click", ({ currentTarget }) => avec(currentTarget, async () => {
  const { titre, description, places, questions, quotas, faction, onglet, debut, image } = evenement;
  const [date, heure] = pourChamp(debut).split("T");
  let modele;
  try {
    const body = { titre, description, places, questions, quotas, faction, heureFin: heureFin(evenement), onglet: !!onglet, organisateurs: evenement.organisateurs.map((o) => o.id), jour: new Date(`${date}T12:00`).getDay(), heure };
    ({ modele } = await api(adresseModeles, { method: "POST", body }));
    if (image) {
      const images = await copierImages({ ...evenement, composition: compositionModele(evenement) });
      await api(`${adresseModeles}/${modele.id}/image`, { method: "PUT", body: images });
    }
    afficher("succes", "Modèle enregistré. Il est dans la page Évènements, filtre « Modèles d'évènement ».");
  } catch (err) {
    // Un modèle sans son image ne reprend pas l'évènement : on ne le garde pas.
    if (modele) await api(`${adresseModeles}/${modele.id}`, { method: "DELETE" }).catch(() => {});
    erreur(modele ? "modele_sans_image" : err.message);
  }
}));

// Les inscrits ont pu changer depuis l'ouverture de la page.
$("envoyer-mp").addEventListener("click", ({ currentTarget }) => avec(currentTarget, async () => {
  try { ouvrirMp((await api(adresseMp)).evenement); } catch (err) { erreur(err.message); }
}));

// Un organisateur qui ne gère pas les évènements voit le titre, la date et les inscrits. Il peut leur écrire et les retirer.
async function chargerPourOrganisateur() {
  ({ evenement } = await api(adresseMp));
  document.title = `${evenement.titre} · Dashboard`;
  $("titre").textContent = titreComplet(evenement);
  $("quand").textContent = dateEtHeures(evenement);
  $("voir").href = lienDiscord(evenement);
  presents = [...evenement.inscrits.present];
  for (const element of [$("en-modele"), $("annuler"), $("publier"), $("panneau-parametres"), document.querySelector(".onglets")]) element.hidden = true;
  $("panneau-inscriptions").hidden = false;
  afficherInscrits();
}

async function charger() {
  const data = await api(adresse);
  if (data.publie) {
    allerAuPublie(data.publie);
    return new Promise(() => {}); // la page change
  }
  $("bot-ancien").hidden = !estProprietaire || data.botAJour || ferme(data.evenement);
  $("bot-ancien").textContent = BOT_ANCIEN;
  montrer(data.evenement, { garderOrdre: !!evenement && ordreChange() });
}

const recharger = () => (gere ? charger() : chargerPourOrganisateur());

// De retour sur l'onglet, les inscriptions ont pu changer.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && !$("vue").hidden) recharger().catch(() => {});
});

function refuser(texte) {
  $("absent-texte").textContent = texte;
  $("absent").hidden = false;
}
const gere = await gereEvenements;
if (!user) location.href = "/";
else {
  if (!gere) {
    try {
      await chargerPourOrganisateur();
      $("vue").hidden = false;
    } catch (err) { refuser(texteErreur(err.status === 404 || !serveur ? "evenements_reserves" : "evenements_indisponibles")); }
  }
  else {
    try {
      await charger();
      ouvrirOnglet = installerOnglets(document.querySelector(".onglets"));
      $("vue").hidden = false;
    } catch (err) {
      refuser(err.status === 404 ? `Il n'existe pas sur ${serveur.name}. S'il est sur un autre serveur, change de serveur dans le menu de ton profil.` : texteErreur("evenements_indisponibles"));
    }
  }
  $("chargement").hidden = true;
}
