import { calculer, ecrireOption, ecrireParticipants, etatDe, MAX } from "../../../public/sondages-regles.js";
import { ecrireMoment } from "./evenements.mjs";

export const AUTEUR = "📊 Sondage"; // le bot reconnaît un sondage à ce nom, au-dessus de la question : même texte dans bot/sondages.py

// La carte Discord d'un sondage. Même contenu que fabriquer_carte() dans bot/sondages.py, qui la met ensuite à jour à chaque vote.
export function messageSondage(s, votes) {
  const etat = etatDe(s);
  const fini = etat === "termine";
  const { options, participants } = calculer(s.options, votes);
  return {
    allowed_mentions: { parse: [] },
    embeds: [{
      author: { name: AUTEUR },
      title: ({ termine: "[Terminé] ", annule: "[Annulé] " }[etat] || "") + s.question,
      description: ecrireParticipants(participants),
      color: etat === "en_cours" ? 0xf0803c : 0x607d8b,
      fields: [
        ...options.map((o) => ecrireOption(o, fini)).map(({ nom, valeur }) => ({ name: nom, value: valeur, inline: false })),
        { name: fini ? "Vote terminé" : "Fin du vote", value: ecrireMoment({ debut: s.fin, fuseau: s.fuseau }), inline: false },
      ],
      ...(s.image && { image: { url: s.image } }),
      footer: { text: { termine: "Le vote est terminé.", annule: "Ce sondage est annulé." }[etat] || s.aide },
    }],
  };
}

const lireDate = (v, ancienne) => {
  if (v === null || v === undefined) return { date: null };
  if (!Number.isInteger(v) || v > 4e9) return { error: "sondage_date" };
  return v !== ancienne && v * 1000 <= Date.now() ? { error: "sondage_passe" } : { date: v };
};

// Ce qu'il manque à un sondage pour partir dans Discord, ou null.
export function manque({ options, fin, publierLe }) {
  if (options.length < 2) return "sondage_options";
  if (!fin) return "sondage_sans_fin";
  if (fin * 1000 <= Date.now()) return "sondage_fin_passee";
  return publierLe && fin <= publierLe ? "sondage_fin_avant" : null;
}

// Les champs d'un brouillon. Il peut être incomplet, sauf s'il a une date de publication. Renvoie { champs } ou { error }.
export function lireSondage(body, ancien = {}) {
  const enLigne = (v) => String(v ?? "").replace(/\s+/g, " ").trim();
  const question = enLigne(body.question);
  if (!question) return { error: "sondage_sans_question" };
  if (!Array.isArray(body.options) || body.options.length > MAX.options) return { error: "sondage_options" };
  const options = body.options.map(enLigne).filter(Boolean);
  if (question.length > MAX.question || options.some((o) => o.length > MAX.option)) return { error: "sondage_trop_long" };
  const [publierLe, fin] = [lireDate(body.publierLe, ancien.publierLe), lireDate(body.fin, ancien.fin)];
  const error = publierLe.error || fin.error;
  if (error) return { error };
  const champs = { question, options, publierLe: publierLe.date, fin: fin.date };
  const absent = champs.publierLe && manque(champs);
  return absent ? { error: absent } : { champs };
}
