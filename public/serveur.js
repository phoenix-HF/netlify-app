// Page « Gérer le serveur » : réglages du serveur courant (choisi dans le menu du profil), rangés par onglets.
// L'admin peut tout changer ; le membre voit seulement les salons connectés, sans onglets.
import { $, afficher, api, erreur, estAdmin, estProprietaire, serveur, user } from "/common.js";
import { montrerMessages } from "/messages.js";
import { installerOnglets } from "/onglets.js";

// Un salon connecté. L'admin peut le renommer, y poster et le supprimer ; le membre le voit seulement.
const ALERTE_SALON = {
  invisible: "Le bot ne voit pas ce salon, donc le site ne peut pas lire son nom. Dans Discord : Modifier le salon > Permissions, ajoute le bot (ou son rôle) et coche « Voir le salon ». Tu peux aussi lui donner un nom ici avec « Renommer ».",
  supprime: "Ce salon n'existe plus sur Discord : le site ne peut plus y poster. Supprime-le ici.",
};

// Encart au-dessus des salons, selon l'état du bot sur le serveur.
const AIDE_BOT_SALONS = {
  absent: "Le bot de l'appli n'est pas sur ce serveur, donc le site ne peut pas lire le nom des salons. Invite-le, puis recharge la page.",
  jeton: "Discord refuse le jeton du bot enregistré sur Netlify (DISCORD_BOT_TOKEN). Mets le même jeton que dans config.env sur le NAS, puis redéploie le site.",
  non_configure: "DISCORD_BOT_TOKEN manque sur Netlify : le site ne peut pas lire le nom des salons. Ajoute-le, puis redéploie le site.",
  erreur: "Discord ne répond pas, le nom des salons n'a pas pu être mis à jour. Recharge la page dans un instant.",
};

function rendu(w, admin) {
  const li = $("modele").content.firstElementChild.cloneNode(true);
  const salon = w.channelName ? `#${w.channelName}` : `Salon ${w.channelId}`;
  const nom = () => w.label || salon;
  li.querySelector(".nom").textContent = nom();
  li.querySelector(".details").textContent =
    `Salon : ${salon} · Connecté par ${w.createdBy?.name || "?"} le ${new Date(w.createdAt).toLocaleDateString("fr-BE")}`;
  // Le bot est sur le serveur, mais ne peut pas lire ce salon : on dit pourquoi, et quoi faire.
  const alerte = li.querySelector(".alerte-salon");
  alerte.textContent = ALERTE_SALON[w.acces] || "";
  alerte.hidden = !w.acces || !admin;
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
      [...$("salon-joueurs").options].find((o) => o.value === w.id)?.remove();
      $("vide").hidden = $("liste").children.length > 0;
      afficher("succes", "Salon déconnecté.");
    } catch (err) { erreur(err.message); }
  });
  return li;
}

// Salon où les membres partagent leurs derniers hauts faits, choisi par l'admin.
async function montrerPartagesJoueurs(g, webhooks) {
  const { salon } = await api(`/api/hauts-faits/partage/${g.id}`);
  const choix = $("salon-joueurs");
  choix.replaceChildren(new Option("Aucun salon (partages fermés)", ""),
    ...webhooks.map((w) => new Option(w.label || (w.channelName ? `#${w.channelName}` : `Salon ${w.channelId}`), w.id)));
  choix.value = salon?.id || "";
  let enregistre = choix.value;
  choix.onchange = async () => {
    choix.disabled = true;
    try {
      await api(`/api/hauts-faits/partage/${g.id}`, { method: "PUT", body: { salon: choix.value } });
      enregistre = choix.value;
      afficher("succes", choix.value ? "Salon des partages enregistré." : "Partages des joueurs fermés.");
    } catch (err) { choix.value = enregistre; erreur(err.message); }
    choix.disabled = false;
  };
  $("partages-joueurs").hidden = false;
}

// Salon où sont publiés tous les évènements, salon de l'image du planning, des anniversaires et du Secret Santa.
async function montrerSalonEvenements(g) {
  const { salon, planning, anniversaires, santa, salons } = await api(`/api/salon-evenements/${g.id}`);
  montrerSalonPlanning(g, planning, salons);
  montrerSalonAnniversaires(g, anniversaires, salons);
  montrerSalonSanta(g, santa, salons);
  const choix = $("choix-salon-evenements");
  choix.replaceChildren(...salons.map((s) => new Option(`#${s.nom}${s.prive ? " (privé)" : ""}`, s.id)));
  if (!salon) choix.prepend(Object.assign(new Option("Choisis un salon", ""), { disabled: true }));
  choix.value = salon || "";
  choix.hidden = !salons.length;
  $("salon-evenements-vide").hidden = salons.length > 0;
  let enregistre = choix.value;
  choix.onchange = async () => {
    choix.disabled = true;
    try {
      await api(`/api/salon-evenements/${g.id}`, { method: "PUT", body: { salon: choix.value } });
      enregistre = choix.value;
      afficher("succes", "Salon des évènements enregistré.");
    } catch (err) { choix.value = enregistre; erreur(err.message); }
    choix.disabled = false;
  };
  $("salon-evenements").hidden = false;
}

