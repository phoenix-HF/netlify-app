// Secret Santa : la liste (/secret-santa), et la page de chacun (/secret-santa/:id, ou /nouveau pour en créer un).
// Le site n'envoie ici que la ligne du visiteur. Le tirage complet n'est lu que par le propriétaire du site, quand il le demande.
import { $, afficher, api, BOT_INDISPONIBLE, erreur, estAdmin, estProprietaire, guilds, serveur, serveurDemande, texteErreur, user } from "/common.js";
import { el } from "/apercu-discord.js";
import { formatDate, pourChamp, versSecondes } from "/fuseau.js";
import { empeche } from "/secret-santa-regles.js";

const NOMS = { ouvert: "Inscriptions ouvertes", clos: "Inscriptions fermées", tire: "Tirage fait", termine: "Terminé", annule: "Annulé" };
const id = location.pathname.split("/")[2] || null;
const nouveau = id === "nouveau";
const adresse = `/api/secret-santa/${serveur?.id}`;
const f = $("formulaire");
let santa = null;
let moi = null;
let gere = false;
let touche = false; // réglages changés, pas encore enregistrés
let occupe = false;

const moment = formatDate({ weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
const ecrireFin = (s) => moment.format(s.fin * 1000);
const ecrireJour = (jour) => new Date(jour).toLocaleDateString("fr-BE", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const personnes = (n) => `${n} participant${n > 1 ? "s" : ""}`;

// ---- Liste ----

function carte(s) {
  return el("li", { className: "evenement" },
    el("div", {},
      el("h2", { textContent: s.titre }),
      el("p", { className: "quand", textContent: NOMS[s.etat] + (s.inscrit ? " · Tu participes" : "") }),
      el("p", { className: "muted petit", textContent: `${s.etat === "ouvert" ? `Inscriptions jusqu'au ${ecrireFin(s)}. ` : ""}Échange : ${ecrireJour(s.echange)}` }),
      el("p", { className: "muted petit", textContent: personnes(s.nombre) })),
    el("div", { className: "actions" },
      el("a", { className: "btn discord petit", href: `/secret-santa/${s.id}`, textContent: s.etat === "ouvert" && !s.inscrit ? "Participer" : "Ouvrir" })));
}

// Ce qui empêche le bot d'annoncer, pour ceux qui organisent.
function montrerEtatBot({ bot, salon }) {
  const texte = !bot ? "" : bot !== "ok" ? (!estProprietaire && ["jeton", "non_configure"].includes(bot) ? BOT_INDISPONIBLE : texteErreur(`bot_${bot}`))
    : salon ? "" : estAdmin(serveur) ? "Choisis le salon où le bot annoncera le Secret Santa." : "Le salon du Secret Santa n'est pas encore choisi. Demande à un admin du serveur.";
  for (const bloc of document.querySelectorAll(".etat-bot")) {
    const [span, lien] = bloc.children;
    span.textContent = texte;
    bloc.hidden = !texte;
    lien.hidden = !estAdmin(serveur) || !["absent", "ok"].includes(bot);
    lien.href = bot === "absent" ? `/api/admin/invite-bot?guild_id=${serveur.id}` : "/serveur.html#canaux";
    lien.textContent = bot === "absent" ? "Inviter le bot" : "Choisir le salon";
  }
}

// ---- Page d'un Secret Santa ----

const noms = (liste) => liste.toSorted((a, b) => a.nom.localeCompare(b.nom, "fr"));
const nomDe = (membre) => santa.participants.find((p) => p.id === membre)?.nom || "?";

function croix(titre, action) {
  const b = el("button", { type: "button", className: "bouton-icone", textContent: "×", title: titre });
  b.setAttribute("aria-label", titre);
  b.addEventListener("click", action);
  return b;
}

function montrerPart() {
  const ouvert = santa.etat === "ouvert";
  const fini = ["termine", "annule"].includes(santa.etat);
  $("part").hidden = santa.etat === "annule";
  $("part-texte").textContent = moi
    ? { ouvert: "Tu participes. Le bot t'écrira en privé après le tirage.", clos: "Tu participes. Le tirage aura bientôt lieu.", tire: moi.offre ? "Le tirage est fait." : "" }[santa.etat] || ""
    : ouvert ? "Inscris-toi pour offrir un cadeau, et en recevoir un." : "Tu ne participes pas à ce Secret Santa.";
  $("offre").hidden = !moi?.offre;
  if (moi?.offre) {
    $("offre-nom").querySelector(".nom").textContent = moi.offre.nom;
    $("offre-nom").querySelector(".idees").textContent = moi.offre.souhait || "Rien pour le moment.";
  } else { $("devoiler").hidden = false; $("offre-nom").hidden = true; }
  $("participer").hidden = fini || !(moi || ouvert);
  if (!$("participer").dataset.touche) $("participer").souhait.value = moi?.souhait || "";
  $("part-enregistrer").textContent = moi ? "Enregistrer mes idées" : "🎁 Participer";
  $("quitter").hidden = !moi || !["ouvert", "clos"].includes(santa.etat);
}

function montrerTirage() {
  const actif = gere && !["termine", "annule"].includes(santa.etat);
  const tire = santa.etat === "tire";
  $("tirage").hidden = !actif;
  $("consulter").hidden = !estProprietaire || !["tire", "termine"].includes(santa.etat);
  if ($("consulter").hidden) { $("lignes").replaceChildren(); $("masques").hidden = true; }
  if (!actif) return;
  const { restent = 0, bloques = [] } = santa.prevenir || {};
  $("tirage-texte").textContent = !tire
    ? "Le tirage ferme les inscriptions. Le bot écrit ensuite à chaque participant. Tu ne verras que ta propre ligne, si tu participes."
    : restent ? `Il reste ${restent} message${restent > 1 ? "s" : ""} privé${restent > 1 ? "s" : ""} à envoyer.`
      : "Le tirage est fait et les messages sont partis. Si quelqu'un abandonne, retire-le de la liste : la personne qui devait lui offrir un cadeau en aura une autre, et sera prévenue.";
  $("mp-bloques").hidden = !bloques.length;
  $("mp-bloques").textContent = `Le bot n'a pas pu écrire à ${bloques.join(", ")}. Préviens que le tirage se lit aussi ici, sur le site.`;
  $("exclusions").hidden = tire;
  $("tirer").hidden = tire;
  $("prevenir").hidden = !restent;
  $("prevenir").textContent = "Envoyer les messages restants";
  $("rouvrir").hidden = !tire;
  $("liste-exclusions").replaceChildren(...santa.exclusions.map((paire) => el("li", {}, paire.map(nomDe).join(" et "),
    croix(`Retirer l'exclusion entre ${paire.map(nomDe).join(" et ")}`, () => exclure(santa.exclusions.filter((autre) => autre !== paire))))));
  for (const choix of [$("exclure").a, $("exclure").b]) {
    const avant = choix.value;
    choix.replaceChildren(new Option("Choisir", ""), ...noms(santa.participants).map((p) => new Option(p.nom, p.id)));
    choix.value = santa.participants.some((p) => p.id === avant) ? avant : "";
  }
  const raison = !tire && empeche(santa.participants, santa.exclusions);
  $("tirer").disabled = !!raison;
  $("tirage-erreur").textContent = raison ? texteErreur(raison) : "";
}

function montrer() {
  document.title = `${santa.titre} · Dashboard`;
  $("titre").textContent = `🎅 ${santa.titre}`;
  $("etat").textContent = NOMS[santa.etat];
  $("voir").hidden = !santa.message;
  $("voir").href = `https://discord.com/channels/${santa.serveur}/${santa.salon}/${santa.message}`;
  $("regles").textContent = santa.regles;
  $("infos").replaceChildren(...[["Budget", santa.budget], ["Fin des inscriptions", ecrireFin(santa)], ["Échange des cadeaux", ecrireJour(santa.echange)], ["Organisé par", santa.createur]]
    .filter(([, valeur]) => valeur).map(([nom, valeur]) => el("div", {}, el("dt", { textContent: nom }), el("dd", { textContent: valeur }))));
  $("page").hidden = false;
  montrerPart();
  const fini = ["termine", "annule"].includes(santa.etat);
  $("inscrits").hidden = false;
  $("inscrits-titre").textContent = santa.participants.length ? personnes(santa.participants.length) : "Aucun participant pour le moment";
  $("participants").replaceChildren(...noms(santa.participants).map((p) => el("li", {}, p.nom, ...(gere && !fini ? [croix(`Retirer ${p.nom}`, () => retirer(p))] : []))));
  montrerTirage();
  $("reglages").hidden = !gere || fini;
  if (!touche) remplir(santa);
  $("enregistrer").textContent = "Enregistrer";
  $("annoncer").hidden = !!santa.message;
  $("annuler").hidden = false;
}

const recevoir = (recu) => { ({ santa, moi, gere } = recu); montrer(); };
const appeler = (suite, options) => api(`${adresse}/${id}${suite}`, options).then(recevoir);

// Un seul changement à la fois. Renvoie true s'il a réussi.
async function agir(action, fait) {
  if (occupe) return false;
  occupe = true;
  try {
    await action();
    if (fait) afficher("succes", fait);
    return true;
  } catch (err) {
    erreur(err.message);
    return false;
  } finally { occupe = false; }
}

const exclure = (exclusions) => agir(() => appeler("", { method: "PATCH", body: { exclusions } }));
$("exclure").addEventListener("submit", async (e) => {
  e.preventDefault();
  const { a, b } = e.target;
  if (!a.value || !b.value || a.value === b.value) { erreur("santa_paire"); return; }
  if (await exclure([...santa.exclusions, [a.value, b.value]])) a.value = b.value = "";
});

const retirer = (p) => {
  const tire = santa.etat === "tire";
  if (!confirm(`Retirer ${p.nom} ?${tire ? " La personne qui devait lui offrir un cadeau en aura une autre, et sera prévenue en privé. Ce n'est pas réversible." : ""}`)) return;
  agir(() => appeler(`/participants/${p.id}`, { method: "DELETE" }), `${p.nom} ne participe plus.`);
};

// ---- Participer ----

$("participer").addEventListener("input", (e) => { e.currentTarget.dataset.touche = "oui"; });
$("participer").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const fait = moi ? "Idées cadeaux enregistrées." : "Tu participes au Secret Santa !";
  agir(async () => {
    const recu = await api(`${adresse}/${id}/participation`, { method: "PUT", body: { souhait: form.souhait.value } });
    delete form.dataset.touche;
    recevoir(recu);
  }, fait);
});
$("quitter").addEventListener("click", () => {
  if (!confirm("Te désinscrire du Secret Santa ? Tes idées cadeaux seront effacées.")) return;
  agir(async () => {
    const recu = await api(`${adresse}/${id}/participation`, { method: "DELETE" });
    delete $("participer").dataset.touche;
    recevoir(recu);
  }, "Tu ne participes plus.");
});
// Caché d'abord : on peut ouvrir la page en partageant son écran.
$("devoiler").addEventListener("click", () => { $("devoiler").hidden = true; $("offre-nom").hidden = false; });

// ---- Tirage ----

async function envoyerMessages() {
  $("prevenir").disabled = true;
  try {
    while (santa.prevenir?.restent) {
      await appeler("/prevenir", { method: "POST", body: {} });
      if (santa.prevenir?.restent) $("tirage-texte").textContent = `Envoi des messages privés : il en reste ${santa.prevenir.restent}. Garde cette page ouverte.`;
    }
  } finally { $("prevenir").disabled = false; }
}
$("tirer").addEventListener("click", () => {
  if (!confirm(`Faire le tirage pour ${personnes(santa.participants.length)} ? Les inscriptions se ferment et le bot écrit à chacun.`)) return;
  agir(async () => {
    await appeler("/tirer", { method: "POST", body: {} });
    await envoyerMessages();
  }, "Tirage fait, tout le monde est prévenu.");
});
$("prevenir").addEventListener("click", () => agir(envoyerMessages, "Messages envoyés."));
$("rouvrir").addEventListener("click", () => {
  if (!confirm("Effacer ce tirage ? Les participants ont peut-être déjà acheté un cadeau : préviens-les. Il faudra refaire un tirage, et chacun recevra un nouveau message.")) return;
  agir(() => appeler("/rouvrir", { method: "POST", body: {} }), "Tirage effacé.");
});
$("lire-tirage").addEventListener("click", () => agir(async () => {
  const { lignes, participe } = await api(`${adresse}/${id}/tirage`);
  const caches = lignes.filter((l) => !l.recoit).length;
  $("masques").hidden = !participe;
  $("masques").textContent = `Tu participes : ${caches} lignes sont cachées, dont celle de la personne qui t'offre un cadeau. Cachée seule, elle se devinerait.`;
  $("lignes").replaceChildren(...lignes.map((l) => el("li", { className: l.recoit ? "" : "muted" }, el("strong", { textContent: l.offre }), l.recoit ? ` offre à ${l.recoit}` : " : caché")));
}));

// ---- Réglages ----

function remplir(s) {
  for (const champ of ["titre", "regles", "budget", "echange"]) f[champ].value = s[champ] || "";
  f.fin.value = s.fin ? pourChamp(s.fin) : "";
}
f.addEventListener("input", () => { touche = true; $("formulaire-erreur").textContent = ""; });
f.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (occupe) return;
  if (nouveau && !confirm("Ouvrir les inscriptions ? Si le salon est choisi, le bot publie l'annonce dans Discord.")) return;
  occupe = $("enregistrer").disabled = true;
  const body = { titre: f.titre.value, regles: f.regles.value, budget: f.budget.value, fin: versSecondes(f.fin.value), echange: f.echange.value };
  try {
    if (nouveau) {
      const { santa: cree, annonce } = await api(adresse, { method: "POST", body });
      touche = false;
      location.href = `/secret-santa/${cree.id}${annonce ? `?erreur=${encodeURIComponent(annonce)}` : "?ok=santa_ouvert"}`;
      return;
    }
    const recu = await api(`${adresse}/${id}`, { method: "PATCH", body });
    touche = false;
    recevoir(recu);
    afficher("succes", "Réglages enregistrés.");
  } catch (err) { $("formulaire-erreur").textContent = texteErreur(err.message); }
  occupe = $("enregistrer").disabled = false;
});
$("annoncer").addEventListener("click", () => agir(() => appeler("/annoncer", { method: "POST", body: {} }), "Annonce publiée dans Discord."));
$("annuler").addEventListener("click", () => {
  if (!confirm("Annuler ce Secret Santa ? Le tirage et les idées cadeaux sont effacés. Ce n'est pas réversible, et le bot n'écrit pas aux participants.")) return;
  agir(() => appeler("/annuler", { method: "POST", body: {} }), "Secret Santa annulé.");
});
window.addEventListener("beforeunload", (e) => { if (touche) e.preventDefault(); });

// ---- Ouverture ----

function refuser(texte, reconnecter = false) {
  $("reserve-texte").textContent = texte;
  $("reconnecter").hidden = !reconnecter;
  $("reserve").hidden = false;
}

const cible = new URLSearchParams({ suite: "secret-santa", serveur: serveurDemande || serveur?.id || "", santa: nouveau ? "" : id || "" });
$("reconnecter").href = `/api/auth/login?${cible}`;
if (!user) location.href = `/api/auth/login?${cible}`;
else {
  try {
    // Le lien de Discord peut mener à un serveur que la session ne connaît pas encore.
    if (!serveur || (serveurDemande && !guilds.some((g) => g.id === serveurDemande))) refuser(texteErreur("santa_membres"), true);
    else if (id && !nouveau) recevoir(await api(`${adresse}/${id}`));
    else {
      const recu = await api(adresse);
      ({ gere } = recu);
      montrerEtatBot(recu);
      if (nouveau && !gere) refuser(texteErreur("santa_reserve"));
      else if (nouveau) {
        $("reglages-titre").textContent = "Nouveau Secret Santa";
        $("enregistrer").textContent = "Ouvrir les inscriptions";
        $("reglages").hidden = false;
      } else {
        $("creer").hidden = !gere;
        $("aucun").hidden = recu.santas.length > 0;
        $("cartes").replaceChildren(...recu.santas.map(carte));
        $("accueil").hidden = false;
      }
    }
  } catch (err) {
    if ([403, 404].includes(err.status)) refuser(texteErreur(err.message), err.message === "santa_membres");
    else erreur("santa_indisponible");
  }
  $("chargement").hidden = true;
}
