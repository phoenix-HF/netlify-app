// Fiche d'une monture, d'une mascotte, d'un jouet ou d'une décoration (/montures/6). Tout le monde la voit ;
// le propriétaire du site peut la corriger, et le serveur vérifie que c'est bien lui.
import { $, afficher, api, erreur, estAdmin, serveur, user } from "/common.js";
import { COLLECTIONS, iconesExtensions, corriger, lireCatalogue, lireCorrections, lireTaux, nomElement, pourcentage, regrouper, remplirImage } from "/collections.js";
import { EXTENSIONS } from "/extensions.js";
import { ouvrirPartage } from "/partage.js";

const [, dossier, numero] = location.pathname.split("/");
const liste = `/${dossier}`;
const page = COLLECTIONS[liste];
const id = Number(numero);
const NOUVELLE = "nouvelle";

let catalogue, corrections, element; // element : valeurs de Blizzard, sans correction
let possede = null; // l'élément dans la collection du joueur ; null si inconnue, false s'il ne l'a pas

const nomsSources = () => ({ ...catalogue.sources, ...corrections.sources });

function montrer() {
  const item = corriger(element, corrections);
  document.title = `${nomElement(item)} · Dashboard`;
  $("titre").textContent = nomElement(item);
  remplirImage($("image"), item);
  $("archive").hidden = !item.archived;
  $("source").textContent = nomsSources()[item.source] || item.source || "Non précisé";
  $("detail").textContent = item.detail || "";
  $("extensions").replaceChildren(...iconesExtensions(item.tags));
  for (const e of document.querySelectorAll(".si-detail")) e.hidden = !item.detail;
  for (const e of document.querySelectorAll(".si-extension")) e.hidden = !item.tags?.length;
  $("modifier").hidden = !corrections.peutModifier || !$("formulaire").hidden;
}

function montrerPossession() {
  $("obtenu").hidden = possede === null;
  $("obtenu").textContent = possede ? "✓ Obtenu" : "✕ Pas obtenu";
  const details = possede ? page.details(possede).filter(Boolean).join(" · ") : "";
  $("possession").textContent = details;
  $("possession").hidden = !details;
}

let lectureTaux = null; // promesse, relue par la fenêtre de partage
async function montrerTaux() {
  lectureTaux = lireTaux(page.type);
  const taux = await lectureTaux;
  for (const e of document.querySelectorAll(".si-taux")) e.hidden = !taux;
  if (!taux) return;
  const n = (x) => x.toLocaleString("fr-BE");
  const nombre = taux.items[id] || 0;
  $("taux-serveur").textContent = serveur.name;
  $("taux").textContent = `${pourcentage(taux, id)} · ${n(nombre)} ${nombre > 1 ? "joueurs" : "joueur"} sur ${n(taux.joueurs)}`;
}

function ouvrirFormulaire(ouvert) {
  $("formulaire").hidden = !ouvert;
  $("modifier").hidden = ouvert;
  if (!ouvert) return $("modifier").focus();
  const correction = corrections.items[id] || {};
  const noms = nomsSources();
  const deBlizzard = catalogue.sources?.[element.source] || "Non précisé";
  $("champ-source").replaceChildren(
    new Option(`Valeur de Blizzard : ${deBlizzard}`, ""),
    ...Object.entries(noms).sort((a, b) => a[1].localeCompare(b[1], "fr")).map(([code, nom]) => new Option(nom, code)),
    new Option("Nouvelle catégorie…", NOUVELLE),
  );
  $("champ-source").value = correction.source || "";
  if ($("champ-source").selectedIndex < 0) $("champ-source").value = "";
  $("champ-nouvelle").value = "";
  $("champ-detail").value = correction.detail || "";
  $("champ-archive").checked = !!correction.archived;
  for (const c of $("champ-tags").querySelectorAll("input")) c.checked = !!correction.tags?.includes(c.value);
  montrerNouvelle();
  $("champ-source").focus();
}

function montrerNouvelle() {
  const nouvelle = $("champ-source").value === NOUVELLE;
  $("ligne-nouvelle").hidden = !nouvelle;
  $("champ-nouvelle").required = nouvelle;
}

