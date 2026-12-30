// Onglet Messages de « Gérer le serveur » : le texte de chaque message du bot, avec ses variables et un aperçu.
// Les textes d'origine viennent de bot/messages.json, ceux des partages d'items et de hauts faits de partage-modeles.js.
import { $, afficher, api, BOT_INDISPONIBLE, erreur, estProprietaire } from "/common.js";
import { mettreEnForme } from "/mise-en-forme.js";
import { ORIGINE_ELEMENT, ORIGINE_HAUT_FAIT, VARIABLES_ELEMENT, VARIABLES_HAUT_FAIT } from "/partage-modeles.js";
import { remplacer } from "/textes-commun.js";

const GROUPES = { salon: "Dans les salons", fil: "Dans le fil de l'évènement", mp: "En message privé" };
const SUITES = { role: ["@06/01 Raid du mercredi"], membres: ["@Alice", "@Bob"] };
// Même longueur que dans la fenêtre de partage. Le site accepte un peu plus.
const CHAMPS_PARTAGE = [
  { nom: "texte", titre: "Texte au-dessus (facultatif)", max: 1000 },
  { nom: "titre", titre: "Titre", max: 200 },
  { nom: "message", titre: "Message", max: 2000, lignes: 10 },
];
const EXEMPLE_ELEMENT = {
  nom: "Invincible", type: "Monture", source: "Butin", detail: "Le roi-liche, Citadelle de la Couronne de glace", extension: "Wrath of the Lich King",
  taux: "12 %", possesseurs: "3", joueurs: "25", pseudo: "Romain", lien: "https://phoenix-managment-app.netlify.app/montures/363",
};
const EXEMPLE_HAUT_FAIT = {
  ...EXEMPLE_ELEMENT, nom: "Niveau 80", type: "Haut fait", description: "Atteindre le niveau 80.", categorie: "Personnage", points: "10", recompense: "Titre : exemple",
  lien: "https://phoenix-managment-app.netlify.app/hauts-faits#haut-fait-13",
};

const creer = (balise, proprietes = {}, ...enfants) => {
  const el = Object.assign(document.createElement(balise), proprietes);
  el.append(...enfants);
  return el;
};

// Chaque message de la liste : { id, groupe, nom, quand, champs, variables: { nom: titre }, exemples, origine, actuel, enregistrer }.
// origine et actuel : { champ: texte } ; actuel null tant que le serveur suit l'origine. enregistrer(null) revient à l'origine.
function messagesDuBot(serveur, { messages, variables, textes, max }) {
  return messages.map((m) => ({
    ...m,
    champs: [{ nom: "texte", titre: "Texte", max, lignes: 6 }],
    variables: Object.fromEntries(m.variables.map((v) => [v, variables[v].nom])),
    exemples: Object.fromEntries(m.variables.map((v) => [v, variables[v].exemple])),
    origine: { texte: m.texte },
    actuel: m.id in textes ? { texte: textes[m.id] } : null,
    async enregistrer(valeurs) {
      const recu = await api(`/api/textes/${serveur.id}`, { method: "PUT", body: { id: m.id, texte: valeurs && valeurs.texte } });
      this.actuel = m.id in recu.textes ? { texte: recu.textes[m.id] } : null;
    },
  }));
}

function partage(serveur, { id, nom, quand, type, origine, variables, exemples }, modele) {
  const adresse = `/api/partage/${serveur.id}${type}`;
  const pareil = (a) => Object.keys(origine).every((c) => a[c] === origine[c]);
  return {
    id, nom, quand, groupe: "salon", champs: CHAMPS_PARTAGE, variables, origine, carte: true,
    exemples: { ...exemples, serveur: serveur.name },
    actuel: modele && !pareil(modele) ? modele : null,
    async enregistrer(valeurs) {
      if (!valeurs || pareil(valeurs)) {
        await api(adresse, { method: "DELETE" });
        this.actuel = null;
      } else this.actuel = (await api(adresse, { method: "PUT", body: valeurs })).modele;
    },
  };
}

let ouvert = null; // { message, lire } : celui de l'éditeur
const change = () => !!ouvert && JSON.stringify(ouvert.lire()) !== JSON.stringify(ouvert.depart);

