// Pages World of Warcraft : personnages, mascottes, jouets, montures et hauts faits.
// Elles partagent wow.html ; l'adresse dit laquelle afficher.
import { $, api, erreur, user } from "/common.js";

const date = (d) => new Date(d).toLocaleDateString("fr-BE");
const PAGES = {
  "/personnages": { type: "characters", titre: "Personnages" },
  "/mascottes": {
    type: "pets", titre: "Mascottes",
    details: (p) => [p.nombre > 1 && `× ${p.nombre}`, p.level && `Niveau ${p.level}`, p.quality],
  },
  "/jouets": { type: "toys", titre: "Jouets", details: () => [] },
  "/montures": { type: "mounts", titre: "Montures", details: () => [] },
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

// Personnages groupés par compte WoW. L'API ne donne qu'un numéro interne : on les numérote dans l'ordre.
// Le sous-menu choisit le compte avec l'adresse (#compte-2), pour que « Précédent » et les favoris marchent.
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
  for (const a of document.querySelectorAll(".sous-menu a")) {
    if (a.hash === (choisi?.ancre || "#tous")) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
}
window.addEventListener("hashchange", choisirCompte);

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
    const menu = document.createElement("nav");
    menu.className = "sous-menu";
    menu.setAttribute("aria-label", "Comptes WoW");
    menu.append(...[{ ancre: "#tous", titre: `Tous les personnages (${characters.length})` }, ...comptes].map(({ ancre, titre }) => {
      const a = document.createElement("a");
      a.href = ancre;
      a.textContent = titre;
      return a;
    }));
    $("navbar").append(menu);
  }
  choisirCompte();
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

let elements = []; // { item, li, texte }
let etat = "tous";

function filtrer() {
  const q = $("recherche").value.trim().toLocaleLowerCase("fr");
  const masquer = $("masquer-retires").checked;
  let visibles = 0, obtenus = 0, total = 0;
  for (const { item, li, texte } of elements) {
    const compte = item.obtenu || !(masquer && item.retired);
    if (compte) total++;
    if (item.obtenu) obtenus++;
    const visible = compte && texte.includes(q) && (etat === "tous" || (etat === "obtenus") === !!item.obtenu);
    li.hidden = !visible;
    if (visible) visibles++;
  }
  const n = (x) => x.toLocaleString("fr-BE");
  $("progression").textContent = `Obtenu : ${n(obtenus)} sur ${n(total)} · Dans la liste : ${n(visibles)}`;
  $("aucun").hidden = visibles > 0;
}

async function afficherCollection() {
  const [{ items }, catalogue] = await Promise.all([
    api(`/api/battlenet/data/${page.type}`),
    // Sans catalogue, on montre au moins ce qui est obtenu.
    api(`/api/wow/catalogue/${page.type}?v=2`).catch((err) => { erreur(err.message); return { items: [] }; }),
  ]);
  const obtenus = regrouper(items);
  const connus = new Set(catalogue.items.map((c) => c.id));
  const tous = [
    ...catalogue.items.map((c) => ({ ...c, ...obtenus.get(c.id), name: c.name || obtenus.get(c.id)?.name })),
    ...[...obtenus.values()].filter((o) => !connus.has(o.id)),
  ].sort((a, b) => !a.name - !b.name || (a.name || "").localeCompare(b.name || "", "fr")); // sans nom en dernier

  elements = tous.map((item) => {
    const li = ligne(item, page.details(item));
    if (!item.obtenu) {
      li.className = "manquant";
      const marque = document.createElement("span");
      marque.className = "visually-hidden";
      marque.textContent = " (pas obtenu)";
      li.firstElementChild.append(marque);
    }
    return { item, li, texte: `${item.name || ""} ${item.category || ""}`.toLocaleLowerCase("fr") };
  });
  $("elements").replaceChildren(...elements.map((e) => e.li));
  $("retires").hidden = !tous.some((t) => t.retired);
  $("collection").hidden = false;
  filtrer();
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
