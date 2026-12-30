// Code partagé par les pages : notifications, appels API, navbar (pages, menu du profil,
// changement de serveur, boutons Battle.net) et chargement de l'utilisateur.
export const $ = (id) => document.getElementById(id);

const messages = {
  connexion_annulee: "Connexion annulée.",
  etat_invalide: "La connexion a expiré, réessaie.",
  echange_token: "Discord a refusé la connexion. Réessaie.",
  config: "Le site n'est pas configuré (variables Discord manquantes).",
  profil_discord: "Impossible de lire ton profil Discord.",
  autre_compte: "Autorise avec le même compte Discord que celui connecté au site.",
  serveur_non_gere: "Tu dois être propriétaire, admin, ou avoir le droit « Gérer les webhooks » sur ce serveur.",
  serveur_inconnu: "Ce serveur n'est pas dans ta liste. Actualise tes serveurs.",
  webhook_absent: "Discord n'a pas renvoyé de webhook.",
  message_vide: "Le message est vide.",
  message_trop_long: "Le message dépasse 2000 caractères.",
  webhook_supprime_sur_discord: "Ce salon a été déconnecté sur Discord. Supprime-le ici et reconnecte-le.",
  introuvable: "Ce salon n'existe plus, ou tu n'as pas le droit de le modifier.",
  battlenet_non_relie: "Ton compte Battle.net n'est plus relié. Recharge la page.",
  catalogue_indisponible: "Le catalogue du jeu est indisponible : seuls tes éléments obtenus sont affichés.",
  corrections_indisponibles: "Les corrections du site sont indisponibles : les valeurs de Blizzard sont affichées.",
  taux_indisponible: "Les taux d'obtention sont indisponibles pour le moment.",
  element_introuvable: "Cet élément n'existe pas.",
  reserve_proprietaire: "Seul le propriétaire du site peut modifier cette fiche.",
  detail_trop_long: "Le détail dépasse 2000 caractères.",
  categorie_invalide: "Ce moyen d'obtention n'est pas valable. Choisis-en un autre ou change son nom.",
  evenements_reserves: "Seuls les admins du serveur et les rôles qu'ils ont choisis peuvent gérer les évènements.",
  evenements_indisponibles: "Les évènements sont indisponibles pour le moment.",
  evenement_sans_titre: "Donne un titre à l'évènement.",
  evenement_trop_long: "Le titre ou la description est trop long.",
  evenement_date: "Choisis une date et une heure.",
  mp_vide: "Écris ton message.",
  mp_trop_long: "Le message est trop long.",
  mp_invalide: "Ce message n'a pas pu être envoyé. Recharge la page.",
  evenement_fin: "Choisis une heure de fin. Si tu ne vois pas ce champ, recharge la page.",
  evenement_passe: "Cette date est déjà passée.",
  evenement_salon: "Le bot ne peut pas publier dans ce salon. Choisis-en un autre.",
  salon_a_choisir: "Aucun salon utilisable pour les évènements. Un admin doit en choisir un dans « Gérer le serveur ».",
  evenement_places: "Le maximum doit être un nombre entre 1 et 500. Laisse vide pour ne pas limiter.",
  evenement_questions: "Ce paramétrage avancé n'est pas valable. Recharge la page.",
  evenement_quotas: "Les places par rôle sont des nombres entre 0 et 500, avec au moins une place en tout.",
  evenement_ordre: "Cet ordre n'est pas valable. Recharge la page.",
  planning_invalide: "Ce planning n'est pas valable. Recharge la page.",
  planning_sans_salon: "Le salon du planning n'est pas choisi. Un admin le choisit dans « Gérer le serveur », onglet Canaux.",
  planning_permission: "Le bot ne peut pas envoyer d'image dans le salon du planning. Donne-lui « Voir le salon », « Envoyer des messages » et « Joindre des fichiers » dans Discord.",
  image_invalide: "Ce fichier n'est pas une image que Discord sait afficher (JPEG, PNG, GIF ou WebP).",
  image_trop_lourde: "Cette image dépasse 4 Mo.",
  image_introuvable: "Cette image n'est plus dans la bibliothèque.",
  bibliotheque_pleine: "La bibliothèque est pleine (200 images). Supprimes-en avant d'en ajouter.",
  bibliotheque_indisponible: "La bibliothèque d'images est indisponible pour le moment.",
  droits_reserves: "Seuls les admins du serveur peuvent changer ce réglage.",
  roles_indisponibles: "Discord ne répond pas, ou le bot n'est pas sur ce serveur. Réessaie dans un instant.",
  role_inconnu: "Un de ces rôles n'existe plus. Recharge la page.",
  organisateur_introuvable: "Un des organisateurs n'a pas été trouvé sur ce serveur Discord. Retire-le ou réessaie.",
  organisateurs_trop: "Il ne peut pas y avoir plus de 10 organisateurs.",
  membres_indisponibles: "Discord ne répond pas : la recherche de membres est impossible pour le moment.",
  modele_moment: "Le jour ou l'heure du modèle n'est pas valable.",
  modele_introuvable: "Ce modèle n'existe plus.",
  modeles_pleins: "Il y a déjà 50 modèles. Supprimes-en un avant d'en ajouter.",
  modeles_indisponibles: "Les modèles d'évènement sont indisponibles pour le moment.",
  modele_sans_image: "Le modèle n'a pas pu être enregistré avec son image. Réessaie.",
  image_modele: "Évènement enregistré, mais son image n'a pas pu être ajoutée. Ajoute-la dans l'onglet « Images ».",
  image_a_verifier: "Une image ou une icône du modèle n'est plus dans la bibliothèque : vérifie le jour et le titre écrits sur l'image.",
  evenement_change: "Cet évènement vient d'être modifié par quelqu'un d'autre. Recharge la page.",
  semaine_reservee: "Seuls les admins du serveur peuvent choisir ces jours.",
  texte_vide: "Écris un texte, ou remets le modèle d'origine.",
  texte_trop_long: "Le texte est trop long.",
  texte_variable: "Une variable entre accolades n'existe pas pour ce message. Utilise les boutons.",
  texte_requise: "Garde la variable {message} : sans elle, le message écrit à la main ne partirait pas.",
  texte_inconnu: "Ce message n'existe plus. Recharge la page.",
  texte_occupe: "Quelqu'un d'autre enregistre en même temps. Réessaie.",
  fuseau_inconnu: "Choisis un fuseau horaire dans la liste.",
  fuseau_indisponible: "Le fuseau horaire du serveur n'a pas pu être lu : les heures affichées sont celles de Bruxelles-Paris. Recharge la page.",
  semaine_jours: "Choisis un premier et un dernier jour.",
  publication_date: "La date de publication n'est pas valable.",
  publication_passee: "Cette date de publication est déjà passée.",
  publication_tardive: "La publication doit être avant le début de l'évènement.",
  publication_en_cours: "Cet évènement est en cours de publication. Recharge la page dans une minute.",
  deja_publie: "Cet évènement vient d'être publié. Recharge la page.",
  organisation_change: "Quelqu'un d'autre vient d'enregistrer. Rien n'a été écrasé.",
  organisation_longue: "Le texte dépasse 20 000 caractères.",
  organisation_brouillon: "Publie d'abord l'évènement.",
  groupes_invalides: "Ces groupes ne sont pas valables. Recharge la page.",
  feedback_tot: "Le feedback s'écrit une fois l'évènement terminé.",
  retrait_parti: "Cette personne n'est déjà plus inscrite.",
  retrait_bot_ancien: "Le bot du NAS doit d'abord être mis à jour pour pouvoir retirer quelqu'un.",
  inscription_absente: "Tu n'es plus inscrit à cet évènement. Recharge la page.",
  inscription_fermee: "Cet évènement est terminé ou annulé.",
  inscription_changee: "Ton inscription a changé dans Discord. Recharge la page.",
  personnage_inconnu: "Ce personnage n'est plus dans ton compte Battle.net. Actualise tes données, puis recharge la page.",
  personnage_invalide: "Écris le nom du personnage (2 à 12 lettres) et son royaume, comme dans le jeu.",
  personnage_pris: "Tu viens déjà avec ce personnage à cet évènement. Choisis-en un autre.",
  evenement_ferme: "Cet évènement est déjà commencé ou annulé.",
  evenement_introuvable: "Cet évènement n'existe pas.",
  evenement_supprime: "Le message a été supprimé dans Discord : l'évènement est annulé.",
  sondages_reserves: "Seuls les admins du serveur et les rôles qu'ils ont choisis peuvent gérer les sondages.",
  sondages_indisponibles: "Les sondages sont indisponibles pour le moment.",
  sondage_sans_question: "Écris une question.",
  sondage_options: "Il faut entre 2 et 10 réponses.",
  sondage_trop_long: "La question ou une réponse est trop longue.",
  sondage_date: "Une des dates n'est pas valable.",
  sondage_passe: "Une des dates est déjà passée.",
  sondage_sans_fin: "Choisis la date de fin du vote.",
  sondage_fin_passee: "La date de fin est déjà passée.",
  sondage_fin_avant: "La fin du vote doit être après la publication.",
  sondage_introuvable: "Ce sondage n'existe pas.",
  sondage_change: "Ce sondage vient de changer. Recharge la page.",
  sondage_publie: "Ce sondage est déjà publié : seule sa date de fin peut changer.",
  sondage_ferme: "Ce sondage est terminé ou annulé.",
  sondage_supprime: "Le message a été supprimé dans Discord : le sondage est annulé.",
  sondage_sans_salon: "Le salon des sondages n'est pas choisi, ou le bot ne peut plus y écrire. Un admin le choisit dans « Gérer le serveur », onglet Canaux.",
  sondage_permission: "Le bot ne peut pas mettre de réactions dans ce salon. Donne-lui « Ajouter des réactions » et « Voir les anciens messages » dans Discord.",
  santa_membres: "Ce Secret Santa est réservé aux membres du serveur. Si tu viens d'arriver, actualise tes serveurs.",
  santa_reserve: "Seuls les admins du serveur et les rôles qu'ils ont choisis peuvent organiser le Secret Santa.",
  santa_secret: "Le tirage est secret.",
  santa_introuvable: "Ce Secret Santa n'existe pas.",
  santa_indisponible: "Le Secret Santa est indisponible pour le moment.",
  santa_sans_titre: "Donne un titre au Secret Santa.",
  santa_trop_long: "Un des textes est trop long.",
  santa_dates: "Choisis la fin des inscriptions et le jour de l'échange.",
  santa_fin_passee: "La fin des inscriptions est déjà passée.",
  santa_echange_avant: "L'échange des cadeaux doit être après la fin des inscriptions.",
  santa_occupe: "Quelqu'un d'autre fait un changement en même temps. Réessaie.",
  santa_ferme: "Les inscriptions sont fermées.",
  santa_complet: "Ce Secret Santa est complet (200 personnes).",
  santa_deja_tire: "Le tirage est déjà fait. Demande à l'organisation si tu ne peux plus participer.",
  santa_sans_tirage: "Il n'y a pas de tirage. Recharge la page.",
  santa_trop_peu: "Il faut au moins 4 participants. À trois, chacun devinerait tout le tirage.",
  santa_retrait_peu: "Il ne resterait pas assez de monde pour garder le secret. Rouvre plutôt les inscriptions, puis refais le tirage.",
  santa_exclusions: "Il y a trop d'exclusions pour le nombre de participants : le tirage se devinerait. Chacun doit garder au moins 3 personnes possibles.",
  santa_exclusion_inconnue: "Une de ces personnes n'est plus inscrite. Recharge la page.",
  santa_paire: "Choisis deux personnes différentes.",
  santa_parti: "Cette personne n'est déjà plus inscrite.",
  santa_mp: "Discord n'a pas accepté tous les messages. Attends un peu, puis envoie ceux qui restent.",
  santa_sans_salon: "Le salon du Secret Santa n'est pas choisi, ou le bot ne peut plus y écrire. Un admin le choisit dans « Gérer le serveur », onglet Canaux.",
  santa_deja_annonce: "L'annonce est déjà publiée.",
  bot_non_configure: "Le bot n'est pas configuré sur le site.",
  bot_jeton: "Discord refuse le jeton du bot enregistré sur Netlify.",
  bot_absent: "Le bot n'est pas sur ce serveur.",
  bot_erreur: "Discord ne répond pas. Réessaie dans un instant.",
  bot_sans_acces: "Le bot n'a plus accès à ce salon.",
  partage_reserve: "Seuls les admins du serveur peuvent partager sur Discord.",
  partage_vide: "Écris au moins un titre ou un message.",
  etapes_indisponibles: "Les étapes sont indisponibles pour le moment.",
  partage_ferme: "Les admins de ce serveur n'ont pas encore choisi de salon pour les partages des joueurs.",
  partage_trop_rapide: "Tu viens de partager. Attends deux minutes avant de recommencer.",
  haut_fait_a_choisir: "Choisis au moins un de tes derniers hauts faits. Si tu viens d'actualiser, recharge la page.",
  partage_trop_long: "Le message est trop long pour Discord.",
  anniversaire_invalide: "Cette date n'existe pas, ou l'année n'est pas possible.",
  battlenet_annule: "Liaison Battle.net annulée.",
  battlenet_config: "La liaison Battle.net n'est pas encore configurée sur le site.",
  battlenet_token: "Battle.net a refusé la connexion. Réessaie.",
  battlenet_acces_wow: "Autorise l'accès à ton profil World of Warcraft sur l'écran Battle.net, puis réessaie.",
  battlenet_profil: "Impossible de lire ton compte Battle.net. Réessaie.",
  battlenet_wow: "Impossible de lire tes données World of Warcraft. Réessaie.",
};
const succes = { santa_ouvert: "Inscriptions ouvertes, annonce publiée dans Discord.", sondage_supprime: "Brouillon supprimé.", webhook_ajoute: "Salon connecté.", battlenet_relie: "Compte Battle.net relié.", evenement_publie: "Évènement publié dans Discord.", brouillon_cree: "Brouillon enregistré. Il n'est pas encore dans Discord.", brouillon_supprime: "Brouillon supprimé.", modele_cree: "Modèle enregistré. Tu peux lui ajouter une image." };