async function montrerSalonSondages(g) {
  const { salon, salons } = await api(`/api/salon-sondages/${g.id}`);
  const choix = $("choix-salon-sondages");
  choix.replaceChildren(Object.assign(new Option("Choisis un salon", ""), { disabled: true }),
    ...salons.map((s) => Object.assign(new Option(`#${s.nom}${s.prive ? " (privé)" : ""}`, s.id), { disabled: !s.reactions })));
  choix.value = salon || "";
  $("salon-sondages-permission").hidden = salons.every((s) => s.reactions);
  $("salon-sondages-permission").lastElementChild.href = `/api/admin/invite-bot?guild_id=${g.id}`;
  let enregistre = choix.value;
  choix.onchange = async () => {
    choix.disabled = true;
    try {
      await api(`/api/salon-sondages/${g.id}`, { method: "PUT", body: { salon: choix.value } });
      enregistre = choix.value;
      afficher("succes", "Salon des sondages enregistré.");
    } catch (err) { choix.value = enregistre; erreur(err.message); }
    choix.disabled = false;
  };
  $("salon-sondages").hidden = false;
}

function montrerSalonPlanning(g, planning, salons) {
  const choix = $("choix-salon-planning");
  choix.replaceChildren(new Option("Aucun salon (image pas envoyée)", ""),
    ...salons.map((s) => Object.assign(new Option(`#${s.nom}${s.prive ? " (privé)" : ""}`, s.id), { disabled: !s.fichiers })));
  choix.value = planning || "";
  $("salon-planning-permission").hidden = salons.every((s) => s.fichiers);
  let enregistre = choix.value;
  choix.onchange = async () => {
    choix.disabled = true;
    try {
      await api(`/api/salon-evenements/${g.id}`, { method: "PUT", body: { planning: choix.value || null } });
      enregistre = choix.value;
      afficher("succes", choix.value ? "Salon du planning enregistré." : "L'image du planning ne sera plus envoyée.");
    } catch (err) { choix.value = enregistre; erreur(err.message); }
    choix.disabled = false;
  };
  $("salon-planning").hidden = false;
}

function montrerSalonAnniversaires(g, anniversaires, salons) {
  const choix = $("choix-salon-anniversaires");
  choix.replaceChildren(new Option("Aucun salon (anniversaires pas souhaités)", ""),
    ...salons.map((s) => new Option(`#${s.nom}${s.prive ? " (privé)" : ""}`, s.id)));
  choix.value = anniversaires || "";
  let enregistre = choix.value;
  choix.onchange = async () => {
    choix.disabled = true;
    try {
      await api(`/api/salon-evenements/${g.id}`, { method: "PUT", body: { anniversaires: choix.value || null } });
      enregistre = choix.value;
      afficher("succes", choix.value ? "Salon des anniversaires enregistré." : "Les anniversaires ne seront plus souhaités.");
    } catch (err) { choix.value = enregistre; erreur(err.message); }
    choix.disabled = false;
  };
  $("salon-anniversaires").hidden = false;
}

function montrerSalonSanta(g, santa, salons) {
  const choix = $("choix-salon-santa");
  choix.replaceChildren(new Option("Aucun salon (Secret Santa pas annoncé)", ""),
    ...salons.map((s) => new Option(`#${s.nom}${s.prive ? " (privé)" : ""}`, s.id)));
  choix.value = santa || "";
  let enregistre = choix.value;
  choix.onchange = async () => {
    choix.disabled = true;
    try {
      await api(`/api/salon-evenements/${g.id}`, { method: "PUT", body: { santa: choix.value || null } });
      enregistre = choix.value;
      afficher("succes", choix.value ? "Salon du Secret Santa enregistré." : "Les Secret Santa ne seront plus annoncés.");
    } catch (err) { choix.value = enregistre; erreur(err.message); }
    choix.disabled = false;
  };
  $("salon-santa").hidden = false;
}

// Fuseau horaire des évènements.
async function montrerFuseau(g) {
  const { fuseau, choix: noms } = await api(`/api/fuseau/${g.id}`);
  const choix = $("choix-fuseau");
  // « Bruxelles-Paris (17:05) » : l'heure qu'il est là-bas aide à choisir.
  choix.replaceChildren(...Object.entries(noms).map(([id, nom]) =>
    new Option(`${nom} (${new Date().toLocaleTimeString("fr-BE", { timeZone: id, hour: "2-digit", minute: "2-digit" })})`, id)));
  choix.value = fuseau;
  let enregistre = fuseau;
  choix.onchange = async () => {
    choix.disabled = true;
    try {
      await api(`/api/fuseau/${g.id}`, { method: "PUT", body: { fuseau: choix.value } });
      enregistre = choix.value;
      afficher("succes", "Fuseau horaire enregistré.");
    } catch (err) { choix.value = enregistre; erreur(err.message); }
    choix.disabled = false;
  };
  $("fuseau").hidden = false;
}

