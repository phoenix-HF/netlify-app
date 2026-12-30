// Pages World of Warcraft : personnages, mascottes, jouets, montures et housing. Les hauts faits ont leur page (hauts-faits.js).
// Elles partagent wow.html ; l'adresse dit laquelle afficher.
import { $, afficher, api, erreur, serveur, user } from "/common.js";
import { COLLECTIONS, iconesExtensions, corriger, lireCatalogue, lireCorrections, lireTaux, nomElement, pourcentage, regrouper, remplirImage } from "/collections.js";
import { EXTENSIONS } from "/extensions.js";

const date = (d) => new Date(d).toLocaleDateString("fr-BE");
const PAGES = {
  "/personnages": { type: "characters", titre: "Personnages" },
  ...COLLECTIONS, // affichées en cartes, avec une fiche par élément
};
const chemin = location.pathname.replace(/\/$/, "");
const page = PAGES[chemin];

function ligne(item, details) {
  const li = document.createElement("li");
  const nom = document.createElement("strong");
  nom.textContent = nomElement(item);
  const infos = document.createElement("span");
  infos.className = "muted petit";
  infos.textContent = details.filter(Boolean).join(" · ");
  li.append(nom, infos);
  return li;
}

function marquerManquant(li) {
  li.className = "manquant";
  const marque = document.createElement("span");
  marque.className = "visually-hidden";
  marque.textContent = " (pas obtenu)";
  li.querySelector("strong").append(marque);
}

let taux = null; // taux d'obtention sur le serveur Discord

// Carte : image, coin vert ou rouge selon que c'est obtenu ou pas, coin avec le taux d'obtention, nom et détails en dessous.
function carte(item) {
  const li = document.createElement("li");
  const cadre = document.createElement("div");
  cadre.className = "image";
  remplirImage(cadre, item);
  const coin = document.createElement("span");
  coin.className = "coin";
  coin.setAttribute("aria-hidden", "true");
  coin.textContent = item.obtenu ? "✓" : "✕";
  cadre.append(coin);
  if (taux) {
    const coinTaux = document.createElement("span");
    coinTaux.className = "coin-taux";
    const legende = document.createElement("span");
    legende.className = "visually-hidden";
    legende.textContent = "Taux d'obtention : ";
    coinTaux.append(legende, pourcentage(taux, item.id));
    cadre.append(coinTaux);
  }
  const nom = document.createElement("strong");
  const lien = document.createElement("a"); // couvre toute la carte (style.css)
  lien.href = `${chemin}/${item.id}`;
  lien.textContent = nomElement(item);
  nom.append(lien);
  li.append(cadre, nom);
  const extensions = iconesExtensions(item.tags);
  if (extensions.length) {
    const badges = document.createElement("span");
    badges.className = "badges";
    badges.append(...extensions);
    li.append(badges);
  }
  const details = page.details(item).filter(Boolean).join(" · ");
  if (details) {
    const infos = document.createElement("span");
    infos.className = "muted petit";
    infos.textContent = details;
    li.append(infos);
  }
  if (!item.obtenu) marquerManquant(li);
  return li;
}

