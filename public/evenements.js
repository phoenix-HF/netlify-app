// Page « Évènements » : l'admin crée, modifie et annule ; les inscriptions se font dans Discord et reviennent par le bot.
import { $, afficher, api, erreur, estAdmin, serveur, texteErreur, user } from "/common.js";

const REPONSES = [["present", "Présent"], ["peut_etre", "Peut-être"], ["absent", "Absent"]];
const quand = new Intl.DateTimeFormat("fr-BE", { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
const ferme = (e) => e.etat !== "ouvert" || e.debut * 1000 <= Date.now();
const adresse = `/api/evenements/${serveur?.id}`;
let evenements = [];
let salons = [];
let enCours = null; // évènement en cours de modification, null pour une création

function rendu(e) {
  const li = $("modele").content.firstElementChild.cloneNode(true);
  const q = (s) => li.querySelector(s);
  q("h3").textContent = (e.etat === "annule" ? "[Annulé] " : "") + e.titre;
  q(".quand").textContent = quand.format(e.debut * 1000);
  const salon = salons.find((s) => s.id === e.salon);
  q(".salon").textContent = salon ? `#${salon.nom}` : "";
  q(".description").textContent = e.description;
  q(".reponses").append(...REPONSES.map(([statut, nom]) => {
    const div = document.createElement("div");
    const dt = document.createElement("dt");
    const dd = document.createElement("dd");
    const membres = e.inscrits[statut];
    dt.textContent = `${nom} (${membres.length})`;
    dd.textContent = membres.map((m) => m.nom || "Membre").join(", ") || "Personne";
    div.append(dt, dd);
    return div;
  }));
  q(".voir").href = `https://discord.com/channels/${e.serveur}/${e.salon}/${e.message}`;
  q(".modifier").hidden = q(".annuler").hidden = ferme(e);
  q(".modifier").addEventListener("click", () => ouvrir(e));
  q(".annuler").addEventListener("click", async (clic) => {
    if (!confirm(`Annuler « ${e.titre} » ? Les inscriptions seront fermées dans Discord.`)) return;
    clic.target.disabled = true;
    try {
      remplacer((await api(`${adresse}/${e.message}`, { method: "DELETE" })).evenement);
      afficher("succes", "Évènement annulé.");
    } catch (err) { clic.target.disabled = false; erreur(err.message); }
  });
  return li;
}

function afficherListes() {
  const aVenir = evenements.filter((e) => !ferme(e)).sort((a, b) => a.debut - b.debut);
  const passes = evenements.filter(ferme).sort((a, b) => b.debut - a.debut);
  $("a-venir").replaceChildren(...aVenir.map(rendu));
  $("passes").replaceChildren(...passes.map(rendu));
  $("aucun").hidden = aVenir.length > 0;
  $("bloc-passes").hidden = !passes.length;
}

function remplacer(e) {
  evenements = [...evenements.filter((x) => x.message !== e.message), e];
  afficherListes();
}

// Heure locale au format du champ datetime-local.
function pourChamp(secondes) {
  const d = new Date(secondes * 1000);
  return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

const formulaire = $("formulaire");
const bouton = formulaire.querySelector("[type=submit]");

function ouvrir(e) {
  enCours = e;
  formulaire.reset();
  formulaire.debut.min = pourChamp(Date.now() / 1000);
  $("formulaire-erreur").textContent = "";
  $("dialogue-titre").textContent = e ? "Modifier l'évènement" : "Créer un évènement";
  bouton.textContent = e ? "Enregistrer" : "Publier dans Discord";
  $("champ-salon").hidden = !!e; // Discord ne permet pas de déplacer un message
  if (e) {
    formulaire.titre.value = e.titre;
    formulaire.debut.value = pourChamp(e.debut);
    formulaire.description.value = e.description;
  } else {
    const dernier = localStorage.getItem(`salon-evenements-${serveur.id}`);
    if (salons.some((s) => s.id === dernier)) formulaire.salon.value = dernier;
  }
  $("dialogue-evenement").showModal();
}

formulaire.addEventListener("submit", async (envoi) => {
  envoi.preventDefault();
  const body = {
    titre: formulaire.titre.value,
    description: formulaire.description.value,
    debut: Math.floor(new Date(formulaire.debut.value) / 1000),
    ...(!enCours && { salon: formulaire.salon.value }),
  };
  bouton.disabled = true;
  $("formulaire-erreur").textContent = "";
  try {
    const { evenement } = enCours
      ? await api(`${adresse}/${enCours.message}`, { method: "PATCH", body })
      : await api(adresse, { method: "POST", body });
    if (!enCours) localStorage.setItem(`salon-evenements-${serveur.id}`, body.salon);
    remplacer(evenement);
    $("dialogue-evenement").close();
    afficher("succes", enCours ? "Évènement modifié." : "Évènement publié dans Discord.");
  } catch (err) { $("formulaire-erreur").textContent = texteErreur(err.message); }
  bouton.disabled = false;
});

const AIDE_BOT = {
  non_configure: "Ajoute DISCORD_BOT_TOKEN sur Netlify, avec le même jeton que dans config.env sur le NAS, puis redéploie le site.",
  jeton: "Discord refuse le jeton enregistré sur Netlify. Mets dans DISCORD_BOT_TOKEN le même jeton que dans config.env sur le NAS, puis redéploie le site.",
  absent: "Le bot n'est pas sur ce serveur. Invite-le, puis recharge la page.",
  erreur: "Discord ne répond pas. Recharge la page dans un instant.",
  sans_salon: "Le bot ne peut publier dans aucun salon. Dans Discord, donne-lui « Voir le salon », « Envoyer des messages » et « Intégrer des liens ».",
};

async function charger() {
  const data = await api(adresse);
  ({ evenements, salons } = data);
  const probleme = data.bot === "ok" ? (salons.length ? null : "sans_salon") : data.bot;
  $("etat-bot").hidden = !probleme;
  $("etat-bot").firstElementChild.textContent = AIDE_BOT[probleme] || "";
  $("inviter-bot").hidden = probleme !== "absent";
  $("inviter-bot").href = `/api/admin/invite-bot?guild_id=${serveur.id}`;
  $("creer").hidden = !!probleme;
  if (!$("dialogue-evenement").open) formulaire.salon.replaceChildren(...salons.map((s) => new Option(`#${s.nom}`, s.id)));
  afficherListes();
}

$("creer").addEventListener("click", () => ouvrir(null));
// De retour sur l'onglet, les inscriptions ont pu changer.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && !$("vue").hidden) charger().catch(() => {});
});

if (!user) location.href = "/";
else if (!serveur || !estAdmin(serveur)) {
  $("chargement").hidden = true;
  $("reserve").hidden = false;
} else {
  try {
    await charger();
    $("vue").hidden = false;
  } catch { erreur("evenements_indisponibles"); }
  $("chargement").hidden = true;
}
