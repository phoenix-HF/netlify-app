// Page d'un évènement (/evenements/:message) : onglets Inscriptions, Organisation, Paramètres, Images, Paramétrage avancé, Notes et Feedback.
// /evenements/nouveau est la même page, vide ou remplie avec un modèle ou un évènement à dupliquer : l'évènement est créé quand on l'enregistre.
import { $, afficher, api, erreur, estAdmin, estProprietaire, gereEvenements, serveur, texteErreur, user } from "/common.js";
import { installerAvance, recherche } from "/parametrage-avance.js";
import { dessinerEvenement } from "/apercu-discord.js";
import { montrerReponses, BOT_ANCIEN, dateEtHeures, details, ecrireDuree, estBrouillon, etatPublication, ferme, heureFin, images, lienDiscord, lienOnglet, lienPermission, lireFormulaire, lirePublication, nomMembre, proposerDebut, proposerFin, SANS_PERMISSION, suivreDebut, titreComplet } from "/evenements-commun.js";
import { maintenant, pourChamp, versSecondes } from "/fuseau.js";
import { installerOrganisateurs } from "/choix-organisateurs.js";
import { compositionModele } from "/editeur-image.js";
import { adresseModeles, aDesImages, copierImages, dateSuivante, imagesDuModele, prochaineDate } from "/modeles-commun.js";
import { ouvrirMp } from "/envoi-mp.js";
import { installerOnglets } from "/onglets.js";
import { installerOrganisation } from "/organisation.js";
import { avec, installerImages } from "/panneau-images.js";

const id = location.pathname.split("/")[2];
const nouveau = id === "nouveau";
const adresseServeur = `/api/evenements/${serveur?.id}`;
const adresse = `${adresseServeur}/${id}`;
const adresseMp = adresse.replace("/evenements/", "/messages/");
const formulaire = $("formulaire");
const organisateurs = installerOrganisateurs($("organisateurs"));
const avance = installerAvance($("avance"), formulaire);
const organisation = installerOrganisation(adresse.replace("/evenements/", "/organisation/"));
let evenement;
let presents = []; // l'ordre affiché, pas encore enregistré s'il diffère de celui de l'évènement
let formulaireTouche = false;
let ouvrirOnglet;
let aide = ""; // la ligne sous l'évènement dans Discord

const ordreChange = () => presents.some((m, i) => m.id !== evenement.inscrits.present[i]?.id);

// Met un membre à la place d'un autre dans l'ordre des présents.
function deplacer(id, cible) {
  const [de, vers] = [id, cible].map((x) => presents.findIndex((m) => m.id === x));
  if (de < 0 || vers < 0 || de === vers) return;
  presents.splice(vers, 0, ...presents.splice(de, 1));
  afficherInscrits();
}

