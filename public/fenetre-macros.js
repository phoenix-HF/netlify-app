// Fenêtre « Macros d'invitation » de l'onglet Organisation : les macros d'un groupe, ou de tous les présents.
import { $, afficher, user } from "/common.js";
import { faireMacros } from "/macros.js";

document.body.insertAdjacentHTML("beforeend", `
  <dialog id="dialogue-macros" class="dialogue dialogue-evenement" aria-labelledby="macros-titre">
    <form method="dialog" class="dialogue-entete">
      <h2 id="macros-titre"></h2>
      <button class="fermer" aria-label="Fermer">×</button>
    </form>
    <div class="formulaire">
      <label>Qui invite ? <select id="macros-inviteur"></select></label>
      <p id="macros-aide" class="muted petit"></p>
      <div id="macros-liste" class="macros"></div>
      <p id="macros-manquants" class="info petit" hidden></p>
    </div>
  </dialog>`);

let places = [];

async function copier(zone, n) {
  try { await navigator.clipboard.writeText(zone.value); } catch {
    zone.select();
    if (!document.execCommand("copy")) return afficher("erreur", "La copie est bloquée par le navigateur. Sélectionne le texte et copie-le.");
  }
  afficher("succes", `Macro ${n} copiée.`);
}

function carte(texte, i) {
  const bloc = document.createElement("section");
  const entete = Object.assign(document.createElement("div"), { className: "groupe-entete" });
  const n = texte.split("\n").length;
  const bouton = Object.assign(document.createElement("button"), { type: "button", className: "btn discord petit", textContent: "Copier" });
  bouton.setAttribute("aria-label", `Copier la macro ${i + 1}`);
  const zone = Object.assign(document.createElement("textarea"), { readOnly: true, value: texte, rows: n, spellcheck: false });
  zone.setAttribute("aria-label", `Macro ${i + 1}`);
  bouton.addEventListener("click", () => copier(zone, i + 1));
  entete.append(Object.assign(document.createElement("h3"), { textContent: `Macro ${i + 1} (${n} invitation${n > 1 ? "s" : ""})` }), bouton);
  bloc.append(entete, zone);
  return bloc;
}

function dessiner() {
  const inviteur = $("macros-inviteur").value;
  const invites = places.filter((p) => p.cle !== inviteur);
  const { raid, macros } = faireMacros(invites.filter((p) => p.perso).map((p) => p.perso));
  $("macros-liste").replaceChildren(...macros.map(carte));
  $("macros-aide").textContent = !macros.length ? "Personne à inviter : aucun personnage n'est choisi pour le moment."
    : raid ? "Dans le jeu, crée une macro par bloc (/macro) et colle le texte. Lance la première, attends qu'une personne accepte, convertis le groupe en raid, puis lance les suivantes."
      : "Dans le jeu, crée une macro (/macro), colle le texte et clique dessus.";
  const manquants = invites.filter((p) => !p.perso).map((p) => [p.nom, p.suite && `(${p.suite})`].filter(Boolean).join(" "));
  $("macros-manquants").hidden = !manquants.length;
  $("macros-manquants").textContent = `Pas dans les macros, car leur personnage n'est pas choisi : ${manquants.join(", ")}. Ils le choisissent sur le site, page « Mes inscriptions ».`;
}
$("macros-inviteur").addEventListener("change", dessiner);

// lesPlaces : [{ cle, id, nom, suite, perso }], perso null si le personnage n'est pas choisi. chef : la clé du chef du groupe, ou null.
export function ouvrirMacros(titre, lesPlaces, chef = null) {
  places = lesPlaces;
  $("macros-titre").textContent = titre;
  const inviteur = places.find((p) => p.cle === chef) || places.find((p) => p.id === user.id);
  $("macros-inviteur").replaceChildren(new Option("Quelqu'un qui n'est pas dans la liste", ""),
    ...places.map((p) => new Option(p.perso ? `${p.perso.nom} (${p.nom})` : [p.nom, p.suite].filter(Boolean).join(", "), p.cle)));
  $("macros-inviteur").value = inviteur?.cle || "";
  dessiner();
  $("dialogue-macros").showModal();
}
