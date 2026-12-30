import crypto from "node:crypto";

export const MAX = { titre: 200, description: 2000 };
export const estId = (v) => typeof v === "string" && /^\d{15,20}$/.test(v);
export const commence = (e) => e.debut * 1000 <= Date.now();

// Le bot et le site ont le même jeton Discord : chacun en tire cette clé, le jeton n'est jamais envoyé.
export function estLeBot(req) {
  const jeton = process.env.DISCORD_BOT_TOKEN?.trim();
  if (!jeton) return false;
  const attendu = Buffer.from(`Bearer ${crypto.createHmac("sha256", jeton).update("phoenix-bot-site").digest("hex")}`);
  const recu = Buffer.from(req.headers.get("authorization") || "");
  return attendu.length === recu.length && crypto.timingSafeEqual(attendu, recu);
}

const REPONSES = [
  ["present", "✅", "Présent", 3],
  ["peut_etre", "❔", "Peut-être", 2],
  ["absent", "❌", "Absent", 4],
];

function listeMembres(membres, limite = 1024) {
  if (!membres.length) return "Personne";
  let texte = "";
  for (const [i, { id }] of membres.entries()) {
    const ligne = `<@${id}>\n`;
    const suite = `et ${membres.length - i} de plus`;
    if (texte.length + ligne.length + suite.length > limite) return texte + suite;
    texte += ligne;
  }
  return texte.trimEnd();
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
        ...REPONSES.map(([statut, emoji, nom]) => ({
          name: `${emoji} ${nom} (${inscrits[statut].length})`, value: listeMembres(inscrits[statut]), inline: true,
        })),
      ],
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