// Notification en bas à droite, qui disparaît seule (les erreurs restent un peu plus longtemps).
// Le délai est suspendu tant que la souris ou le focus est dessus.
export function afficher(type, texte) {
  const toast = $("modele-toast").content.firstElementChild.cloneNode(true);
  toast.classList.add(type);
  toast.querySelector("span").textContent = texte;
  let minuterie;
  const attendre = () => {
    clearTimeout(minuterie);
    minuterie = setTimeout(() => toast.remove(), type === "erreur" ? 8000 : 4000);
  };
  const suspendre = () => clearTimeout(minuterie);
  toast.addEventListener("mouseenter", suspendre);
  toast.addEventListener("mouseleave", attendre);
  toast.addEventListener("focusin", suspendre);
  toast.addEventListener("focusout", attendre);
  toast.querySelector("button").addEventListener("click", () => { suspendre(); toast.remove(); });
  $("toasts").append(toast);
  while ($("toasts").children.length > 3) $("toasts").firstElementChild.remove();
  attendre();
}
export const texteErreur = (code) => messages[code] || `Erreur (${code}).`;
export const erreur = (code, detail) =>
  afficher("erreur", texteErreur(code) + (detail ? ` (code : ${detail})` : ""));

const params = new URLSearchParams(location.search);
if (params.has("erreur")) erreur(params.get("erreur"), params.get("detail"));
if (params.has("ok")) afficher("succes", succes[params.get("ok")] || "C'est fait.");
export const serveurDemande = params.get("serveur");
// Les autres paramètres restent dans l'adresse : la page qui les lit les retrouve si elle est rechargée.
for (const lu of ["erreur", "detail", "ok", "serveur"]) params.delete(lu);
if (location.search) history.replaceState(null, "", location.pathname + (params.size ? `?${params}` : "") + location.hash);