$("champ-tags").append(...EXTENSIONS.map((e) => {
  const label = document.createElement("label");
  label.className = "case";
  const input = document.createElement("input");
  input.type = "checkbox";
  input.value = e.id;
  // Le nom en toutes lettres à côté de l'icône ; l'icône ne le répète pas aux lecteurs d'écran.
  const [icone] = iconesExtensions([e.id]);
  if (e.image) icone.alt = "";
  label.append(input, icone, ...(e.image ? [e.nom] : []));
  return label;
}));

$("modifier").addEventListener("click", () => ouvrirFormulaire(true));
$("partager").addEventListener("click", async () => {
  $("partager").disabled = true;
  const item = corriger(element, corrections);
  await ouvrirPartage({ item, type: page.type, source: nomsSources()[item.source] || item.source, taux: await (lectureTaux ??= lireTaux(page.type)) });
  $("partager").disabled = false;
});
$("annuler").addEventListener("click", () => ouvrirFormulaire(false));
$("champ-source").addEventListener("change", () => {
  montrerNouvelle();
  if (!$("ligne-nouvelle").hidden) $("champ-nouvelle").focus();
});

$("formulaire").addEventListener("submit", async (e) => {
  e.preventDefault();
  let source = $("champ-source").value;
  let nouvelleSource = "";
  if (source === NOUVELLE) {
    nouvelleSource = $("champ-nouvelle").value.trim();
    if (!nouvelleSource) return erreur("categorie_invalide");
    // Un nom déjà dans la liste désigne la catégorie existante.
    const cle = (nom) => nom.toLocaleLowerCase("fr");
    const existante = Object.entries(nomsSources()).find(([, nom]) => cle(nom) === cle(nouvelleSource));
    source = existante ? existante[0] : "";
    if (existante) nouvelleSource = "";
  }
  const envoyer = $("formulaire").querySelector("[type=submit]");
  envoyer.disabled = true;
  try {
    corrections = await api(`/api/corrections/${page.type}/${id}`, {
      method: "PUT",
      body: {
        source, nouvelleSource, detail: $("champ-detail").value, archived: $("champ-archive").checked,
        tags: [...$("champ-tags").querySelectorAll("input:checked")].map((c) => c.value),
      },
    });
    montrer();
    ouvrirFormulaire(false);
    afficher("succes", "Fiche enregistrée.");
  } catch (err) {
    erreur(err.message);
  } finally {
    envoyer.disabled = false;
  }
});

// Retour à la liste : si on en vient, « Précédent » garde la page et les filtres.
for (const a of document.querySelectorAll(".retour-liste")) {
  a.href = liste;
  if (page && !a.textContent) a.textContent = `← ${page.titre}`;
  a.addEventListener("click", (e) => {
    const depuis = document.referrer && new URL(document.referrer);
    if (e.ctrlKey || e.metaKey || e.shiftKey || !depuis || history.length < 2) return;
    if (depuis.origin !== location.origin || depuis.pathname.replace(/\/$/, "") !== liste) return;
    e.preventDefault();
    history.back();
  });
}

// La navbar prévient avec l'événement "battlenet" (aussi après une déconnexion).
document.addEventListener("battlenet", async ({ detail: { account } }) => {
  if (!page) return;
  montrerTaux();
  possede = null;
  if (account && account.counts[page.type] !== null) {
    const data = await api(`/api/battlenet/data/${page.type}`).catch((err) => { erreur(err.message); return null; });
    if (data) possede = regrouper(data.items).get(id) || false;
  }
  montrerPossession();
});

if (!user || !page) {
  location.replace("/");
} else {
  [catalogue, corrections] = await Promise.all([lireCatalogue(page.type), lireCorrections(page.type)]);
  element = catalogue.items.find((i) => i.id === id);
  $("chargement").hidden = true;
  $("fiche").hidden = !element;
  $("absent").hidden = !!element;
  $("partager").hidden = !serveur || !estAdmin(serveur);
  if (element) montrer();
}
