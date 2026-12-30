// Page « Mes inscriptions » (/inscriptions) : avec quel personnage je viens à chaque évènement où je suis inscrit.
import { $, afficher, api, erreur, guilds, texteErreur, user } from "/common.js";

const STATUTS = { present: "Inscrit", attente: "En liste d'attente", incomplet: "Rôle à choisir dans Discord" };
const AUTRE = "autre";
let donnees;

const libelle = (p) => `${p.nom} – ${p.royaume}`;
const option = (p) => new Option(`${libelle(p)} (${[p.classe, p.niveau && `niveau ${p.niveau}`].filter(Boolean).join(", ")})`, p.cle);

function placeDe(e, place) {
  const bloc = $("modele-place").content.firstElementChild.cloneNode(true);
  const q = (s) => bloc.querySelector(s);
  const [choix, main] = [q("select"), q("form")];
  const numero = e.places.length > 1 ? ` ${place.rang + 1}` : "";
  q(".etiquette").textContent = `Mon personnage${numero}`;
  q(".reponse").textContent = place.reponse ? `Tu as répondu au bot : ${place.reponse}.` : "";
  choix.append(new Option("À choisir", ""), ...donnees.personnages.map(option), new Option(donnees.personnages.length ? "Un autre personnage…" : "Écrire son nom…", AUTRE));

  function montrer() {
    const c = place.choix;
    choix.value = !c ? "" : c.cle || AUTRE;
    main.hidden = choix.value !== AUTRE;
    main.nom.value = c && !c.cle ? c.nom : "";
    main.royaume.value = c && !c.cle ? c.royaume : "";
    q(".ecart").hidden = !(c?.idClasse && place.idClasse && c.idClasse !== place.idClasse);
    bloc.classList.toggle("choisi", !!c);
  }
  async function enregistrer(personnage) {
    const champs = bloc.querySelectorAll("select, input, button");
    for (const champ of champs) champ.disabled = true;
    try {
      ({ choix: place.choix } = await api(`/api/inscriptions/${e.serveur}/${e.message}`, { method: "PUT", body: { rang: place.rang, personnage } }));
      afficher("succes", place.choix ? `Tu viens avec ${libelle(place.choix)}.` : "Personnage retiré.");
      montrer();
    } catch (err) {
      erreur(err.message);
      if (personnage?.nom === undefined) montrer(); // ce qui est écrit à la main reste, pour le corriger
    } finally { for (const champ of champs) champ.disabled = false; }
  }
  choix.addEventListener("change", () => {
    main.hidden = choix.value !== AUTRE;
    if (choix.value === AUTRE) return main.nom.focus();
    enregistrer(choix.value ? { cle: choix.value } : null);
  });
  main.addEventListener("submit", (envoi) => {
    envoi.preventDefault();
    enregistrer({ nom: main.nom.value, royaume: main.royaume.value });
  });
  montrer();
  return bloc;
}

// Une fois l'évènement passé, le personnage ne se change plus.
function placePassee(e, place) {
  const p = $("modele-place-passee").content.firstElementChild.cloneNode(true);
  p.firstElementChild.textContent = e.places.length > 1 ? `Personnage ${place.rang + 1} :` : "Personnage :";
  p.lastElementChild.textContent = place.choix ? libelle(place.choix) : place.reponse || "pas choisi";
  return p;
}

function carte(e, passee) {
  const li = $("modele-inscription").content.firstElementChild.cloneNode(true);
  const q = (s) => li.querySelector(s);
  li.id = e.message;
  q("h2").textContent = e.titre;
  const nomServeur = guilds.length > 1 && guilds.find((g) => g.id === e.serveur)?.name;
  q(".quand").textContent = [e.quand, nomServeur].filter(Boolean).join(" · ");
  q(".badge").textContent = e.annule ? "Annulé" : passee && e.statut === "attente" ? "Resté en liste d'attente" : STATUTS[e.statut];
  q(".places-perso").append(...e.places.map((p) => (passee ? placePassee : placeDe)(e, p)));
  q("a").href = `https://discord.com/channels/${e.serveur}/${e.salon}/${e.message}`;
  return li;
}

// Les passées ne sont lues que si on les demande.
const adresses = { avenir: "/api/inscriptions", passees: "/api/inscriptions?passees" };
let filtre = "";
async function ouvrir(voulu) {
  filtre = voulu;
  for (const b of $("filtres").children) b.setAttribute("aria-pressed", b.dataset.filtre === voulu);
  for (const id of ["aide-bnet", "aucune", "aucune-passee", "indisponible"]) $(id).hidden = true;
  $("liste").replaceChildren();
  $("chargement").hidden = false;
  try {
    const recu = await api(adresses[voulu]);
    if (filtre !== voulu) return; // un autre filtre a été choisi entre-temps
    const passees = voulu === "passees";
    if (!passees) donnees = recu;
    const { battlenet, evenements } = recu;
    $("aide-bnet").hidden = passees || battlenet.relie || !battlenet.possible || !evenements.length;
    $(passees ? "aucune-passee" : "aucune").hidden = evenements.length > 0;
    $("liste").replaceChildren(...evenements.map((e) => carte(e, passees)));
  } catch (err) {
    if (filtre !== voulu) return;
    $("indisponible").textContent = `Tes inscriptions sont indisponibles pour le moment. ${texteErreur(err.message)}`;
    $("indisponible").hidden = false;
  }
  $("chargement").hidden = true;
  $("page").hidden = false;
}

if (!user) location.href = "/api/auth/login?suite=inscriptions";
else {
  for (const b of $("filtres").children) {
    b.addEventListener("click", () => {
      history.replaceState(null, "", b.dataset.filtre === "passees" ? "#passees" : location.pathname);
      ouvrir(b.dataset.filtre);
    });
  }
  const cible = location.hash.slice(1); // « passees », ou l'évènement du lien reçu en message privé
  await ouvrir(cible === "passees" ? cible : "avenir");
  document.getElementById(cible)?.scrollIntoView({ block: "center" });
}
