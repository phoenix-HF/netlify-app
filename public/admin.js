const $ = (id) => document.getElementById(id);

const messages = {
  connexion_annulee: "Connexion du serveur annulée.",
  etat_invalide: "La demande a expiré, réessaie.",
  echange_token: "Discord a refusé la demande.",
  config: "Le site n'est pas configuré (variables Discord manquantes).",
  profil_discord: "Impossible de lire ton profil Discord.",
  autre_compte: "Autorise avec le même compte Discord que celui connecté au site.",
  serveur_non_gere: "Tu dois être propriétaire, admin, ou avoir le droit « Gérer les webhooks » sur ce serveur.",
  webhook_absent: "Discord n'a pas renvoyé de webhook.",
  message_vide: "Le message est vide.",
  message_trop_long: "Le message dépasse 2000 caractères.",
  webhook_supprime_sur_discord: "Ce webhook a été supprimé sur Discord. Supprime-le ici et reconnecte le salon.",
  introuvable: "Ce webhook n'existe plus.",
};
const succes = { webhook_ajoute: "Webhook ajouté." };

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
if (params.size) history.replaceState(null, "", "/admin.html");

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

function rendu(w) {
  const li = $("modele").content.firstElementChild.cloneNode(true);
  const nom = () => w.label || w.guildName || "Serveur inconnu";
  li.querySelector(".nom").textContent = nom();
  li.querySelector(".details").textContent =
    `Serveur : ${w.guildName || w.guildId} · Salon : ${w.channelId} · Ajouté par ${w.createdBy?.name || "?"} le ${new Date(w.createdAt).toLocaleDateString("fr-BE")}`;
  const icone = li.querySelector(".icone");
  if (w.guildIcon) icone.src = iconeServeur(w.guildId, w.guildIcon);
  else icone.hidden = true;

  const renommer = li.querySelector(".renommer");
  renommer.label.value = w.label || "";
  renommer.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const { webhook } = await api(`/api/admin/webhooks/${w.id}`, { method: "PATCH", body: { label: renommer.label.value } });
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
      await api(`/api/admin/webhooks/${w.id}/send`, { method: "POST", body: { content: envoyer.content.value } });
      envoyer.content.value = "";
      afficher("succes", `Message envoyé sur ${nom()}.`);
    } catch (err) { erreur(err.message); }
    bouton.disabled = false;
  });

  li.querySelector(".supprimer").addEventListener("click", async () => {
    if (!confirm(`Supprimer le webhook « ${nom()} » ? Il sera aussi supprimé sur Discord.`)) return;
    try {
      await api(`/api/admin/webhooks/${w.id}`, { method: "DELETE" });
      li.remove();
      $("vide").hidden = $("liste").children.length > 0;
      afficher("succes", "Webhook supprimé.");
    } catch (err) { erreur(err.message); }
  });
  return li;
}

const iconeServeur = (id, icon) => icon ? `https://cdn.discordapp.com/icons/${id}/${icon}.png?size=64` : "";

function serveurs(guilds, webhooks) {
  if (!guilds) { $("serveurs-absents").hidden = false; return; }
  $("serveurs-vide").hidden = guilds.length > 0;
  $("serveurs").replaceChildren(...guilds.map((g) => {
    const li = document.createElement("li");
    li.className = "serveur";
    const img = document.createElement("img");
    img.alt = ""; img.width = img.height = 32;
    if (g.icon) img.src = iconeServeur(g.id, g.icon); else img.className = "sans-icone";
    const nom = document.createElement("span");
    nom.className = "nom-serveur";
    const n = webhooks.filter((w) => w.guildId === g.id).length;
    nom.textContent = g.name + (n ? ` · ${n} salon${n > 1 ? "s" : ""} connecté${n > 1 ? "s" : ""}` : "");
    const a = document.createElement("a");
    a.className = "btn discord petit";
    a.href = `/api/admin/connect-webhook?guild_id=${g.id}`;
    a.textContent = "Connecter un salon";
    li.append(img, nom, a);
    return li;
  }));
}

try {
  const [{ webhooks }, me] = await Promise.all([api("/api/admin/webhooks"), api("/api/me")]);
  serveurs(me.user.guilds, webhooks);
  $("liste").replaceChildren(...webhooks.map(rendu));
  $("vide").hidden = webhooks.length > 0;
  $("admin").hidden = false;
} catch (err) {
  if (err.status === 401) location.href = "/api/auth/login";
  else erreur(err.message);
}
$("chargement").hidden = true;
