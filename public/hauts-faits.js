// Page des hauts faits : un résumé (derniers obtenus, vue d'ensemble), puis une vue par catégorie.
// La catégorie est dans l'adresse (#donjons-et-raids/raids-de-legion), pour que « Précédent » et les favoris marchent.
import { $, api, erreur, user } from "/common.js";
import { lireCatalogue, nomElement, regrouper } from "/collections.js";

const DERNIERS = 5;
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
let etat = "tous";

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
  li.append(cadre, infos, cote);
  return li;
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
  const derniers = tous.filter((i) => i.completedAt).sort((a, b) => b.completedAt - a.completedAt).slice(0, DERNIERS);
  $("derniers").replaceChildren(...derniers.map((i) => ligne(i, true)));
  $("aucun-dernier").hidden = derniers.length > 0;

  const comptees = racines.filter((r) => !r.retiree);
  const general = barre("Hauts faits obtenus", total(comptees));
  general.classList.add("hf-large");
  $("ensemble").replaceChildren(general, ...racines.map((r) => barre(r.nom, total([r]), { lien: r.ancre, retiree: r.retiree })));
  const hors = racines.filter((r) => r.retiree).map((r) => `« ${r.nom} »`);
  $("hors-total").textContent = hors.length ? `Hors du total, comme dans le jeu : ${hors.join(", ")}.` : "";
}

function montrerListe(choisie, recherche) {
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
    .filter((i) => (etat === "tous" || (etat === "obtenus") === !!i.obtenu) && !(masquer && i.retired && !i.obtenu))
    .sort((a, b) => !a.obtenu - !b.obtenu || (b.completedAt || 0) - (a.completedAt || 0) || a.id - b.id);
  const montres = recherche ? visibles.slice(0, MAX_RESULTATS) : visibles;
  $("liste").replaceChildren(...montres.map((i) => ligne(i, !!recherche)));
  $("nombre").textContent = !visibles.length ? "Aucun résultat."
    : montres.length < visibles.length ? `${nombre(visibles.length)} hauts faits. Les ${MAX_RESULTATS} premiers sont affichés, précise ta recherche.`
      : `${nombre(visibles.length)} ${visibles.length > 1 ? "hauts faits" : "haut fait"}`;
}

function montrer() {
  const recherche = $("recherche").value.trim().toLocaleLowerCase("fr");
  const choisie = recherche ? null : categories.get(location.hash.slice(1));
  const accueil = !recherche && !choisie;
  montrerMenu(choisie);
  $("accueil").hidden = !accueil;
  $("vue-liste").hidden = accueil;
  if (accueil) montrerAccueil();
  else montrerListe(choisie, recherche);
}

// Sur petit écran, le menu est replié au-dessus du contenu.
const petitEcran = matchMedia("(max-width: 800px)");
const adapterMenu = () => { $("menu").open = !petitEcran.matches; };
petitEcran.addEventListener("change", adapterMenu);
adapterMenu();

function changerCategorie() {
  $("recherche").value = "";
  if (petitEcran.matches) $("menu").open = false;
  montrer();
  window.scrollTo(0, 0);
  if (!$("vue-liste").hidden) $("titre-liste").focus({ preventScroll: true });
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

async function charger(account) {
  const [{ items }, catalogue] = await Promise.all([api("/api/battlenet/data/achievements"), lireCatalogue("achievements")]);
  ranger(catalogue, items);
  $("points").replaceChildren(creer("strong", "", nombre(account.achievementPoints || 0)), " points de hauts faits",
    ...(account.achievementCharacter ? [creer("span", "muted", ` · personnage lu : ${account.achievementCharacter}`)] : []));
  montrer();
  $("points").hidden = $("recherche").hidden = $("contenu").hidden = false;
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