export async function api(path, { method = "GET", body } = {}) {
  const res = await fetch(path, {
    method,
    credentials: "same-origin",
    // Un formulaire avec des fichiers part tel quel, avec son propre type.
    headers: body && !(body instanceof FormData) ? { "Content-Type": "application/json" } : {},
    body: body && !(body instanceof FormData) ? JSON.stringify(body) : body,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `http_${res.status}`), { status: res.status });
  return data;
}

function avatarUrl(u) {
  if (u.avatar) return `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=64`;
  const index = Number((BigInt(u.id) >> 22n) % 6n);
  return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
}
export const iconeServeur = (g, taille = 128) => (g.icon ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png?size=${taille}` : "");
export const estAdmin = (g) => g.admin !== false;

// Navbar, identique sur toutes les pages (texte fixe ; les données sont posées avec textContent).
$("navbar").innerHTML = `
  <a class="marque" href="/">Dashboard</a>
  <nav class="pages" aria-label="Pages">
    <a id="nav-evenements" href="/evenements" hidden>Évènements</a>
    <a id="nav-sondages" href="/sondages" hidden>Sondages</a>
    <a href="/secret-santa">Secret Santa</a>
    <a href="/inscriptions">Mes inscriptions</a>
    <a href="/personnages">Personnages</a>
    <a href="/mascottes">Mascottes</a>
    <a href="/jouets">Jouets</a>
    <a href="/montures">Montures</a>
    <a href="/housing">Housing</a>
    <a href="/hauts-faits">Hauts faits</a>
  </nav>
  <span class="espace"></span>
  <span id="nav-serveur" class="nav-serveur" hidden><img alt="" width="24" height="24"><span></span></span>
  <a id="bnet-relier" class="bouton-nav" href="/api/battlenet/connect" aria-label="Se connecter à Battle.net" hidden>
    <svg width="24" height="24" aria-hidden="true"><use href="#icone-bnet"/></svg> <span class="nom-nav">Se connecter</span>
  </a>
  <button id="bnet-delier" class="bouton-nav" type="button" aria-label="Se déconnecter de Battle.net" hidden>
    <svg width="24" height="24" aria-hidden="true"><use href="#icone-bnet"/></svg> <span class="nom-nav">Se déconnecter</span>
  </button>
  <div id="profil" class="profil">
    <button id="profil-bouton" class="bouton-nav" type="button" aria-label="Mon profil" aria-expanded="false" aria-controls="profil-menu">
      <img id="avatar" class="avatar" alt="" width="32" height="32">
      <span id="nom" class="nom-nav"></span>
      <span aria-hidden="true">▾</span>
    </button>
    <div id="profil-menu" class="profil-menu" hidden>
      <a id="lien-serveur" href="/serveur.html" hidden></a>
      <button id="changer-serveur" type="button" hidden>Changer de serveur</button>
      <form method="post" action="/api/auth/logout">
        <button type="submit">Se déconnecter</button>
      </form>
    </div>
  </div>
  <dialog id="dialogue-serveurs" class="dialogue">
    <form method="dialog" class="dialogue-entete">
      <h2>Changer de serveur</h2>
      <button class="fermer" aria-label="Fermer">×</button>
    </form>
    <ul id="liste-serveurs" class="liste-serveurs"></ul>
    <p class="muted petit">Un serveur manque ? <a href="/api/auth/login">Actualiser mes serveurs</a></p>
  </dialog>`;

// Une fiche (/montures/6) fait partie de sa liste (/montures).
document.querySelector(`#navbar a[href="/${location.pathname.split("/")[1]}"]`)?.setAttribute("aria-current", "page");

// Menu sous l'avatar : se ferme au clic ailleurs ou avec Échap.
function ouvrirProfil(ouvert) {
  $("profil-menu").hidden = !ouvert;
  $("profil-bouton").setAttribute("aria-expanded", ouvert);
}
$("profil-bouton").addEventListener("click", () => ouvrirProfil($("profil-menu").hidden));
document.addEventListener("click", (e) => { if (!$("profil").contains(e.target)) ouvrirProfil(false); });
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || $("profil-menu").hidden) return;
  ouvrirProfil(false);
  $("profil-bouton").focus();
});