export async function montrerMessages(serveur) {
  const [recu, elements, hautsFaits] = await Promise.all([
    api(`/api/textes/${serveur.id}`), api(`/api/partage/${serveur.id}`), api(`/api/partage/${serveur.id}?type=achievements`),
  ]);
  $("messages-bot").hidden = recu.botAJour;
  $("messages-bot").textContent = estProprietaire
    ? "Le bot du NAS n'est pas encore à jour : il garde les textes d'origine. Il se met à jour chaque nuit, ou avec « Exécuter » dans le Planificateur de tâches de DSM."
    : BOT_INDISPONIBLE;
  const messages = [
    ...messagesDuBot(serveur, recu),
    partage(serveur, {
      id: "partage_elements", nom: "Partage d'une monture, mascotte…", type: "", origine: ORIGINE_ELEMENT, variables: VARIABLES_ELEMENT, exemples: EXEMPLE_ELEMENT,
      quand: "Quand un admin partage une monture, une mascotte, un jouet ou une décoration. Il peut encore changer le texte avant l'envoi.",
    }, elements.modele),
    partage(serveur, {
      id: "partage_hauts_faits", nom: "Partage d'un haut fait", type: "?type=achievements", origine: ORIGINE_HAUT_FAIT, variables: VARIABLES_HAUT_FAIT, exemples: EXEMPLE_HAUT_FAIT,
      quand: "Quand un admin partage un haut fait. Il peut encore changer le texte avant l'envoi.",
    }, hautsFaits.modele),
  ];
  const boutons = new Map();
  const marquer = (m) => {
    boutons.get(m).replaceChildren(m.nom, ...(m.actuel ? [creer("span", { className: "badge", textContent: "Modifié" })] : []));
  };
  $("messages-liste").replaceChildren(...Object.entries(GROUPES).flatMap(([groupe, titre]) => [
    creer("h3", { className: "petit", textContent: titre }),
    ...messages.filter((m) => m.groupe === groupe).map((m) => {
      const bouton = creer("button", { type: "button" });
      boutons.set(m, bouton);
      marquer(m);
      bouton.addEventListener("click", () => {
        if (ouvert?.message === m) return;
        if (change() && !confirm("Ton texte n'est pas enregistré. Changer de message quand même ?")) return;
        for (const b of boutons.values()) b.removeAttribute("aria-current");
        bouton.setAttribute("aria-current", "true");
        editer(m, serveur, () => marquer(m));
        // Sur un petit écran, l'éditeur est sous la liste.
        if (matchMedia("(max-width: 800px)").matches) $("messages-editeur").scrollIntoView({ block: "start" });
      });
      return bouton;
    }),
  ]));
  const premier = messages.find((m) => m.groupe === "salon");
  boutons.get(premier).setAttribute("aria-current", "true");
  editer(premier, serveur, () => marquer(premier));
}

window.addEventListener("beforeunload", (e) => { if (change()) e.preventDefault(); });

