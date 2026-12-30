import fiche from "../../../bot/questions.json" with { type: "json" };

// Paramétrage avancé d'un évènement ou d'un modèle : questions que le bot pose aux inscrits, places par rôle, faction.
// Un inscrit vient avec un ou plusieurs personnages, et chacun prend une place : { classe, specialisation, role, faction, place }.
// place : true quand il l'a, false en liste d'attente, null tant que son rôle manque pour lui en chercher une. C'est le bot qui les attribue.
// Les choix possibles sont dans bot/questions.json. Mêmes règles et mêmes textes que bot/questions.py.
const ORDRE = ["classe", "specialisation", "role", "faction", "nombre"];
const PLACES_MAX = 500;
const parId = (liste) => new Map(liste.map((element) => [element.id, element]));
const [ROLES, FACTIONS, CLASSES] = [fiche.roles, fiche.factions, fiche.classes].map(parId);

export const SANS_AVANCE = { questions: [], quotas: null, faction: null };

// questions : ORDRE, ou une partie. quotas : null, ou { tank, soigneur, dps } avec un nombre ou null (sans limite) pour chacun.
// faction : null (les deux), "horde" ou "alliance". Renvoie { champs } ou { error }. Avec des places par rôle, le maximum est leur somme.
export function lireAvance({ questions, quotas, faction }) {
  const voulues = new Set(questions || []);
  if (![...voulues].every((q) => ORDRE.includes(q))) return { error: "evenement_questions" };
  if (faction && !FACTIONS.has(faction)) return { error: "evenement_questions" };
  const parRole = Object.fromEntries([...ROLES.keys()].map((role) => [role, quotas?.[role] ?? null]));
  const nombres = Object.values(parRole);
  if (!nombres.every((n) => n === null || (Number.isInteger(n) && n >= 0 && n <= PLACES_MAX))) return { error: "evenement_quotas" };
  const limite = nombres.some((n) => n !== null);
  const total = nombres.includes(null) ? null : nombres.reduce((a, b) => a + b, 0);
  if (total === 0 || total > PLACES_MAX) return { error: "evenement_quotas" };
  if (limite) voulues.add("role");
  if (voulues.has("specialisation")) {
    voulues.add("classe"); // la liste des spécialisations dépend de la classe
    voulues.delete("role"); // la spécialisation donne le rôle
  }
  if (faction) voulues.delete("faction");
  return {
    champs: { questions: ORDRE.filter((q) => voulues.has(q)), quotas: limite ? parRole : null, faction: faction || null, ...(limite && { places: total }) },
  };
}

export const codes = (questions) => questions.map((q) => q[0]).join("");
export const nomFaction = (id, emojis = {}) => `${emoji(FACTIONS.get(id).icone, emojis)} ${FACTIONS.get(id).nom}`.trim();
export const nettoyerEmojis = (recus) => Object.fromEntries(Object.entries(recus || {}).filter(([nom, id]) => /^\w{2,32}$/.test(nom) && /^\d{15,20}$/.test(id)));

// Les personnages d'un inscrit envoyés par le bot, réduits à la bonne forme ; lire() vérifie ensuite chaque choix.
export function nettoyer(personnages) {
  if (!Array.isArray(personnages) || !personnages.length) return {};
  return {
    personnages: personnages.slice(0, fiche.personnages_max).map((p) => ({
      ...Object.fromEntries(ORDRE.filter((q) => typeof p?.[q] === "string").map((q) => [q, p[q].slice(0, 40)])),
      place: typeof p?.place === "boolean" ? p.place : null,
    })),
  };
}

