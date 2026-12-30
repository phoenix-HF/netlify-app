import crypto from "node:crypto";
import { codes, lire, nomFaction, SANS_AVANCE, tableau } from "./questions.mjs";
import { rediger } from "./textes.mjs";

export const MAX = { titre: 200, description: 2000, places: 500 };
export const estId = (v) => typeof v === "string" && /^\d{15,20}$/.test(v);
export const commence = (e) => e.debut * 1000 <= Date.now();
// Les évènements d'avant l'heure de fin n'en ont pas : 3 heures, comme DUREE dans bot/base.py.
export const finDe = (e) => e.fin || e.debut + 3 * 3600;

// Titre, description et maximum d'un évènement ou d'un modèle. places null : sans limite. Renvoie { champs } ou { error }.
export function lireTextes(body) {
  const titre = String(body.titre || "").trim();
  const description = String(body.description || "").trim();
  const { places = null } = body;
  if (!titre) return { error: "evenement_sans_titre" };
  if (titre.length > MAX.titre || description.length > MAX.description) return { error: "evenement_trop_long" };
  if (places !== null && !(Number.isInteger(places) && places >= 1 && places <= MAX.places)) return { error: "evenement_places" };
  return { champs: { titre, description, places } };
}

const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const horloge = (timeZone) => new Intl.DateTimeFormat("en-GB", {
  timeZone, year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
// « mercredi 30 décembre 2026, de 17 h 00 à 20 h 00 », à l'heure du serveur (_lib/fuseaux.mjs). En toutes lettres : Discord affiche ses propres
// horodatages dans la langue de chaque lecteur. Même texte que ecrire_moment() dans bot/dates.py.
const lireHorloge = (s, fuseau) => Object.fromEntries(horloge(fuseau).formatToParts(s * 1000).map((p) => [p.type, p.value]));
export function ecrireHeure(s, fuseau) {
  const { hour, minute } = lireHorloge(s, fuseau);
  return `${hour} h ${minute}`;
}
export function ecrireMoment({ debut, fin, fuseau }) {
  const d = lireHorloge(debut, fuseau);
  const semaine = new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay();
  const jour = `${JOURS[semaine]} ${Number(d.day) === 1 ? "1er" : Number(d.day)} ${MOIS[d.month - 1]} ${d.year}`;
  const heure = ecrireHeure(debut, fuseau);
  return fin ? `${jour}, de ${heure} à ${ecrireHeure(fin, fuseau)}` : `${jour} à ${heure}`;
}

// Le bot et le site ont le même jeton Discord : chacun en tire cette clé, le jeton n'est jamais envoyé.
export function estLeBot(req) {
  const jeton = process.env.DISCORD_BOT_TOKEN?.trim();
  if (!jeton) return false;
  const attendu = Buffer.from(`Bearer ${crypto.createHmac("sha256", jeton).update("phoenix-bot-site").digest("hex")}`);
  const recu = Buffer.from(req.headers.get("authorization") || "");
  return attendu.length === recu.length && crypto.timingSafeEqual(attendu, recu);
}

// Les inscrits, avec les présents dans l'ordre choisi sur le site tant que le bot ne l'a pas encore appliqué.
export function classer(e, recus) {
  // Avant la version 3 du bot, la liste d'attente était faite des présents au-delà du maximum.
  const inscrits = recus.attente ? recus
    : { ...recus, present: recus.present.slice(0, e.places || undefined), attente: e.places ? recus.present.slice(e.places) : [] };
  return completer(e, trier(e, sansRetires(e, inscrits)));
}

// Les personnes retirées sur le site n'y sont plus, même si le bot ne l'a pas encore appliqué. Elles peuvent se réinscrire ensuite.
function sansRetires(e, inscrits) {
  const retires = new Set((e.retraits || []).filter((r) => r.numero > (inscrits.retraits || 0)).map((r) => r.id));
  if (!retires.size) return inscrits;
  return { ...inscrits, ...Object.fromEntries(["present", "attente"].map((s) => [s, inscrits[s].filter((m) => !retires.has(m.id))])) };
}

function trier(e, inscrits) {
  if (!e.ordre || (inscrits.ordre || 0) >= e.ordre.numero) return inscrits;
  const position = new Map(e.ordre.ids.map((id, i) => [id, i]));
  const rang = ({ id }) => position.get(id) ?? position.size;
  return { ...inscrits, present: [...inscrits.present].sort((a, b) => rang(a) - rang(b)) };
}

const reglagesDe = (e) => ({ ...SANS_AVANCE, ...e, questions: e.questions || [] });

// Ajoute les réponses aux questions, et « tableau » : ce que montrent les cartes (voir questions.mjs).
function completer(e, inscrits) {
  const reglages = reglagesDe(e);
  const avecPersonnages = (membres, place) => membres.map((m) => ({
    ...m, personnages: (m.personnages || [{ place }]).map((p) => lire(reglages.questions, p)), // un ancien bot n'en envoie pas
  }));
  const complets = {
    ...inscrits, incomplet: inscrits.incomplet || [],
    present: avecPersonnages(inscrits.present, true), attente: avecPersonnages(inscrits.attente, false),
  };
  return { ...complets, tableau: tableau(reglages, complets) };
}

const REPONSES = [
  ["present", "✅", "Présent", 3],
  ["absent", "❌", "Absent", 4],
];

const numero = (n) => (n === 10 ? "🔟" : [...String(n)].map((chiffre) => `${chiffre}\ufe0f\u20e3`).join(""));
const longueur = (texte) => [...texte].length; // en caractères, comme Python

// Les inscrits numérotés. Si les textes complets ne tiennent pas tous, les courts servent, puis les noms seuls.
function listeMembres(lignes, limite) {
  if (!lignes.length) return "Personne";
  let coupee;
  for (const version of [0, 1, 2]) {
    let texte = "";
    coupee = null;
    for (const [i, l] of lignes.entries()) {
      const ligne = `${numero(i + 1)} ${l.textes[version]}\n`;
      const suite = `et ${lignes.length - i} de plus`;
      if (longueur(texte) + longueur(ligne) + suite.length > limite) { coupee = texte + suite; break; }
      texte += ligne;
    }
    if (coupee === null) return texte.trimEnd();
  }
  return coupee;
}

function champsReponses(e, inscrits, aide) {
  const { titre, description, questions, faction, emojis } = e;
  const t = tableau(reglagesDe(e), inscrits, emojis);
  const inline = !questions?.length;
  const champ = (g, limite, enLigne = inline) => ({ name: `${g.nom} (${g.compte})`, value: listeMembres(g.lignes, limite), inline: enLigne });
  // Un message entier ne peut pas dépasser 6000 caractères.
  const reste = 3600 - longueur(titre) - longueur(description || "") - longueur(aide);
  return [
    ...(faction ? [{ name: "Faction", value: `${nomFaction(faction, emojis)} uniquement`, inline: false }] : []),
    ...(t.colonnes
      ? [{ name: "✅ Présents", value: t.compte, inline: false },
        ...t.colonnes.map((c) => champ(c, Math.min(950, Math.floor(reste * (/Tank|Soigneur/.test(c.nom) ? 0.2 : 0.4))), true))]
      : [champ({ nom: "✅ Présent", compte: t.compte, lignes: t.present }, 950)]),
    ...[t.sansReponse, t.attente].filter((g) => g.lignes.length).map((g) => champ(g, 400)),
  ];
}

// Le message Discord d'un évènement, avec les réglages de son serveur (reglagesMessages dans textes-store.mjs). Même contenu que fabriquer_embed() dans bot/bot.py, qui le met ensuite à jour,
// et mêmes custom_id que ses boutons : c'est le bot qui reçoit les clics.
// inscrits : ceux que renvoie classer().
export function messageEvenement(e, inscrits) {
  const annule = e.etat === "annule";
  const aide = rediger("evenement_aide", e.textes || {});
  return {
    allowed_mentions: { parse: [] },
    embeds: [{
      title: (annule ? "[Annulé] " : "") + e.titre,
      ...(e.description && { description: e.description }),
      color: annule ? 0x607d8b : 0xf0803c,
      fields: [
        { name: "Quand", value: ecrireMoment(e), inline: false },
        ...champsReponses(e, inscrits, aide),
      ],
      ...(e.image && { image: { url: e.image } }),
      footer: { text: annule ? "Cet évènement est annulé." : aide },
    }],
    components: annule ? [] : [{
      type: 1,
      components: [
        ...REPONSES.map(([statut, emoji, label, style]) => ({
          type: 2, style, label, emoji: { name: emoji }, custom_id: `inscription:${statut}`,
        })),
        // Un ancien bot ne répondrait pas à ce bouton ; le nouveau l'ajoute à son premier démarrage.
        ...(e.questions?.length && e.botQuestions !== false
          ? [{ type: 2, style: 2, label: "Mes réponses", emoji: { name: "📝" }, custom_id: `reponses:${codes(e.questions)}` }] : []),
      ],
    }],
  };
}