// Deuxième ligne de la navbar. La première entrée affiche tout ; le choix est dans l'adresse (#compte-2),
// pour que « Précédent » et les favoris marchent. entrees : [{ ancre, titre }].
let choisir = null;
function choisirEntree() {
  const liens = [...document.querySelectorAll(".sous-menu a")];
  const actif = liens.find((a) => a.hash === location.hash) || liens[0];
  for (const a of liens) {
    if (a === actif) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  if (liens.length) choisir();
}
window.addEventListener("hashchange", choisirEntree);

function sousMenu(nom, entrees, auChoix) {
  document.querySelector(".sous-menu")?.remove();
  const menu = document.createElement("nav");
  menu.className = "sous-menu";
  menu.setAttribute("aria-label", nom);
  menu.append(...entrees.map(({ ancre, titre }) => {
    const a = document.createElement("a");
    a.href = ancre;
    a.textContent = titre;
    return a;
  }));
  $("navbar").append(menu);
  choisir = auChoix;
  choisirEntree();
}

// Personnages groupés par compte WoW. L'API ne donne qu'un numéro interne : on les numérote dans l'ordre.
let comptes = []; // { ancre, titre, section }
let personnagesLus = [];
let archives = null; // clés des personnages archivés ; null si la liste n'a pas pu être lue
const clePersonnage = (c) => `${c.realmSlug}/${c.id}`; // comme dans netlify/functions/_lib/personnages-store.mjs
const estArchive = (c) => !!archives?.includes(clePersonnage(c));

// Un personnage archivé n'est plus proposé sur la page « Mes inscriptions ».
function boutonArchiver(c) {
  const archive = estArchive(c);
  const b = document.createElement("button");
  b.type = "button";
  b.className = "btn secondaire petit archiver";
  b.textContent = archive ? "Remettre" : "Archiver";
  b.setAttribute("aria-label", `${b.textContent} ${c.name}`);
  b.addEventListener("click", async () => {
    b.disabled = true;
    try {
      ({ archives } = await api("/api/personnages-archives", { method: "PUT", body: { cle: clePersonnage(c), archive: !archive } }));
      // La liste est redessinée : le focus va au personnage qui prend sa place.
      const section = comptes.findIndex((x) => x.section.contains(b));
      const rang = section < 0 ? -1 : [...comptes[section].section.querySelectorAll(".archiver")].indexOf(b);
      afficherPersonnages({ characters: personnagesLus });
      const boutons = comptes[section]?.section.querySelectorAll(".archiver") || [];
      (boutons[rang] || boutons[rang - 1])?.focus({ preventScroll: true });
      afficher("succes", archive ? `${c.name} est de nouveau proposé aux inscriptions.` : `${c.name} est archivé : il n'est plus proposé aux inscriptions.`);
    } catch (err) {
      erreur(err.message);
      b.disabled = false;
    }
  });
  return b;
}

function sectionCompte(titre, personnages) {
  const section = document.createElement("section");
  const h2 = document.createElement("h2");
  h2.textContent = titre;
  const liste = document.createElement("ul");
  liste.className = "elements";
  liste.append(...personnages.map((c) => {
    const li = ligne(c, [
      `Niveau ${c.level}`, [c.class, c.spec].filter(Boolean).join(" "), c.itemLevel && `ilvl ${c.itemLevel}`,
      c.realm, c.guild && `<${c.guild}>`,
    ]);
    if (archives) li.append(boutonArchiver(c));
    return li;
  }));
  section.append(h2, liste);
  return section;
}

function choisirCompte() {
  const choisi = comptes.find((c) => c.ancre === location.hash);
  for (const c of comptes) c.section.hidden = !!choisi && c !== choisi;
}

function afficherPersonnages({ characters }) {
  personnagesLus = characters;
  // Données lues avant que le site ne garde le compte de chaque personnage : pas de sous-menu possible.
  const ancien = characters.some((c) => c.accountId === undefined);
  const ids = [...new Set(characters.map((c) => c.accountId))].sort((a, b) => a - b);
  comptes = ancien
    ? [{ ancre: "", section: sectionCompte("Clique sur « Actualiser » pour trier par compte", characters.filter((c) => !estArchive(c))) }]
    : ids.map((id, i) => {
      const siens = characters.filter((c) => c.accountId === id && !estArchive(c));
      const titre = `Compte WoW ${i + 1} (${siens.length})`;
      return { ancre: `#compte-${i + 1}`, titre, section: sectionCompte(titre, siens) };
    });
  const ranges = characters.filter(estArchive);
  if (ranges.length) {
    const titre = `Archivés (${ranges.length})`;
    comptes.push({ ancre: ARCHIVES, titre, section: sectionCompte(titre, ranges) });
    comptes.at(-1).section.classList.add("archives");
  }
  $("comptes").replaceChildren(...comptes.map((c) => c.section));
  $("comptes").hidden = false;

  if (!ancien && comptes.length) {
    sousMenu("Comptes WoW", [{ ancre: "#tous", titre: `Tous les personnages (${characters.length})` }, ...comptes], choisirCompte);
  }
}

let elements = []; // { item, texte } ; les cartes sont créées page par page
let etat = "tous";
let numeroPage = 1;
let peutModifier = false; // propriétaire du site : il voit aussi les éléments archivés
const ARCHIVES = "#archives";
let sources = []; // moyens d'obtention du sous-menu : { ancre, type }

function filtrer(numero = 1) {
  const q = $("recherche").value.trim().toLocaleLowerCase("fr");
  const source = sources.find((s) => s.ancre === location.hash);
  const archives = peutModifier && location.hash === ARCHIVES;
  const extension = $("extension").value;
  const visibles = [];
  let obtenus = 0, total = 0;
  for (const { item, texte } of elements) {
    const compte = !!item.archived === archives && (!extension || item.tags?.includes(extension))
      && (!source || item.source === source.type);
    if (compte) total++;
    if (compte && item.obtenu) obtenus++;
    const visible = compte && texte.includes(q) && (etat === "tous" || (etat === "obtenus") === !!item.obtenu);
    if (visible) visibles.push(item);
  }
  montrerPage(visibles, Math.max(1, Math.min(numero, Math.ceil(visibles.length / PAR_PAGE))));
  const n = (x) => x.toLocaleString("fr-BE");
  $("progression").textContent = `Obtenu : ${n(obtenus)} sur ${n(total)} · Dans la liste : ${n(visibles.length)}`;
  $("aucun").hidden = visibles.length > 0;
}

// Cartes de la page numero, et les boutons pour changer de page.
const PAR_PAGE = 20; // 5 lignes de 4 cartes
function montrerPage(items, numero) {
  numeroPage = numero;
  const derniere = Math.ceil(items.length / PAR_PAGE);
  $("elements").replaceChildren(...items.slice((numero - 1) * PAR_PAGE, numero * PAR_PAGE).map(carte));

  const bouton = (texte, cible, nom) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = texte;
    b.setAttribute("aria-label", nom);
    b.disabled = cible < 1 || cible > derniere;
    if (cible === numero) b.setAttribute("aria-current", "page");
    b.addEventListener("click", () => {
      montrerPage(items, cible);
      $("pagination").querySelector("[aria-current]").focus({ preventScroll: true });
      window.scrollTo(0, 0);
    });
    return b;
  };
  // Première, dernière et voisines de la page actuelle ; « … » pour les autres.
  const boutons = [bouton("‹", numero - 1, "Page précédente")];
  let precedent = 0;
  for (let n = 1; n <= derniere; n++) {
    if (n > 1 && n < derniere && Math.abs(n - numero) > 1) continue;
    if (n > precedent + 1) boutons.push("…");
    boutons.push(bouton(n.toLocaleString("fr-BE"), n, `Page ${n}`));
    precedent = n;
  }
  boutons.push(bouton("›", numero + 1, "Page suivante"));
  $("pagination").replaceChildren(...boutons);
  $("pagination").hidden = derniere < 2;
}

