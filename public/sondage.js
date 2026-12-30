// Page d'un sondage (/sondages/:id) : le formulaire et son aperçu avant la publication, les résultats ensuite.
// /sondages/nouveau est la même page, vide ou remplie avec un sondage à dupliquer (?copie=) : il est créé quand on l'enregistre.
import { $, afficher, api, erreur, gereEvenements, serveur, texteErreur, user } from "/common.js";
import { ecrireMoment, el } from "/apercu-discord.js";
import { pourChamp, versSecondes } from "/fuseau.js";
import { adresseImage, exporter, lireBibliotheque, lireFichier, reduire, TYPES_IMAGES } from "/images-commun.js";
import { mettreEnForme } from "/mise-en-forme.js";
import { adresseSondages, ecrireDates, ecrireRefus, lienDiscord, montrerEtatBot, montrerResultats } from "/sondages-commun.js";
import { calculer, ecrireOption, ecrireParticipants, etatDe, lettre, MAX } from "/sondages-regles.js";

const IMAGE_MAX = 4 * 1024 * 1024;
const f = $("formulaire");
let id = location.pathname.split("/")[2];
if (id === "nouveau") id = null;
let sondage = null; // null tant qu'il n'est pas enregistré
let image = null; // { url, blob } affichée ; blob : pas encore envoyée
let aide = "";
let pret = false; // le bot peut publier
let touche = false;

// ---- Formulaire ----

const champsOptions = () => [...$("options").querySelectorAll("input")];

function numeroter() {
  const champs = champsOptions();
  for (const [i, champ] of champs.entries()) {
    const li = champ.closest("li");
    li.querySelector(".lettre").textContent = lettre(i);
    champ.setAttribute("aria-label", `Réponse ${lettre(i)}`);
    li.querySelector("button").setAttribute("aria-label", `Retirer la réponse ${lettre(i)}`);
    li.querySelector("button").disabled = champs.length <= 2;
  }
  $("ajouter").disabled = champs.length >= MAX.options;
}

function ajouterOption(texte = "") {
  const champ = el("input", { maxLength: MAX.option, value: texte });
  const retirer = el("button", { type: "button", className: "bouton-icone", textContent: "×" });
  const li = el("li", {}, el("span", { className: "lettre" }), champ, retirer);
  retirer.addEventListener("click", () => {
    const voisin = li.nextElementSibling || li.previousElementSibling;
    li.remove();
    numeroter();
    changer();
    voisin.querySelector("input").focus();
  });
  champ.addEventListener("keydown", (e) => { // Entrée passe à la réponse suivante au lieu d'enregistrer
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (!li.nextElementSibling && !$("ajouter").disabled) ajouterOption();
    li.nextElementSibling?.querySelector("input").focus();
  });
  $("options").append(li);
  numeroter();
}
$("ajouter").addEventListener("click", () => {
  ajouterOption();
  champsOptions().at(-1).focus();
  changer();
});

const lireDate = (champ) => (champ.value ? versSecondes(champ.value) : null);
const lire = () => ({
  question: f.question.value, options: champsOptions().map((c) => c.value).filter((t) => t.trim()),
  publierLe: lireDate(f.publierLe), fin: lireDate(f.fin),
});

function remplir(s) {
  f.question.value = s.question || "";
  $("options").replaceChildren();
  for (const texte of [...(s.options || []), "", ""].slice(0, Math.max(2, s.options?.length || 0))) ajouterOption(texte);
  f.publierLe.value = s.publierLe ? pourChamp(s.publierLe) : "";
  f.fin.value = s.fin ? pourChamp(s.fin) : "";
}

function dessinerApercu() {
  const { question, options } = lire();
  const { options: resultats } = calculer(options.length ? options : ["Première réponse", "Deuxième réponse"]);
  const [jour, heure] = f.fin.value.split("T");
  const champ = (nom, valeur) => el("div", {}, el("strong", {}, ...mettreEnForme(nom)), el("p", {}, ...mettreEnForme(valeur)));
  $("apercu").replaceChildren(
    el("p", { className: "apercu-auteur" }, el("strong", { textContent: "Bot" }), " ", el("span", { textContent: "APP" })),
    el("div", { className: "apercu-carte" },
      el("div", { className: "apercu-corps" },
        el("p", { className: "petit", textContent: "📊 Sondage" }),
        el("p", { className: "apercu-nom" }, ...mettreEnForme(question.trim() || "Ta question")),
        el("p", { textContent: ecrireParticipants(0) }),
        ...resultats.map((o) => ecrireOption(o)).map(({ nom, valeur }) => champ(nom, valeur)),
        champ("Fin du vote", ecrireMoment({ jour, heure }))),
      ...(image ? [el("div", { className: "apercu-image" }, el("img", { src: image.url, alt: "" }))] : []),
      el("p", { className: "apercu-pied", textContent: aide })),
    el("div", { className: "apercu-boutons" }, ...resultats.map((o) => el("span", { className: "gris", textContent: `${o.emoji} 1` }))));
}

