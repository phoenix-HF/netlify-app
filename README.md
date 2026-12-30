# Appli communauté : connexion Discord uniquement

Site Netlify minimal. La seule façon de se connecter est Discord (OAuth2).
Aucune dépendance, aucune base de données : la session est un cookie signé (HttpOnly, 7 jours).

## Contenu

- `public/` : la page (HTML, CSS, JS)
- `bot/` : le bot Discord des évènements, qui tourne sur un NAS (voir [bot/README.md](bot/README.md))
- `netlify/functions/` : les routes
  - `/api/auth/login` : redirige vers Discord (scopes `identify guilds`)
  - `/api/auth/callback` : retour de Discord, crée la session avec la liste des serveurs utiles
  - `/api/auth/logout` : déconnexion (POST)
  - `/api/me` : renvoie l'utilisateur connecté et ses serveurs (ou 401)
  - `/api/admin/connect-webhook` : un admin connecte un salon d'un serveur, Discord crée un webhook
  - `/api/webhooks` : salons connectés d'un serveur ; les admins du serveur peuvent renommer, poster, supprimer
  - `/api/battlenet/connect` et `/api/battlenet/callback` : relient le compte Battle.net de l'utilisateur connecté
  - `/api/battlenet` : son compte et ses totaux (GET), ou délier (DELETE)
  - `/api/battlenet/data/:type` : liste complète (`mounts`, `toys`, `pets`, `decor` ou `achievements`)
  - `/api/anniversaire` : date d'anniversaire de l'utilisateur connecté : la lire, l'enregistrer, l'effacer
  - `/api/taux/:serveur/:type` : combien de membres d'un serveur Discord possèdent chaque élément
  - `/api/hauts-faits/image` et `/api/hauts-faits/partage/:serveur` : image des derniers hauts faits d'un joueur, et son envoi dans le salon choisi par les admins
  - `/api/evenements/:serveur` : évènements d'un serveur, pour ses admins : créer, modifier, annuler, limiter et classer les inscrits, ajouter une image, montrer dans l'onglet « Évènements » de Discord
  - `/api/droits/:serveur` : qui peut gérer les évènements d'un serveur, et choix des rôles par ses admins
  - `/api/salon-evenements/:serveur` : salon où sont publiés tous les évènements, choisi par les admins
  - `/api/membres/:serveur` : recherche de membres par pseudo, pour choisir les organisateurs
  - `/api/planning/:serveur/:semaine` : image du planning d'une semaine, envoyée dans le salon choisi par les admins
  - `/api/sondages/:serveur` : sondages d'un serveur : créer, programmer, publier, terminer, annuler
  - `/api/salon-sondages/:serveur` : salon où sont publiés les sondages, choisi par les admins
  - `/api/secret-santa/:serveur` : Secret Santa d'un serveur : inscriptions, tirage au sort, messages privés
  - `/api/modeles/:serveur` : modèles d'évènement d'un serveur, pour ses admins
  - `/api/images-evenements/:nom` : image d'un évènement ou d'un modèle, publique pour que Discord puisse l'afficher
  - `/api/bibliotheque/:serveur` : images de fond, icônes et logo d'un serveur, pour ses admins
  - `/api/organisation/:serveur/:message` : groupes, notes et feedback d'un évènement, pour ceux qui le gèrent et ses organisateurs
  - `/api/inscriptions` : évènements où l'utilisateur est inscrit, et le personnage avec lequel il vient
  - `/api/bot/evenements` : réservé au bot du NAS, qui y envoie les inscrits
  - `/api/partage/:serveur` : message de base des partages (GET, PUT) et envoi d'un élément dans un salon connecté (POST), pour les admins du serveur

Les webhooks sont stockés dans **Netlify Blobs** (inclus dans Netlify, rien à configurer). Leur token ne quitte jamais le serveur.

## 1. Créer l'application Discord

1. Va sur https://discord.com/developers/applications et clique **New Application**.
2. Onglet **OAuth2** : copie le **Client ID** et clique **Reset Secret** pour obtenir le **Client Secret**.
3. Toujours dans **OAuth2 > Redirects**, ajoute :
   - `https://TON-SITE.netlify.app/api/auth/callback`
   - `http://localhost:8888/api/auth/callback` (pour le dev local)

