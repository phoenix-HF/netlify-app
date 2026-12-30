// Page d'un modèle d'évènement (/evenements/modeles/:id, ou « nouveau ») : onglets Paramètres et Images.
import { $, afficher, api, erreur, estAdmin, serveur, texteErreur, user } from "/common.js";
import { installerOrganisateurs } from "/choix-organisateurs.js";
import { adresseModeles, JOURS, momentHabituel, prochaineDate } from "/modeles-commun.js";
import { installerOnglets } from "/onglets.js";
import { avec, installerImages } from "/panneau-images.js";

const id = location.pathname.split("/")[3];
const nouveau = id === "nouveau";
const adresse = `${adresseModeles}/${id}`;
const formulaire = $("formulaire");
const organisateurs = installerOrganisateurs($("organisateurs"));
organisateurs.montrer([]);
let modele;
let formulaireTouche = false;

formulaire.jour.append(...[1, 2, 3, 4, 5, 6, 0].map((j) => new Option(JOURS[j][0].toUpperCase() + JOURS[j].slice(1), j)));

function montrer(m) {
  modele = m;
  document.title = `${m.titre} · Dashboard`;
  $("titre").textContent = m.titre;
  $("moment").textContent = momentHabituel(m);
  $("actions").hidden = false;
  $("utiliser").href = `/evenements#utiliser-${m.id}`;
  montrerImages(m);
  if (formulaireTouche) return;
  for (const champ of ["titre", "description", "places", "salon", "jour", "heure"]) formulaire[champ].value = m[champ] ?? "";
  formulaire.onglet.checked = m.onglet;
  organisateurs.montrer(m.organisateurs || []); // absents des premiers modèles
}

// Le jour et le titre écrits sur l'image sont un exemple, remplacé quand le modèle sert.
const montrerImages = installerImages($("panneau-images"), {
  aide: "Aucune image. Dans l'éditeur, le jour et le titre servent d'exemple : ils sont remplacés à chaque évènement créé avec ce modèle.",
  sujet: () => ({ ...modele, debut: prochaineDate(modele) || Date.now() / 1000 }),
  envoyer: (options, message) => envoyer("/image", options, message),
});

async function envoyer(chemin, options, message) {
  try {
    const recu = (await api(adresse + chemin, options)).modele;
    if (options.apres) options.apres();
    montrer(recu);
    afficher("succes", message);
    return null;
  } catch (err) { return err.message; }
}

formulaire.addEventListener("input", () => { formulaireTouche = true; });
formulaire.addEventListener("submit", (envoi) => {
  envoi.preventDefault();
  $("formulaire-erreur").textContent = "";
  const f = formulaire;
  const body = {
    titre: f.titre.value,
    description: f.description.value,
    places: f.places.value ? Number(f.places.value) : null,
    salon: f.salon.value || null,
    onglet: f.onglet.checked,
    organisateurs: organisateurs.ids(),
    jour: f.jour.value ? Number(f.jour.value) : null,
    heure: f.heure.value || null,
  };
  avec(f.querySelector("[type=submit]"), async () => {
    let code;
    if (nouveau) {
      try {
        const cree = (await api(adresseModeles, { method: "POST", body })).modele;
        location.replace(`/evenements/modeles/${cree.id}?ok=modele_cree#images`);
      } catch (err) { code = err.message; }
    } else code = await envoyer("", { method: "PATCH", body, apres: () => { formulaireTouche = false; } }, "Modèle enregistré.");
    if (code) $("formulaire-erreur").textContent = texteErreur(code);
  });
});

$("supprimer").addEventListener("click", ({ currentTarget }) => {
  if (!confirm(`Supprimer le modèle « ${modele.titre} » ? Les évènements créés avec lui ne changent pas.`)) return;
  avec(currentTarget, async () => {
    try {
      await api(adresse, { method: "DELETE" });
      location.href = "/evenements#modeles";
    } catch (err) { erreur(err.message); }
  });
});

function proposerSalons(salons, choisi) {
  formulaire.salon.append(...salons.map((s) => new Option(`#${s.nom}`, s.id)));
  // Un salon supprimé, ou que le bot ne voit plus, reste choisi tant que l'admin ne le change pas.
  if (choisi && !salons.some((s) => s.id === choisi)) formulaire.salon.append(new Option("Salon indisponible", choisi));
}

function refuser(texte) {
  $("absent-texte").textContent = texte;
  $("absent").hidden = false;
}
if (!user) location.href = "/";
else {
  if (!serveur || !estAdmin(serveur)) refuser(texteErreur("evenements_reserves"));
  else {
    try {
      if (nouveau) {
        proposerSalons((await api(`/api/evenements/${serveur.id}`)).salons);
        document.querySelector('[data-onglet="images"]').disabled = true;
        document.querySelector('[data-onglet="images"]').title = "Enregistre d'abord le modèle.";
      } else {
        const data = await api(adresse);
        proposerSalons(data.salons, data.modele.salon);
        montrer(data.modele);
      }
      installerOnglets(document.querySelector(".onglets"));
      $("vue").hidden = false;
    } catch (err) {
      refuser(err.status === 404 ? `Il n'existe pas sur ${serveur.name}. S'il est sur un autre serveur, change de serveur dans le menu de ton profil.` : texteErreur("modeles_indisponibles"));
    }
  }
  $("chargement").hidden = true;
}