function changer() {
  touche = true;
  actualiser();
}
function actualiser() {
  dessinerApercu();
  $("enregistrer").textContent = f.publierLe.value ? "Programmer" : "Enregistrer le brouillon";
  $("publier").disabled = !pret;
  $("sans-image").hidden = !image;
}
f.addEventListener("input", () => { $("formulaire-erreur").textContent = ""; changer(); });

// ---- Image ----

$("fichier").accept = TYPES_IMAGES;
function poserImage(blob) {
  if (image?.blob) URL.revokeObjectURL(image.url);
  image = blob && { url: URL.createObjectURL(blob), blob };
  changer();
}
async function preparer(fichier) {
  if (fichier.type === "image/gif") { // tel quel, pour rester animé
    if (fichier.size > IMAGE_MAX) throw new Error("image_trop_lourde");
    await lireFichier(fichier);
    return fichier;
  }
  return exporter(reduire(await lireFichier(fichier), 1600, "#2b2d31")); // fond des messages Discord, derrière une image transparente
}
const telecharger = async (adresse) => {
  const res = await fetch(adresse);
  if (!res.ok) throw new Error("image_introuvable");
  return res.blob();
};
$("fichier").addEventListener("change", async (e) => {
  const [fichier] = e.target.files;
  e.target.value = "";
  if (!fichier) return;
  try { poserImage(await preparer(fichier)); } catch (err) { erreur(err.message); }
});
$("sans-image").addEventListener("click", () => poserImage(null));
$("bibliotheque").addEventListener("click", async () => {
  try {
    const { fonds } = await lireBibliotheque();
    $("bibliotheque-vide").hidden = fonds.length > 0;
    $("vignettes").replaceChildren(...fonds.map((i) => {
      const bouton = el("button", { type: "button" }, el("img", { src: adresseImage("fonds", i.id, true), alt: "", loading: "lazy" }), i.nom);
      bouton.addEventListener("click", async () => {
        $("choix-image").close();
        try { poserImage(await preparer(await telecharger(adresseImage("fonds", i.id)))); } catch (err) { erreur(err.message); }
      });
      return el("li", {}, bouton);
    }));
    $("choix-image").showModal();
  } catch { erreur("bibliotheque_indisponible"); }
});

// ---- Enregistrer, publier ----

const agir = (action) => api(`${adresseSondages}/${id}/${action}`, { method: "POST", body: {} });

async function enregistrer() {
  const recu = await api(id ? `${adresseSondages}/${id}` : adresseSondages, { method: id ? "PATCH" : "POST", body: lire() });
  ({ sondage } = recu);
  if (!id) {
    ({ id } = sondage);
    history.replaceState(null, "", `/sondages/${id}`);
  }
  if (image?.blob) {
    const body = new FormData();
    body.append("image", image.blob);
    ({ sondage } = await api(`${adresseSondages}/${id}/image`, { method: "PUT", body }));
  } else if (!image && sondage.image) ({ sondage } = await api(`${adresseSondages}/${id}/image`, { method: "DELETE" }));
  touche = false;
}

let occupe = false;
f.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (occupe) return;
  const publier = e.submitter === $("publier");
  $("formulaire-erreur").textContent = "";
  if (publier) {
    const { options, fin } = lire();
    const manque = options.length < 2 ? "sondage_options" : !fin ? "sondage_sans_fin" : fin * 1000 <= Date.now() ? "sondage_fin_passee" : null;
    if (manque) { $("formulaire-erreur").textContent = texteErreur(manque); return; }
    if (!confirm("Publier ce sondage maintenant dans Discord ? Ensuite, seule sa date de fin pourra changer.")) return;
    // Sinon, une date de publication après la fin du vote serait refusée alors qu'elle ne sert plus.
    f.publierLe.value = "";
  }
  occupe = $("enregistrer").disabled = $("publier").disabled = true;
  try {
    await enregistrer();
    if (publier) ({ sondage } = await agir("publier"));
    afficher("succes", publier ? "Sondage publié dans Discord." : sondage.publierLe ? "Sondage programmé." : "Brouillon enregistré. Il n'est pas encore dans Discord.");
    montrer();
  } catch (err) {
    $("formulaire-erreur").textContent = texteErreur(err.message);
    if (sondage) entete();
  }
  occupe = $("enregistrer").disabled = false;
  $("publier").disabled = !pret;
});

