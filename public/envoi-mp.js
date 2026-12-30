// Fenêtre « Envoyer un MP » : un rappel ou un message personnalisé aux inscrits d'un évènement publié.
import { $, api, texteErreur } from "/common.js";
import { ferme, nomMembre } from "/evenements-commun.js";

const PAR_APPEL = 5; // comme dans netlify/functions/messages.mjs
const RAISONS = {
  bloque: "messages privés bloqués",
  parti: "plus inscrit",
  attente: "Discord a demandé au bot de ralentir",
  erreur: "refus de Discord",
};

document.body.insertAdjacentHTML("beforeend", `
  <dialog id="dialogue-mp" class="dialogue dialogue-evenement" aria-labelledby="mp-titre">
    <form method="dialog" class="dialogue-entete">
      <h2 id="mp-titre">Envoyer un message privé</h2>
      <button class="fermer" aria-label="Fermer">×</button>
    </form>
    <form id="mp" class="formulaire">
      <fieldset class="choix-mp">
        <legend>À qui</legend>
        <label class="case"><input type="checkbox" name="present"> <span></span></label>
        <label class="case"><input type="checkbox" name="attente"> <span></span></label>
        <label class="case"><input type="checkbox" name="incomplet"> <span></span></label>
      </fieldset>
      <fieldset class="choix-mp">
        <legend>Quoi</legend>
        <label class="case"><input type="radio" name="type" value="rappel"> <span>Un rappel : le titre, la date, l'heure et le lien</span></label>
        <label class="case"><input type="radio" name="type" value="perso"> <span>Un message personnalisé</span></label>
      </fieldset>
      <label id="mp-texte">Ton message
        <textarea name="texte" rows="5" maxlength="1400"></textarea>
        <span class="muted petit">Le modèle du serveur est ajouté autour : d'origine, ton nom, le titre, la date et le lien de l'évènement.</span>
      </label>
      <p id="mp-etat" class="partage-etat" role="status"></p>
      <ul id="mp-echecs" class="petit" hidden></ul>
      <div><button class="btn discord" type="submit"></button></div>
    </form>
  </dialog>`);

const formulaire = $("mp");
const bouton = formulaire.querySelector("[type=submit]");
const GROUPES = { present: "Participants", attente: "Liste d'attente", incomplet: "Rôle à choisir" };
let adresse;
let evenement;
let enCours = false;
let reste = null; // après un envoi, ceux qui n'ont pas été essayés : personne ne reçoit deux fois le même message

const destinataires = () => reste ?? Object.keys(GROUPES).filter((g) => formulaire[g].checked).flatMap((g) => evenement.inscrits[g]);
const personnes = (n) => `${n} personne${n > 1 ? "s" : ""}`;

function actualiser() {
  const n = destinataires().length;
  const perso = formulaire.type.value === "perso";
  $("mp-texte").hidden = !perso;
  formulaire.texte.required = perso;
  bouton.disabled = enCours || !n;
  if (!enCours) bouton.textContent = n ? `Envoyer à ${personnes(n)}` : reste ? "Envoyé" : "Choisis au moins une personne";
}
formulaire.addEventListener("input", () => {
  reste = null;
  $("mp-etat").textContent = "";
  $("mp-echecs").hidden = true;
  actualiser();
});

function montrerEchecs(echecs, membres) {
  $("mp-echecs").hidden = !echecs.length;
  $("mp-echecs").replaceChildren(...echecs.map(({ id, raison }) =>
    Object.assign(document.createElement("li"), { textContent: `${nomMembre(membres.find((m) => m.id === id))} : ${RAISONS[raison] || RAISONS.erreur}` })));
}

function verrouiller(oui) {
  enCours = oui;
  for (const champ of formulaire.elements) if (champ !== bouton) champ.disabled = oui;
  if (!oui) preparer();
}
// Un groupe vide, ou un rappel quand l'évènement a commencé, ne se choisit pas.
function preparer() {
  for (const [groupe, nom] of Object.entries(GROUPES)) {
    const n = evenement.inscrits[groupe].length;
    formulaire[groupe].disabled = !n;
    if (!n) formulaire[groupe].checked = false;
    if (groupe === "incomplet") formulaire[groupe].closest("label").hidden = !n;
    formulaire[groupe].nextElementSibling.textContent = `${nom} (${n})`;
  }
  const rappel = formulaire.querySelector("[value=rappel]");
  rappel.disabled = ferme(evenement);
  if (rappel.disabled) formulaire.type.value = "perso";
  actualiser();
}

formulaire.addEventListener("submit", async (envoi) => {
  envoi.preventDefault();
  const membres = destinataires();
  if (enCours || !membres.length) return;
  const { type, texte } = { type: formulaire.type.value, texte: formulaire.texte.value };
  const echecs = [];
  let faits = 0;
  let arret = null;
  $("mp-echecs").hidden = true;
  $("mp-etat").textContent = "Garde cette page ouverte jusqu'à la fin de l'envoi.";
  verrouiller(true);
  while (faits < membres.length) {
    bouton.textContent = `Envoi… ${faits}/${membres.length}`;
    const groupe = membres.slice(faits, faits + PAR_APPEL).map((m) => m.id);
    try {
      echecs.push(...(await api(adresse, { method: "POST", body: { type, texte, ids: groupe } })).echecs);
    } catch (err) { arret = err.message; break; }
    faits += groupe.length;
  }
  reste = membres.slice(faits);
  verrouiller(false);
  const recus = faits - echecs.length;
  $("mp-etat").textContent = [
    `Message envoyé à ${personnes(recus)}.`,
    echecs.length && `${personnes(echecs.length)} non jointe${echecs.length > 1 ? "s" : ""} :`,
    arret && `L'envoi s'est arrêté avant la fin, il reste ${personnes(membres.length - faits)}. ${texteErreur(arret)}`,
  ].filter(Boolean).join(" ");
  montrerEchecs(echecs, membres);
});

// Fermer la fenêtre pendant l'envoi ne l'arrête pas ; quitter la page, si.
window.addEventListener("beforeunload", (e) => { if (enCours) e.preventDefault(); });

// e : l'évènement avec ses inscrits à jour.
export function ouvrirMp(e) {
  if (!enCours) {
    adresse = `/api/messages/${e.serveur}/${e.message}`;
    evenement = e;
    reste = null;
    formulaire.reset();
    formulaire.present.checked = true;
    formulaire.type.value = "rappel";
    $("mp-etat").textContent = "";
    $("mp-echecs").hidden = true;
    preparer();
  }
  $("dialogue-mp").showModal();
}
