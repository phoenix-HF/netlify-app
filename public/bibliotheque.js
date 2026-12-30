// Bibliothèque d'images d'un serveur (/bibliotheque) : fonds et icônes des images d'évènements.
import { $, afficher, erreur, estAdmin, serveur, user } from "/common.js";
import { adresseImage, ajouter, choisirLogo, lireBibliotheque, renommer, supprimer } from "/images-commun.js";
import { installerOnglets } from "/onglets.js";

let bibliotheque;

function carte(genre, image) {
  const li = $("modele").content.firstElementChild.cloneNode(true);
  const q = (s) => li.querySelector(s);
  q("img").src = adresseImage(genre, image.id, true);
  q(".nom").value = image.nom;
  q(".nom").addEventListener("change", async ({ currentTarget: champ }) => {
    try {
      image.nom = (await renommer(genre, image.id, champ.value)).image.nom;
      afficher("succes", "Nom enregistré.");
    } catch (err) { erreur(err.message); }
    champ.value = image.nom;
  });
  const estLogo = bibliotheque.logo === image.id;
  q(".logo").hidden = genre !== "icones";
  q(".logo").textContent = estLogo ? "Ne plus utiliser comme logo" : "Utiliser comme logo";
  q(".logo").addEventListener("click", async ({ currentTarget: bouton }) => {
    bouton.disabled = true;
    try {
      bibliotheque.logo = (await choisirLogo(estLogo ? null : image.id)).logo;
      montrer();
    } catch (err) { erreur(err.message); bouton.disabled = false; }
  });
  q(".supprimer").setAttribute("aria-label", `Supprimer ${image.nom}`);
  q(".supprimer").addEventListener("click", async ({ currentTarget: bouton }) => {
    if (!confirm(`Supprimer « ${image.nom} » ? Les images d'évènements déjà créées ne changent pas, mais il faudra la remplacer pour les modifier.`)) return;
    bouton.disabled = true;
    try {
      await supprimer(genre, image.id);
      bibliotheque[genre] = bibliotheque[genre].filter((i) => i !== image);
      if (estLogo) bibliotheque.logo = null;
      montrer();
      afficher("succes", "Image supprimée.");
    } catch (err) { erreur(err.message); bouton.disabled = false; }
  });
  return li;
}

function montrer() {
  for (const bloc of document.querySelectorAll(".genre")) {
    const { genre } = bloc.dataset;
    const images = bibliotheque[genre];
    document.querySelector(`[data-compte="${genre}"]`).textContent = images.length;
    bloc.querySelector(".vide").hidden = images.length > 0;
    bloc.querySelector(".vignettes").replaceChildren(...images.map((i) => carte(genre, i)));
  }
  const logo = bibliotheque.icones.find((i) => i.id === bibliotheque.logo);
  $("logo-actuel").textContent = logo ? `Logo de la communauté : « ${logo.nom} ».`
    : bibliotheque.iconeServeur ? "Logo de la communauté : l'icône du serveur Discord. Tu peux en choisir un autre ici."
      : "Le serveur Discord n'a pas d'icône. Choisis ici le logo de la communauté.";
}

for (const champ of document.querySelectorAll(".genre input[type=file]")) {
  const bloc = champ.closest(".genre");
  const libelle = bloc.querySelector(".libelle");
  const texte = libelle.textContent;
  champ.addEventListener("change", async () => {
    const { genre } = bloc.dataset;
    const fichiers = [...champ.files];
    champ.disabled = true;
    let ajoutees = 0;
    for (const [i, fichier] of fichiers.entries()) {
      libelle.textContent = `Envoi ${i + 1} sur ${fichiers.length}…`;
      try {
        bibliotheque[genre].unshift(await ajouter(genre, fichier));
        ajoutees++;
        montrer();
      } catch (err) {
        erreur(err.message, fichier.name);
        if (err.message === "bibliotheque_pleine") break;
      }
    }
    if (ajoutees) afficher("succes", ajoutees > 1 ? `${ajoutees} images ajoutées.` : "Image ajoutée.");
    champ.disabled = false;
    champ.value = "";
    libelle.textContent = texte;
  });
}

if (!user) location.href = "/";
else {
  if (!serveur || !estAdmin(serveur)) $("reserve").hidden = false;
  else {
    try {
      bibliotheque = await lireBibliotheque();
      $("nom-serveur").textContent = serveur.name;
      montrer();
      installerOnglets(document.querySelector(".onglets"));
      $("vue").hidden = false;
    } catch { erreur("bibliotheque_indisponible"); }
  }
  $("chargement").hidden = true;
}
