const $ = (id) => document.getElementById(id);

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
  battlenet_annule: "Liaison Battle.net annulée.",
  battlenet_config: "La liaison Battle.net n'est pas encore configurée sur le site.",
  battlenet_token: "Battle.net a refusé la connexion. Réessaie.",
  battlenet_acces_wow: "Autorise l'accès à ton profil World of Warcraft sur l'écran Battle.net, puis réessaie.",
  battlenet_profil: "Impossible de lire ton compte Battle.net. Réessaie.",
  battlenet_wow: "Impossible de lire tes données World of Warcraft. Réessaie.",
};
const succes = { webhook_ajoute: "Salon connecté.", battlenet_relie: "Compte Battle.net relié." };

// Notification en bas à droite, qui disparaît seule (les erreurs restent un peu plus longtemps).
// Le délai est suspendu tant que la souris ou le focus est dessus.
function afficher(type, texte) {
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
const erreur = (code, detail) =>
  afficher("erreur", (messages[code] || `Erreur (${code}).`) + (detail ? ` (code : ${detail})` : ""));

const params = new URLSearchParams(location.search);
if (params.has("erreur")) erreur(params.get("erreur"), params.get("detail"));
if (params.has("ok")) afficher("succes", succes[params.get("ok")] || "C'est fait.");
const serveurDemande = params.get("serveur");
if (params.size) history.replaceState(null, "", "/");

async function api(path, { method = "GET", body } = {}) {
  const res = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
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
const iconeServeur = (g) => (g.icon ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png?size=128` : "");
const estAdmin = (g) => g.admin !== false;

// Un salon connecté. L'admin peut le renommer, y poster et le supprimer ; le membre le voit seulement.
function rendu(w, admin) {
  const li = $("modele").content.firstElementChild.cloneNode(true);
  const salon = w.channelName ? `#${w.channelName}` : `Salon ${w.channelId}`;
  const nom = () => w.label || salon;
  li.querySelector(".nom").textContent = nom();
  li.querySelector(".details").textContent =
    `Salon : ${salon} · Connecté par ${w.createdBy?.name || "?"} le ${new Date(w.createdAt).toLocaleDateString("fr-BE")}`;
  if (!admin) {
    li.querySelectorAll(".admin-seul").forEach((el) => el.remove());
    return li;
  }

  const renommer = li.querySelector(".renommer");
  renommer.label.value = w.label || "";
  renommer.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const { webhook } = await api(`/api/webhooks/${w.id}`, { method: "PATCH", body: { label: renommer.label.value } });
      Object.assign(w, webhook);
      li.querySelector(".nom").textContent = nom();
      afficher("succes", "Nom enregistré.");
    } catch (err) { erreur(err.message); }
  });

  const envoyer = li.querySelector(".envoyer");
  envoyer.addEventListener("submit", async (e) => {
    e.preventDefault();
    const bouton = envoyer.querySelector("[type=submit]");
    bouton.disabled = true;
    try {
      await api(`/api/webhooks/${w.id}/send`, { method: "POST", body: { content: envoyer.content.value } });
      envoyer.content.value = "";
      afficher("succes", `Message envoyé dans ${nom()}.`);
    } catch (err) { erreur(err.message); }
    bouton.disabled = false;
  });

  li.querySelector(".supprimer").addEventListener("click", async () => {
    if (!confirm(`Déconnecter « ${nom()} » ? Le webhook sera aussi supprimé sur Discord.`)) return;
    try {
      await api(`/api/webhooks/${w.id}`, { method: "DELETE" });
      li.remove();
      $("vide").hidden = $("liste").children.length > 0;
      afficher("succes", "Salon déconnecté.");
    } catch (err) { erreur(err.message); }
  });
  return li;
}

async function ouvrirServeur(g) {
  localStorage.setItem("serveur", g.id);
  $("serveur").value = g.id;
  const admin = estAdmin(g);
  $("nom-serveur").textContent = g.name;
  $("icone-serveur").src = iconeServeur(g);
  $("icone-serveur").hidden = !g.icon;
  $("role").textContent = admin ? "Admin" : "Membre";
  $("role").className = "badge " + (admin ? "badge-admin" : "");
  $("connecter").hidden = $("aide-admin").hidden = !admin;
  $("connecter").href = `/api/admin/connect-webhook?guild_id=${g.id}`;
  $("liste").replaceChildren();
  $("vide").hidden = true;
  $("bot-absent").hidden = true;
  $("inviter-bot").href = `/api/admin/invite-bot?guild_id=${g.id}`;
  $("vue-serveur").hidden = false;
  try {
    const { webhooks, role, bot } = await api(`/api/webhooks?serveur=${g.id}`);
    if ($("serveur").value !== g.id) return; // l'utilisateur a changé de serveur entre-temps
    $("liste").replaceChildren(...webhooks.map((w) => rendu(w, role === "admin")));
    $("vide").hidden = webhooks.length > 0;
    // Bot configuré mais pas sur ce serveur (ou sans accès à un salon) : l'admin peut l'inviter.
    $("bot-absent").hidden = !(role === "admin" && bot === "absent");
  } catch (err) { erreur(err.message); }
}

