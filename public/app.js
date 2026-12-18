const $ = (id) => document.getElementById(id);

const messages = {
  connexion_annulee: "Connexion annulée.",
  etat_invalide: "La connexion a expiré, réessaie.",
  echange_token: "Discord a refusé la connexion. Réessaie.",
  config: "Le site n'est pas configuré (variables Discord manquantes).",
  profil_discord: "Impossible de lire ton profil Discord.",
};

const params = new URLSearchParams(location.search);
if (params.has("erreur")) {
  const detail = params.get("detail");
  $("erreur").textContent = (messages[params.get("erreur")] || "Erreur de connexion.") + (detail ? ` (code : ${detail})` : "");
  $("erreur").hidden = false;
  history.replaceState(null, "", "/");
}

function avatarUrl(u) {
  if (u.avatar) return `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=128`;
  const index = Number((BigInt(u.id) >> 22n) % 6n);
  return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
}

const res = await fetch("/api/me", { credentials: "same-origin" }).catch(() => null);
const data = res && res.ok ? await res.json() : { user: null };

$("chargement").hidden = true;
if (data.user) {
  $("nom").textContent = data.user.name;
  $("pseudo").textContent = "@" + data.user.username;
  $("avatar").src = avatarUrl(data.user);
  $("discord-id").textContent = data.user.id;
  $("lien-admin").hidden = !data.user.isAdmin;
  $("connecte").hidden = false;
} else {
  $("deconnecte").hidden = false;
}
