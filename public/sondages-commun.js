// Partagé par la liste des sondages et la page d'un sondage.
import { $, BOT_INDISPONIBLE, estAdmin, estProprietaire, serveur, texteErreur } from "/common.js";
import { BOT_ANCIEN, quand } from "/evenements-commun.js";
import { calculer, ecrireVotes, etatDe } from "/sondages-regles.js";

export const adresseSondages = `/api/sondages/${serveur?.id}`;
export const lienDiscord = (s) => `https://discord.com/channels/${s.serveur}/${s.salon}/${s.message}`;

// Où en est un sondage : « Fin du vote le … ».
export function ecrireDates(s) {
  const le = (secondes) => quand.format(secondes * 1000);
  return {
    brouillon: s.fin ? `Pas de publication prévue. Fin du vote : ${le(s.fin)}` : "Pas de publication prévue.",
    programme: `Publication : ${le(s.publierLe)}. Fin du vote : ${le(s.fin)}`,
    en_cours: `Fin du vote : ${le(s.fin)}`,
    termine: `Terminé : ${le(s.fin)}`,
    annule: s.publieLe ? `Publié : ${le(s.publieLe)}, puis annulé` : "Annulé avant sa publication",
  }[etatDe(s)];
}

// Pourquoi Discord n'a pas encore pris un sondage programmé, ou "".
export const ecrireRefus = (s) => (s.etat === "brouillon" && s.erreur ? `La publication a échoué. ${texteErreur(s.erreur)}` : "");

const creer = (nom, proprietes = {}, ...enfants) => {
  const el = Object.assign(document.createElement(nom), proprietes);
  el.append(...enfants);
  return el;
};

// Une barre par réponse. noms : montre aussi qui a voté.
export function montrerResultats(bloc, s, { noms = false } = {}) {
  const { options } = calculer(s.options, s.votes);
  const fini = etatDe(s) === "termine";
  bloc.replaceChildren(...options.map((o) => {
    const jauge = creer("div", { className: "hf-jauge" }, creer("span"));
    jauge.firstChild.style.width = `${o.pourcent}%`;
    const ligne = creer("div", { className: "resultat" },
      creer("span", { className: "lettre", textContent: o.lettre }),
      creer("span", { className: "texte", textContent: `${fini && o.premier ? "🏆 " : ""}${o.texte}` }),
      creer("span", { className: "nombre", textContent: s.message ? `${o.pourcent} % · ${ecrireVotes(o.nombre)}` : "" }));
    if (s.message) ligne.append(jauge);
    if (noms && o.nombre) ligne.append(creer("p", { className: "muted petit votants", textContent: o.votants.map((v) => v.nom || "Membre").join(", ") }));
    return ligne;
  }));
}

// Encarts en haut des deux pages : ce qui empêche de publier, ou un bot du NAS trop ancien pour compter.
export function montrerEtatBot({ bot, salon, botAJour }) {
  const admin = estAdmin(serveur);
  const texte = bot !== "ok" ? (!estProprietaire && ["jeton", "non_configure"].includes(bot) ? BOT_INDISPONIBLE : texteErreur(`bot_${bot}`))
    : !salon ? (admin ? "Choisis d'abord le salon où publier les sondages." : "Le salon des sondages n'est pas encore choisi, ou tu ne le vois pas dans Discord. Demande à un admin du serveur.")
      : !salon.reactions ? texteErreur("sondage_permission") : "";
  const [span, lien] = $("etat-bot").children;
  span.textContent = texte;
  $("etat-bot").hidden = !texte;
  const inviter = bot === "absent" || (bot === "ok" && salon);
  lien.hidden = !admin || !(inviter || bot === "ok");
  lien.href = inviter ? `/api/admin/invite-bot?guild_id=${serveur.id}` : "/serveur.html#canaux";
  lien.textContent = bot === "absent" ? "Inviter le bot" : inviter ? "Donner la permission" : "Choisir le salon";
  $("bot-ancien").hidden = !!texte || botAJour || !estProprietaire;
  $("bot-ancien").textContent = BOT_ANCIEN;
  return !texte;
}
