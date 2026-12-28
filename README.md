# Appli communauté : connexion Discord uniquement

Site Netlify minimal. La seule façon de se connecter est Discord (OAuth2).
Aucune dépendance, aucune base de données : la session est un cookie signé (HttpOnly, 7 jours).

## Contenu

- `public/` : la page (HTML, CSS, JS)
- `netlify/functions/` : les routes
  - `/api/auth/login` : redirige vers Discord (scopes `identify guilds`)
  - `/api/auth/callback` : retour de Discord, crée la session avec la liste des serveurs utiles
  - `/api/auth/logout` : déconnexion (POST)
  - `/api/me` : renvoie l'utilisateur connecté et ses serveurs (ou 401)
  - `/api/admin/connect-webhook` : un admin connecte un salon d'un serveur, Discord crée un webhook
  - `/api/webhooks` : salons connectés d'un serveur ; les admins du serveur peuvent renommer, poster, supprimer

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
| `DISCORD_BOT_TOKEN` | optionnel : le token du bot de l'appli (portail Discord > **Bot** > **Reset Token**), pour afficher le nom des salons |

Redéploie après les avoir ajoutées.

## Espace membre et rôles

Après la connexion, on arrive directement sur l'espace. La navbar permet de changer de serveur. On y trouve :

- les serveurs que l'utilisateur **gère** (propriétaire, Administrateur ou « Gérer les webhooks ») : rôle **admin**, il peut éditer ;
- les serveurs où l'appli est **active** (au moins un salon connecté) et dont il est membre : rôle **membre**, lecture seule.

La liste est lue chez Discord à la connexion et gardée dans la session (25 serveurs max). « Actualiser mes serveurs » la relit. Les droits sont revérifiés chez Discord à chaque connexion de salon.

### Nom des salons

Un webhook Discord ne donne que l'ID de son salon. Pour afficher le nom (`#annonces`), le site lit le salon avec le bot de l'appli : mets `DISCORD_BOT_TOKEN` sur Netlify, puis invite le bot sur chaque serveur avec le bouton **Inviter le bot** (permission « Voir les salons » seulement). Sans bot, le site affiche l'ID, et l'admin peut toujours donner un nom au salon avec **Renommer**.

Aucune nouvelle redirection à ajouter dans le portail Discord : on réutilise `/api/auth/callback`.

## Dev local

```
cp .env.example .env   # puis remplis les valeurs
netlify dev            # http://localhost:8888
```

## Suite

L'utilisateur connecté (`id` Discord, pseudo, avatar) est disponible côté serveur via `getUser(req)` dans `netlify/functions/_lib/session.mjs`. C'est la base pour ajouter l'espace membre, l'espace admin (par exemple une liste d'ID Discord admins) et une base de données plus tard.
