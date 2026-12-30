// Page d'un évènement (/evenements/:message) : maximum, ordre des inscrits, image et réglages.
import { $, afficher, api, erreur, estAdmin, serveur, texteErreur, user } from "/common.js";
import { blocsReponses, BOT_ANCIEN, ferme, lienDiscord, lienOnglet, lienPermission, lireFormulaire, nomMembre, pourChamp, quand, repartir, SANS_PERMISSION, titreComplet } from "/evenements-commun.js";
import { couvertureDe, ouvrirEditeur } from "/editeur-image.js";
import { exporter, lireFichier, reduire } from "/images-commun.js";

const adresse = `/api/evenements/${serveur?.id}/${location.pathname.split("/")[2]}`;
const formulaire = $("formulaire");
const IMAGE_MAX = 4 * 1024 * 1024;
let evenement;
let presents = []; // l'ordre affiché, pas encore enregistré s'il diffère de celui de l'évènement
let formulaireTouche = false;

const ordreChange = () => presents.some((m, i) => m.id !== evenement.inscrits.present[i]?.id);

function deplacer(de, vers) {
  if (vers < 0 || vers >= presents.length || de === vers) return;
  presents.splice(vers, 0, ...presents.splice(de, 1));
  afficherInscrits();
}

let glisse = null; // ID du membre en cours de déplacement
function ligne(m, i) {
  const li = $("modele").content.firstElementChild.cloneNode(true);
  const q = (s) => li.querySelector(s);
  const modifiable = !ferme(evenement);
  const { retenus } = repartir(evenement, presents);
  const enAttente = i >= retenus.length;
  li.classList.toggle("en-attente", enAttente);
  li.classList.toggle("premier-en-attente", i === retenus.length);
  q(".rang").textContent = enAttente ? i - retenus.length + 1 : i + 1;
  q(".nom").textContent = nomMembre(m);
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

function afficherInscrits() {
  const { attente, compte } = repartir(evenement, presents);
  $("titre-inscrits").textContent = `Présents (${compte})` + (attente.length ? `, ${attente.length} en attente` : "");
  $("presents").replaceChildren(...presents.map(ligne));
  $("aucun").hidden = presents.length > 0;
  $("aide-ordre").hidden = ferme(evenement) || presents.length < 2;
  $("ordre-actions").hidden = !ordreChange();
  const { peut_etre: peutEtre, absent } = evenement.inscrits;
  $("autres").replaceChildren(...blocsReponses([["Peut-être", peutEtre.length, peutEtre], ["Absent", absent.length, absent]]));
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
  const estFerme = ferme(e);
  document.title = `${e.titre} · Dashboard`;
  $("titre").textContent = titreComplet(e);
  $("quand").textContent = quand.format(e.debut * 1000);
  $("voir").href = lienDiscord(e);
  $("annuler").hidden = estFerme;
  $("ferme").hidden = !estFerme;
  $("ferme").textContent = e.etat === "annule" ? "Cet évènement est annulé." : "Cet évènement a commencé, il ne peut plus être modifié.";
  $("images").hidden = !e.image;
  if (e.image) $("image").src = e.image;
  $("bloc-couverture").hidden = !e.couverture;
  if (e.couverture) $("couverture").src = $("telecharger").href = e.couverture;
  $("sans-image").hidden = !!e.image;
  $("image-actions").hidden = estFerme;
  $("image-editer").textContent = e.composition ? "Modifier l'image" : "Créer l'image";
  $("image-retirer").hidden = !e.image;
  const { id, erreur: refus } = e.discord;
  $("onglet-visible").hidden = !id || !!refus || estFerme;
  if (id) $("onglet-visible").firstElementChild.href = lienOnglet(e.serveur, id);
  $("onglet-erreur").hidden = !refus || estFerme;
  $("onglet-erreur").firstElementChild.textContent = refus === "permission"
    ? `${SANS_PERMISSION} Donne-la, puis réessaie.`
    : "L'onglet « Évènements » de Discord n'est pas à jour : Discord a refusé le changement.";
  $("onglet-permission").hidden = refus !== "permission";
  $("onglet-permission").href = lienPermission(e.serveur);
  if (!formulaireTouche) {
    formulaire.titre.value = e.titre;
    formulaire.debut.value = pourChamp(e.debut);
    formulaire.description.value = e.description;
    formulaire.places.value = e.places || "";
    formulaire.onglet.checked = !!e.onglet;
  }
  for (const champ of formulaire.elements) champ.disabled = estFerme;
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

// Pendant un envoi, le bouton ne peut pas être cliqué une deuxième fois.
async function avec(bouton, action) {
  bouton.disabled = true;
  try { await action(); } finally { bouton.disabled = false; }
}

$("ordre-annuler").addEventListener("click", () => montrer(evenement));
$("ordre-enregistrer").addEventListener("click", ({ currentTarget }) => avec(currentTarget, async () => {
  const code = await envoyer("", { method: "PATCH", body: { ordre: presents.map((m) => m.id) } }, "Ordre enregistré.", false);
  if (code) erreur(code);
}));

formulaire.addEventListener("input", () => { formulaireTouche = true; });
formulaire.addEventListener("submit", (envoi) => {
  envoi.preventDefault();
  $("formulaire-erreur").textContent = "";
  avec(formulaire.querySelector("[type=submit]"), async () => {
    const options = { method: "PATCH", body: lireFormulaire(formulaire), apres: () => { formulaireTouche = false; } };
    const code = await envoyer("", options, "Évènement modifié.");
    if (code) $("formulaire-erreur").textContent = texteErreur(code);
  });
});

$("onglet-reessayer").addEventListener("click", ({ currentTarget }) => avec(currentTarget, async () => {
  const code = await envoyer("", { method: "PATCH", body: { onglet: !!evenement.onglet } }, "Nouvel essai fait.");
  if (code) erreur(code);
}));

$("annuler").addEventListener("click", ({ currentTarget }) => {
  if (!confirm(`Annuler « ${evenement.titre} » ? Les inscriptions seront fermées dans Discord.`)) return;
  avec(currentTarget, async () => {
    const code = await envoyer("", { method: "DELETE" }, "Évènement annulé.", false);
    if (code) erreur(code);
  });
});

$("image-editer").addEventListener("click", ({ currentTarget }) => avec(currentTarget, () =>
  ouvrirEditeur(evenement, (body) => envoyer("/image", { method: "PUT", body }, "Image enregistrée."))));

// Image toute faite, sans passer par l'éditeur. Un GIF part tel quel, pour rester animé.
async function preparer(fichier) {
  if (fichier.type === "image/gif" && fichier.size > IMAGE_MAX) throw new Error("image_trop_lourde");
  const source = await lireFichier(fichier);
  const reduite = reduire(source, 1600, "#2b2d31"); // fond des messages Discord, derrière une image transparente
  const body = new FormData();
  body.append("image", fichier.type === "image/gif" ? fichier : await exporter(reduite));
  body.append("couverture", await couvertureDe(reduite));
  return body;
}

$("fichier").addEventListener("change", async ({ currentTarget: champ }) => {
  const [fichier] = champ.files;
  if (!fichier) return;
  if (evenement.composition && !confirm("Remplacer l'image créée dans l'éditeur ? Ses textes et ses icônes seront perdus.")) {
    champ.value = "";
    return;
  }
  const texte = $("image-libelle").textContent;
  $("image-libelle").textContent = "Envoi…";
  await avec(champ, async () => {
    const code = await preparer(fichier)
      .then((body) => envoyer("/image", { method: "PUT", body }, "Image ajoutée."), (err) => err.message);
    if (code) erreur(code);
  });
  $("image-libelle").textContent = texte;
  champ.value = "";
});
$("image-retirer").addEventListener("click", ({ currentTarget }) => avec(currentTarget, async () => {
  const code = await envoyer("/image", { method: "DELETE" }, "Image retirée.");
  if (code) erreur(code);
}));

async function charger() {
  const data = await api(adresse);
  $("bot-ancien").hidden = data.botAJour || ferme(data.evenement);
  $("bot-ancien").textContent = BOT_ANCIEN;
  montrer(data.evenement, { garderOrdre: !!evenement && ordreChange() });
}

// De retour sur l'onglet, les inscriptions ont pu changer.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && !$("vue").hidden) charger().catch(() => {});
});

function refuser(texte) {
  $("absent-texte").textContent = texte;
  $("absent").hidden = false;
}
if (!user) location.href = "/";
else {
  if (!serveur || !estAdmin(serveur)) refuser(texteErreur("evenements_reserves"));
  else {
    try {
      await charger();
      $("vue").hidden = false;
    } catch (err) {
      refuser(err.status === 404 ? `Il n'existe pas sur ${serveur.name}. S'il est sur un autre serveur, change de serveur dans le menu de ton profil.` : texteErreur("evenements_indisponibles"));
    }
  }
  $("chargement").hidden = true;
}
