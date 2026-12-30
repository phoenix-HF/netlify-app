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

function carte(e) {
  const li = $("modele-inscription").content.firstElementChild.cloneNode(true);
  const q = (s) => li.querySelector(s);
  li.id = e.message;
  q("h2").textContent = e.titre;
  const nomServeur = guilds.length > 1 && guilds.find((g) => g.id === e.serveur)?.name;
  q(".quand").textContent = [e.quand, nomServeur].filter(Boolean).join(" · ");
  q(".badge").textContent = STATUTS[e.statut];
  q(".places-perso").append(...e.places.map((p) => placeDe(e, p)));
  q("a").href = `https://discord.com/channels/${e.serveur}/${e.salon}/${e.message}`;
  return li;
}

if (!user) location.href = "/api/auth/login?suite=inscriptions";
else {
  try {
    donnees = await api("/api/inscriptions");
    const { battlenet, evenements } = donnees;
    $("aide-bnet").hidden = battlenet.relie || !battlenet.possible || !evenements.length;
    $("aucune").hidden = evenements.length > 0;
    $("liste").replaceChildren(...evenements.map(carte));
  } catch (err) {
    $("indisponible").textContent = `Tes inscriptions sont indisponibles pour le moment. ${texteErreur(err.message)}`;
    $("indisponible").hidden = false;
  }
  $("chargement").hidden = true;
  $("page").hidden = false;
  document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: "center" });
}
