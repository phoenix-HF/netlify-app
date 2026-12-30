// Page d'accueil : compte Battle.net et anniversaire. La gestion du serveur est sur /serveur.html.
import { $, afficher, api, erreur, guilds, user } from "/common.js";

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

// Date d'anniversaire, que le bot souhaite sur les serveurs dont les admins ont choisi un salon pour ça.
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
async function montrerAnniversaire() {
  const { anniversaire, serveurs } = await api("/api/anniversaire");
  const f = $("anniversaire-formulaire");
  const annee = new Date().getFullYear();
  f.jour.replaceChildren(new Option("–", ""), ...Array.from({ length: 31 }, (_, i) => new Option(i + 1, i + 1)));
  f.mois.replaceChildren(new Option("–", ""), ...MOIS.map((nom, i) => new Option(nom, i + 1)));
  f.annee.replaceChildren(new Option("Ne pas dire", ""), ...Array.from({ length: 87 }, (_, i) => new Option(annee - 13 - i, annee - 13 - i)));
  const remplir = (a) => {
    for (const champ of ["jour", "mois", "annee"]) f[champ].value = a?.[champ] || "";
    $("anniversaire-effacer").hidden = !a;
  };
  remplir(anniversaire);
  const noms = guilds.filter((g) => serveurs.includes(g.id)).map((g) => g.name);
  $("anniversaire-serveurs").textContent = noms.length ? `Souhaité sur : ${noms.join(", ")}.`
    : "Aucun de tes serveurs n'a encore choisi de salon pour les anniversaires.";
  const envoyer = async (options, fait) => {
    const boutons = f.querySelectorAll("button");
    for (const b of boutons) b.disabled = true;
    try {
      remplir((await api("/api/anniversaire", options)).anniversaire);
      afficher("succes", fait);
    } catch (err) { erreur(err.message); }
    for (const b of boutons) b.disabled = false;
  };
  f.onsubmit = (e) => {
    e.preventDefault();
    const body = { jour: Number(f.jour.value), mois: Number(f.mois.value), annee: Number(f.annee.value) || null };
    envoyer({ method: "PUT", body }, "Anniversaire enregistré.");
  };
  $("anniversaire-effacer").onclick = () => envoyer({ method: "DELETE" }, "Anniversaire effacé.");
  $("anniversaire").hidden = false;
}


$("chargement").hidden = true;
if (!user) {
  $("deconnecte").hidden = false;
} else {
  $("pied").hidden = false;
  $("discord-id").textContent = user.id;
  $("aucun-serveur").hidden = guilds.length > 0;
  montrerAnniversaire().catch((err) => erreur(err.message));
}
