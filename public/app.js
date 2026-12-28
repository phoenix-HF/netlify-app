// Page d'accueil : compte Battle.net. La gestion du serveur est sur /serveur.html.
import { $, api, erreur, guilds, user } from "/common.js";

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

// La navbar charge l'état Battle.net et prévient avec l'événement "battlenet".
function afficherBattlenet({ configured, account }) {
  $("bnet-config").hidden = configured || !!account;
  $("bnet-aide").hidden = !configured || !!account;
  $("bnet-compte").hidden = !account;
  if (account) {
    const vide = !account.characters.length;
    $("bnet-tag").textContent = account.battletag || `Compte ${account.id}`;
    $("bnet-maj").textContent = `Mis à jour le ${new Date(account.updatedAt).toLocaleDateString("fr-BE")}`;
    $("bnet-listes").replaceChildren(...(vide ? [] : listesBnet.map((l) => renduListe(l, account))));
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
