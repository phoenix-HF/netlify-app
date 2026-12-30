// Messages d'origine des partages faits par les admins, et leurs variables. Lus par la fenêtre de partage et par l'onglet Messages.
// Les hauts faits ont leurs propres variables, donc leur propre message de base.
export const ORIGINE_ELEMENT = {
  texte: "Partagé par {pseudo}",
  titre: "{nom}",
  message: `**Type :** {type}
**Moyen d'obtention :** {source}
**Détail :** {detail}
**Extension :** {extension}

📊 **{taux}** des joueurs de {serveur} l'ont ({possesseurs} sur {joueurs})`,
  image: true,
};
export const ORIGINE_HAUT_FAIT = {
  texte: "Partagé par {pseudo}",
  titre: "{nom}",
  message: `{description}

**Catégorie :** {categorie}
**Points :** {points}
**Récompense :** {recompense}

📊 **{taux}** des joueurs de {serveur} l'ont ({possesseurs} sur {joueurs})`,
  image: true,
};
export const TYPES = { mounts: "Monture", pets: "Mascotte", toys: "Jouet", decor: "Décoration", achievements: "Haut fait" };
const VARIABLES_COMMUNES = {
  taux: "Taux d'obtention", possesseurs: "Joueurs qui l'ont", joueurs: "Joueurs comptés",
  serveur: "Serveur", pseudo: "Mon pseudo", lien: "Lien de la fiche",
};
export const VARIABLES_ELEMENT = { nom: "Nom", type: "Type", source: "Moyen d'obtention", detail: "Détail", extension: "Extension", ...VARIABLES_COMMUNES };
export const VARIABLES_HAUT_FAIT = {
  nom: "Nom", type: "Type", description: "Description", categorie: "Catégorie", points: "Points", recompense: "Récompense", ...VARIABLES_COMMUNES,
};
