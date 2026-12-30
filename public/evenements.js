// Page « Évènements » : l'admin crée un évènement et ouvre sa page de gestion (evenement.js).
import { $, api, erreur, estAdmin, serveur, texteErreur, user } from "/common.js";
import { blocsReponses, BOT_ANCIEN, ferme, lienDiscord, lienPermission, lireFormulaire, pourChamp, quand, repartir, SANS_PERMISSION, titreComplet } from "/evenements-commun.js";

const adresse = `/api/evenements/${serveur?.id}`;
let evenements = [];
let salons = [];
let ongletPermis = false;

function rendu(e) {
  const li = $("modele").content.firstElementChild.cloneNode(true);
  const q = (s) => li.querySelector(s);
  q("h3").textContent = titreComplet(e);
  q(".quand").textContent = quand.format(e.debut * 1000);
  const salon = salons.find((s) => s.id === e.salon);
  q(".salon").textContent = salon ? `#${salon.nom}` : "";
  q(".description").textContent = e.description;
  const { retenus, attente, compte } = repartir(e);
  const { peut_etre: peutEtre, absent } = e.inscrits;
  q(".reponses").append(...blocsReponses([
    ["Présent", compte, retenus],
    ["Peut-être", peutEtre.length, peutEtre],
    ["Absent", absent.length, absent],
    ...(attente.length ? [["Liste d'attente", attente.length, attente]] : []),
  ]));
  q(".voir").href = lienDiscord(e);
  q(".gerer").href = `/evenements/${e.message}`;
  q(".gerer").textContent = ferme(e) ? "Voir les inscrits" : "Gérer";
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

const formulaire = $("formulaire");
const bouton = formulaire.querySelector("[type=submit]");

// L'onglet « Évènements » est visible de tout le serveur : coché d'office, sauf pour un salon privé.
// Le dernier choix fait pour ce salon est repris.
const cleOnglet = () => `onglet-evenements-${formulaire.salon.value}`;
const salonPrive = () => !!salons.find((s) => s.id === formulaire.salon.value)?.prive;
function aiderOnglet() {
  const coche = formulaire.onglet.checked;
  $("onglet-prive").hidden = !coche || !salonPrive();
  $("onglet-permission").hidden = !coche || ongletPermis;
  $("onglet-permission").firstElementChild.textContent = SANS_PERMISSION;
  $("onglet-permission").lastElementChild.href = lienPermission(serveur.id);
}
function proposerOnglet() {
  const dernier = localStorage.getItem(cleOnglet());
  formulaire.onglet.checked = dernier ? dernier === "oui" : !salonPrive();
  aiderOnglet();
}
formulaire.salon.addEventListener("change", proposerOnglet);
formulaire.onglet.addEventListener("change", aiderOnglet);

$("creer").addEventListener("click", () => {
  formulaire.reset();
  formulaire.debut.min = pourChamp(Date.now() / 1000);
  $("formulaire-erreur").textContent = "";
  const dernier = localStorage.getItem(`salon-evenements-${serveur.id}`);
  if (salons.some((s) => s.id === dernier)) formulaire.salon.value = dernier;
  proposerOnglet();
  $("dialogue-evenement").showModal();
});

formulaire.addEventListener("submit", async (envoi) => {
  envoi.preventDefault();
  const body = { ...lireFormulaire(formulaire), salon: formulaire.salon.value };
  bouton.disabled = true;
  $("formulaire-erreur").textContent = "";
  try {
    const { evenement } = await api(adresse, { method: "POST", body });
    localStorage.setItem(`salon-evenements-${serveur.id}`, body.salon);
    localStorage.setItem(cleOnglet(), body.onglet ? "oui" : "non");
    location.href = `/evenements/${evenement.message}?ok=evenement_publie`;
  } catch (err) {
    $("formulaire-erreur").textContent = texteErreur(err.message);
    bouton.disabled = false;
  }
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
  ({ evenements, salons, ongletPermis } = data);
  const probleme = data.bot === "ok" ? (salons.length ? null : "sans_salon") : data.bot;
  $("etat-bot").hidden = !probleme;
  $("etat-bot").firstElementChild.textContent = AIDE_BOT[probleme] || "";
  $("inviter-bot").hidden = probleme !== "absent";
  $("inviter-bot").href = lienPermission(serveur.id);
  $("creer").hidden = !!probleme;
  $("bot-ancien").hidden = !!probleme || data.botAJour || !evenements.some((e) => !ferme(e));
  $("bot-ancien").textContent = BOT_ANCIEN;
  if ($("dialogue-evenement").open) aiderOnglet(); // la permission vient peut-être d'être donnée
  else formulaire.salon.replaceChildren(...salons.map((s) => new Option(`#${s.nom}`, s.id)));
  afficherListes();
}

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
