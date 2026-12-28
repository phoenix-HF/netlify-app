// Page d'accueil : compte Battle.net. La gestion du serveur est sur /serveur.html.
import { $, api, erreur, guilds, user } from "/common.js";

const pages = [
  { type: "characters", titre: "Personnages", href: "/personnages" },
  { type: "pets", titre: "Mascottes", href: "/mascottes" },
  { type: "toys", titre: "Jouets", href: "/jouets" },
  { type: "mounts", titre: "Montures", href: "/montures" },
  { type: "decor", titre: "Housing", href: "/housing" },
  { type: "achievements", titre: "Hauts faits", href: "/hauts-faits" },
];

// Une tuile par page, avec le total obtenu.
function tuile({ type, titre, href }, account) {
  const total = type === "characters" ? account.characters.length : account.counts[type];
  const a = document.createElement("a");
  a.className = "tuile";
  a.href = href;
  const nombre = document.createElement("strong");
  nombre.textContent = total === null ? "–" : total.toLocaleString("fr-BE");
  const nom = document.createElement("span");
  nom.textContent = titre;
  a.append(nombre, nom);
  return a;
}

// La navbar charge l'état Battle.net et prévient avec l'événement "battlenet".
function afficherBattlenet({ configured, account }) {
  $("bnet-config").hidden = configured || !!account;
  $("bnet-aide").hidden = !configured || !!account;
  $("bnet-compte").hidden = !account;
  if (account) {
    const vide = !account.characters.length;
    $("bnet-tag").textContent = account.battletag || `Compte ${account.id}`;
    $("bnet-maj").textContent = `Mis à jour le ${new Date(account.updatedAt).toLocaleDateString("fr-BE")}`;
    $("bnet-tuiles").replaceChildren(...(vide ? [] : pages.map((p) => tuile(p, account))));
    $("bnet-vide").hidden = !vide;
  }
  $("battlenet").hidden = false;
}
document.addEventListener("battlenet", (e) => afficherBattlenet(e.detail));


$("chargement").hidden = true;
if (!user) {
  $("deconnecte").hidden = false;
} else {
  $("pied").hidden = false;
  $("discord-id").textContent = user.id;
  $("aucun-serveur").hidden = guilds.length > 0;
}