for (const [bouton, question, fait] of [
  ["terminer", "Terminer ce sondage maintenant ? Les votes s'arrêtent et les résultats restent affichés.", "Sondage terminé."],
  ["annuler", "Annuler ce sondage ? Il reste dans l'historique, et ne pourra pas être relancé.", "Sondage annulé."],
]) {
  $(bouton).addEventListener("click", async () => {
    if (!confirm(question)) return;
    $(bouton).disabled = true;
    try {
      ({ sondage } = await agir(bouton));
      touche = false;
      afficher("succes", fait);
      montrer();
    } catch (err) { erreur(err.message); }
    $(bouton).disabled = false;
  });
}
$("supprimer").addEventListener("click", async () => {
  if (!confirm("Supprimer ce brouillon ?")) return;
  try {
    await api(`${adresseSondages}/${id}`, { method: "DELETE" });
    touche = false;
    location.href = "/sondages?ok=sondage_supprime#brouillon";
  } catch (err) { erreur(err.message); }
});
$("prolonger").addEventListener("submit", async (e) => {
  e.preventDefault();
  const bouton = e.target.querySelector("button");
  bouton.disabled = true;
  try {
    ({ sondage } = await api(`${adresseSondages}/${id}`, { method: "PATCH", body: { fin: versSecondes(e.target.fin.value) } }));
    e.target.dataset.touche = "";
    afficher("succes", "Date de fin enregistrée.");
    montrer();
  } catch (err) { erreur(err.message); }
  bouton.disabled = false;
});
$("prolonger").addEventListener("input", (e) => { e.currentTarget.dataset.touche = "oui"; });

// ---- Affichage ----

function entete() {
  const etat = sondage && etatDe(sondage);
  const titre = sondage ? { brouillon: "[Brouillon] ", programme: "[Programmé] ", termine: "[Terminé] ", annule: "[Annulé] " }[etat] || "" : "";
  $("titre").textContent = sondage ? titre + sondage.question : "Nouveau sondage";
  document.title = `${sondage?.question || "Nouveau sondage"} · Dashboard`;
  $("quand").textContent = sondage ? ecrireDates(sondage) : "";
  $("refus").textContent = sondage ? ecrireRefus(sondage) : "";
  $("voir").hidden = !sondage?.message;
  if (sondage?.message) $("voir").href = lienDiscord(sondage);
  $("dupliquer").hidden = !sondage;
  $("dupliquer").href = `/sondages/nouveau?copie=${id}`;
  $("terminer").hidden = etat !== "en_cours";
  $("annuler").hidden = !["en_cours", "programme"].includes(etat);
  $("supprimer").hidden = etat !== "brouillon";
  return etat;
}

function montrer() {
  const etat = entete();
  const modifiable = !sondage || ["brouillon", "programme"].includes(etat);
  $("edition").hidden = !modifiable;
  $("suivi").hidden = modifiable;
  if (modifiable) {
    if (sondage && !touche) {
      remplir(sondage);
      image = sondage.image ? { url: sondage.image } : null;
    }
    return actualiser();
  }
  $("participants").textContent = sondage.message ? ecrireParticipants(calculer(sondage.options, sondage.votes).participants) : "Jamais publié";
  montrerResultats($("resultats"), sondage, { noms: true });
  $("aide-votes").hidden = $("prolonger").hidden = etat !== "en_cours";
  if (!$("prolonger").dataset.touche) $("prolonger").fin.value = pourChamp(sondage.fin || 0);
  $("image").hidden = !sondage.image;
  if (sondage.image) $("image").src = sondage.image;
}

async function charger() {
  const recu = await api(id ? `${adresseSondages}/${id}` : adresseSondages);
  ({ aide } = recu);
  pret = montrerEtatBot(recu);
  if (id) ({ sondage } = recu);
}

window.addEventListener("beforeunload", (e) => { if (touche) e.preventDefault(); });
// De retour sur l'onglet, les votes ont pu changer.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && sondage?.message && !$("vue").hidden) charger().then(montrer, () => {});
});

if (!user) location.href = "/";
else if (!serveur || !(await gereEvenements)) $("reserve").hidden = false;
else {
  try {
    await charger();
    const copie = !id && new URLSearchParams(location.search).get("copie");
    remplir({});
    if (copie) {
      const { sondage: modele } = await api(`${adresseSondages}/${copie}`);
      remplir({ question: modele.question, options: modele.options }); // les dates sont à choisir
      if (modele.image) await telecharger(modele.image).then(poserImage, () => erreur("image_introuvable"));
    }
    montrer();
    $("vue").hidden = false;
  } catch (err) {
    if (err.status === 404) {
      $("reserve-texte").textContent = texteErreur("sondage_introuvable");
      $("reserve").hidden = false;
    } else erreur("sondages_indisponibles");
  }
}
$("chargement").hidden = true;
