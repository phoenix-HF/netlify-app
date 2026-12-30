// Fenêtre « Partager sur Discord » d'une fiche ou d'un haut fait : message de base du serveur, variables, aperçu et envoi.
// Réservée aux admins du serveur choisi ; le serveur le vérifie.
import { $, afficher, api, erreur, serveur, texteErreur, user } from "/common.js";
import { estIcone, nomElement, pourcentage, remplirImage } from "/collections.js";
import { EXTENSIONS } from "/extensions.js";

// Les hauts faits ont leurs propres variables, donc leur propre message de base.
const ORIGINE_ELEMENT = {
  texte: "Partagé par {pseudo}",
  titre: "{nom}",
  message: `**Type :** {type}
**Moyen d'obtention :** {source}
**Détail :** {detail}
**Extension :** {extension}

📊 **{taux}** des joueurs de {serveur} l'ont ({possesseurs} sur {joueurs})`,
  image: true,
};
const ORIGINE_HAUT_FAIT = {
  texte: "Partagé par {pseudo}",
  titre: "{nom}",
  message: `{description}

**Catégorie :** {categorie}
**Points :** {points}
**Récompense :** {recompense}

📊 **{taux}** des joueurs de {serveur} l'ont ({possesseurs} sur {joueurs})`,
  image: true,
};
const TYPES = { mounts: "Monture", pets: "Mascotte", toys: "Jouet", decor: "Décoration", achievements: "Haut fait" };
const VARIABLES_COMMUNES = {
  taux: "Taux d'obtention", possesseurs: "Joueurs qui l'ont", joueurs: "Joueurs comptés",
  serveur: "Serveur", pseudo: "Mon pseudo", lien: "Lien de la fiche",
};
const VARIABLES_ELEMENT = { nom: "Nom", type: "Type", source: "Moyen d'obtention", detail: "Détail", extension: "Extension", ...VARIABLES_COMMUNES };
const VARIABLES_HAUT_FAIT = {
  nom: "Nom", type: "Type", description: "Description", categorie: "Catégorie", points: "Points", recompense: "Récompense", ...VARIABLES_COMMUNES,
};
const estHautFait = () => element.type === "achievements";
const origine = () => (estHautFait() ? ORIGINE_HAUT_FAIT : ORIGINE_ELEMENT);

document.body.insertAdjacentHTML("beforeend", `
  <dialog id="dialogue-partage" class="dialogue dialogue-partage" aria-labelledby="partage-titre-fenetre">
    <div class="dialogue-entete">
      <h2 id="partage-titre-fenetre">Partager sur Discord</h2>
      <button id="partage-fermer" class="fermer" type="button" aria-label="Fermer">×</button>
    </div>
    <p id="partage-sans-salon" class="info petit" hidden>Aucun salon n'est connecté sur ce serveur. <a class="btn discord petit" href="/serveur.html#canaux">Connecter un salon</a></p>
    <div class="partage">
      <form id="partage-formulaire" class="formulaire">
        <label id="partage-ligne-salon">Salon <select id="partage-salon"></select></label>
        <label>Texte au-dessus (facultatif) <input id="partage-texte" maxlength="1000"></label>
        <label>Titre <input id="partage-titre" maxlength="200"></label>
        <label>Message <textarea id="partage-message" rows="8" maxlength="2000"></textarea></label>
        <fieldset>
          <legend>Insérer une variable</legend>
          <div id="partage-variables" class="variables"></div>
          <p class="muted petit">Une ligne dont une variable est vide n'est pas envoyée.</p>
        </fieldset>
        <label class="case"><input id="partage-image" type="checkbox"> Afficher l'image</label>
      </form>
      <section aria-labelledby="apercu-legende">
        <h3 id="apercu-legende" class="petit">Aperçu</h3>
        <div id="apercu" class="apercu">
          <p id="apercu-texte"></p>
          <div class="apercu-carte">
            <div class="apercu-corps">
              <p id="apercu-titre"></p>
              <p id="apercu-message"></p>
            </div>
            <div id="apercu-image" class="apercu-image"></div>
          </div>
        </div>
      </section>
    </div>
    <p id="partage-etat" role="status"></p>
    <div class="partage-actions">
      <button id="partage-envoyer" class="btn petit discord" type="submit" form="partage-formulaire">Envoyer</button>
      <button id="partage-enregistrer" class="btn petit secondaire" type="button">Enregistrer comme message de base</button>
      <button id="partage-origine" class="btn petit lien" type="button">Remettre le message d'origine</button>
      <span class="muted petit"><span id="partage-type"></span> partagé par les admins de <span id="partage-serveur"></span>.</span>
    </div>
  </dialog>`);