// Compte Battle.net de l'utilisateur, indépendant du serveur choisi.
const detailsPerso = (c) => [
  `Niveau ${c.level}`,
  [c.class, c.spec].filter(Boolean).join(" "),
  c.itemLevel && `ilvl ${c.itemLevel}`,
  c.realm,
  c.guild && `<${c.guild}>`,
];
const listesBnet = [
  { type: "characters", titre: "Personnages", details: detailsPerso },
  { type: "mounts", titre: "Montures", details: () => [] },
  { type: "toys", titre: "Jouets", details: () => [] },
  { type: "pets", titre: "Mascottes", details: (p) => [p.level && `Niveau ${p.level}`, p.quality] },
  { type: "achievements", titre: "Hauts faits", details: (h) => [new Date(h.completedAt).toLocaleDateString("fr-BE")] },
];

function ligneBnet(item, details) {
  const li = document.createElement("li");
  const nom = document.createElement("strong");
  nom.textContent = item.name || `n° ${item.id}`;
  const infos = document.createElement("span");
  infos.className = "muted petit";
  infos.textContent = details(item).filter(Boolean).join(" · ");
  li.append(nom, infos);
  return li;
}

// Une liste dépliable avec recherche. Le contenu est chargé à la première ouverture.
function renduListe({ type, titre, details }, account) {
  const bloc = $("modele-liste").content.firstElementChild.cloneNode(true);
  const total = type === "characters" ? account.characters.length : account.counts[type];
  const points = type === "achievements" && account.achievementPoints !== null
    ? ` · ${account.achievementPoints.toLocaleString("fr-BE")} points (${account.achievementCharacter})` : "";
  bloc.querySelector(".titre-liste").textContent = titre;
  bloc.querySelector(".total").textContent = total === null ? "indisponible" : total.toLocaleString("fr-BE") + points;

  let charge = false;
  bloc.addEventListener("toggle", async () => {
    if (!bloc.open || charge) return;
    charge = true;
    try {
      const items = type === "characters" ? account.characters : (await api(`/api/battlenet/data/${type}`)).items;
      const lignes = items.map((item) => ligneBnet(item, details));
      bloc.querySelector("ul").replaceChildren(...lignes);
      const vide = bloc.querySelector(".vide");
      const recherche = bloc.querySelector("input");
      const filtrer = () => {
        const q = recherche.value.trim().toLocaleLowerCase("fr");
        lignes.forEach((li) => { li.hidden = !li.textContent.toLocaleLowerCase("fr").includes(q); });
        vide.hidden = lignes.some((li) => !li.hidden);
      };
      recherche.hidden = lignes.length < 10;
      recherche.setAttribute("aria-label", `Rechercher dans ${titre}`);
      recherche.addEventListener("input", filtrer);
      filtrer();
    } catch (err) {
      charge = false;
      bloc.open = false;
      erreur(err.message);
    }
  });
  return bloc;
}

async function chargerBattlenet() {
  try {
    const { configured, account } = await api("/api/battlenet");
    $("bnet-config").hidden = configured || !!account;
    $("bnet-relier").hidden = $("bnet-aide").hidden = !configured || !!account;
    $("bnet-delier").hidden = !account;
    $("bnet-compte").hidden = !account;
    if (account) {
      const vide = !account.characters.length;
      $("bnet-tag").textContent = account.battletag || `Compte ${account.id}`;
      $("bnet-maj").textContent = `Mis à jour le ${new Date(account.updatedAt).toLocaleDateString("fr-BE")}`;
      $("bnet-listes").replaceChildren(...(vide ? [] : listesBnet.map((l) => renduListe(l, account))));
      $("bnet-vide").hidden = !vide;
    }
    $("battlenet").hidden = false;
  } catch (err) { erreur(err.message); }
}

$("bnet-delier").addEventListener("click", async () => {
  if (!confirm("Te déconnecter de Battle.net ? Tes données World of Warcraft seront effacées du site.")) return;
  try {
    await api("/api/battlenet", { method: "DELETE" });
    await chargerBattlenet();
    afficher("succes", "Déconnecté de Battle.net.");
  } catch (err) { erreur(err.message); }
});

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

const res = await fetch("/api/me", { credentials: "same-origin" }).catch(() => null);
const user = res && res.ok ? (await res.json()).user : null;
$("chargement").hidden = true;

if (!user) {
  $("deconnecte").hidden = false;
} else {
  document.body.classList.add("app");
  $("navbar").hidden = $("pied").hidden = false;
  $("nom").textContent = user.name;
  $("profil-bouton").setAttribute("aria-label", `Profil de ${user.name}`);
  $("avatar").src = avatarUrl(user);
  $("discord-id").textContent = user.id;

  chargerBattlenet();

  const guilds = user.guilds;
  if (!guilds) {
    // Session d'avant la liste des serveurs : on relance la connexion pour la charger.
    location.href = "/api/auth/login";
  } else if (!guilds.length) {
    $("serveur").hidden = true;
    $("aucun-serveur").hidden = false;
  } else {
    $("serveur").replaceChildren(...guilds.map((g) => new Option(g.name + (estAdmin(g) ? " · admin" : ""), g.id)));
    const choisi = [serveurDemande, localStorage.getItem("serveur")].map((id) => guilds.find((g) => g.id === id)).find(Boolean) || guilds[0];
    $("serveur").addEventListener("change", () => {
      ouvrirServeur(guilds.find((g) => g.id === $("serveur").value));
    });
    ouvrirServeur(choisi);
  }
}
