import crypto from "node:crypto";

export const MAX = { titre: 200, description: 2000, places: 500 };
export const estId = (v) => typeof v === "string" && /^\d{15,20}$/.test(v);
export const commence = (e) => e.debut * 1000 <= Date.now();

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

// Le bot et le site ont le même jeton Discord : chacun en tire cette clé, le jeton n'est jamais envoyé.
export function estLeBot(req) {
  const jeton = process.env.DISCORD_BOT_TOKEN?.trim();
  if (!jeton) return false;
  const attendu = Buffer.from(`Bearer ${crypto.createHmac("sha256", jeton).update("phoenix-bot-site").digest("hex")}`);
  const recu = Buffer.from(req.headers.get("authorization") || "");
  return attendu.length === recu.length && crypto.timingSafeEqual(attendu, recu);
}

// Les présents dans l'ordre choisi sur le site, tant que le bot ne l'a pas encore appliqué. Les autres suivent.
export function classer(e, inscrits) {
  if (!e.ordre || (inscrits.ordre || 0) >= e.ordre.numero) return inscrits;
  const position = new Map(e.ordre.ids.map((id, i) => [id, i]));
  const rang = ({ id }) => position.get(id) ?? position.size;
  return { ...inscrits, present: [...inscrits.present].sort((a, b) => rang(a) - rang(b)) };
}

const REPONSES = [
  ["present", "✅", "Présent", 3],
  ["peut_etre", "❔", "Peut-être", 2],
  ["absent", "❌", "Absent", 4],
];

const numero = (n) => (n === 10 ? "🔟" : [...String(n)].map((chiffre) => `${chiffre}\ufe0f\u20e3`).join(""));
const longueur = (texte) => [...texte].length; // en caractères, comme Python

function listeMembres(membres, limite = 1000, numeros = false) {
  if (!membres.length) return "Personne";
  let texte = "";
  for (const [i, { id }] of membres.entries()) {
    const ligne = `${numeros ? `${numero(i + 1)} ` : ""}<@${id}>\n`;
    const suite = `et ${membres.length - i} de plus`;
    if (longueur(texte) + longueur(ligne) + suite.length > limite) return texte + suite;
    texte += ligne;
  }
  return texte.trimEnd();
}

function champsReponses({ places }, inscrits) {
  return REPONSES.flatMap(([statut, emoji, nom]) => {
    const membres = inscrits[statut];
    if (statut !== "present") return [{ name: `${emoji} ${nom} (${membres.length})`, value: listeMembres(membres), inline: true }];
    const retenus = places ? membres.slice(0, places) : membres;
    const attente = membres.slice(retenus.length);
    const compte = places ? `${retenus.length}/${places}` : membres.length;
    return [
      { name: `${emoji} ${nom} (${compte})`, value: listeMembres(retenus, 1000, true), inline: true },
      // Plus court : un message entier ne peut pas dépasser 6000 caractères.
      ...(attente.length ? [{ name: `⏳ Liste d'attente (${attente.length})`, value: listeMembres(attente, 400, true), inline: true }] : []),
    ];
  });
}

// Le message Discord d'un évènement. Même contenu que fabriquer_embed() dans bot/bot.py, qui le met ensuite à jour,
// et mêmes custom_id que ses boutons : c'est le bot qui reçoit les clics.
export function messageEvenement(e, inscrits) {
  const annule = e.etat === "annule";
  return {
    allowed_mentions: { parse: [] },
    embeds: [{
      title: (annule ? "[Annulé] " : "") + e.titre,
      ...(e.description && { description: e.description }),
      color: annule ? 0x607d8b : 0xf0803c,
      fields: [
        { name: "Quand", value: `<t:${e.debut}:F> (<t:${e.debut}:R>)`, inline: false },
        ...champsReponses(e, inscrits),
      ],
      ...(e.image && { image: { url: e.image } }),
      footer: { text: annule ? "Cet évènement est annulé." : "Choisis deux fois la même réponse pour la retirer." },
    }],
    components: annule ? [] : [{
      type: 1,
      components: REPONSES.map(([statut, emoji, label, style]) => ({
        type: 2, style, label, emoji: { name: emoji }, custom_id: `inscription:${statut}`,
      })),
    }],
  };
}
