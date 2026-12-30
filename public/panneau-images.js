// Onglet « Images » d'un évènement ou d'un modèle : les trois formats côte à côte, chacun avec l'éditeur et l'envoi d'une image toute faite.
import { erreur } from "/common.js";
import { compositionsDe } from "/compositions.js";
import { ouvrirEditeur, recadrer } from "/editeur-image.js";
import { exporter, FORMATS, lireFichier, reduire, TYPES_IMAGES } from "/images-commun.js";

const IMAGE_MAX = 4 * 1024 * 1024;
const ENVOI_MAX = 4.2 * 1024 * 1024; // un peu moins que la limite du site, voir _lib/images.mjs
const TOUS = Object.keys(FORMATS);
const AIDES = {
  salon: "En grand sous l'évènement, dans le salon.",
  couverture: "Dans l'onglet « Évènements » de Discord.",
  carre: "Le fond de sa case, dans l'image du planning.",
};

// Pendant un envoi, le bouton ne peut pas être cliqué une deuxième fois.
export async function avec(bouton, action) {
  bouton.disabled = true;
  try { await action(); } finally { bouton.disabled = false; }
}

// Image toute faite, sans passer par l'éditeur. Dans le salon, un GIF part tel quel, pour rester animé.
async function preparer(fichier, formats) {
  const anime = fichier.type === "image/gif" && formats.includes("salon");
  if (anime && fichier.size > IMAGE_MAX) throw new Error("image_trop_lourde");
  const reduite = reduire(await lireFichier(fichier), 1600, "#2b2d31"); // fond des messages Discord, derrière une image transparente
  const body = new FormData();
  let total = 0;
  for (const f of formats) {
    const image = f !== "salon" ? await recadrer(reduite, f) : anime ? fichier : await exporter(reduite);
    total += image.size;
    if (total < ENVOI_MAX) body.append(FORMATS[f].cle, image); // un gros GIF ne laisse pas toujours la place aux autres
  }
  return body;
}

const actions = (format, creer, envoyer) => `
  <div class="actions-evenement" data-actions="${format}">
    <button class="btn discord petit editer" type="button">${creer}</button>
    <label class="btn secondaire petit choisir-image"><span>${envoyer}</span>
      <input class="visually-hidden" type="file" accept="${TYPES_IMAGES}">
    </label>
    ${format ? '<button class="btn secondaire petit retirer-image" type="button">Retirer</button>' : ""}
  </div>`;

// sujet() : { titre, debut, composition } de l'objet affiché. envoyer(chemin, options, message) enregistre et renvoie
// un code d'erreur, ou null. Renvoie montrer({ image, couverture, carre, composition }, estFerme).
export function installerImages(panneau, { aide, sujet, envoyer }) {
  panneau.innerHTML = `
    <div class="ensemble">
      <p class="muted"></p>
      ${actions("", "Créer les trois ensemble", "Envoyer une image pour les trois")}
    </div>
    <div class="images-evenement">
      ${TOUS.map((f) => `
      <figure data-format="${f}">
        <figcaption>${FORMATS[f].nom}</figcaption>
        <a target="_blank" rel="noopener" title="Voir en grand"><img alt="Image : ${FORMATS[f].nom}"></a>
        <p class="sans-image muted petit">Aucune image</p>
        <p class="muted petit">${AIDES[f]}</p>
        ${actions(f, "Créer", "Envoyer")}
      </figure>`).join("")}
    </div>`;
  const ensemble = panneau.querySelector(".ensemble");
  ensemble.querySelector("p").textContent = aide;
  const compositions = () => compositionsDe(sujet().composition);

  for (const bloc of panneau.querySelectorAll("[data-actions]")) {
    const format = bloc.dataset.actions;
    const formats = format ? [format] : TOUS;
    const nom = format ? FORMATS[format].nom : "les trois";
    const [editer, champ, libelle, retirer] = [".editer", "input", "label span", ".retirer-image"].map((s) => bloc.querySelector(s));
    champ.setAttribute("aria-label", `Envoyer une image : ${nom}`);
    editer.addEventListener("click", () => avec(editer, () =>
      ouvrirEditeur(sujet(), formats, (body) => envoyer("/image", { method: "PUT", body }, format ? "Image enregistrée." : "Images enregistrées."))));
    champ.addEventListener("change", async () => {
      const [fichier] = champ.files;
      if (!fichier) return;
      const texte = libelle.textContent;
      if (!format || !compositions()[FORMATS[format].cle] || confirm("Remplacer cette image créée dans l'éditeur ? Ses textes et ses icônes seront perdus.")) {
        libelle.textContent = "Envoi…";
        await avec(champ, async () => {
          const code = await preparer(fichier, formats).then((body) => envoyer("/image", { method: "PUT", body }, format ? "Image ajoutée." : "Images ajoutées."), (err) => err.message);
          if (code) erreur(code);
        });
        libelle.textContent = texte;
      }
      champ.value = "";
    });
    retirer?.setAttribute("aria-label", `Retirer l'image : ${nom}`);
    retirer?.addEventListener("click", () => avec(retirer, async () => {
      const code = await envoyer(`/image?format=${FORMATS[format].cle}`, { method: "DELETE" }, "Image retirée.");
      if (code) erreur(code);
    }));
  }

  return (recu, estFerme = false) => {
    ensemble.hidden = TOUS.some((f) => recu[FORMATS[f].cle]);
    ensemble.querySelector("[data-actions]").hidden = estFerme;
    const siennes = compositionsDe(recu.composition);
    for (const figure of panneau.querySelectorAll("[data-format]")) {
      const { cle, nom } = FORMATS[figure.dataset.format];
      const adresse = recu[cle];
      const q = (s) => figure.querySelector(s);
      q("a").hidden = !adresse;
      q(".sans-image").hidden = !!adresse;
      if (adresse) q("img").src = q("a").href = adresse;
      q("[data-actions]").hidden = estFerme;
      q(".editer").textContent = adresse && siennes[cle] ? "Modifier" : "Créer";
      q(".editer").setAttribute("aria-label", `${q(".editer").textContent} l'image : ${nom}`);
      q("label span").textContent = adresse ? "Remplacer" : "Envoyer";
      q(".retirer-image").hidden = !adresse;
    }
  };
}
