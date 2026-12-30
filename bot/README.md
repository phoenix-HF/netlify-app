# Bot Discord des évènements

Le bot publie un évènement et tient la liste des inscrits. On répond avec un bouton (présent ou absent) : chaque personne n'a qu'une réponse, la dernière compte. Choisir deux fois la même réponse la retire. Les présents sont numérotés dans l'ordre d'inscription ; changer de réponse puis revenir met à la fin. Les inscriptions se ferment à l'heure de début.

Le bot compte aussi les votes des sondages créés sur le site : on vote avec les réactions 🇦, 🇧…, et la carte se met à jour à chaque vote. Il lui faut les permissions « Ajouter des réactions » et « Voir les anciens messages » dans le salon des sondages.

| Commande | Effet |
|---|---|
| `/evenement creer` | publie un évènement : titre, date (`05/01`), heure (`20h30`), heure de fin (`23h`), description, salon |
| `/evenement modifier` | change un évènement, les inscriptions sont gardées |
| `/evenement annuler` | annule un évènement et ferme les inscriptions |

Ces commandes sont réservées aux membres qui ont la permission Discord « Gérer les évènements ». Pour changer cela : **Paramètres du serveur > Intégrations**.

Les évènements se créent aussi sur la page **Évènements** du site. Les deux restent à jour l'un avec l'autre. Le nombre maximum d'inscrits, l'ordre des inscrits et l'image se règlent seulement sur le site. Au-delà du maximum, le bot met les personnes en liste d'attente.

## Autour d'un évènement publié

- **Fil** : le bot ouvre un fil sous l'évènement, nommé `05/01 Titre`. Son nom suit la date et le titre. Le bot y présente le rôle de l'évènement.
- **Rôle temporaire** : le bot crée un rôle du même nom et le donne aux présents, pas à la liste d'attente. Il le supprime 48 h après la fin de l'évènement, ou 48 h après son annulation.
- **Liste d'attente** : personne n'est inscrit d'office. Quand une place se libère, le bot mentionne la liste d'attente dans le fil, avec un bouton. Le premier qui clique prend la place.
- **Questions** : si l'évènement en a (« Paramétrage avancé » sur le site), le bot les pose en privé après « Présent », avec des menus. Chaque choix est enregistré tout de suite. Si le rôle est demandé, la personne n'est inscrite qu'après l'avoir donné, sauf un organisateur, qui garde une place réservée. Le bouton « Mes réponses », sous l'évènement et dans le message privé, permet de compléter ou de changer.
- **Plusieurs personnages** : chacun prend une place. Ceux qui ne trouvent pas de place attendent, et partent d'abord si le membre vient avec moins de personnages.
- **Places par rôle** : un membre n'a de place qu'une fois son rôle donné. S'il ne répond pas, le bot le relance une fois en privé après 3 minutes. Un rôle complet a sa liste d'attente, et une place libérée n'est annoncée qu'à ceux qui attendent ce rôle. Changer de rôle rend la place.
- **Organisateurs** : à la publication, le bot les inscrit et les prévient en privé. Ils comptent dans le maximum et se désinscrivent comme les autres. Dans Discord, l'organisateur est celui qui a créé l'évènement.
- **Dates** : écrites en français, à l'heure du serveur, pour tous. Le fuseau se choisit sur le site, dans **Gérer le serveur** (Bruxelles-Paris d'office) ; il sert aussi aux heures tapées dans les commandes. Seul l'onglet « Évènements » de Discord suit la langue de chaque lecteur.
- **Rappel** : une heure avant, le bot mentionne le rôle dans le fil et écrit à chaque présent. Un évènement publié moins d'une heure avant n'a pas de rappel.
- **Annulation ou changement d'horaire** : le bot mentionne les présents et la liste d'attente dans le fil, et leur écrit en privé, avec l'ancien et le nouvel horaire. Un changement de date part après 30 secondes, pour laisser le temps de corriger une erreur. Le nom du fil et le rappel suivent la nouvelle date.
- **Messages privés** : le bot confirme chaque réponse et chaque changement, quelques secondes après le clic. Si un membre bloque les messages privés, la confirmation s'affiche pour lui seul dans le salon.
- **Compte sur le site** : à la première inscription d'un membre (présent ou en liste d'attente), le site lui crée un compte. S'il n'a pas relié Battle.net, la confirmation le lui propose avec un bouton, une seule fois. Si le site ne répond pas, ce sera à sa prochaine inscription.
- **Textes** : les admins changent ces messages sur le site, dans **Gérer le serveur > Messages**. Le bot en garde une copie, pour quand le site ne répond pas.

Le bot a besoin de « Gérer les rôles », « Créer des fils publics » et « Envoyer des messages dans les fils » : rouvre son lien d'invitation (étape 5). Si le salon des évènements a ses propres permissions, vérifie qu'elles ne lui refusent pas les fils. Sans ces permissions, les inscriptions et les messages privés marchent quand même.

Le site montre aussi l'évènement dans l'onglet « Évènements » du serveur Discord. Un évènement créé avec `/evenement creer` y va d'office, sauf si son salon est privé. Le bot doit avoir la permission « Créer des évènements » : rouvre son lien d'invitation (étape 5) si tu l'as invité avant.

## Lien avec le site

Le NAS n'est pas ouvert sur Internet : c'est toujours le bot qui appelle le site.

- Un évènement créé sur le site reste un brouillon jusqu'à sa publication, à l'heure choisie ou à la main. Il est alors posté dans Discord avec le compte du bot, et ses changements suivent tout de suite. Le bot voit passer le message et prend l'évènement en charge.
- À chaque inscription, le bot envoie la liste des inscrits au site (ID, pseudo Discord et réponses aux questions).
- Quand un membre s'inscrit, le bot envoie aussi son ID et son pseudo au site pour créer son compte.
- Si le site ne répond pas, les inscriptions marchent quand même et sont envoyées plus tard.