async function afficherCollection() {
  const [{ items }, catalogue, corrections, tauxServeur] = await Promise.all([
    api(`/api/battlenet/data/${page.type}`),
    lireCatalogue(page.type),
    lireCorrections(page.type),
    lireTaux(page.type),
  ]);
  taux = tauxServeur;
  $("taux").hidden = !taux;
  if (taux) $("taux").textContent = `En bas à gauche des images : le taux d'obtention sur ${serveur.name} (${taux.joueurs.toLocaleString("fr-BE")} ${taux.joueurs > 1 ? "joueurs reliés" : "joueur relié"} à Battle.net).`;
  peutModifier = corrections.peutModifier;
  const obtenus = regrouper(items);
  const connus = new Set(catalogue.items.map((c) => c.id));
  const tous = [
    ...catalogue.items.map((c) => ({ ...c, ...obtenus.get(c.id), name: c.name || obtenus.get(c.id)?.name })),
    ...[...obtenus.values()].filter((o) => !connus.has(o.id)),
  ].map((item) => corriger(item, corrections))
    .sort((a, b) => !a.name - !b.name || (a.name || "").localeCompare(b.name || "", "fr")); // sans nom en dernier

  elements = tous.map((item) => ({ item, texte: `${item.name || ""} ${item.detail || ""}`.toLocaleLowerCase("fr") }));
  $("collection").hidden = false;
  afficherExtensions(tous);

  const vue = history.state?.vue; // on revient d'une fiche
  if (vue) {
    choisirEtat(vue.etat);
    $("recherche").value = vue.recherche;
    $("extension").value = vue.extension;
    if ($("extension").selectedIndex < 0) $("extension").value = "";
  }
  if (catalogue.sources) afficherSources({ ...catalogue.sources, ...corrections.sources }, vue?.numero);
  else filtrer(vue?.numero);
  if (vue) window.scrollTo(0, vue.defilement);
}

