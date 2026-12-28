// Pages World of Warcraft : personnages, mascottes, jouets, montures et hauts faits.
// Elles partagent wow.html ; l'adresse dit laquelle afficher.
import { $, api, erreur, user } from "/common.js";

const date = (d) => new Date(d).toLocaleDateString("fr-BE");
const PAGES = {
  "/personnages": { type: "characters", titre: "Personnages" },
  "/mascottes": {
    type: "pets", titre: "Mascottes",
    tousTitre: "Toutes les mascottes",
    cartes: true,
    details: (p) => [p.nombre > 1 && `× ${p.nombre}`, p.level && `Niveau ${p.level}`, p.quality],
  },
  "/jouets": { type: "toys", titre: "Jouets", tousTitre: "Tous les jouets", cartes: true, details: () => [] },
  "/montures": { type: "mounts", titre: "Montures", tousTitre: "Toutes les montures", cartes: true, details: () => [] },
  "/hauts-faits": {
    type: "achievements", titre: "Hauts faits",
    details: (h) => [h.category, h.completedAt && `Obtenu le ${date(h.completedAt)}`],
  },
};
const page = PAGES[location.pathname.replace(/\/$/, "")];

function ligne(item, details) {
  const li = document.createElement("li");
  const nom = document.createElement("strong");
  nom.textContent = item.name || `Sans nom (n° ${item.id})`;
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

// Carte : image, coin vert ou rouge selon que c'est obtenu ou pas, nom et détails en dessous.
function carte(item) {
  const li = document.createElement("li");
  const cadre = document.createElement("div");
  cadre.className = "image";
  if (item.image) {
    const img = document.createElement("img");
    if (item.image.startsWith("objets/")) img.className = "icone"; // jouets : une petite icône, pas un rendu
    img.loading = "lazy";
    img.alt = "";
    img.src = `/data/images/${item.image}.webp`;
    cadre.append(img);
  } else {
    cadre.textContent = "Pas d'image";
  }
  const coin = document.createElement("span");
  coin.className = "coin";
  coin.setAttribute("aria-hidden", "true");
  coin.textContent = item.obtenu ? "✓" : "✕";
  cadre.append(coin);
  const nom = document.createElement("strong");
  nom.textContent = item.name || `Sans nom (n° ${item.id})`;
  li.append(cadre, nom);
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

function sectionCompte(titre, personnages) {
  const section = document.createElement("section");
  const h2 = document.createElement("h2");
  h2.textContent = titre;
  const liste = document.createElement("ul");
  liste.className = "elements";
  liste.append(...personnages.map((c) => ligne(c, [
    `Niveau ${c.level}`, [c.class, c.spec].filter(Boolean).join(" "), c.itemLevel && `ilvl ${c.itemLevel}`,
    c.realm, c.guild && `<${c.guild}>`,
  ])));
  section.append(h2, liste);
  return section;
}

function choisirCompte() {
  const choisi = comptes.find((c) => c.ancre === location.hash);
  for (const c of comptes) c.section.hidden = !!choisi && c !== choisi;
}

function afficherPersonnages({ characters }) {
  // Données lues avant que le site ne garde le compte de chaque personnage : pas de sous-menu possible.
  const ancien = characters.some((c) => c.accountId === undefined);
  const ids = [...new Set(characters.map((c) => c.accountId))].sort((a, b) => a - b);
  comptes = ancien
    ? [{ ancre: "", section: sectionCompte("Clique sur « Actualiser » pour trier par compte", characters) }]
    : ids.map((id, i) => {
      const siens = characters.filter((c) => c.accountId === id);
      const titre = `Compte WoW ${i + 1} (${siens.length})`;
      return { ancre: `#compte-${i + 1}`, titre, section: sectionCompte(titre, siens) };
    });
  $("comptes").replaceChildren(...comptes.map((c) => c.section));
  $("comptes").hidden = false;

  if (!ancien && comptes.length) {
    sousMenu("Comptes WoW", [{ ancre: "#tous", titre: `Tous les personnages (${characters.length})` }, ...comptes], choisirCompte);
  }
}

// Un seul élément par identifiant : on peut avoir plusieurs fois la même mascotte, on garde la meilleure.
function regrouper(items) {
  const parId = new Map();
  for (const item of items) {
    const deja = parId.get(item.id);
    const meilleur = deja && (deja.level || 0) >= (item.level || 0) ? deja : item;
    parId.set(item.id, { ...meilleur, nombre: (deja?.nombre || 0) + 1, obtenu: true });
  }
  return parId;
}

let elements = []; // { item, texte, li }, sans li pour les cartes, créées page par page
let etat = "tous";
let sources = []; // moyens d'obtention du sous-menu : { ancre, type }

function filtrer() {
  const q = $("recherche").value.trim().toLocaleLowerCase("fr");
  const masquer = $("masquer-retires").checked;
  const source = sources.find((s) => s.ancre === location.hash);
  const visibles = [];
  let obtenus = 0, total = 0;
  for (const { item, li, texte } of elements) {
    const compte = (!source || item.source === source.type) && (item.obtenu || !(masquer && item.retired));
    if (compte) total++;
    if (compte && item.obtenu) obtenus++;
    const visible = compte && texte.includes(q) && (etat === "tous" || (etat === "obtenus") === !!item.obtenu);
    if (li) li.hidden = !visible;
    if (visible) visibles.push(item);
  }
  if (page.cartes) montrerPage(visibles, 1);
  const n = (x) => x.toLocaleString("fr-BE");
  $("progression").textContent = `Obtenu : ${n(obtenus)} sur ${n(total)} · Dans la liste : ${n(visibles.length)}`;
  $("aucun").hidden = visibles.length > 0;
}

// Cartes de la page numero, et les boutons pour changer de page.
const PAR_PAGE = 20; // 5 lignes de 4 cartes
function montrerPage(items, numero) {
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
  const [{ items }, catalogue] = await Promise.all([
    api(`/api/battlenet/data/${page.type}`),
    // Catalogue du jeu, rempli par scripts/maj-data.mjs. Sans lui, on montre au moins ce qui est obtenu.
    api(`/data/${page.type}.json`).catch(() => { erreur("catalogue_indisponible"); return { items: [] }; }),
  ]);
  const obtenus = regrouper(items);
  const connus = new Set(catalogue.items.map((c) => c.id));
  const tous = [
    ...catalogue.items.map((c) => ({ ...c, ...obtenus.get(c.id), name: c.name || obtenus.get(c.id)?.name })),
    ...[...obtenus.values()].filter((o) => !connus.has(o.id)),
  ].sort((a, b) => !a.name - !b.name || (a.name || "").localeCompare(b.name || "", "fr")); // sans nom en dernier

  elements = tous.map((item) => {
    const texte = `${item.name || ""} ${item.category || ""}`.toLocaleLowerCase("fr");
    if (page.cartes) return { item, texte };
    const li = ligne(item, page.details(item));
    if (!item.obtenu) marquerManquant(li);
    return { item, texte, li };
  });
  $("elements").className = page.cartes ? "cartes" : "elements";
  if (!page.cartes) $("elements").replaceChildren(...elements.map((e) => e.li));
  $("retires").hidden = !tous.some((t) => t.retired);
  $("collection").hidden = false;
  filtrer();
  if (catalogue.sources) afficherSources(catalogue.sources);
}

// Sous-menu par moyen d'obtention. noms : { VENDOR: "Vendeur" }.
function afficherSources(noms) {
  const totaux = new Map();
  for (const { item } of elements) totaux.set(item.source, (totaux.get(item.source) || 0) + 1);
  sources = [...totaux.keys()]
    .sort((a, b) => !a - !b || totaux.get(b) - totaux.get(a)) // les plus fréquents d'abord, « Non précisé » en dernier
    .map((type) => ({
      type,
      ancre: `#${(type || "non-precise").toLowerCase()}`,
      titre: `${type ? noms[type] || type : "Non précisé"} (${totaux.get(type).toLocaleString("fr-BE")})`,
    }));
  sousMenu("Moyens d'obtention", [
    { ancre: "#tous", titre: `${page.tousTitre} (${elements.length.toLocaleString("fr-BE")})` }, ...sources,
  ], filtrer);
}

$("recherche").addEventListener("input", filtrer);
$("masquer-retires").addEventListener("change", filtrer);
$("etat").addEventListener("click", (e) => {
  const bouton = e.target.closest("button");
  if (!bouton) return;
  etat = bouton.dataset.etat;
  for (const b of $("etat").children) b.setAttribute("aria-pressed", b === bouton);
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
    if (page.type === "characters") afficherPersonnages(account);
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
