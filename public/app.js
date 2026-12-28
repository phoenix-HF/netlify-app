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
};
const succes = { webhook_ajoute: "Salon connecté." };

function afficher(type, texte) {
  $("erreur").hidden = $("succes").hidden = true;
  if (!texte) return;
  $(type).textContent = texte;
  $(type).hidden = false;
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

const res = await fetch("/api/me", { credentials: "same-origin" }).catch(() => null);
const user = res && res.ok ? (await res.json()).user : null;
$("chargement").hidden = true;

if (!user) {
  $("deconnecte").hidden = false;
} else {
  document.body.classList.add("app");
  $("navbar").hidden = $("pied").hidden = false;
  $("nom").textContent = user.name;
  $("avatar").src = avatarUrl(user);
  $("discord-id").textContent = user.id;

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
      afficher();
      ouvrirServeur(guilds.find((g) => g.id === $("serveur").value));
    });
    ouvrirServeur(choisi);
  }
}
