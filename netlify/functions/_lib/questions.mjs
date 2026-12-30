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

function decrire(p, emojis, avecRole = true) {
  const classe = CLASSES.get(p.classe);
  const role = avecRole ? ROLES.get(p.role) : null;
  const qui = classe ? [classe.nom, specialisations(p).get(p.specialisation)?.nom].filter(Boolean).join(" ") : role?.nom;
  const suite = [qui, FACTIONS.get(p.faction)?.nom].filter(Boolean).join(", ");
  return [role?.emoji, emoji(iconeDe(p), emojis), suite].filter(Boolean).join(" ");
}

// Pour les pages du site : [{ icones, texte }], un par personnage.
const pourSite = (persos, avecRole) => persos.map((p) => (
  { icones: [iconeDe(p), FACTIONS.get(p.faction)?.icone].filter(Boolean), texte: decrire(p, {}, avecRole) })).filter((p) => p.texte);

// Les personnages d'un membre sur une ligne : texte complet, et version courte.
function resumer(persos, emojis) {
  const nombre = persos.length > 1 ? `×${persos.length}` : "";
  const textes = persos.map((p) => decrire(p, emojis));
  const courts = persos.map((p) => (ROLES.get(p.role)?.emoji || "") + emoji(iconeDe(p), emojis)).filter(Boolean).join(" ");
  return { detail: textes.some(Boolean) ? textes.map((t) => t || "?").join(" + ") : nombre, court: courts || nombre, persos: pourSite(persos) };
}

const auPluriel = (n, mot) => `${n} ${mot}${n > 1 ? "s" : ""}`;
function bilan(membres, persos, emojis) {
  if (!persos.length) return "Personne";
  const factions = [...FACTIONS.values()].map((f) => [`${emoji(f.icone, emojis)} ${f.nom}`.trim(), persos.filter((p) => p.faction === f.id).length]).filter(([, n]) => n);
  const joueurs = auPluriel(membres, "joueur") + (persos.length > membres ? `, ${auPluriel(persos.length, "personnage")}` : "");
  return [joueurs, factions.map(([nom, n]) => `${n} ${nom}`).join(" · ")].filter(Boolean).join("\n");
}

// Ce que montrent les cartes d'un évènement : { compte, bilan, present, roles, attente }. compte : « 12/15 », en personnages.
// roles : null, ou un groupe par rôle si l'évènement le demande. Un groupe : { nom, compte, lignes } ; une ligne : { id, nom, detail, court, persos }.
export function tableau({ places, questions, quotas }, { present, attente }, emojis = {}) {
  const lignesDe = (membres, place) => membres.map((m) => ({ id: m.id, nom: m.nom, persos: m.personnages.filter((p) => p.place === place) }));
  const ligne = ({ id, nom, persos }) => ({ id, nom, ...resumer(persos, emojis) });
  const compter = (n, maximum) => (maximum ?? null) === null ? `${n}` : `${n}/${maximum}`;
  const assis = lignesDe(present, true);
  const persos = assis.flatMap((m) => m.persos);
  let roles = null;
  if (demandeRole(questions)) {
    roles = [...ROLES.values(), null].map((role) => {
      const lignes = assis.flatMap(({ id, nom, persos: siens }) => siens.filter((p) => p.role === role?.id)
        .map((p) => ({ id, nom, detail: decrire(p, emojis, false), court: emoji(iconeDe(p), emojis), persos: pourSite([p], false) })));
      return { role, nom: role ? `${role.emoji} ${role.nom}` : "❔ Rôle à préciser", compte: compter(lignes.length, role && quotas?.[role.id]), lignes };
    }).filter(({ role, lignes }) => lignes.length || (role && quotas?.[role.id] !== 0)).map(({ role, ...groupe }) => groupe);
  }
  const enAttente = lignesDe([...attente, ...present], false).filter((m) => m.persos.length);
  return {
    compte: compter(persos.length, places || null),
    bilan: bilan(assis.filter((m) => m.persos.length).length, persos, emojis),
    present: assis.map(ligne),
    roles,
    attente: { nom: "⏳ Liste d'attente", compte: `${enAttente.flatMap((m) => m.persos).length}`, lignes: enAttente.map(ligne) },
  };
}
