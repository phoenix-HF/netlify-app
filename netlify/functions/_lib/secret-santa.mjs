import { etatDe, MAX } from "../../../public/secret-santa-regles.js";
import { botApi, salonsDuBot } from "./discord.mjs";
import { ecrireMoment } from "./evenements.mjs";
import { getFuseau } from "./fuseaux.mjs";
import { enClair, envoyerMp } from "./mp.mjs";
import { getSalonSanta } from "./secret-santa-store.mjs";
import { rediger } from "./textes.mjs";
import { getTextes } from "./textes-store.mjs";

export const jourLocal = (ms, timeZone) => new Date(ms).toLocaleDateString("sv-SE", { timeZone }); // « 2027-12-24 »
const ecrireJour = (jour) => new Date(jour).toLocaleDateString("fr-BE", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

// Les champs du formulaire. Renvoie { champs } ou { error }.
export function lireSanta(body, fuseau, ancien = {}) {
  const enLigne = (v) => String(v ?? "").replace(/\s+/g, " ").trim();
  const champs = { titre: enLigne(body.titre), regles: String(body.regles ?? "").trim(), budget: enLigne(body.budget), fin: body.fin, echange: body.echange };
  if (!champs.titre) return { error: "santa_sans_titre" };
  if (["titre", "regles", "budget"].some((c) => champs[c].length > MAX[c])) return { error: "santa_trop_long" };
  if (!Number.isInteger(champs.fin) || champs.fin <= 0 || champs.fin > 4e9) return { error: "santa_dates" };
  const jour = typeof champs.echange === "string" && /^20\d\d-\d\d-\d\d$/.test(champs.echange) ? Date.parse(champs.echange) : NaN;
  if (Number.isNaN(jour) || new Date(jour).toISOString().slice(0, 10) !== champs.echange) return { error: "santa_dates" };
  if (champs.fin !== ancien.fin && champs.fin * 1000 <= Date.now()) return { error: "santa_fin_passee" };
  if (champs.echange < jourLocal(champs.fin * 1000, fuseau)) return { error: "santa_echange_avant" };
  return { champs };
}

const adresse = (s) => `${process.env.URL}/secret-santa/${s.id}?serveur=${s.serveur}`;
const valeurs = (s, fuseau) => ({
  titre: enClair(s.titre), regles: s.regles, budget: enClair(s.budget), echange: ecrireJour(s.echange),
  fin: ecrireMoment({ debut: s.fin, fuseau }), participants: String(s.participants.length),
});

function messageAnnonce(s, fuseau, textes) {
  const texte = { tire: "secret_santa_tirage", annule: "secret_santa_annule" }[s.etat] || "secret_santa_annonce";
  return {
    content: rediger(texte, textes, valeurs(s, fuseau)).slice(0, 2000),
    allowed_mentions: { parse: [] },
    components: s.etat === "annule" ? [] : [{ type: 1, components: [
      { type: 2, style: 5, label: s.etat === "tire" ? "Voir mon tirage" : "Participer", emoji: { name: "🎁" }, url: adresse(s) },
    ] }],
  };
}

const code = (res) => {
  if (!res) return "bot_erreur";
  console.error("Échec annonce Secret Santa", res.status);
  return res.status === 401 ? "bot_jeton" : res.status === 403 ? "bot_sans_acces" : `discord_${res.status}`;
};

// Publie l'annonce dans le salon choisi. Renvoie { salon, message } ou { error }.
export async function annoncer(s) {
  const [choisi, { bot, salons }, fuseau, textes] = await Promise.all([getSalonSanta(s.serveur), salonsDuBot(s.serveur), getFuseau(s.serveur), getTextes(s.serveur)]);
  if (bot !== "ok") return { error: `bot_${bot}` };
  if (!salons.some((salon) => salon.id === choisi)) return { error: "santa_sans_salon" };
  const res = await botApi("POST", `/channels/${choisi}/messages`, { ...messageAnnonce(s, fuseau, textes), nonce: s.id, enforce_nonce: true }).catch(() => null);
  return res?.ok ? { salon: choisi, message: (await res.json()).id } : { error: code(res) };
}

// Remet l'annonce à jour. Un échec n'empêche rien : l'annonce suivra au prochain changement.
export async function suivreAnnonce(s) {
  if (!s.message) return;
  const [fuseau, textes] = await Promise.all([getFuseau(s.serveur), getTextes(s.serveur)]);
  const res = await botApi("PATCH", `/channels/${s.salon}/messages/${s.message}`, messageAnnonce(s, fuseau, textes)).catch(() => null);
  if (!res?.ok) code(res);
}

// Dit à quelqu'un à qui il offre un cadeau. Le nom est ajouté après le texte, que les admins peuvent changer :
// ils ne peuvent donc ni l'enlever, ni le glisser dans un lien qui le leur enverrait.
export async function direTirage(s, id, destinataire, { change = false } = {}) {
  const [fuseau, textes] = await Promise.all([getFuseau(s.serveur), getTextes(s.serveur)]);
  const { participants, ...connues } = valeurs(s, fuseau);
  const texte = rediger(change ? "mp_secret_santa_change" : "mp_secret_santa", textes, connues).slice(0, 1700);
  return envoyerMp(id, `${texte}\n\n🎁 Tu offres un cadeau à **${enClair(destinataire.nom)}** (<@${destinataire.id}>).`, { nom: "Voir ses idées cadeaux", emoji: "🎅", url: adresse(s) });
}

export const etatLocal = (s, fuseau) => etatDe(s, jourLocal(Date.now(), fuseau));
