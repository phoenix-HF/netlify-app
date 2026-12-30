// Page des hauts faits : un résumé (derniers obtenus, vue d'ensemble), puis une vue par catégorie.
// La catégorie est dans l'adresse (#donjons-et-raids/raids-de-legion), pour que « Précédent » et les favoris marchent.
import { $, afficher, api, erreur, estAdmin, serveur, texteErreur, user } from "/common.js";
import { lireCatalogue, lireTaux, nomElement, regrouper } from "/collections.js";
import { rendreEtapes } from "/etapes.js";
import { ouvrirPartage } from "/partage.js";

const DERNIERS = 5; // comme dans netlify/functions/hauts-faits-partage.mjs
const MAX_RESULTATS = 200; // recherche : au-delà, on demande de préciser
const SEPARATEUR = " › "; // « Donjons et raids › Raids de Legion » dans le catalogue
const AUTRES = "Autres"; // obtenus par le joueur, mais absents du catalogue

const nombre = (x) => x.toLocaleString("fr-BE");
const date = (d) => new Date(d).toLocaleDateString("fr-BE");
const ancre = (nom) => nom.split(SEPARATEUR).map((n) => n.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
  .replace(/œ/g, "oe").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")).join("/");

function creer(balise, classe, ...contenu) {
  const e = document.createElement(balise);
  if (classe) e.className = classe;
  e.append(...contenu);
  return e;
}

// { nom, ancre, items, obtenus, retiree, parent, enfants }. items et obtenus d'une racine ne comptent que les siens ;
// total() ajoute ceux des sous-catégories.
let racines = [];
let categories = new Map(); // ancre -> catégorie
let tous = [];
let derniers = []; // du plus récent au plus ancien
let etat = "tous";
let joueur = null; // progression dans les étapes, pour etapes.js

const branche = (c) => [c, ...c.enfants];
function total(liste) {
  const items = liste.flatMap(branche).flatMap((c) => c.items);
  return { total: items.length, obtenus: items.filter((i) => i.obtenu).length };
}

function ranger(catalogue, items) {
  const obtenus = regrouper(items);
  const connus = new Set(catalogue.items.map((c) => c.id));
  tous = [
    ...catalogue.items.map((c) => ({ ...c, ...obtenus.get(c.id), name: c.name || obtenus.get(c.id)?.name })),
    ...[...obtenus.values()].filter((o) => !connus.has(o.id)).map((o) => ({ ...o, category: AUTRES, retired: true })),
  ];
  const parId = new Map(tous.map((i) => [i.id, i]));
  derniers = items.slice(0, DERNIERS).map((i) => parId.get(i.id)); // déjà triés par le site
  racines = [];
  categories = new Map();
  const trouver = (chemin) => {
    const cle = ancre(chemin);
    if (categories.has(cle)) return categories.get(cle);
    const [nomRacine, ...reste] = chemin.split(SEPARATEUR);
    const parent = reste.length ? trouver(nomRacine) : null;
    const c = { nom: reste.join(SEPARATEUR) || nomRacine, ancre: cle, items: [], parent, enfants: [], retiree: false };
    categories.set(cle, c);
    (parent ? parent.enfants : racines).push(c);
    return c;
  };
  for (const chemin of catalogue.categories || []) trouver(chemin); // ordre du jeu
  for (const item of tous) {
    const c = trouver(item.category || AUTRES);
    c.items.push(item);
    item.dans = c;
    item.texte = `${item.name || ""} ${item.description || ""} ${item.reward || ""}`.toLocaleLowerCase("fr");
    if (item.retired) (c.parent || c).retiree = c.retiree = true;
  }
  // Blizzard liste aussi des catégories vides.
  for (const r of racines) r.enfants = r.enfants.filter((e) => e.items.length);
  racines = racines.filter((r) => r.items.length || r.enfants.length);
  // Hors du total, donc après les autres, comme dans le jeu.
  racines.sort((a, b) => a.retiree - b.retiree);
}

// Barre de progression. Les catégories hors du total n'ont que leur nombre obtenu : on ne peut plus tout y avoir.
function barre(nom, compte, { lien, retiree } = {}) {
  const e = creer(lien ? "a" : "div", "hf-barre");
  if (lien) e.href = `#${lien}`;
  const complet = compte.total > 0 && compte.obtenus === compte.total;
  if (complet && !retiree) e.classList.add("complet");
  const texte = retiree
    ? `${nombre(compte.obtenus)} obtenu${compte.obtenus > 1 ? "s" : ""}`
    : `${nombre(compte.obtenus)} / ${nombre(compte.total)}`;
  e.append(creer("span", "hf-nom", nom), " ", creer("span", "hf-compte", texte));
  if (!retiree) {
    const jauge = creer("span", "hf-jauge", creer("span"));
    jauge.setAttribute("aria-hidden", "true");
    jauge.firstChild.style.width = `${compte.total ? (compte.obtenus / compte.total) * 100 : 0}%`;
    e.append(jauge);
  }
  return e;
}

let lectureTaux = null; // promesse, lue au premier partage

function ligne(item, avecCategorie) {
  const li = creer("li", item.obtenu ? "" : "manquant");
  const cadre = creer("span", "hf-icone");
  if (item.image) {
    const img = document.createElement("img");
    img.loading = "lazy";
    img.alt = "";
    img.src = `/data/images/${item.image}.webp`;
    cadre.append(img);
  }
  const infos = creer("div", "hf-infos", creer("strong", "", nomElement(item)));
  if (item.description) infos.append(creer("span", "petit", item.description));
  if (item.reward) infos.append(creer("span", "petit hf-recompense", item.reward));
  if (avecCategorie) {
    const lien = creer("a", "petit", item.category || AUTRES);
    lien.href = `#${item.dans.ancre}`;
    infos.append(lien);
  }
  const cote = creer("div", "hf-cote");
  if (item.points) cote.append(creer("span", "hf-points", `${nombre(item.points)} pts`));
  cote.append(creer("span", "muted petit", item.obtenu ? (item.completedAt ? date(item.completedAt) : "Obtenu") : "Pas obtenu"));
  // Partage dans la communauté, comme pour les montures : réservé aux admins du serveur choisi, le serveur le vérifie.
  if (serveur && estAdmin(serveur)) {
    const bouton = creer("button", "hf-partager", "Partager");
    bouton.type = "button";
    bouton.setAttribute("aria-label", `Partager « ${nomElement(item)} » dans la communauté`);
    bouton.addEventListener("click", async () => {
      bouton.disabled = true;
      await ouvrirPartage({ item, type: "achievements", taux: await (lectureTaux ??= lireTaux("achievements")) });
      bouton.disabled = false;
    });
    cote.append(bouton);
  }
  li.append(cadre, infos, cote);
  if (item.steps) rendreDepliable(li, infos, item);
  return li;
}

// La carte s'ouvre sur ses étapes, d'un clic n'importe où sauf sur ses liens et boutons.
function rendreDepliable(li, infos, item) {
  const bouton = creer("button", "hf-etapes", "Étapes");
  bouton.type = "button";
  bouton.setAttribute("aria-expanded", "false");
  bouton.setAttribute("aria-label", `Étapes de « ${nomElement(item)} »`);
  infos.append(bouton);
  li.classList.add("depliable");
  let detail = null;
  const basculer = async () => {
    const ouvrir = bouton.getAttribute("aria-expanded") === "false";
    bouton.setAttribute("aria-expanded", ouvrir);
    if (detail) { detail.hidden = !ouvrir; return; }
    if (!ouvrir || bouton.disabled) return;
    bouton.disabled = true;
    try {
      detail = await rendreEtapes(item, joueur);
      detail.hidden = bouton.getAttribute("aria-expanded") === "false";
      li.append(detail);
    } catch {
      erreur("etapes_indisponibles");
      bouton.setAttribute("aria-expanded", "false");
    }
    bouton.disabled = false;
  };
  li.addEventListener("click", (e) => {
    if (e.target.closest(".hf-detail") || (e.target.closest("a, button") && !e.target.closest(".hf-etapes"))) return;
    if (!getSelection().isCollapsed) return; // on copie du texte
    basculer();
  });
  li.ouvrir = basculer;
}

// Menu de gauche : les sous-catégories ne sont dépliées que sous la catégorie choisie.
function montrerMenu(choisie) {
  const racineChoisie = choisie?.parent || choisie;
  const lien = (nom, cible, actuel) => {
    const a = creer("a", "", nom);
    a.href = `#${cible}`;
    if (actuel) a.setAttribute("aria-current", "page");
    return a;
  };
  const enRecherche = !!$("recherche").value.trim();
  const liste = creer("ul", "", creer("li", "", lien("Résumé", "resume", !choisie && !enRecherche)));
  for (const r of racines) {
    const li = creer("li", "", lien(r.nom, r.ancre, r === choisie));
    if (r === racineChoisie && r.enfants.length) {
      li.append(creer("ul", "", ...r.enfants.map((e) => creer("li", "", lien(e.nom, e.ancre, e === choisie)))));
    }
    liste.append(li);
  }
  $("categories").replaceChildren(liste);
}

function montrerAccueil() {
  $("derniers").replaceChildren(...derniers.map((i) => ligne(i, true)));
  $("aucun-dernier").hidden = derniers.length > 0;
  $("partager-derniers").hidden = !derniers.length;

  const comptees = racines.filter((r) => !r.retiree);
  const general = barre("Hauts faits obtenus", total(comptees));
  general.classList.add("hf-large");
  $("ensemble").replaceChildren(general, ...racines.map((r) => barre(r.nom, total([r]), { lien: r.ancre, retiree: r.retiree })));
  const hors = racines.filter((r) => r.retiree).map((r) => `« ${r.nom} »`);
  $("hors-total").textContent = hors.length ? `Hors du total, comme dans le jeu : ${hors.join(", ")}.` : "";
}

function montrerListe(choisie, recherche, cible) {
  let items;
  if (recherche) {
    items = tous.filter((i) => i.texte.includes(recherche));
    $("titre-liste").textContent = "Résultats de la recherche";
    $("progression").replaceChildren();
    $("sous-categories").replaceChildren();
  } else {
    items = choisie.items;
    $("titre-liste").textContent = choisie.parent ? choisie.parent.nom + SEPARATEUR + choisie.nom : choisie.nom;
    const avancement = barre("Progression", total([choisie]), { retiree: choisie.retiree });
    avancement.classList.add("hf-large");
    $("progression").replaceChildren(avancement);
    $("sous-categories").replaceChildren(
      ...choisie.enfants.map((e) => barre(e.nom, total([e]), { lien: e.ancre, retiree: e.retiree })),
    );
  }
  $("bloc-liste").hidden = !recherche && !items.length;

  const retires = etat !== "manquants" && items.some((i) => i.retired && !i.obtenu);
  $("retires").hidden = !retires;
  const masquer = retires && $("masquer-retires").checked;
  const visibles = items
    .filter((i) => i === cible || (etat === "tous" || (etat === "obtenus") === !!i.obtenu) && !(masquer && i.retired && !i.obtenu))
    .sort((a, b) => (b === cible) - (a === cible) || !a.obtenu - !b.obtenu || (b.completedAt || 0) - (a.completedAt || 0) || a.id - b.id);
  const montres = recherche ? visibles.slice(0, MAX_RESULTATS) : visibles;
  $("liste").replaceChildren(...montres.map((i) => ligne(i, !!recherche)));
  if (cible) $("liste").firstChild.classList.add("cible");
  $("nombre").textContent = !visibles.length ? "Aucun résultat."
    : montres.length < visibles.length ? `${nombre(visibles.length)} hauts faits. Les ${MAX_RESULTATS} premiers sont affichés, précise ta recherche.`
      : `${nombre(visibles.length)} ${visibles.length > 1 ? "hauts faits" : "haut fait"}`;
}

function montrer() {
  const recherche = $("recherche").value.trim().toLocaleLowerCase("fr");
  // Lien d'un partage Discord (#haut-fait-6) : on ouvre sa catégorie, avec lui en premier.
  const lien = !recherche && location.hash.match(/^#haut-fait-(\d+)$/);
  const cible = lien && tous.find((i) => i.id === Number(lien[1]));
  const choisie = recherche ? null : cible ? cible.dans : categories.get(location.hash.slice(1));
  const accueil = !recherche && !choisie;
  montrerMenu(choisie);
  $("accueil").hidden = !accueil;
  $("vue-liste").hidden = accueil;
  if (accueil) montrerAccueil();
  else montrerListe(choisie, recherche, cible);
}

// Sur petit écran, le menu est replié au-dessus du contenu.
const petitEcran = matchMedia("(max-width: 800px)");
const adapterMenu = () => { $("menu").open = !petitEcran.matches; };
petitEcran.addEventListener("change", adapterMenu);
adapterMenu();

// Haut fait demandé par l'adresse : on descend jusqu'à lui, une fois ses étapes ouvertes.
async function allerACible() {
  const carte = $("liste").querySelector(".cible");
  if (!carte) return;
  await carte.ouvrir?.();
  carte.scrollIntoView({ block: "start" });
}

function changerCategorie() {
  $("recherche").value = "";
  if (petitEcran.matches) $("menu").open = false;
  montrer();
  window.scrollTo(0, 0);
  if (!$("vue-liste").hidden) $("titre-liste").focus({ preventScroll: true });
  allerACible();
}
window.addEventListener("hashchange", changerCategorie);
// Pendant une recherche, un lien vers la catégorie déjà dans l'adresse ne déclenche pas hashchange.
$("contenu").addEventListener("click", (e) => {
  const lien = e.target.closest("a");
  if (lien && lien.hash === (location.hash || "#resume")) { e.preventDefault(); changerCategorie(); }
});

$("recherche").addEventListener("input", montrer);
$("masquer-retires").addEventListener("change", montrer);
$("etat").addEventListener("click", (e) => {
  const bouton = e.target.closest("button");
  if (!bouton) return;
  etat = bouton.dataset.etat;
  for (const b of $("etat").children) b.setAttribute("aria-pressed", b === bouton);
  montrer();
});

// Fenêtre « Partager mes derniers hauts faits » : pour tous les membres, avec une image faite par le serveur.
const etatPartage = (texte) => {
  $("derniers-etat").textContent = texte;
  $("derniers-etat").className = `petit partage-etat${texte ? " erreur" : ""}`;
};
const coches = () => [...$("derniers-choix").querySelectorAll("input:checked")].map((c) => Number(c.value));
let salonPartage = null;

function montrerApercu() {
  const ids = coches();
  const adresse = `/api/hauts-faits/image?ids=${ids}`;
  $("derniers-apercu").hidden = $("derniers-telecharger").hidden = !ids.length;
  if (ids.length) $("derniers-apercu").src = $("derniers-telecharger").href = adresse;
  $("derniers-envoyer").disabled = !salonPartage || !ids.length;
}

$("derniers-choix").addEventListener("change", montrerApercu);
$("derniers-apercu").addEventListener("error", () => etatPartage("L'aperçu n'a pas pu être créé. Réessaie."));
$("partager-derniers").addEventListener("click", async () => {
  $("partager-derniers").disabled = true;
  try {
    salonPartage = serveur ? (await api(`/api/hauts-faits/partage/${serveur.id}`)).salon : null;
    $("derniers-salon").textContent = salonPartage ? `Sera posté dans ${salonPartage.nom}, sur ${serveur.name}.`
      : serveur ? `Aucun salon n'est ouvert aux partages des joueurs sur ${serveur.name}. Tu peux télécharger l'image et la poster toi-même. `
        : "Tu n'as pas de serveur Discord relié au site. Tu peux télécharger l'image et la poster toi-même.";
    if (serveur && !salonPartage && estAdmin(serveur)) {
      const lien = creer("a", "", "Choisir un salon");
      lien.href = "/serveur.html#canaux";
      $("derniers-salon").append(lien);
    }
    $("derniers-choix").replaceChildren($("derniers-choix").firstElementChild, ...derniers.map((item) => {
      const case_ = document.createElement("input");
      case_.type = "checkbox";
      case_.value = item.id;
      case_.checked = true;
      return creer("label", "case", case_, nomElement(item));
    }));
    $("derniers-envoyer").hidden = !salonPartage;
    etatPartage("");
    montrerApercu();
    $("dialogue-derniers").showModal();
  } catch (err) { erreur(err.message); }
  $("partager-derniers").disabled = false;
});

$("derniers-envoyer").addEventListener("click", async () => {
  $("derniers-envoyer").disabled = true;
  etatPartage("");
  try {
    await api(`/api/hauts-faits/partage/${serveur.id}`, { method: "POST", body: { ids: coches() } });
    $("dialogue-derniers").close();
    afficher("succes", `Partagé dans ${salonPartage.nom}.`);
  } catch (err) { etatPartage(texteErreur(err.message)); }
  $("derniers-envoyer").disabled = false;
});

async function charger(account) {
  const [{ items, etapes }, catalogue] = await Promise.all([api("/api/battlenet/data/achievements"), lireCatalogue("achievements")]);
  ranger(catalogue, items);
  const personnage = account.characters.find((c) => c.name === account.achievementCharacter);
  joueur = {
    faites: etapes && new Set(etapes.faites),
    compteurs: etapes?.compteurs,
    obtenus: new Set(items.map((i) => i.id)),
    faction: { Alliance: "ALLIANCE", Horde: "HORDE" }[personnage?.faction],
    nom: account.achievementCharacter,
  };
  $("points").replaceChildren(creer("strong", "", nombre(account.achievementPoints || 0)), " points de hauts faits",
    ...(account.achievementCharacter ? [creer("span", "muted", ` · personnage lu : ${account.achievementCharacter}`)] : []));
  montrer();
  $("points").hidden = $("recherche").hidden = $("contenu").hidden = false;
  allerACible();
}

// La navbar charge l'état Battle.net et prévient avec l'événement "battlenet" (aussi après une déconnexion).
document.addEventListener("battlenet", async ({ detail: { account } }) => {
  $("points").hidden = $("recherche").hidden = $("contenu").hidden = $("indisponible").hidden = true;
  $("non-relie").hidden = !!account;
  $("source").hidden = !account;
  $("page-wow").hidden = false;
  if (account) {
    $("maj").textContent = `Mis à jour le ${date(account.updatedAt)}`;
    if (account.counts.achievements === null) $("indisponible").hidden = false;
    else await charger(account).catch((err) => erreur(err.message));
  }
  $("chargement").hidden = true;
});

if (!user) location.replace("/");