function editer(m, serveur, marquer) {
  const formulaire = $("messages-editeur");
  const champs = new Map(m.champs.map(({ nom, max, lignes }) => [nom, creer(lignes ? "textarea" : "input", { name: nom, maxLength: max, ...(lignes && { rows: lignes }) })]));
  const image = m.carte && creer("input", { type: "checkbox", name: "image" });
  const lire = () => ({ ...Object.fromEntries([...champs].map(([nom, champ]) => [nom, champ.value.trim()])), ...(image && { image: image.checked }) });
  const remplir = (valeurs) => {
    for (const [nom, champ] of champs) champ.value = valeurs[nom] || "";
    if (image) image.checked = valeurs.image !== false;
  };

  const apercu = creer("div", { className: "apercu apercu-message" });
  const montrer = () => {
    const textes = Object.fromEntries([...champs].map(([nom, champ]) => [nom, remplacer(champ.value, m.exemples)]));
    apercu.replaceChildren(dessiner(m, textes, !!image?.checked));
    origine.disabled = !m.actuel && Object.entries(lire()).every(([nom, valeur]) => valeur === m.origine[nom]);
    enregistrer.disabled = !change();
  };

  let dernier = champs.get(m.carte ? "message" : "texte");
  for (const champ of champs.values()) champ.addEventListener("focus", () => { dernier = champ; });
  const variables = Object.entries(m.variables).map(([nom, titre]) => {
    const bouton = creer("button", { type: "button", textContent: titre, title: `{${nom}} : ${m.exemples[nom]}` });
    bouton.addEventListener("click", () => {
      dernier.setRangeText(`{${nom}}`, dernier.selectionStart, dernier.selectionEnd, "end");
      dernier.focus();
      montrer();
    });
    return bouton;
  });

  const enregistrer = creer("button", { type: "submit", className: "btn discord petit", textContent: "Enregistrer" });
  const origine = creer("button", { type: "button", className: "btn secondaire petit", textContent: "Remettre le modèle d'origine" });
  const envoyer = async (valeurs, fait) => {
    const etat = ouvert;
    enregistrer.disabled = origine.disabled = true;
    try {
      await m.enregistrer(valeurs);
      marquer();
      if (!valeurs) remplir(m.origine);
      if (ouvert === etat) ouvert.depart = valeurs || lire();
      afficher("succes", fait);
    } catch (err) { erreur(err.message); }
    if (ouvert === etat) montrer();
  };
  origine.addEventListener("click", () => {
    // Rien d'enregistré : il suffit de remplir les champs.
    if (!m.actuel) { remplir(m.origine); montrer(); return; }
    if (confirm(`Remettre le modèle d'origine de « ${m.nom} » ? Le texte du serveur sera effacé.`)) envoyer(null, "Modèle d'origine remis.");
  });
  formulaire.onsubmit = (e) => { e.preventDefault(); if (!enregistrer.disabled) envoyer(lire(), "Message enregistré."); };
  formulaire.oninput = montrer;

  formulaire.replaceChildren(creer("div", { className: "messages-champs" },
    creer("div", {}, creer("h3", { textContent: m.nom }), creer("p", { className: "muted petit", textContent: m.quand })),
    ...m.champs.map(({ nom, titre }) => creer("label", {}, titre, champs.get(nom))),
    ...(image ? [creer("label", { className: "case" }, image, " Afficher l'image")] : []),
    ...(variables.length ? [creer("fieldset", {}, creer("legend", { textContent: "Insérer une variable" }), creer("div", { className: "variables" }, ...variables),
      creer("p", { className: "muted petit", textContent: "Une ligne dont une variable est vide n'est pas envoyée." }))] : []),
    creer("div", { className: "partage-actions" }, enregistrer, origine),
  ), creer("div", { className: "messages-apercu" }, creer("h4", { className: "petit", textContent: "Aperçu, avec des exemples" }), apercu,
      ...(m.ajout ? [creer("p", { className: "muted petit", textContent: "Le nom et le bouton sont ajoutés par le bot. Personne ne peut les changer ni les lire d'ici : le tirage reste secret." })]
        : m.suite || m.bouton ? [creer("p", { className: "muted petit", textContent: `${m.bouton ? "Les mentions et le bouton sont ajoutés" : m.suite === "role" ? "La mention du rôle est ajoutée" : "Les mentions sont ajoutées"} par le bot.` })] : [])));
  remplir(m.actuel || m.origine);
  ouvert = { message: m, lire, depart: lire() };
  formulaire.hidden = false;
  montrer();
}

// Le message comme dans Discord : la ligne d'aide sous une carte d'évènement, un partage en carte, ou un simple texte.
function dessiner(m, textes, image) {
  const texte = (contenu, classe = "") => creer("p", { className: classe }, ...mettreEnForme(contenu));
  const corps = [];
  if (m.id === "evenement_aide") {
    corps.push(creer("div", { className: "apercu-carte" }, creer("div", { className: "apercu-corps" },
      creer("p", { className: "apercu-titre", textContent: "Raid du mercredi" }), texte("**Quand**\nmercredi 6 janvier 2027, de 21 h 00 à 23 h 00\n\n**✅ Présent (1)**\n1️⃣ @Alice"),
      creer("p", { className: "petit", textContent: textes.texte }))),
    creer("div", { className: "apercu-boutons" }, creer("span", { className: "vert", textContent: "✅ Présent" }), creer("span", { className: "rouge", textContent: "❌ Absent" })));
  } else if (m.carte) {
    if (textes.texte) corps.push(texte(textes.texte));
    corps.push(creer("div", { className: "apercu-carte" }, creer("div", { className: "apercu-corps" },
      ...(textes.titre ? [texte(textes.titre, "apercu-titre")] : []), ...(textes.message ? [texte(textes.message)] : [])),
    ...(image ? [creer("div", { className: "apercu-vide", textContent: "Image" })] : [])));
  } else {
    corps.push(texte(textes.texte));
    if (m.ajout) corps.push(texte(`\u200b\n${m.ajout}`));
    if (m.suite) corps.push(creer("p", {}, ...SUITES[m.suite].flatMap((nom) => [creer("span", { className: "mention", textContent: nom }), " "])));
    if (m.bouton) corps.push(creer("div", { className: "apercu-boutons" }, creer("span", { className: "vert", textContent: m.bouton })));
    if (m.id === "partage_joueur") corps.push(creer("div", { className: "apercu-vide", textContent: "Image des hauts faits" }));
  }
  return creer("div", {}, creer("p", { className: "apercu-auteur" }, creer("strong", { textContent: "Bot" }), " ", creer("span", { textContent: "APP" })), ...corps);
}
