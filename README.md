# Appli communauté : connexion Discord uniquement

Site Netlify minimal. La seule façon de se connecter est Discord (OAuth2).
Aucune dépendance, aucune base de données : la session est un cookie signé (HttpOnly, 7 jours).

## Contenu

- `public/` : la page (HTML, CSS, JS)
- `netlify/functions/` : 4 routes
  - `/api/auth/login` : redirige vers Discord
  - `/api/auth/callback` : retour de Discord, crée la session
  - `/api/auth/logout` : déconnexion (POST)
  - `/api/me` : renvoie l'utilisateur connecté (ou 401), avec ses serveurs gérés et `isAdmin`
  - `/api/admin/connect-webhook` : un admin connecte un serveur Discord et choisit un salon, Discord crée un webhook
  - `/api/admin/webhooks` : liste, renomme, teste et supprime les webhooks des serveurs que l'utilisateur gère
- `public/admin.html` : l'espace admin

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

Redéploie après les avoir ajoutées.

## Espace admin : webhooks Discord

Chaque utilisateur a son propre espace admin, limité aux serveurs Discord qu'il gère (propriétaire, Administrateur ou « Gérer les webhooks »). Les webhooks d'un serveur sont visibles par tous ceux qui gèrent ce serveur, et par personne d'autre.

1. Connecte-toi sur le site : si tu gères au moins un serveur, un bouton **Espace admin** apparaît.
2. Les droits sont revérifiés chez Discord à chaque ajout de webhook ; pour les autres actions, c'est la liste lue à la connexion qui compte (déconnecte-toi ou « Actualiser la liste » après un changement de droits).
3. La section **Mes serveurs** liste les serveurs dont tu es propriétaire, admin, ou où tu peux gérer les webhooks (lue à la connexion grâce au scope `guilds`, 20 max ; « Actualiser la liste » la relit). Clique **Connecter un salon** sur un serveur, puis choisis le salon dans la fenêtre Discord.
4. Le webhook apparaît dans la liste : tu peux lui donner un nom, envoyer un message de test, ou le supprimer (il est aussi supprimé sur Discord).

Aucune nouvelle redirection à ajouter dans le portail Discord : on réutilise `/api/auth/callback`.

## Dev local

```
cp .env.example .env   # puis remplis les valeurs
netlify dev            # http://localhost:8888
```

## Suite

L'utilisateur connecté (`id` Discord, pseudo, avatar) est disponible côté serveur via `getUser(req)` dans `netlify/functions/_lib/session.mjs`. C'est la base pour ajouter l'espace membre, l'espace admin (par exemple une liste d'ID Discord admins) et une base de données plus tard.