const CHAMPS = ["texte", "titre", "message"];
const champ = (nom) => $(`partage-${nom}`);

let element, valeurs; // l'élément partagé et la valeur de chaque variable
let dernierChamp = champ("message"); // là où un clic sur une variable l'insère

// Un pseudo comme _Bob_ ne doit pas passer en italique.
const sansStyle = (texte) => texte.replace(/[\\*_~`|]/g, "\\$&");

function calculerValeurs({ item, type, source, taux }) {
  const n = (x) => x.toLocaleString("fr-BE");
  return {
    nom: sansStyle(nomElement(item)),
    type: TYPES[type],
    source: source || "",
    detail: item.detail || "",
    description: item.description || "",
    categorie: item.category || "",
    points: item.points ? n(item.points) : "",
    recompense: (item.reward || "").replace(/^Récompense\s*:\s*/i, ""), // le message de base dit déjà « Récompense : »
    extension: EXTENSIONS.filter((e) => item.tags?.includes(e.id)).map((e) => e.nom).join(", "),
    taux: taux ? pourcentage(taux, item.id) : "",
    possesseurs: taux ? n(taux.items[item.id] || 0) : "",
    joueurs: taux ? n(taux.joueurs) : "",
    serveur: sansStyle(serveur.name),
    pseudo: sansStyle(user.name),
    lien: `${location.origin}${location.pathname}${type === "achievements" ? `#haut-fait-${item.id}` : ""}`,
  };
}

// Remplace les {variables}. Une ligne dont une variable est vide disparaît : pas de « Détail : » sans rien derrière.
function remplacer(modele) {
  return modele.split("\n").map((ligne) => {
    let vide = false;
    const texte = ligne.replace(/\{(\w+)\}/g, (tout, nom) => {
      const cle = nom.toLowerCase();
      if (!Object.hasOwn(valeurs, cle)) return tout;
      if (!valeurs[cle]) vide = true;
      return valeurs[cle];
    });
    return vide ? null : texte;
  }).filter((ligne) => ligne !== null).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

// Mise en forme courante de Discord, pour l'aperçu. Tout passe par textContent, jamais par du HTML.
const C = "((?:\\\\.|[^\\\\])+?)"; // contenu, en sautant les caractères précédés d'un \
const STYLES = new RegExp([
  "\\\\([\\\\*_~`|])", `\\*\\*${C}\\*\\*`, `__${C}__`, `~~${C}~~`, `\\*${C}\\*`, `(?<!\\w)_${C}_(?!\\w)`,
  "`([^`]+)`", "\\[([^\\]]+)\\]\\((https?://[^\\s)]+)\\)", "(https?://[^\\s<]+)",
].join("|"), "s");
function mettreEnForme(texte) {
  const noeuds = [];
  let reste = texte;
  for (let m; (m = STYLES.exec(reste)); reste = reste.slice(m.index + m[0].length)) {
    noeuds.push(reste.slice(0, m.index));
    const [, echappe, gras, souligne, barre, ital1, ital2, code, lien, adresse, url] = m;
    if (echappe) { noeuds.push(echappe); continue; }
    const balise = gras ? "strong" : souligne ? "u" : barre ? "s" : ital1 || ital2 ? "em" : code ? "code" : "a";
    const el = document.createElement(balise);
    if (balise === "a") {
      el.href = adresse || url;
      el.target = "_blank";
      el.rel = "noopener";
    }
    if (code || url) el.textContent = code || url;
    else el.append(...mettreEnForme(gras || souligne || barre || ital1 || ital2 || lien));
    noeuds.push(el);
  }
  return [...noeuds, reste];
}

function montrerApercu() {
  for (const nom of CHAMPS) {
    const texte = remplacer(champ(nom).value);
    $(`apercu-${nom}`).replaceChildren(...mettreEnForme(texte));
    $(`apercu-${nom}`).hidden = !texte;
  }
  $("apercu-image").hidden = !element.image || !champ("image").checked;
}

function remplirChamps(modele) {
  for (const nom of CHAMPS) champ(nom).value = modele[nom];
  champ("image").checked = modele.image;
  montrerApercu();
}