## 2. Déployer sur Netlify

Le glisser-déposer (Netlify Drop) ne déploie pas les fonctions : passe par GitHub ou par la CLI.

**Via GitHub (conseillé)** : pousse ce dossier dans un dépôt, puis Netlify > **Add new site > Import an existing project**. Pas de commande de build, le dossier de publication est `public` (déjà dans `netlify.toml`).

**Via la CLI** :
```
npm install -g netlify-cli
netlify login
netlify init        # ou netlify link
netlify deploy --prod
```

## 3. Variables d'environnement

Dans Netlify > **Site configuration > Environment variables** :

| Variable | Valeur |
|---|---|
| `DISCORD_CLIENT_ID` | le Client ID Discord |
| `DISCORD_CLIENT_SECRET` | le Client Secret Discord |
| `SESSION_SECRET` | une chaîne aléatoire d'au moins 32 caractères (`openssl rand -hex 32`) |
| `DISCORD_BOT_TOKEN` | le token du bot de l'appli (portail Discord > **Bot** > **Reset Token**), le même que dans `config.env` sur le NAS : évènements et nom des salons |
| `OWNER_DISCORD_ID` | l'ID Discord du propriétaire du site (affiché en bas de l'accueil), le seul qui peut modifier les fiches et qui voit les messages techniques (NAS, Netlify, jeton du bot) |
| `BATTLENET_CLIENT_ID` | le Client ID Battle.net (voir plus bas) |
| `BATTLENET_CLIENT_SECRET` | le Client Secret Battle.net |
| `BATTLENET_REGION` | optionnel : `eu` (par défaut), `us`, `kr` ou `tw` |

Redéploie après les avoir ajoutées.

## Espace membre et rôles

Après la connexion, on arrive sur l'accueil. La navbar affiche le nom du serveur courant, à gauche de Battle.net. Le menu du profil contient **Gérer le serveur** (`/serveur.html`) et **Changer de serveur**. Les serveurs proposés sont :

- les serveurs que l'utilisateur **gère** (propriétaire, Administrateur ou « Gérer les webhooks ») : rôle **admin**, il peut éditer ;
- les serveurs où l'appli est **active** (au moins un salon connecté, ou des évènements publiés avec le site) et dont il est membre : rôle **membre**, lecture seule.

La liste est lue chez Discord à la connexion et gardée dans la session (25 serveurs max). « Actualiser mes serveurs » la relit. Les droits sont revérifiés chez Discord à chaque connexion de salon.

### Nom des salons

Un webhook Discord ne donne que l'ID de son salon. Pour afficher le nom (`#annonces`), le site lit le salon avec le bot de l'appli : mets `DISCORD_BOT_TOKEN` sur Netlify, puis invite le bot sur chaque serveur avec le bouton **Inviter le bot** (ses permissions servent aussi aux évènements, voir `bot/`). Sans bot, le site affiche l'ID, et l'admin peut toujours donner un nom au salon avec **Renommer**.

### Évènements

`/evenements` est réservée aux admins du serveur et aux membres qui ont un des rôles Discord cochés dans **Gérer le serveur > Rôles** (`netlify/functions/_lib/droits.mjs`, magasin `discord-droits`). Ces rôles donnent accès aux évènements, aux modèles et à la bibliothèque, rien d'autre, et seulement aux évènements des salons que le membre voit dans Discord. Le rôle est relu chez Discord au plus une fois par minute (magasin `discord-droits-membres`, vidé chaque jour). Un membre dont le serveur n'est pas encore dans la liste doit cliquer sur « Actualiser mes serveurs ». Les commandes `/evenement` du bot suivent, elles, les permissions de Discord. Le site publie et modifie le message Discord avec le compte du bot, dans un seul salon par serveur, choisi dans **Gérer le serveur > Canaux** (magasin `discord-salon-evenements`). Tant que personne ne l'a choisi, c'est celui du dernier évènement publié. Un brouillon suit ce choix, un évènement publié garde son salon. Les membres répondent dans Discord ; le bot du NAS enregistre les réponses et les renvoie au site. Le détail est dans [bot/README.md](bot/README.md).