// Une classe à partir du nom que donne Blizzard.
const simple = (nom) => String(nom || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export const classeParNom = (nom) => fiche.classes.find((c) => simple(c.nom) === simple(nom)) || null;

const demandeRole = (questions) => questions.includes("role") || questions.includes("specialisation");
const specialisations = (p) => parId(CLASSES.get(p.classe)?.specialisations || []);

function rolesPossibles(p) {
  const choix = specialisations(p);
  if (choix.has(p.specialisation)) return [choix.get(p.specialisation).role];
  const roles = new Set([...choix.values()].map((s) => s.role));
  return [...ROLES.keys()].filter((id) => !roles.size || roles.has(id));
}

// Les réponses valables d'un personnage aux questions de l'évènement, avec le rôle quand il se déduit du reste.
export function lire(questions, brut) {
  const r = { place: brut.place ?? null };
  if ((questions.includes("classe") || questions.includes("specialisation")) && CLASSES.has(brut.classe)) {
    r.classe = brut.classe;
    if (questions.includes("specialisation") && specialisations(r).has(brut.specialisation)) r.specialisation = brut.specialisation;
  }
  if (demandeRole(questions)) {
    const roles = rolesPossibles(r);
    if (roles.length === 1) [r.role] = roles;
    else if (!questions.includes("specialisation") && roles.includes(brut.role)) r.role = brut.role;
  }
  if (questions.includes("faction") && FACTIONS.has(brut.faction)) r.faction = brut.faction;
  return r;
}

// Une icône est une image de public/icones-jeu sur le site, et un emoji du bot dans Discord. emojis : { icône: ID }, donnés par le bot.
const emoji = (icone, emojis) => (emojis[icone] ? `<:${icone}:${emojis[icone]}>` : "");
const iconeDe = (p) => (specialisations(p).get(p.specialisation) || CLASSES.get(p.classe))?.icone;


// « 🛡️ Paladin Protection, Horde ». sauf : « role » ou « faction », déjà dit par le titre d'une colonne.
export function decrire(p, sauf) {
  const classe = CLASSES.get(p.classe);
  const role = sauf === "role" ? null : ROLES.get(p.role);
  const faction = sauf === "faction" ? null : FACTIONS.get(p.faction);
  const qui = classe ? [classe.nom, specialisations(p).get(p.specialisation)?.nom].filter(Boolean).join(" ") : role?.nom;
  return [role?.emoji, [qui, faction?.nom].filter(Boolean).join(", ")].filter(Boolean).join(" ");
}

// Un inscrit sur les cartes. textes, pour Discord, du plus complet au plus court : les icônes de ses réponses devant son nom,
// la première seulement, le nom seul. persos, pour le site : [{ rang, role (emoji), icones, texte }], un par personnage. nombre : « ×2 », ou "".
// rangs : la position de chacun de ces personnages dans les réponses de l'inscrit ; un personnage sans texte n'est que là.
function ligne({ id, nom, persos }, emojis, sauf) {
  const mention = `<@${id}>`;
  const nombre = persos.length > 1 ? `×${persos.length}` : "";
  const avecNombre = [mention, nombre].filter(Boolean).join(" ");
  const pourSite = persos.map((p) => ({
    rang: p.rang,
    role: (sauf !== "role" && ROLES.get(p.role)?.emoji) || "",
    icones: [iconeDe(p), sauf !== "faction" && FACTIONS.get(p.faction)?.icone].filter(Boolean),
    texte: decrire(p, sauf),
  }));
  const versions = Object.keys(emojis).length
    ? [2, 1].map((combien) => [...pourSite.map((p) => p.role + p.icones.map((i) => emoji(i, emojis)).slice(0, combien).join(" ")), avecNombre])
    : [[pourSite.some((p) => p.texte) ? `${mention} ${pourSite.map((p) => p.texte || "?").join(" + ")}` : avecNombre], [...pourSite.map((p) => p.role), avecNombre]];
  return { id, nom, nombre, rangs: persos.map((p) => p.rang), persos: pourSite.filter((p) => p.texte), textes: [...versions.map((v) => v.filter(Boolean).join(" ")), mention] };
}

// Ce que montrent les cartes d'un évènement : { compte, present, colonnes, sansReponse, attente }. compte : « 12/15 », en personnages.
// colonnes : une par rôle si l'évènement le demande, sinon une par faction, sinon null.
// sansReponse : ceux qui ont une place sans avoir dit leur colonne. Pour le rôle, seuls les organisateurs peuvent y être.
// Une colonne ou un groupe : { nom, compte, lignes }, voir ligne(). icone : celle d'une faction, pour le site.
export function tableau({ places, questions, quotas }, { present, attente }, emojis = {}) {
  const lignesDe = (membres, place) => membres.map((m) => ({ id: m.id, nom: m.nom, persos: m.personnages.map((p, rang) => ({ ...p, rang })).filter((p) => p.place === place) }));
  const compter = (n, maximum) => ((maximum ?? null) === null ? `${n}` : `${n}/${maximum}`);
  const total = (membres) => membres.reduce((n, m) => n + m.persos.length, 0);
  const assis = lignesDe(present, true);
  const [question, groupes] = demandeRole(questions) ? ["role", ROLES] : questions.includes("faction") ? ["faction", FACTIONS] : [null, new Map()];
  const lignes = (valeur) => assis.flatMap(({ id, nom, persos }) => persos.filter((p) => p[question] === valeur).map((p) => ligne({ id, nom, persos: [p] }, emojis, question)));
  const colonnes = [...groupes.values()].map((g) => ({ g, siennes: lignes(g.id) }))
    .filter(({ g, siennes }) => siennes.length || quotas?.[g.id] !== 0)
    .map(({ g, siennes }) => ({ nom: `${g.emoji || emoji(g.icone, emojis)} ${g.nom}`.trim(), compte: compter(siennes.length, quotas?.[g.id]), lignes: siennes, ...(!g.emoji && { icone: g.icone }) }));
  const sansReponse = question ? lignes(undefined) : [];
  const enAttente = lignesDe([...attente, ...present], false).filter((m) => m.persos.length);
  return {
    compte: compter(total(assis), places || null),
    present: assis.map((m) => ligne(m, emojis)),
    colonnes: colonnes.length ? colonnes : null,
    sansReponse: { nom: "📝 En attente de réponse", compte: `${sansReponse.length}`, lignes: sansReponse },
    attente: { nom: "⏳ Liste d'attente", compte: `${total(enAttente)}`, lignes: enAttente.map((m) => ligne(m, emojis)) },
  };
}