const lireChamps = () => Object.fromEntries(CHAMPS.map((nom) => [nom, champ(nom).value]));

const boutonVariable = ([nom, titre]) => {
  const bouton = document.createElement("button");
  bouton.type = "button";
  bouton.textContent = titre;
  bouton.addEventListener("click", () => {
    dernierChamp.setRangeText(`{${nom}}`, dernierChamp.selectionStart, dernierChamp.selectionEnd, "end");
    dernierChamp.focus();
    montrerApercu();
  });
  bouton.classList.toggle("vide", !valeurs[nom]);
  bouton.title = `{${nom}} : ${valeurs[nom] || "vide pour cet élément"}`;
  return bouton;
};
for (const nom of CHAMPS) champ(nom).addEventListener("focus", () => { dernierChamp = champ(nom); });
// Entrée dans un champ d'une ligne n'envoie pas : seul le bouton poste sur Discord.
for (const nom of ["texte", "titre"]) champ(nom).addEventListener("keydown", (e) => { if (e.key === "Enter") e.preventDefault(); });
$("partage-formulaire").addEventListener("input", montrerApercu);
$("partage-fermer").addEventListener("click", () => $("dialogue-partage").close());
$("partage-origine").addEventListener("click", () => remplirChamps(origine()));

const adresseModele = () => `/api/partage/${serveur.id}${estHautFait() ? "?type=achievements" : ""}`;
$("partage-enregistrer").addEventListener("click", async () => {
  $("partage-enregistrer").disabled = true;
  try {
    await api(adresseModele(), { method: "PUT", body: { ...lireChamps(), image: champ("image").checked } });
    etat("Message de base enregistré pour tout le serveur.");
  } catch (err) { etat(texteErreur(err.message), true); }
  $("partage-enregistrer").disabled = false;
});

$("partage-formulaire").addEventListener("submit", async (e) => {
  e.preventDefault();
  const salon = champ("salon");
  $("partage-envoyer").disabled = true;
  etat("");
  try {
    const textes = Object.fromEntries(Object.entries(lireChamps()).map(([nom, modele]) => [nom, remplacer(modele)]));
    await api(`/api/partage/${serveur.id}`, {
      method: "POST",
      body: {
        webhook: salon.value, type: element.type, id: element.id, ...textes,
        image: champ("image").checked ? element.image || "" : "",
      },
    });
    localStorage.setItem(`salon-partage-${serveur.id}`, salon.value);
    $("dialogue-partage").close();
    afficher("succes", `Partagé dans ${salon.selectedOptions[0].textContent}.`);
  } catch (err) { etat(texteErreur(err.message), true); }
  $("partage-envoyer").disabled = false;
});

// Dans la fenêtre : les notifications de la page passent derrière elle.
function etat(texte, estErreur = false) {
  $("partage-etat").textContent = texte;
  $("partage-etat").className = `petit partage-etat${texte ? (estErreur ? " erreur" : " succes") : ""}`;
}

export async function ouvrirPartage(infos) {
  element = { type: infos.type, id: infos.item.id, image: infos.item.image };
  try {
    const [{ modele }, { webhooks }] = await Promise.all([
      api(adresseModele()), api(`/api/webhooks?serveur=${serveur.id}`),
    ]);
    valeurs = calculerValeurs(infos);
    $("partage-variables").replaceChildren(...Object.entries(estHautFait() ? VARIABLES_HAUT_FAIT : VARIABLES_ELEMENT).map(boutonVariable));
    $("partage-type").textContent = estHautFait() ? "Message de base des hauts faits" : "Message de base";
    champ("salon").replaceChildren(...webhooks.map((w) =>
      new Option(w.label || (w.channelName ? `#${w.channelName}` : `Salon ${w.channelId}`), w.id)));
    const dernier = localStorage.getItem(`salon-partage-${serveur.id}`);
    if (webhooks.some((w) => w.id === dernier)) champ("salon").value = dernier;
    $("partage-serveur").textContent = serveur.name;
    $("partage-sans-salon").hidden = webhooks.length > 0;
    $("partage-ligne-salon").hidden = !webhooks.length;
    $("partage-envoyer").disabled = !webhooks.length;
    remplirImage($("apercu-image"), infos.item);
    $("apercu").classList.toggle("vignette", estIcone(element.image));
    dernierChamp = champ("message");
    etat("");
    remplirChamps(modele || origine());
    $("dialogue-partage").showModal();
  } catch (err) { erreur(err.message); }
}
