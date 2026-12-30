// Champ « Organisateurs » d'un formulaire : les membres choisis, et une recherche dans le serveur Discord.
import { api, serveur, texteErreur } from "/common.js";

const el = (nom, props = {}, ...enfants) => {
  const e = Object.assign(document.createElement(nom), props);
  e.append(...enfants);
  return e;
};

// Remplit le bloc et renvoie { ids(), montrer(organisateurs, estFerme) }. Chaque changement lance un évènement « input ».
export function installerOrganisateurs(bloc) {
  let choisis = [];
  let bloque = false;
  let minuterie;
  let numero = 0; // une réponse en retard ne remplace pas la plus récente
  const titre = el("span", { id: "organisateurs-titre", className: "titre-champ", textContent: "Organisateurs" });
  const liste = el("ul", { className: "organisateurs" });
  const champ = el("input", { type: "search", maxLength: 32, autocomplete: "off", placeholder: "Ajouter : début du pseudo Discord" });
  champ.setAttribute("aria-label", "Ajouter un organisateur, par le début de son pseudo Discord");
  const etat = el("p", { className: "muted petit" });
  etat.setAttribute("role", "status");
  const trouves = el("ul", { className: "organisateurs" });
  bloc.classList.add("champ-organisateurs");
  bloc.setAttribute("role", "group");
  bloc.setAttribute("aria-labelledby", titre.id);
  bloc.append(titre, liste, champ, etat, trouves);

  const vider = () => { clearTimeout(minuterie); numero++; champ.value = ""; etat.textContent = ""; trouves.replaceChildren(); };
  const changer = (nouveaux) => {
    choisis = nouveaux;
    afficher();
    champ.focus();
    bloc.dispatchEvent(new Event("input", { bubbles: true }));
  };
  function afficher() {
    champ.hidden = bloque;
    liste.replaceChildren(...choisis.map((o) => {
      const li = el("li", { className: "organisateur" }, o.nom);
      if (!bloque) {
        const retirer = el("button", { type: "button", textContent: "×", title: "Retirer" });
        retirer.setAttribute("aria-label", `Retirer ${o.nom}`);
        retirer.addEventListener("click", () => changer(choisis.filter((x) => x !== o)));
        li.append(retirer);
      }
      return li;
    }));
  }
  async function chercher(texte) {
    const moi = ++numero;
    try {
      const { membres } = await api(`/api/membres/${serveur.id}?q=${encodeURIComponent(texte)}`);
      if (moi !== numero) return;
      const nouveaux = membres.filter((m) => !choisis.some((o) => o.id === m.id));
      etat.textContent = nouveaux.length ? "" : membres.length ? "Déjà dans la liste." : "Aucun membre dont le pseudo commence comme ça.";
      trouves.replaceChildren(...nouveaux.map((m) => {
        const ajouter = el("button", { type: "button", className: "organisateur", textContent: `+ ${m.nom}` });
        ajouter.setAttribute("aria-label", `Ajouter ${m.nom}`);
        ajouter.addEventListener("click", () => { vider(); changer([...choisis, m]); });
        return el("li", {}, ajouter);
      }));
    } catch (err) { if (moi === numero) etat.textContent = texteErreur(err.message); }
  }
  champ.addEventListener("input", () => {
    clearTimeout(minuterie);
    numero++;
    const texte = champ.value.trim();
    if (texte) minuterie = setTimeout(() => chercher(texte), 300);
    else { etat.textContent = ""; trouves.replaceChildren(); }
  });
  // Entrée ajoute le premier résultat, au lieu d'envoyer le formulaire.
  champ.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    trouves.querySelector("button")?.click();
  });
  return {
    ids: () => choisis.map((o) => o.id),
    montrer(organisateurs, estFerme = false) {
      bloque = estFerme;
      choisis = [...organisateurs];
      vider();
      afficher();
    },
  };
}