// Rôles Discord qui gèrent les évènements, en plus des admins.
async function montrerRoles(g) {
  const { roles } = await api(`/api/droits/${g.id}/roles`);
  $("roles").replaceChildren(...(roles || []).map((r) => {
    const label = document.createElement("label");
    label.className = "case";
    const pastille = Object.assign(document.createElement("span"), { className: "pastille" });
    if (r.couleur) pastille.style.background = r.couleur;
    label.append(Object.assign(document.createElement("input"), { type: "checkbox", name: "role", value: r.id, checked: r.choisi }), pastille, r.nom);
    return label;
  }));
  $("roles-formulaire").hidden = !roles?.length;
  $("roles-vide").hidden = !!roles?.length;
  $("roles-vide").textContent = roles ? "Ce serveur n'a aucun rôle. Crées-en un dans Discord, puis recharge la page."
    : "Impossible de lire les rôles : vérifie que le bot est sur ce serveur, puis recharge la page.";
  $("roles-formulaire").onsubmit = async (e) => {
    e.preventDefault();
    const bouton = e.currentTarget.querySelector("[type=submit]");
    bouton.disabled = true;
    try {
      const choisis = new FormData($("roles-formulaire")).getAll("role");
      await api(`/api/droits/${g.id}/roles`, { method: "PUT", body: { roles: choisis } });
      afficher("succes", choisis.length ? "Rôles enregistrés." : "Seuls les admins gèrent les évènements.");
    } catch (err) { erreur(err.message); }
    bouton.disabled = false;
  };
  $("droits-evenements").hidden = false;
}

// Premier et dernier jour de « Publier la semaine ».
const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
async function montrerSemaine(g) {
  const { semaine } = await api(`/api/semaine/${g.id}`);
  const f = $("semaine-formulaire");
  const lire = () => ({ premier: Number(f.premier.value), dernier: Number(f.dernier.value) });
  for (const nom of ["premier", "dernier"]) {
    f[nom].replaceChildren(...[1, 2, 3, 4, 5, 6, 0].map((j) => new Option(JOURS[j], j)));
    f[nom].value = semaine[nom];
  }
  f.onchange = () => {
    const { premier, dernier } = lire();
    const jours = ((dernier - premier + 7) % 7 || 7) + 1;
    $("semaine-aide").textContent = jours === 8 ? `Du ${JOURS[premier]} au ${JOURS[premier]} suivant, les deux compris.`
      : jours < 7 ? "Les évènements des autres jours se publient depuis leur page, ou à une heure choisie." : "";
  };
  f.onchange();
  f.onsubmit = async (e) => {
    e.preventDefault();
    const bouton = f.querySelector("[type=submit]");
    bouton.disabled = true;
    try {
      await api(`/api/semaine/${g.id}`, { method: "PUT", body: lire() });
      afficher("succes", "Semaine enregistrée.");
    } catch (err) { erreur(err.message); }
    bouton.disabled = false;
  };
  $("semaine-publiee").hidden = false;
}

async function ouvrirServeur(g) {
  const admin = estAdmin(g);
  $("titre-page").textContent = `${admin ? "Gérer" : "Voir"} le serveur ${g.name}`;
  $("connecter").hidden = $("aide-admin").hidden = !admin;
  $("connecter").href = `/api/admin/connect-webhook?guild_id=${g.id}`;
  $("liste").replaceChildren();
  $("vide").hidden = true;
  $("bot-absent").hidden = $("partages-joueurs").hidden = $("droits-evenements").hidden = $("salon-evenements").hidden = $("salon-planning").hidden = $("salon-anniversaires").hidden = $("salon-santa").hidden = $("semaine-publiee").hidden = $("fuseau").hidden = true;
  $("inviter-bot").href = `/api/admin/invite-bot?guild_id=${g.id}`;
  $("vue-serveur").hidden = false;
  $("onglets").hidden = !admin;
  if (admin) installerOnglets($("onglets"));
  else $("panneau-canaux").hidden = false;
  if (admin) for (const bloc of [montrerSalonEvenements, montrerSalonSondages, montrerFuseau, montrerRoles, montrerSemaine, montrerMessages]) bloc(g).catch((err) => erreur(err.message));
  try {
    const { webhooks, role, bot } = await api(`/api/webhooks?serveur=${g.id}`);
    $("liste").replaceChildren(...webhooks.map((w) => rendu(w, role === "admin")));
    $("vide").hidden = webhooks.length > 0;
    if (role === "admin" && webhooks.length) await montrerPartagesJoueurs(g, webhooks);
    // Problème du bot sur tout le serveur (absent, jeton…) : encart pour l'admin, avec le bouton
    // d'invitation seulement si le bot n'est pas sur le serveur.
    // Le jeton et Netlify ne regardent que le propriétaire du site.
    const aide = estProprietaire || !["jeton", "non_configure"].includes(bot) ? AIDE_BOT_SALONS[bot] : "";
    $("bot-absent-texte").textContent = aide || "";
    $("bot-absent").hidden = !(role === "admin" && aide);
    $("inviter-bot").hidden = bot !== "absent";
  } catch (err) { erreur(err.message); }
}


$("chargement").hidden = true;
if (!user) location.href = "/";
else if (!serveur) $("aucun-serveur").hidden = false;
else ouvrirServeur(serveur);