Il n'y a rien à régler dans `config.env`. Il faut par contre que `DISCORD_BOT_TOKEN` ait la même valeur sur Netlify et dans `config.env` : le bot prouve son identité au site avec une clé tirée de ce jeton, sans envoyer le jeton.

## Installer sur un NAS Synology

Il faut DSM 7.2 ou plus récent. Selon la version, le nom exact d'un bouton peut changer un peu.

### 1. Prendre le jeton du bot

1. Ouvre le [portail Discord](https://discord.com/developers/applications) et choisis l'application qui sert déjà à la connexion du site.
2. Dans **Bot**, clique **Reset Token** et copie le jeton. Il ne s'affiche qu'une fois. Aucune option de « Privileged Gateway Intents » n'est nécessaire.
3. Mets le même jeton dans la variable `DISCORD_BOT_TOKEN` de Netlify et redéploie. **Reset Token** annule l'ancien jeton.

Ce jeton donne le contrôle du bot. Ne l'envoie à personne et ne le mets pas sur GitHub.

### 2. Préparer le dossier

1. Sur ton ordinateur, décompresse `bot-phoenix.zip`. Tu obtiens un dossier `bot-phoenix`.
2. Renomme `config.exemple.env` en `config.env`.
3. Ouvre `config.env` avec un éditeur de texte simple (Bloc-notes, TextEdit) et colle le jeton juste après `DISCORD_BOT_TOKEN=`, sans espace ni guillemets. Enregistre.

Si Windows cache les extensions, vérifie que le fichier ne s'appelle pas `config.env.txt`.

### 3. Copier le dossier sur le NAS

1. Dans DSM, ouvre le **Centre de paquets** et installe **Container Manager**. Il crée le dossier partagé `docker`.
2. Ouvre **File Station**, va dans `docker` et dépose le dossier `bot-phoenix` entier.
3. Vérifie que `docker/bot-phoenix` contient `docker-compose.yml`, `Dockerfile`, `config.env` et le dossier `data`. S'il manque `data`, crée-le : sans lui, le bot ne démarre pas.

### 4. Lancer le bot

1. Ouvre **Container Manager**, puis **Projet**, puis **Créer**.
2. Nom du projet : `bot-phoenix`. Chemin : `docker/bot-phoenix`.
3. Container Manager trouve le fichier `docker-compose.yml` : accepte de l'utiliser.
4. Passe l'étape du portail web sans rien cocher : le bot n'ouvre aucun port.
5. Termine l'assistant. La construction prend quelques minutes la première fois.

### 5. Inviter le bot sur le serveur

1. Dans **Container Manager > Conteneur**, ouvre `bot-phoenix`, puis son **Journal**. Tu dois y voir `Connecté`, puis `Lien d'invitation` et `Site relié`.
2. Copie ce lien dans ton navigateur, choisis le serveur et accepte les permissions. Fais-le même si le bot est déjà sur le serveur : il lui faut de nouvelles permissions.
3. Dans Discord, tape `/evenement creer`. Si la commande n'apparaît pas, recharge Discord.

Le bot redémarre tout seul avec le NAS.

## En cas de problème

| Dans le journal | Quoi faire |
|---|---|
| `DISCORD_BOT_TOKEN est vide` | le jeton manque dans `config.env` |
| `Discord refuse le jeton` | refais **Reset Token** et recolle le jeton, ici et sur Netlify |
| `DISCORD_BOT_TOKEN n'est pas le même` | mets le jeton de `config.env` dans Netlify, puis redéploie le site |

Après un changement dans `config.env`, ouvre le projet, clique **Arrêter**, puis **Action > Nettoyer**, puis **Action > Construire**.

## Mises à jour automatiques

À chaque changement du bot sur `main`, GitHub lance les tests puis publie les fichiers dans la [version « bot »](https://github.com/phoenix-HF/netlify-app/releases/tag/bot) du dépôt. Chaque nuit, le NAS lance `mise-a-jour.sh`, qui récupère cette version si elle est nouvelle et relance le bot. `config.env` et `data` ne sont jamais touchés. Si la nouvelle version ne démarre pas, le script remet la précédente.

À régler une seule fois :

1. Vérifie que `mise-a-jour.sh` est dans `docker/bot-phoenix`. Sinon, dépose-le avec **File Station**.
2. Dans DSM, ouvre **Panneau de configuration > Planificateur de tâches**, puis **Créer > Tâche planifiée > Script défini par l'utilisateur**.
3. Onglet **Général** : nom `Mise à jour du bot`, utilisateur `root` (nécessaire pour Docker).
4. Onglet **Programmer** : tous les jours, à 4 h 30.
5. Onglet **Paramètres de la tâche**, dans le script : `bash /volume1/docker/bot-phoenix/mise-a-jour.sh`. Si ton dossier `docker` est sur un autre volume, remplace `volume1` : l'emplacement est dans les propriétés du dossier, dans File Station.
6. Valide, sélectionne la tâche et clique **Exécuter** pour l'essayer tout de suite.

Après une ou deux minutes, `docker/bot-phoenix/mise-a-jour.log` doit contenir « Bot mis à jour ». Pour ne pas attendre la nuit après un changement, clique de nouveau sur **Exécuter**.

La tâche lance en root ce qui est publié par ce dépôt : garde l'accès en écriture au dépôt pour des personnes de confiance.

Pour arrêter les mises à jour, désactive la tâche. Les évènements et les inscriptions sont dans `data/bot.db` : copie ce fichier pour les sauvegarder.

## Développement

```
pip install -r requirements.txt pytest
python -m pytest
```