// Boutons Battle.net de la navbar. Les pages peuvent écouter l'événement "battlenet" pour se mettre à jour.
export async function etatBattlenet() {
  try {
    const data = await api("/api/battlenet");
    $("bnet-relier").hidden = !data.configured || !!data.account;
    $("bnet-delier").hidden = !data.account;
    document.dispatchEvent(new CustomEvent("battlenet", { detail: data }));
    return data;
  } catch (err) { erreur(err.message); return null; }
}
$("bnet-delier").addEventListener("click", async () => {
  if (!confirm("Te déconnecter de Battle.net ? Tes données World of Warcraft seront effacées du site.")) return;
  try {
    await api("/api/battlenet", { method: "DELETE" });
    await etatBattlenet();
    afficher("succes", "Déconnecté de Battle.net.");
  } catch (err) { erreur(err.message); }
});

const res = await fetch("/api/me", { credentials: "same-origin" }).catch(() => null);
export const user = res && res.ok ? (await res.json()).user : null;
export const guilds = user?.guilds || [];
// Le propriétaire du site est le seul à voir les messages sur le NAS, Netlify ou le jeton du bot. Les autres ont un texte simple.
export const estProprietaire = !!user?.proprietaire;
export const BOT_INDISPONIBLE = "Le bot n'est pas disponible pour le moment. Préviens le propriétaire du site.";
if (!estProprietaire) messages.bot_jeton = messages.bot_non_configure = BOT_INDISPONIBLE;

