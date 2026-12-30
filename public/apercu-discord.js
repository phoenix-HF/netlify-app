// Aperçu d'un évènement tel que le bot le publie dans Discord. Même contenu que messageEvenement() dans netlify/functions/_lib/evenements.mjs.
import { groupes, montrerReponses } from "/evenements-commun.js";
import { mettreEnForme } from "/mise-en-forme.js";

const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const COLONNES = {
  role: [["tank", "🛡️ Tank"], ["soigneur", "💚 Soigneur"], ["dps", "⚔️ DPS"]],
  faction: [["horde", "Horde"], ["alliance", "Alliance"]],
};

export const el = (nom, proprietes = {}, ...enfants) => {
  const e = Object.assign(document.createElement(nom), proprietes);
  e.append(...enfants);
  return e;
};

// La description, ligne par ligne : titres, listes, citations et blocs de code de Discord, puis la mise en forme courante.
export function dessinerDescription(texte) {
  const lignes = texte.trim().split("\n");
  const blocs = [];
  let suite = []; // lignes simples qui se suivent
  const vider = () => {
    // Discord garde une ligne vide avant une liste ou un titre ; le navigateur efface la dernière si rien ne la suit.
    if (suite.length) blocs.push(el("p", {}, ...mettreEnForme(suite.join("\n")), suite.at(-1) ? "" : "\u200b"));
    suite = [];
  };
  for (let i = 0; i < lignes.length; i++) {
    const ligne = lignes[i];
    const fin = ligne.startsWith("```") ? lignes.findIndex((l, j) => j > i && l.trimEnd().endsWith("```")) : -1;
    const [, diese, titre] = /^(#{1,3}|-#) +(.+)$/.exec(ligne) || [];
    const [, retrait, puce, element] = /^( *)([-*]|\d+\.) +(.+)$/.exec(ligne) || [];
    const [, citation] = /^> (.*)$/.exec(ligne) || [];
    if (fin < 0 && !titre && !element && citation === undefined) { suite.push(ligne); continue; }
    vider();
    if (fin >= 0) {
      blocs.push(el("pre", { textContent: [...lignes.slice(i + 1, fin), lignes[fin].trimEnd().slice(0, -3)].join("\n").trimEnd() }));
      i = fin;
    } else if (titre) blocs.push(el("p", { className: diese === "-#" ? "apercu-note" : `apercu-titre-${diese.length}` }, ...mettreEnForme(titre)));
    else if (element) {
      const p = el("p", { className: "apercu-puce" }, el("span", { textContent: /\d/.test(puce) ? puce : retrait ? "◦" : "•" }), el("span", {}, ...mettreEnForme(element)));
      if (retrait) p.classList.add("retrait");
      blocs.push(p);
    } else blocs.push(el("p", { className: "apercu-citation" }, ...mettreEnForme(citation)));
  }
  vider();
  return blocs;
}

// « mercredi 30 décembre 2026, de 17 h 00 à 20 h 00 »
export function ecrireMoment({ jour, heure, fin }) {
  if (!jour) return "Date à choisir";
  const [annee, mois, numero] = jour.split("-").map(Number);
  const date = `${JOURS[new Date(Date.UTC(annee, mois - 1, numero)).getUTCDay()]} ${numero === 1 ? "1er" : numero} ${MOIS[mois - 1]} ${annee}`;
  const ecrire = (h) => h.replace(":", " h ");
  return !heure ? date : fin ? `${date}, de ${ecrire(heure)} à ${ecrire(fin)}` : `${date} à ${ecrire(heure)}`;
}

// Personne n'est encore inscrit : les colonnes que les réglages demandent, vides.
function groupesVides({ places, questions, quotas }) {
  const question = questions.includes("role") || questions.includes("specialisation") ? "role" : questions.includes("faction") ? "faction" : null;
  const compte = (maximum) => (maximum ? `0/${maximum}` : "0");
  if (!question) return [{ nom: "✅ Présent", compte: compte(places), lignes: [] }];
  return [{ nom: "✅ Présents", compte: compte(places) }, ...COLONNES[question].filter(([id]) => quotas?.[id] !== 0)
    .map(([id, nom]) => ({ nom, compte: compte(quotas?.[id]), lignes: [], colonne: true, ...(question === "faction" && { icone: id }) }))];
}

// e : { titre, description, jour, heure, fin, places, questions, quotas, faction, image, aide, annule }.
// publie : l'évènement déjà dans Discord, pour montrer ses inscrits.
export function dessinerEvenement(e, publie = null) {
  const champ = (nom, valeur) => el("div", {}, el("strong", { textContent: nom }), el("p", { textContent: valeur }));
  const reponses = el("dl", { className: "reponses" });
  montrerReponses(reponses, publie ? groupes(publie) : groupesVides(e));
  const boutons = [["vert", "✅ Présent"], ["rouge", "❌ Absent"], ...(e.questions.length ? [["gris", "📝 Mes réponses"]] : [])];
  return el("div", {},
    el("p", { className: "apercu-auteur" }, el("strong", { textContent: "Bot" }), " ", el("span", { textContent: "APP" })),
    el("div", { className: "apercu-carte" },
      el("div", { className: "apercu-corps" },
        el("p", { className: "apercu-nom" }, ...(e.annule ? ["[Annulé] "] : []), ...mettreEnForme(e.titre.trim() || "Titre de l'évènement")),
        el("div", { className: "apercu-description" }, ...(e.description.trim() ? dessinerDescription(e.description) : [])),
        champ("Quand", ecrireMoment(e)),
        ...(e.faction ? [champ("Faction", `${e.faction === "horde" ? "Horde" : "Alliance"} uniquement`)] : []),
        reponses),
      ...(e.image ? [el("div", { className: "apercu-image" }, el("img", { src: e.image, alt: "" }))] : []),
      el("p", { className: "apercu-pied", textContent: e.annule ? "Cet évènement est annulé." : e.aide || "" })),
    ...(e.annule ? [] : [el("div", { className: "apercu-boutons" }, ...boutons.map(([classe, texte]) => el("span", { className: classe, textContent: texte })))]));
}