Un évènement créé sur le site est un brouillon, invisible dans Discord (magasin `discord-evenements-brouillons`). Ceux qui gèrent les évènements le publient de trois façons : à une heure choisie, avec **Publier la semaine** (les brouillons d'une semaine, avec des cases à cocher ; les admins choisissent le premier et le dernier jour dans **Gérer le serveur > Général**, magasin `discord-semaines`), ou avec **Publier maintenant** sur sa page. La fonction planifiée `publier-evenements` passe toutes les 5 minutes, seulement sur le site en ligne. Si Discord refuse, la raison s'affiche sur le brouillon et le site réessaie jusqu'au début de l'évènement. Une fois publié, l'évènement prend l'ID de son message : l'ancienne adresse du brouillon y renvoie pendant une semaine. `/evenement creer`, dans Discord, publie toujours tout de suite.

Toutes les heures, tapées ou affichées, sont celles du serveur, où que soit le visiteur. Les admins choisissent le fuseau dans **Gérer le serveur > Général** (Bruxelles-Paris d'office, magasin `discord-fuseaux`, liste dans `netlify/functions/_lib/fuseaux.mjs`). Les évènements sont enregistrés en secondes : changer de fuseau ne les déplace pas, le site et le bot récrivent seulement les heures dans Discord.

La page filtre les évènements à venir, les antérieurs (passés ou annulés) et les modèles, en liste, en cartes ou sur un calendrier. Le filtre est dans l'adresse (`#anterieurs`), l'affichage est retenu par le navigateur. On peut chercher par nom et par organisateur, et par date dans la liste et les cartes. Cliquer sur un jour du calendrier crée un évènement ce jour-là, et « Dupliquer » en reprend un existant, une semaine plus tard ou à la prochaine date possible.

Créer, dupliquer ou utiliser un modèle ouvre `/evenements/nouveau` (`?modele=`, `?copie=` ou `?jour=`), la même page que celle d'un évènement. Rien n'est enregistré avant le bouton **Enregistrer**, qui crée le brouillon ; ses images s'ajoutent ensuite.

Un évènement ou un modèle a trois images : celle du message, celle de l'onglet « Évènements » de Discord et le fond de sa case dans le planning. On peut les créer ensemble, puis changer ou retirer chacune sans toucher aux autres. La `composition` garde ce que l'éditeur a dessiné pour chacune (`public/compositions.js`) ; avant, une seule servait aux trois.

Un évènement a jusqu'à 10 organisateurs, des membres du serveur Discord trouvés avec le compte du bot. Ils sont affichés sur le site seulement. À la publication, le bot les inscrit d'office. Ils peuvent écrire aux inscrits de leurs évènements et en retirer : sans rôle de gestion, ils ne voient sur la page que les inscrits, les groupes, les notes, le feedback et le bouton **Envoyer un MP**. Sans organisateur enregistré, c'est le créateur de l'évènement.

Un modèle (`/evenements/modeles/<id>`, magasin `discord-evenements-modeles`) garde le titre, la description, le maximum, le jour et l'heure habituels et l'image d'un évènement qui revient. Il n'est jamais publié dans Discord. On le crée de zéro ou depuis la page d'un évènement. Quand il sert, le navigateur remplit le formulaire avec la prochaine date qui convient, puis redessine l'image avec le jour et le titre du nouvel évènement ; la `composition` retient pour cela les mots écrits (`jour`, `titre`). Une image envoyée toute faite est copiée telle quelle.

Chaque évènement a sa page, `/evenements/<id du message>`, avec sept onglets (Inscriptions, Organisation, Paramètres, Images, Paramétrage avancé, Notes, Feedback). À droite des paramètres, un aperçu montre l'évènement comme dans Discord (`public/apercu-discord.js`), à mesure qu'on écrit. On y règle : nombre maximum d'inscrits, ordre des inscrits, image, titre, date, heure de fin et description. Au-delà du maximum, les personnes sont en liste d'attente, et ne montent pas d'office quand une place se libère : le bot les prévient dans le fil de l'évènement et le premier qui clique la prend. Ces réglages ne se changent que sur le site. Si le bot du NAS est trop ancien pour les appliquer, la page le dit.

**Organisation**, **Notes** et **Feedback** (`public/organisation.js`, `netlify/functions/organisation.mjs`, magasin `discord-evenements-organisation`) restent sur le site : seuls les organisateurs, les admins et les rôles qui gèrent les évènements les voient. Dans Organisation, on glisse les présents dans des groupes de 5, 10, 15, 20 ou 40, et une couronne choisit le chef de chaque groupe ; chaque personnage a sa place, et chaque changement est enregistré tout de suite. Quelqu'un qui se désinscrit quitte son groupe. Les notes et le feedback sont un texte commun, signé du dernier qui l'a enregistré ; le feedback s'ouvre à la fin de l'évènement. Si deux personnes changent la même chose, la deuxième est prévenue et rien n'est écrasé. Un brouillon n'a que des notes, qui le suivent à la publication.

**Mes inscriptions** (`/inscriptions`, `netlify/functions/inscriptions.mjs`, magasin `discord-evenements-personnages`) est ouverte à tous. Chacun y voit les évènements à venir où il a répondu « Présent », et choisit avec quel personnage il vient, pour chacune de ses places, en tapant les premières lettres de son nom. Un personnage archivé dans **Personnages** (`/api/personnages-archives`, magasin `personnages-archives`) n'y est plus proposé ; un choix déjà fait reste valable. On s'inscrit toujours dans Discord. La liste vient de Battle.net : le site n'enregistre que la référence du personnage, relue dans le compte, donc délier Battle.net ou le laisser expirer l'efface aussi d'ici. Sans Battle.net, on écrit le nom et le royaume. `battlenet-purge` efface les choix un an après l'évènement. Le filtre **Passées** (`/inscriptions#passees`) montre les évènements finis ou annulés, en lecture seule, parmi les 100 derniers publiés.

Dans Organisation, ceux qui gèrent l'évènement voient ces personnages et copient des **macros d'invitation**, pour un groupe ou pour tous les présents (`public/macros.js`). Chaque macro tient en 255 caractères, avec une ligne `/inv Nom-Royaume` par personnage. Au-delà de 5 joueurs, la première n'invite que 4 personnes, le temps de convertir le groupe en raid.

Le **Paramétrage avancé** d'un évènement ou d'un modèle est facultatif (`public/parametrage-avance.js`, vérifié par `netlify/functions/_lib/questions.mjs`) :

- **Questions du bot** : rôle, faction, classe, spécialisation et nombre de personnages, au choix. Le bot les pose en privé à ceux qui répondent « Présent », pour chacun de leurs personnages. Une spécialisation demande la classe et donne le rôle.
- **Composition recherchée** : un nombre de places par rôle (vide : sans limite), et une faction. Le maximum de l'évènement est alors la somme des places, et chaque rôle a sa liste d'attente.

Chaque personnage prend une place. Si le rôle est demandé, on n'est inscrit qu'après l'avoir donné. Seul un organisateur garde une place réservée sans rôle : elle compte dans le maximum, mais dans aucun rôle.

La carte, dans Discord et sur le site, montre une colonne par rôle si le rôle est demandé, sinon une par faction si la faction l'est, avec les icônes des autres réponses devant chaque nom. Elle ne montre pas les absents, qui restent dans l'onglet Inscriptions. Les classes et les spécialisations sont dans `bot/questions.json`, lu par le site et par le bot : une nouvelle classe s'ajoute là. Les règles et les textes sont les mêmes dans `bot/questions.py` et `questions.mjs`, et un test compare les deux cartes. Leurs icônes sont dans `public/icones-jeu/` ; au démarrage, le bot en fait des emojis de l'application Discord, qui ne prennent pas de place parmi ceux du serveur.

L'image se crée dans un éditeur (`public/editeur-image.js`) : un fond, des textes, le logo de la communauté et d'autres icônes. Tout est dessiné dans le navigateur, en trois formats : 1280 × 720 pour le message du salon, 1600 × 640 (5:2) pour la couverture d'un évènement Discord, et 1080 × 1080 pour le planning de la semaine, sans texte d'office. L'évènement garde les trois images (`image`, `couverture`, `carre`) et la `composition`, que l'éditeur relit pour la modifier.

**Publier la semaine** montre aussi l'image du planning (`public/planning.js`), dessinée dans le navigateur en 2000 × 1600. Chaque jour a sa case, avec l'image carrée du premier évènement et les titres de tous, reliés par « + » ; un jour sans évènement affiche « Z z z ». La grande case est le premier jour si la semaine en a 8 (du mardi au mardi suivant), sinon un thème libre. Tout se modifie, et une case modifiée ne suit plus les évènements. L'image part après les évènements, seulement s'ils sont tous publiés, dans le salon choisi dans **Gérer le serveur > Canaux** (magasin `discord-salon-planning`) ; le bot doit pouvoir y joindre des fichiers. Un deuxième envoi pour la même semaine remplace l'image (magasin `discord-plannings`). Le logo et l'image des jours vides sont repris d'une semaine à l'autre (`discord-plannings-decor`). Le logo d'office est celui de la bibliothèque, ou `public/planning/phoenix-hf.png`.

L'évènement peut aussi être montré dans l'onglet « Évènements » du serveur Discord, avec sa couverture (`netlify/functions/_lib/onglet-discord.mjs`). C'est une case à cocher, cochée d'office sauf pour un salon privé : l'onglet est visible par tout le serveur. Le site crée l'évènement, le modifie et le supprime avec le compte du bot, qui a besoin de la permission « Créer des évènements ». Il s'y termine à l'heure de fin choisie, ou 3 heures après le début pour un évènement créé avant ce réglage. Le bouton « Ça m'intéresse » de Discord n'inscrit personne, la description renvoie donc aux boutons du message. Un changement refusé par Discord s'affiche sur la page de l'évènement et est retenté au changement ou à l'inscription suivante.

Les fonds et les icônes viennent de `/bibliotheque`, propre à chaque serveur Discord (200 images de chaque au plus, magasins `discord-bibliotheque`, `discord-bibliotheque-vignettes` et `discord-bibliotheque-reglages`). Le logo est l'icône du serveur Discord, sauf si un admin en choisit un autre dans la bibliothèque. Les polices de `public/polices/` sont sous licence OFL.

Les évènements sont dans Netlify Blobs (magasins `discord-evenements`, `discord-evenements-brouillons`, `discord-evenements-images`, `discord-evenements-onglet` et `discord-evenements-inscrits`, ce dernier avec l'ID et le pseudo Discord des inscrits, et leurs réponses aux questions).

**Envoyer un MP**, sur la page d'un évènement publié, écrit aux participants, à la liste d'attente ou aux deux, avec le compte du bot : un rappel, ou un message personnalisé signé du nom de l'expéditeur (`netlify/functions/messages.mjs`). Le navigateur envoie par groupes de 5 et montre qui n'a pas pu être joint : la page doit rester ouverte jusqu'à la fin.

Le bouton × à côté d'un inscrit le retire (`netlify/functions/retraits.mjs`). Le bot lui écrit, reprend le rôle Discord de l'évènement et propose la place à la liste d'attente. La personne peut se réinscrire.

### Sondages

`/sondages` est ouverte aux mêmes personnes que les évènements : les admins et les rôles cochés dans **Gérer le serveur > Rôles**. Un sondage a une question, de 2 à 10 réponses, une image facultative, une date de publication et une date de fin. Il est publié avec le compte du bot dans le salon choisi dans **Gérer le serveur > Canaux** (magasin `discord-salon-sondages`). Sans date de publication, il reste un brouillon jusqu'à **Publier maintenant** ; avec une date, `publier-evenements` le publie au passage suivant (toutes les 5 minutes). Une fois publié, seule sa date de fin change ; on peut aussi le terminer ou l'annuler. La page range les sondages par état : en cours, programmés, brouillons, terminés, annulés. Seul un brouillon se supprime.

On vote dans Discord avec les réactions 🇦, 🇧, 🇨…, autant qu'on veut. Le bot du NAS les compte (`bot/sondages.py`) : la carte montre tout de suite les votes et les pseudos, et le site les reçoit dans la minute (`/api/bot/sondages`). Les pourcentages sont ceux des votants, leur total peut donc dépasser 100 %. Après la fin, la carte garde les résultats et les réactions ne comptent plus. La carte est écrite par `netlify/functions/_lib/sondages.mjs` et `bot/sondages.py`, un test compare les deux. Le bot a besoin de « Ajouter des réactions » et « Voir les anciens messages ».

Les sondages sont dans les magasins `discord-sondages`, `discord-sondages-votes` (ID et pseudo Discord des votants) et `discord-sondages-suivis` (ceux à publier ou à compter).

### Secret Santa

`/secret-santa` est ouverte à tous les membres du serveur. Ceux qui gèrent les évènements créent un Secret Santa (règles, budget, fin des inscriptions, jour de l'échange) ; le bot l'annonce dans le salon choisi dans **Gérer le serveur > Canaux** (magasin `discord-salon-secret-santa`), avec un bouton vers le site. Chacun s'y inscrit et peut écrire ses idées cadeaux. Un organisateur ajoute des exclusions si besoin, puis fait le tirage : le bot écrit à chacun en privé, avec le compte du bot, sans le NAS.

Le tirage est secret, même pour les admins :

- il est dans un magasin à part (`discord-secret-santa-tirages`), comme les idées cadeaux (`discord-secret-santa-souhaits`). L'API ne donne à chacun que sa ligne, et rien n'en est écrit dans les journaux ;
- il faut au moins 4 participants, et chacun doit garder 3 personnes possibles : sinon, des exclusions bien choisies feraient deviner le tirage ;
- dans le message privé, le nom est ajouté après le texte que les admins peuvent changer. Il n'y a pas de variable pour lui : elle pourrait être glissée dans un lien ;
- si quelqu'un est retiré après le tirage, celui qui lui offrait un cadeau est prévenu, et la réponse ne dit pas qui c'est.

Seul le propriétaire du site (`OWNER_DISCORD_ID`) peut l'afficher. S'il participe, la ligne de celui qui lui offre un cadeau est cachée avec quelques autres prises au hasard, pour qu'il ne la devine pas par élimination (`netlify/functions/_lib/tirage.mjs`). Il ne doit pas ouvrir ce magasin dans l'interface de Netlify : tout y est lisible.

`battlenet-purge` efface le tirage et les idées 60 jours après l'échange, et le reste après un an. Une annulation les efface tout de suite.

### Messages du bot

Dans **Gérer le serveur > Messages**, les admins changent le texte de chaque message envoyé dans les salons, dans le fil d'un évènement ou en privé, avec des variables (`{titre}`, `{date}`…), un aperçu et un retour au modèle d'origine. Les textes d'origine et leurs variables sont dans `bot/messages.json`, lu par le site et par le bot : pour ajouter un message, on commence là. Le magasin `discord-textes` ne garde que les textes changés, par serveur ; le bot les reçoit avec chaque évènement et en garde une copie. Une ligne dont une variable est vide n'est pas envoyée (`public/textes-commun.js`, même règle dans `bot/textes.py`). Les mentions, les boutons et les courtes réponses visibles d'une seule personne ne se changent pas.

### Anniversaires

Chacun peut donner son jour et son mois de naissance sur l'accueil, l'année en option (`netlify/functions/anniversaire.mjs`, magasin `anniversaires`). Lui seul voit cette date sur le site, et il peut l'effacer. Le bot la souhaite, avec une mention, dans le salon choisi par les admins dans **Gérer le serveur > Canaux** (magasin `discord-salon-anniversaires`) ; sans salon, rien n'est envoyé. Le texte se change dans **Gérer le serveur > Messages** ; la ligne de l'âge disparaît si l'année n'est pas donnée.

`souhaiter-anniversaires` envoie le message à 00 h 05 dans le fuseau du serveur, avec le compte du bot : le NAS n'intervient pas. Elle repasse tous les quarts d'heure jusqu'à la fin de la journée, pour rattraper un échec ou une date donnée le jour même. Elle vérifie que la personne est encore sur le serveur, et ne la fête pas deux fois en 30 jours. Un 29 février est fêté le 28 les années sans 29. `battlenet-purge` efface la date de ceux qui n'ont plus de compte sur le site et que le bot n'a pas fêtés depuis 400 jours.

### Partager un élément

Sur la fiche d'une monture, d'une mascotte, d'un jouet ou d'une décoration, les admins du serveur ont un bouton **Partager sur Discord**. La fenêtre propose le message de base du serveur, avec des variables (`{nom}`, `{source}`, `{taux}`, `{possesseurs}`, `{joueurs}`…) et un aperçu. Les changements ne valent que pour ce partage, sauf avec **Enregistrer comme message de base**. Ce message se change aussi dans **Gérer le serveur > Messages**. Une ligne dont une variable est vide n'est pas envoyée.

Sur la page des hauts faits, chaque ligne a le même bouton pour les admins, avec un message de base à part et ses variables (`{description}`, `{categorie}`, `{points}`, `{recompense}`…).

### Partages des joueurs

Tous les membres du serveur peuvent partager leurs 5 derniers hauts faits depuis le résumé de `/hauts-faits`. Le site fabrique une image (`netlify/functions/_lib/image-hauts-faits.mjs`, avec `sharp`) et la poste dans le salon que les admins choisissent dans **Gérer le serveur > Canaux**. Sans salon choisi, le joueur peut seulement télécharger l'image. Le joueur ne choisit pas le texte du message, réglé par les admins dans **Gérer le serveur > Messages**, et il faut attendre deux minutes entre deux partages.

Aucune nouvelle redirection à ajouter dans le portail Discord : on réutilise `/api/auth/callback`.

## Liaison Battle.net

La connexion au site reste Discord uniquement. Une fois connecté, chacun peut relier son compte Battle.net pour récupérer son BattleTag et ses données World of Warcraft : personnages (niveau, classe, spé, niveau d'objet, royaume, guilde), montures, jouets, mascottes, décorations de logis et hauts faits terminés.

L'API ne donne les hauts faits que par personnage : on garde ceux du personnage qui a le plus de points.

Les pages `/personnages`, `/mascottes`, `/jouets`, `/montures` et `/housing` partagent `public/wow.html`. Les « pas obtenus » sont le catalogue du jeu moins la collection du joueur.

### Catalogue du jeu (`public/data/`)

`mounts.json`, `toys.json`, `pets.json`, `decor.json` et `achievements.json` contiennent tout ce qui existe dans le jeu, avec le moyen d'obtention. Les pages lisent ces fichiers, sans appel à Blizzard. `images/` contient les images des montures et des mascottes, recadrées et réduites, `images/objets/` les icônes des jouets et des décorations, et `images/hauts-faits/` celles des hauts faits ; seules celles qui manquent sont téléchargées.

Le workflow GitHub **Mettre à jour les données WoW** vérifie chaque matin vers 3 h (heure de Bruxelles) si un nouveau patch est sorti, en comparant la version donnée par Blizzard à celle de `patch.json`. Si oui, il relit tout et enregistre les fichiers dans le dépôt, ce qui redéploie le site. Pour tout relire sans attendre, on peut le lancer à la main dans l'onglet **Actions**. Il lui faut deux secrets dans **Settings > Secrets and variables > Actions** : `BATTLENET_CLIENT_ID` et `BATTLENET_CLIENT_SECRET`, les mêmes que sur Netlify.

### Hauts faits

`/hauts-faits` (`public/hauts-faits.html`) s'ouvre sur un résumé : les derniers hauts faits obtenus et la progression par catégorie. Le menu suit les catégories et l'ordre du jeu ; la catégorie choisie est dans l'adresse (`#donjons-et-raids/raids-de-legion`). Comme dans le jeu, « Tours de force » et « Héritage » ne comptent pas dans le total. La description, les points, la récompense et l'icône viennent de `achievements.json`.

Une carte s'ouvre pour montrer ses étapes : listes, compteurs, hauts faits à réaliser. Elles sont dans `etapes.json`, préparé par `scripts/etapes.mjs` et lu à la première ouverture. La progression vient du personnage lu ; une étape qui est un haut fait suit la liste des hauts faits obtenus, et tout est coché quand le haut fait est obtenu, même par un autre personnage.

### Housing

`/housing` liste les décorations de logis (`decor.json`). Pour elles, Blizzard ne cite que les hauts faits, quêtes et recettes : le reste est « Non précisé », à compléter dans les fiches. La liste du joueur vient de la collection du compte ou, si Blizzard ne la donne pas, de celle du personnage principal.

### Fiches et corrections

Chaque monture, mascotte, jouet et décoration a sa fiche (`/montures/6`), partagée par `public/fiche.html`. Le propriétaire du site (`OWNER_DISCORD_ID`) y corrige le moyen d'obtention (existant ou nouvelle catégorie), le détail et les extensions, et peut archiver l'élément : il sort alors des listes et des totaux pour tout le monde, et reste visible pour le propriétaire dans le sous-menu « Archivés ». Le serveur refuse les modifications de tout autre compte.

Les corrections sont dans Netlify Blobs (magasin `corrections`), à part de `public/data/` : la mise à jour du catalogue ne les efface pas. Les extensions proposées sont dans `public/extensions.js`.

### Taux d'obtention

Les cartes et les fiches montrent quelle part des joueurs du serveur Discord choisi (« Changer de serveur ») possède l'élément. Seuls comptent les membres qui se sont connectés au site et ont relié Battle.net, avec leur collection à la dernière actualisation. L'API ne renvoie que des nombres, jamais de nom, et seulement pour un serveur de la session.

Pour savoir qui est sur quel serveur, la connexion Discord enregistre les ID des serveurs de l'utilisateur dans Netlify Blobs (magasin `discord-membres`). `battlenet-purge` efface cette liste après 7 jours si aucun compte Battle.net n'est relié.

### Compte créé à l'inscription

Quand un membre s'inscrit à un évènement dans Discord, le bot demande au site de créer son compte (`/api/bot/comptes/:membre`, magasin `comptes` : ID Discord, pseudo et dates). Ce compte ne donne aucun accès sans connexion Discord. Si Battle.net n'est pas relié, le bot le propose une seule fois, dans le message de confirmation. Le bouton mène à `/api/battlenet/connect`, qui fait d'abord passer par Discord si besoin. Une connexion au site crée aussi ce compte. `battlenet-purge` l'efface après un an sans connexion ni inscription.

### Créer le client Battle.net

1. Sur https://develop.battle.net/access/clients, crée un client.
2. Dans **Redirect URLs**, ajoute `https://TON-SITE.netlify.app/api/battlenet/callback` (et `http://localhost:8888/api/battlenet/callback` pour le dev local).
3. Mets le Client ID et le Client Secret dans les variables Netlify, puis redéploie.

Les données sont rangées dans Netlify Blobs sous l'ID Discord et visibles seulement par leur propriétaire. Les autres ne voient que les taux d'obtention, sans nom, et les organisateurs d'un évènement le personnage que l'inscrit a choisi d'y amener. Le token Battle.net n'est pas conservé : « Actualiser » repasse par Battle.net. Blizzard impose de rafraîchir ou d'effacer les données de joueur sous 30 jours : `battlenet-purge` efface chaque jour les comptes non actualisés depuis 29 jours.

`battlenet-rappels` prévient avant : 5 jours, 3 jours et 1 jour avant l'effacement, le bot écrit en privé au membre avec un bouton **Actualiser Battle.net**. La fonction passe chaque soir à 17 h, 18 h et 19 h UTC ; les deux derniers passages ne servent qu'à rattraper un échec, et le magasin `battlenet-rappels` retient ce qui est déjà envoyé. Le texte se change dans **Gérer le serveur > Messages**. Il faut `DISCORD_BOT_TOKEN`, et que le membre partage un serveur avec le bot.

## Dev local

```
cp .env.example .env   # puis remplis les valeurs
netlify dev            # http://localhost:8888
```

## Suite

L'utilisateur connecté (`id` Discord, pseudo, avatar) est disponible côté serveur via `getUser(req)` dans `netlify/functions/_lib/session.mjs`. C'est la base pour ajouter l'espace membre, l'espace admin (par exemple une liste d'ID Discord admins) et une base de données plus tard.