// Serveur courant : celui demandé dans l'URL, sinon le dernier choisi, sinon le premier.
export const serveur = [serveurDemande, localStorage.getItem("serveur")]
  .map((id) => guilds.find((g) => g.id === id)).find(Boolean) || guilds[0] || null;

// Peut-il gérer les évènements du serveur courant ? Un admin toujours, un membre s'il a un des rôles choisis par les admins.
export const gereEvenements = !user || !serveur ? Promise.resolve(false) : estAdmin(serveur) ? Promise.resolve(true)
  : api(`/api/droits/${serveur.id}`).then((d) => d.evenements, () => false);

if (user && !user.guilds) {
  // Session d'avant la liste des serveurs : on relance la connexion pour la charger.
  location.href = "/api/auth/login";
} else if (user) {
  document.body.classList.add("app");
  $("navbar").hidden = false;
  $("nom").textContent = user.name;
  $("profil-bouton").setAttribute("aria-label", `Profil de ${user.name}`);
  $("avatar").src = avatarUrl(user);

  if (serveur) {
    localStorage.setItem("serveur", serveur.id);
    const [icone, nom] = $("nav-serveur").children;
    icone.hidden = !serveur.icon;
    if (serveur.icon) icone.src = iconeServeur(serveur, 64);
    nom.textContent = serveur.name;
    $("nav-serveur").title = `Serveur : ${serveur.name}`;
    $("nav-serveur").hidden = false;
    gereEvenements.then((oui) => { $("nav-evenements").hidden = $("nav-sondages").hidden = !oui; });
    $("lien-serveur").textContent = estAdmin(serveur) ? "Gérer le serveur" : "Voir le serveur";
    $("lien-serveur").hidden = location.pathname === "/serveur.html";
  }

  // « Changer de serveur » : liste des serveurs dans une fenêtre, la page se recharge sur le serveur choisi.
  $("changer-serveur").hidden = guilds.length < 2;
  $("changer-serveur").addEventListener("click", () => {
    ouvrirProfil(false);
    $("liste-serveurs").replaceChildren(...guilds.map((g) => {
      const li = document.createElement("li");
      const bouton = document.createElement("button");
      bouton.type = "button";
      bouton.className = "choix" + (g.id === serveur?.id ? " actuel" : "");
      if (g.id === serveur?.id) bouton.setAttribute("aria-current", "true");
      const img = document.createElement("img");
      img.alt = ""; img.width = img.height = 32; img.className = "avatar";
      if (g.icon) img.src = iconeServeur(g, 64); else img.classList.add("sans-icone");
      const nom = document.createElement("span");
      nom.className = "nom-choix";
      nom.textContent = g.name;
      const role = document.createElement("span");
      role.className = "badge" + (estAdmin(g) ? " badge-admin" : "");
      role.textContent = estAdmin(g) ? "Admin" : "Membre";
      bouton.append(img, nom, role);
      bouton.addEventListener("click", () => {
        localStorage.setItem("serveur", g.id);
        location.reload();
      });
      li.append(bouton);
      return li;
    }));
    $("dialogue-serveurs").showModal();
  });

  etatBattlenet();
}