// Filtre par extension, avec celles qui sont utilisées dans la liste.
function afficherExtensions(items) {
  const utilisees = EXTENSIONS.filter((e) => items.some((i) => i.tags?.includes(e.id)));
  $("extension").replaceChildren(new Option("Toutes les extensions", ""), ...utilisees.map((e) => new Option(e.nom, e.id)));
  $("extension").hidden = !utilisees.length;
}

// Sous-menu par moyen d'obtention. noms : { VENDOR: "Vendeur" }. numero : page à montrer en premier.
function afficherSources(noms, numero) {
  const actifs = elements.filter(({ item }) => !item.archived);
  const archives = elements.length - actifs.length;
  const totaux = new Map();
  for (const { item } of actifs) totaux.set(item.source, (totaux.get(item.source) || 0) + 1);
  sources = [...totaux.keys()]
    .sort((a, b) => !a - !b || totaux.get(b) - totaux.get(a)) // les plus fréquents d'abord, « Non précisé » en dernier
    .map((type) => ({
      type,
      ancre: `#${(type || "non-precise").toLowerCase()}`,
      titre: `${type ? noms[type] || type : "Non précisé"} (${totaux.get(type).toLocaleString("fr-BE")})`,
    }));
  sousMenu("Moyens d'obtention", [
    { ancre: "#tous", titre: `${page.tousTitre} (${actifs.length.toLocaleString("fr-BE")})` }, ...sources,
    ...(peutModifier && archives ? [{ ancre: ARCHIVES, titre: `Archivés (${archives.toLocaleString("fr-BE")})` }] : []),
  ], () => { filtrer(numero); numero = 1; });
}

// Avant d'ouvrir une fiche, on garde la vue dans l'historique : « Précédent » la retrouve.
$("elements").addEventListener("click", (e) => {
  if (!e.target.closest("a")) return;
  const vue = { etat, recherche: $("recherche").value, extension: $("extension").value, numero: numeroPage, defilement: window.scrollY };
  history.replaceState({ vue }, "");
});
// Page ressortie telle quelle par le navigateur : la fiche a pu être modifiée entre-temps.
window.addEventListener("pageshow", (e) => { if (e.persisted) location.reload(); });

$("recherche").addEventListener("input", () => filtrer());
$("extension").addEventListener("change", () => filtrer());
function choisirEtat(choix) {
  etat = choix;
  for (const b of $("etat").children) b.setAttribute("aria-pressed", b.dataset.etat === choix);
}
$("etat").addEventListener("click", (e) => {
  const bouton = e.target.closest("button");
  if (!bouton) return;
  choisirEtat(bouton.dataset.etat);
  filtrer();
});

// La navbar charge l'état Battle.net et prévient avec l'événement "battlenet" (aussi après une déconnexion).
document.addEventListener("battlenet", async ({ detail: { account } }) => {
  $("comptes").hidden = $("collection").hidden = $("indisponible").hidden = true;
  document.querySelector(".sous-menu")?.remove();
  sources = [];
  $("non-relie").hidden = !!account;
  $("source").hidden = !account;
  $("page-wow").hidden = false;
  if (account) {
    $("maj").textContent = `Mis à jour le ${date(account.updatedAt)}`;
    if (page.type === "characters") {
      ({ archives } = await api("/api/personnages-archives").catch(() => ({ archives: null })));
      afficherPersonnages(account);
    }
    else if (account.counts[page.type] === null) $("indisponible").hidden = false;
    else await afficherCollection().catch((err) => erreur(err.message));
  }
  $("chargement").hidden = true;
});

if (!user || !page) {
  location.replace("/");
} else {
  document.title = `${page.titre} · Dashboard`;
  $("titre").textContent = page.titre;
}