// Les présents dans l'ordre affiché, rangés comme sur la carte Discord : une liste par rôle ou par faction si l'évènement le demande, sinon une seule.
function listesPresents() {
  const { colonnes, sansReponse, present } = evenement.inscrits.tableau;
  const position = new Map(presents.map((m, i) => [m.id, i]));
  const listes = colonnes ? [...colonnes, ...(sansReponse.lignes.length ? [{ ...sansReponse, large: true }] : [])] : [{ lignes: present, large: true }];
  return listes.map((l) => ({ ...l, lignes: [...l.lignes].sort((a, b) => position.get(a.id) - position.get(b.id)) }));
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

let glisse = null; // { id, liste } du membre en cours de déplacement
function ligne(m, i, lignes, liste) {
  const li = $("modele").content.firstElementChild.cloneNode(true);
  const q = (s) => li.querySelector(s);
  const modifiable = gere && !ferme(evenement);
  li.dataset.id = m.id;
  q(".rang").textContent = i + 1;
  q(".nom").textContent = nomMembre(m);
  q(".detail").append(...details(m));
  // Quelqu'un qui vient avec plusieurs personnages peut être deux fois de suite dans la liste.
  const autre = (l) => l.id !== m.id;
  for (const [classe, voisin, sens] of [[".monter", lignes.slice(0, i).findLast(autre), "Monter"], [".descendre", lignes.slice(i + 1).find(autre), "Descendre"]]) {
    const b = q(classe);
    b.hidden = !modifiable;
    b.disabled = !voisin;
    b.setAttribute("aria-label", `${sens} ${nomMembre(m)}`);
    b.addEventListener("click", () => {
      deplacer(m.id, voisin.id);
      // Le bouton a été redessiné : le focus suit le membre déplacé.
      const deplace = $("presents").querySelector(`[data-liste="${liste}"] [data-id="${m.id}"]`);
      (deplace.querySelector(`${classe}:enabled`) || deplace.querySelector("button:enabled"))?.focus();
    });
  }
  brancherRetrait(q(".retirer"), m);
  li.draggable = modifiable;
  li.addEventListener("dragstart", (e) => {
    glisse = { id: m.id, liste };
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", nomMembre(m));
    li.classList.add("glisse");
  });
  li.addEventListener("dragend", () => { glisse = null; li.classList.remove("glisse"); });
  // D'une colonne à l'autre, il n'y a rien à changer : c'est la réponse de l'inscrit qui dit sa colonne.
  li.addEventListener("dragover", (e) => { if (glisse?.liste === liste) { e.preventDefault(); li.classList.add("cible"); } });
  li.addEventListener("dragleave", () => li.classList.remove("cible"));
  li.addEventListener("drop", (e) => {
    e.preventDefault();
    li.classList.remove("cible");
    if (glisse?.liste === liste) deplacer(glisse.id, m.id);
  });
  return li;
}

function blocPresents({ nom, icone, compte, lignes, large }, i) {
  const bloc = document.createElement("section");
  bloc.dataset.liste = i;
  bloc.classList.toggle("large", !!large);
  if (nom) {
    const titre = document.createElement("h3");
    titre.append(...images(icone ? [icone] : [], ""), `${nom} (${compte})`);
    bloc.append(titre);
  }
  const ol = document.createElement("ol");
  ol.className = "ordre";
  ol.append(...lignes.map((m, j) => ligne(m, j, lignes, i)));
  bloc.append(ol);
  if (nom && !lignes.length) ol.replaceWith(Object.assign(document.createElement("p"), { className: "muted petit", textContent: "Personne" }));
  return bloc;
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
  const { attente, compte, colonnes } = evenement.inscrits.tableau;
  $("nombre-inscrits").textContent = compte;
  $("titre-inscrits").textContent = `Présents (${compte})`;
  $("presents").className = colonnes ? `presents-colonnes colonnes-${colonnes.length}` : "";
  $("presents").replaceChildren(...listesPresents().map(blocPresents));
  $("aucun").hidden = presents.length > 0 || !!colonnes;
  $("aide-ordre").hidden = !gere || ferme(evenement) || presents.length < 2;
  $("ordre-actions").hidden = !ordreChange();
  $("attente").hidden = !attente.lignes.length;
  $("titre-attente").textContent = `Liste d'attente (${attente.compte})`;
  $("en-attente").replaceChildren(...attente.lignes.map(ligneAttente));
  const { incomplet } = evenement.inscrits;
  $("composition").textContent = recherche(evenement);
  $("composition").hidden = !$("composition").textContent;
  $("aide-incomplet").hidden = !incomplet.length;
  montrerReponses($("autres"), [...(incomplet.length ? [{ nom: "Rôle à choisir", compte: incomplet.length, lignes: incomplet }] : []), absents(evenement)]);
  organisation.montrer(evenement);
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
    proposerDebut(formulaire, pourChamp(e.debut));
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
  apercevoir();
}

// L'aperçu suit ce qui est tapé, avant même d'être enregistré.
function apercevoir() {
  const f = formulaire;
  $("duree").textContent = ecrireDuree(f);
  $("apercu").replaceChildren(dessinerEvenement({
    titre: f.titre.value, description: f.description.value, jour: f.jour.value, heure: f.heure.value, fin: f.fin.value,
    places: Number(f.places.value) || null, ...avance.valeurs(), aide, image: (evenement || depart)?.image, annule: evenement?.etat === "annule",
  }, evenement && !estBrouillon(evenement) ? evenement : null));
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

const montrerImages = installerImages($("images"), {
  aide: "Aucune image pour le moment. Crée les trois ensemble, puis change celles que tu veux séparément.",
  sujet: () => evenement,
  envoyer,
});

$("ordre-annuler").addEventListener("click", () => montrer(evenement));
$("ordre-enregistrer").addEventListener("click", ({ currentTarget }) => avec(currentTarget, async () => {
  const code = await envoyer("", { method: "PATCH", body: { ordre: presents.map((m) => m.id) } }, "Ordre enregistré.", false);
  if (code) erreur(code);
}));

// Le paramétrage avancé est dans un autre onglet, mais fait partie du même formulaire : les deux s'enregistrent ensemble.
for (const bloc of [formulaire, $("panneau-avance")]) bloc.addEventListener("input", () => { formulaireTouche = true; apercevoir(); });
suivreDebut(formulaire);
// Le navigateur ne peut pas montrer un champ à corriger dans un onglet fermé.
$("vue").addEventListener("invalid", () => {
  const panneau = [...formulaire.elements].find((c) => c.matches(":invalid")).closest("[role=tabpanel]");
  if (panneau.hidden) ouvrirOnglet(panneau.id.replace("panneau-", ""));
}, true);
// Renvoie le code d'erreur, ou null.
async function enregistrer() {
  for (const id of ["formulaire-erreur", "avance-erreur"]) $(id).textContent = "";
  const body = { ...lireFormulaire(formulaire), ...avance.valeurs(), organisateurs: organisateurs.ids(), ...(estBrouillon(evenement) && { publierLe: lirePublication(formulaire) }) };
  const code = await envoyer("", { method: "PATCH", body, apres: () => { formulaireTouche = false; } }, estBrouillon(evenement) ? "Brouillon enregistré." : "Évènement modifié.");
  if (code) for (const id of ["formulaire-erreur", "avance-erreur"]) $(id).textContent = texteErreur(code);
  return code;
}

// ---- Nouvel évènement ----

const demande = new URLSearchParams(location.search); // modele, copie ou jour, voir adresseCreation()
let modeles = [];
let depart = null; // ce qui remplit la page : un modèle, l'évènement à dupliquer, ou null
let salon = null; // celui des évènements : { id, nom, prive }
let ongletPermis = true;

// L'onglet « Évènements » est visible de tout le serveur : coché d'office, sauf pour un salon privé.
// Le dernier choix fait pour ce salon est repris.
const cleOnglet = () => `onglet-evenements-${salon?.id}`;
function aiderOnglet() {
  const coche = formulaire.onglet.checked;
  $("onglet-prive").hidden = !coche || !salon?.prive;
  $("onglet-manque").hidden = !coche || ongletPermis;
  $("onglet-manque").firstElementChild.textContent = SANS_PERMISSION;
  $("onglet-manque").lastElementChild.hidden = !estAdmin(serveur);
  $("onglet-manque").lastElementChild.href = lienPermission(serveur.id);
}

// Date de départ, « 2027-01-15T20:00 » ou "". Un jour choisi dans le calendrier garde l'heure habituelle du modèle, ou 20 h.
function dateDeDepart() {
  const jour = demande.get("jour");
  if (/^\d{4}-\d{2}-\d{2}$/.test(jour)) {
    const voulue = `${jour}T${depart?.heure || "20:00"}`;
    // Aujourd'hui, si cette heure est passée : la prochaine heure pleine, ou à choisir s'il est trop tard.
    if (versSecondes(voulue) * 1000 > Date.now()) return voulue;
    const prochaine = pourChamp(Math.ceil((Date.now() + 1) / 3600000) * 3600);
    return prochaine.startsWith(jour) ? prochaine : "";
  }
  const debut = depart && (depart.message ? dateSuivante(depart.debut) : prochaineDate(depart));
  return debut ? pourChamp(debut) : "";
}

function remplir() {
  const f = formulaire;
  f.titre.value = depart?.titre || "";
  f.description.value = depart?.description || "";
  f.places.value = (!depart?.quotas && depart?.places) || "";
  avance.montrer(depart || {});
  organisateurs.montrer(depart?.organisateurs?.length ? depart.organisateurs : [{ id: user.id, nom: user.name }]);
  proposerDebut(f, dateDeDepart());
  proposerFin(f, depart ? (depart.message ? heureFin(depart) : depart.heureFin || "") : "");
  const dernier = localStorage.getItem(cleOnglet());
  f.onglet.checked = depart ? !!depart.onglet : dernier ? dernier === "oui" : !salon?.prive;
  aiderOnglet();
  $("images-plus-tard").firstElementChild.textContent = depart && aDesImages(depart)
    ? "Les images seront reprises quand tu enregistres l'évènement, avec son jour et son titre si elles viennent de l'éditeur."
    : "Enregistre d'abord l'évènement : ses images reprennent son titre et son jour.";
  formulaireTouche = false;
  apercevoir();
}

async function preparerNouveau() {
  const copie = demande.get("copie");
  const lire = (message) => api(`${adresseServeur}/${encodeURIComponent(message)}`);
  const [data, lus, source] = await Promise.all([
    api(adresseServeur), api(adresseModeles).catch(() => null),
    copie && lire(copie).then((r) => (r.publie ? lire(r.publie) : r)).catch(() => null),
  ]);
  ({ aide, salon, ongletPermis } = data);
  if (lus) ({ modeles } = lus);
  if (!lus) erreur("modeles_indisponibles");
  if (copie && !source) erreur("evenement_introuvable");
  document.title = "Nouvel évènement · Dashboard";
  $("titre").textContent = copie ? "Dupliquer un évènement" : "Nouvel évènement";
  $("quand").textContent = "Il sera créé quand tu l'enregistres, en brouillon : rien ne part dans Discord avant sa publication.";
  $("actions").hidden = $("images").hidden = true;
  $("publication").hidden = $("images-plus-tard").hidden = false;
  for (const nom of ["inscriptions", "organisation", "notes", "feedback"]) {
    const onglet = document.querySelector(`[data-onglet="${nom}"]`);
    onglet.hidden = onglet.disabled = true;
  }
  formulaire.jour.min = maintenant().slice(0, 10);
  const choix = $("choix-modele").querySelector("select");
  $("choix-modele").hidden = !modeles.length || !!copie;
  choix.append(new Option("Aucun", ""), ...modeles.map((m) => new Option(m.titre, m.id)));
  depart = source?.evenement || modeles.find((m) => m.id === demande.get("modele")) || null;
  let actuel = choix.value = depart && !depart.message ? depart.id : "";
  choix.addEventListener("change", () => {
    if (formulaireTouche && !confirm("Remplir la page avec ce choix ? Ce que tu as déjà écrit sera remplacé.")) {
      choix.value = actuel;
      return;
    }
    actuel = choix.value;
    depart = modeles.find((m) => m.id === actuel) || null;
    remplir();
  });
  formulaire.onglet.addEventListener("change", aiderOnglet);
  window.addEventListener("beforeunload", (e) => { if (formulaireTouche) e.preventDefault(); });
  // La permission vient peut-être d'être donnée dans un autre onglet du navigateur.
  document.addEventListener("visibilitychange", async () => {
    if (document.hidden || ongletPermis) return;
    ({ ongletPermis } = await api(adresseServeur).catch(() => ({ ongletPermis })));
    aiderOnglet();
  });
  remplir();
}

// L'évènement est déjà enregistré : un échec est dit sur sa page, où l'image peut être refaite. Renvoie son code, ou null.
async function reprendreImages(cree) {
  try {
    const source = depart.message ? { ...depart, composition: compositionModele(depart) } : depart;
    const { body, aVerifier } = await imagesDuModele(source, cree);
    await api(`${adresseServeur}/${cree.message}/image`, { method: "PUT", body });
    return aVerifier ? "image_a_verifier" : null;
  } catch { return "image_modele"; }
}

async function creer() {
  for (const id of ["formulaire-erreur", "avance-erreur"]) $(id).textContent = "";
  const body = { ...lireFormulaire(formulaire), ...avance.valeurs(), organisateurs: organisateurs.ids(), publierLe: lirePublication(formulaire) };
  try {
    const { evenement: cree } = await api(adresseServeur, { method: "POST", body });
    formulaireTouche = false;
    if (!depart) localStorage.setItem(cleOnglet(), body.onglet ? "oui" : "non");
    const refus = depart && aDesImages(depart) ? await reprendreImages(cree) : null;
    // L'onglet ouvert le reste.
    location.replace(`/evenements/${cree.message}?${refus ? `erreur=${refus}` : "ok=brouillon_cree"}${location.hash || "#parametres"}`);
    await new Promise(() => {}); // la page change : pas de deuxième clic
  } catch (err) {
    for (const id of ["formulaire-erreur", "avance-erreur"]) $(id).textContent = texteErreur(err.message);
    if (!$("panneau-images").hidden) erreur(err.message);
  }
}
formulaire.addEventListener("submit", (envoi) => {
  envoi.preventDefault();
  avec(envoi.submitter || formulaire.querySelector("[type=submit]"), nouveau ? creer : enregistrer);
});

// Un brouillon publié change d'adresse : elle porte l'ID du message Discord.
const allerAuPublie = (message, suite = "") => location.replace(`/evenements/${message}${suite}`);
$("publier").addEventListener("click", ({ currentTarget }) => {
  if (formulaireTouche && !formulaire.checkValidity()) {
    formulaire.reportValidity(); // ouvre l'onglet du champ à corriger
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
  const { titre, description, places, questions, quotas, faction, onglet, debut } = evenement;
  const [date, heure] = pourChamp(debut).split("T");
  let modele;
  try {
    const body = { titre, description, places, questions, quotas, faction, heureFin: heureFin(evenement), onglet: !!onglet, organisateurs: evenement.organisateurs.map((o) => o.id), jour: new Date(`${date}T12:00`).getDay(), heure };
    ({ modele } = await api(adresseModeles, { method: "POST", body }));
    if (aDesImages(evenement)) {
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

// Un organisateur qui ne gère pas les évènements voit le titre, la date, les inscrits, les groupes, les notes et le feedback. Il peut écrire aux inscrits et les retirer.
async function chargerPourOrganisateur() {
  ({ evenement } = await api(adresseMp));
  document.title = `${evenement.titre} · Dashboard`;
  $("titre").textContent = titreComplet(evenement);
  $("quand").textContent = dateEtHeures(evenement);
  $("voir").href = lienDiscord(evenement);
  presents = [...evenement.inscrits.present];
  for (const element of [$("en-modele"), $("annuler"), $("publier")]) element.hidden = true;
  for (const nom of ["parametres", "images", "avance"]) {
    const onglet = document.querySelector(`[data-onglet="${nom}"]`);
    onglet.hidden = onglet.disabled = true;
  }
  afficherInscrits();
}

async function charger() {
  const data = await api(adresse);
  if (data.publie) {
    allerAuPublie(data.publie);
    return new Promise(() => {}); // la page change
  }
  aide = data.aide || "";
  $("bot-ancien").hidden = !estProprietaire || data.botAJour || ferme(data.evenement);
  $("bot-ancien").textContent = BOT_ANCIEN;
  montrer(data.evenement, { garderOrdre: !!evenement && ordreChange() });
}

const recharger = () => Promise.all([gere ? charger() : chargerPourOrganisateur(), organisation.charger()]);

// De retour sur l'onglet, les inscriptions ont pu changer.
document.addEventListener("visibilitychange", () => {
  if (!nouveau && !document.hidden && !$("vue").hidden) recharger().catch(() => {});
});

function refuser(texte) {
  $("absent-texte").textContent = texte;
  $("absent").hidden = false;
}
const gere = await gereEvenements;
if (!user) location.href = "/";
else {
  if (nouveau) {
    if (!gere) refuser(texteErreur("evenements_reserves"));
    else {
      try {
        await preparerNouveau();
        ouvrirOnglet = installerOnglets(document.querySelector(".onglets"));
        $("vue").hidden = false;
        formulaire.titre.focus();
      } catch { refuser(texteErreur("evenements_indisponibles")); }
    }
  }
  else if (!gere) {
    try {
      await chargerPourOrganisateur();
      ouvrirOnglet = installerOnglets(document.querySelector(".onglets"));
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
  if (evenement) await organisation.charger();
}
