// Onglets Organisation, Notes et Feedback de la page d'un évènement (netlify/functions/organisation.mjs).
// Tout reste sur le site : ni Discord ni les inscrits ne les voient.
import { $, afficher, api, erreur, texteErreur } from "/common.js";
import { estBrouillon, images, nomMembre, quand } from "/evenements-commun.js";
import { avec } from "/panneau-images.js";
import { ouvrirMacros } from "/fenetre-macros.js";

const TAILLES = [5, 10, 15, 20, 40];
const element = (nom, proprietes = {}, ...enfants) => {
  const e = Object.assign(document.createElement(nom), proprietes);
  e.append(...enfants);
  return e;
};

// Une place par personnage inscrit, avec les titres et les numéros de la carte Discord : par colonne si elle en a, sinon par personne.
function placesDe(e) {
  const { present, colonnes, sansReponse } = e.inscrits.tableau;
  const listes = colonnes ? [...colonnes, sansReponse] : [{ nom: "", lignes: present }];
  const places = listes.flatMap(({ nom: titre, icone, lignes }) => lignes.flatMap((l, i) => l.rangs.map((rang) => {
    const perso = l.persos.find((p) => p.rang === rang);
    // La colonne dit le rôle ou la faction : dans un groupe, il faut le redire.
    const role = perso?.role || (!icone && /^(\S+) (Tank|Soigneur|DPS)$/.exec(titre)?.[1]) || "";
    return { cle: `${l.id}:${rang}`, id: l.id, rang, nom: nomMembre(l), titre, numero: i + 1, role, icones: [...(perso?.icones || []), ...(icone ? [icone] : [])], texte: perso?.texte || "" };
  })));
  const nombre = places.reduce((m, p) => m.set(p.id, (m.get(p.id) || 0) + 1), new Map());
  return places.map((p) => ({ ...p, suite: nombre.get(p.id) > 1 ? `perso ${p.rang + 1}` : "" }));
}

function installerGroupes(panneau, adresse) {
  panneau.innerHTML = `
    <p class="muted petit">Glisse les noms dans un groupe. Tu peux aussi cliquer sur un ou plusieurs noms, puis sur « Placer ici ». La couronne choisit le chef du groupe. Seuls ceux qui gèrent l'évènement voient ces groupes.</p>
    <div class="organisation">
      <section id="a-placer" class="zone" tabindex="-1"></section>
      <div>
        <div class="ajout-groupe" role="group" aria-label="Ajouter un groupe">
          <strong>Ajouter un groupe de</strong>
          ${TAILLES.map((t) => `<button class="btn secondaire petit" type="button" data-taille="${t}">${t}</button>`).join("")}
          <button id="macros-tous" class="btn discord petit" type="button">Macros d'invitation pour tous</button>
          <span id="groupes-etat" class="muted petit" role="status"></span>
          <button id="groupes-reessayer" class="btn secondaire petit" type="button" hidden>Réessayer</button>
        </div>
        <p id="aucun-groupe" class="muted">Aucun groupe pour le moment.</p>
        <div id="groupes" class="groupes"></div>
      </div>
    </div>`;
  let places = [];
  let personnages = {}; // { clé de place: { nom, royaume, icone… } }, choisis par les inscrits
  let groupes = null; // null tant qu'ils ne sont pas lus
  let version = null;
  let choisis = new Set();
  let glisses = []; // ce qui est en cours de déplacement
  let envoi = false;
  let change = false; // pas encore enregistré

  // Un chef qui quitte son groupe n'en est plus le chef.
  const garder = (g, reste) => {
    const membres = g.membres.filter(reste);
    return { ...g, membres, chef: membres.includes(g.chef) ? g.chef : null };
  };
  // Ceux qui ne sont plus inscrits libèrent leur place.
  const actuels = () => {
    const inscrits = new Set(places.map((p) => p.cle));
    return groupes.map((g) => garder(g, (m) => inscrits.has(m)));
  };

  // Enregistré après chaque changement. Ceux faits pendant un envoi partent ensuite, ensemble.
  async function sauver() {
    change = true;
    if (envoi) return;
    envoi = true;
    $("groupes-reessayer").hidden = true;
    $("groupes-etat").textContent = "Enregistrement…";
    try {
      while (change) {
        change = false;
        ({ version } = await api(`${adresse}/groupes`, { method: "PUT", body: { groupes: actuels(), version } }));
      }
      $("groupes-etat").textContent = "Enregistré.";
    } catch (err) {
      if (err.message === "organisation_change") {
        change = false;
        $("groupes-etat").textContent = "";
        const lus = await api(adresse).catch(() => null);
        if (lus) { recevoir(lus.groupes); afficher("erreur", "Quelqu'un d'autre vient de changer les groupes. Les voici à jour : refais ton dernier changement."); }
        else erreur(err.message);
      } else {
        change = true;
        $("groupes-etat").textContent = "Pas enregistré.";
        $("groupes-reessayer").hidden = false;
        erreur(err.message);
      }
    } finally { envoi = false; }
  }
  $("groupes-reessayer").addEventListener("click", sauver);

  // vers : le numéro d'un groupe, ou null pour revenir dans la première colonne.
  function placer(cles, vers) {
    const connues = new Set(places.map((p) => p.cle));
    const venus = cles.filter((c) => connues.has(c) && !(vers !== null && groupes[vers].membres.includes(c)));
    choisis = new Set();
    if (!venus.length) return afficherGroupes();
    const suivants = actuels().map((g) => garder(g, (m) => !venus.includes(m)));
    if (vers !== null) {
      const libres = suivants[vers].taille - suivants[vers].membres.length;
      if (venus.length > libres) {
        afficher("erreur", libres ? `Il ne reste que ${libres} place${libres > 1 ? "s" : ""} dans le groupe ${vers + 1}.` : `Le groupe ${vers + 1} est complet.`);
        return afficherGroupes();
      }
      suivants[vers].membres.push(...venus);
    }
    groupes = suivants;
    afficherGroupes();
    sauver();
  }

  function choisir(cle) {
    if (!choisis.delete(cle)) choisis.add(cle);
    montrerChoix();
  }
  function montrerChoix() {
    for (const b of panneau.querySelectorAll("[data-cle]")) b.setAttribute("aria-pressed", choisis.has(b.dataset.cle));
    for (const b of panneau.querySelectorAll(".placer-ici")) b.hidden = !choisis.size;
  }

  // Sous le pseudo Discord, le personnage choisi par l'inscrit sur la page « Mes inscriptions ».
  function nomEnJeu(perso, dejaLa) {
    const ligne = element("span", { className: "en-jeu muted petit" });
    if (perso) ligne.append(...images([perso.icone].filter((i) => i && !dejaLa.includes(i)), perso.classe || ""), `${perso.nom} – ${perso.royaume}`);
    else ligne.textContent = "Personnage pas choisi";
    return ligne;
  }
  const pourMacros = (siennes) => siennes.map((p) => ({ ...p, perso: personnages[p.cle] || null }));
  $("macros-tous").addEventListener("click", () => ouvrirMacros("Macros d'invitation", pourMacros(places)));

  function etiquette(p) {
    // Pas un <button> : Firefox ne le laisse pas glisser.
    const b = element("div", { className: "place", tabIndex: 0, draggable: true, title: p.texte });
    b.setAttribute("role", "button");
    b.dataset.cle = p.cle;
    b.append(element("span", { className: "rang", textContent: p.numero }), element("span", { className: "personnage" }, p.role && `${p.role} `, ...images(p.icones, p.texte), p.nom));
    b.querySelector(".personnage").append(nomEnJeu(personnages[p.cle], p.icones));
    if (p.suite) b.append(element("span", { className: "muted petit", textContent: p.suite }));
    b.addEventListener("click", () => choisir(p.cle));
    b.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      choisir(p.cle);
    });
    b.addEventListener("dragstart", (e) => {
      glisses = choisis.has(p.cle) ? [...choisis] : [p.cle]; // un nom choisi emmène les autres
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", p.nom);
      b.classList.add("glisse");
    });
    b.addEventListener("dragend", () => { glisses = []; b.classList.remove("glisse"); });
    return element("li", {}, b);
  }

  // Un seul chef par groupe. Cliquer sur la couronne du chef la lui retire.
  function couronne(p, i, estChef) {
    const b = element("button", { className: "couronne", type: "button", textContent: "👑", title: estChef ? "Chef de groupe" : "Nommer chef de groupe" });
    b.setAttribute("aria-label", `${p.nom}, chef du groupe ${i + 1}`);
    b.setAttribute("aria-pressed", estChef);
    b.addEventListener("click", () => {
      groupes = actuels().map((g, j) => (j === i ? { ...g, chef: estChef ? null : p.cle } : g));
      afficherGroupes();
      $("groupes").querySelector(`[data-cle="${p.cle}"] + .couronne`)?.focus();
      sauver();
    });
    return b;
  }

  function boutonPlacer(texte, vers) {
    const b = element("button", { className: "btn discord petit placer-ici", type: "button", textContent: texte, hidden: true });
    b.addEventListener("click", () => {
      placer([...choisis], vers);
      (vers === null ? $("a-placer") : $("groupes").children[vers])?.focus();
    });
    return b;
  }

  function accepter(zone, vers) {
    zone.addEventListener("dragover", (e) => {
      if (!glisses.length) return;
      e.preventDefault();
      zone.classList.add("cible");
    });
    zone.addEventListener("dragleave", (e) => { if (!zone.contains(e.relatedTarget)) zone.classList.remove("cible"); });
    zone.addEventListener("drop", (e) => {
      if (!glisses.length) return;
      e.preventDefault();
      zone.classList.remove("cible");
      const cles = glisses;
      glisses = [];
      placer(cles, vers);
    });
  }
  accepter($("a-placer"), null);

  function carteGroupe({ taille, membres, chef }, i) {
    // Le chef en premier, puis l'ordre des inscrits.
    const siens = places.filter((p) => membres.includes(p.cle)).sort((a, b) => (b.cle === chef) - (a.cle === chef));
    const roles = [...new Set(siens.map((p) => p.role).filter(Boolean))].map((r) => `${r} ${siens.filter((p) => p.role === r).length}`).join("  ");
    const titre = element("h3", { id: `groupe-${i}` }, `Groupe ${i + 1} `, element("span", { className: "muted", textContent: `${siens.length}/${taille}` }));
    const retirer = element("button", { className: "retirer", type: "button", textContent: "×", title: "Supprimer ce groupe" });
    retirer.setAttribute("aria-label", `Supprimer le groupe ${i + 1}`);
    retirer.addEventListener("click", () => {
      if (siens.length && !confirm(`Supprimer le groupe ${i + 1} ? Ses membres reviennent dans la première colonne.`)) return;
      groupes = actuels().filter((_, j) => j !== i);
      afficherGroupes();
      sauver();
    });
    const zone = element("section", { className: "zone groupe", tabIndex: -1 },
      element("div", { className: "groupe-entete" }, titre, element("span", { className: "petit", textContent: roles }), retirer),
      element("ul", { className: "places" }, ...siens.map((p) => {
        const li = etiquette(p);
        li.append(couronne(p, i, p.cle === chef));
        return li;
      })));
    zone.classList.toggle("grand", taille > 20);
    zone.classList.toggle("complet", siens.length >= taille);
    zone.setAttribute("aria-labelledby", `groupe-${i}`);
    if (!siens.length) zone.append(element("p", { className: "muted petit", textContent: "Glisse des noms ici." }));
    if (siens.length < taille) zone.append(boutonPlacer("Placer ici", i));
    if (siens.length) {
      const macros = element("button", { className: "btn secondaire petit", type: "button", textContent: "Macros d'invitation" });
      macros.setAttribute("aria-label", `Macros d'invitation du groupe ${i + 1}`);
      macros.addEventListener("click", () => ouvrirMacros(`Macros du groupe ${i + 1}`, pourMacros(siens), chef));
      zone.append(element("div", { className: "groupe-macros" }, macros));
    }
    accepter(zone, i);
    return zone;
  }

  function afficherGroupes() {
    if (!groupes) return;
    const visibles = actuels();
    choisis = new Set(places.map((p) => p.cle).filter((c) => choisis.has(c)));
    const pris = new Set(visibles.flatMap((g) => g.membres));
    const restants = places.filter((p) => !pris.has(p.cle));
    const contenu = [element("h3", { textContent: `À placer (${restants.length})` })];
    for (const titre of new Set(restants.map((p) => p.titre))) {
      if (titre) contenu.push(element("h4", { textContent: titre }));
      contenu.push(element("ul", { className: "places" }, ...restants.filter((p) => p.titre === titre).map(etiquette)));
    }
    if (!restants.length) contenu.push(element("p", { className: "muted petit", textContent: places.length ? "Tout le monde est dans un groupe." : "Personne n'est inscrit pour le moment." }));
    if (pris.size) contenu.push(boutonPlacer("Remettre ici", null));
    $("a-placer").replaceChildren(...contenu);
    $("macros-tous").disabled = !places.length;
    $("aucun-groupe").hidden = visibles.length > 0;
    $("groupes").replaceChildren(...visibles.map(carteGroupe));
    montrerChoix();
  }

  for (const b of panneau.querySelectorAll("[data-taille]")) {
    b.addEventListener("click", () => {
      if (!groupes) return;
      if (groupes.length >= 50) return afficher("erreur", "Il y a déjà 50 groupes.");
      groupes = [...actuels(), { taille: Number(b.dataset.taille), membres: [], chef: null }];
      afficherGroupes();
      sauver();
    });
  }

  function recevoir(lus) {
    groupes = lus.groupes || [];
    version = lus.version;
    afficherGroupes();
  }
  return {
    montrer(e) {
      places = placesDe(e);
      if (!glisses.length) afficherGroupes(); // redessiner couperait le glisser-déposer
    },
    recevoirPersonnages(lus) {
      personnages = lus || {};
      if (!glisses.length) afficherGroupes();
    },
    recevoir: (lus) => { if (!envoi && !change && !glisses.length) recevoir(lus); },
    enAttente: () => envoi || change,
  };
}

// Une grande zone de texte, la même pour tous ceux qui gèrent l'évènement.
function installerTexte(panneau, adresse, partie, { titre, aide }) {
  panneau.innerHTML = `
    <form class="formulaire zone-texte">
      <label><span></span> <textarea rows="16" maxlength="20000" disabled></textarea></label>
      <p class="muted petit"></p>
      <div class="autre-version info" hidden><div><strong></strong><p></p></div></div>
      <div class="partage-actions"><button class="btn discord" type="submit" disabled>Enregistrer</button> <span class="muted petit" role="status"></span></div>
    </form>`;
  const q = (s) => panneau.querySelector(s);
  const [zone, bouton, autre] = [q("textarea"), q("[type=submit]"), q(".autre-version")];
  q("label span").textContent = titre;
  q("form > .muted").textContent = aide;
  let lu = { texte: "", version: null };
  const touche = () => zone.value.trim() !== (lu.texte || "");
  const signer = () => { q("[role=status]").textContent = lu.le ? `Enregistré par ${lu.par}, ${quand.format(lu.le)}.` : ""; };
  function recevoir(recu) {
    if (touche() && !zone.disabled) return; // ce qui est en train d'être écrit reste
    lu = recu;
    zone.value = lu.texte || "";
    zone.disabled = bouton.disabled = false;
    signer();
  }
  q("form").addEventListener("submit", (e) => {
    e.preventDefault();
    avec(bouton, async () => {
      const envoye = zone.value;
      try {
        lu = await api(`${adresse}/${partie}`, { method: "PUT", body: { texte: envoye, version: lu.version } });
        if (zone.value === envoye) zone.value = lu.texte;
        autre.hidden = true;
        signer();
        afficher("succes", "Enregistré.");
        panneau.dispatchEvent(new CustomEvent("enregistre"));
      } catch (err) {
        const actuel = err.message === "organisation_change" && (await api(adresse).catch(() => null))?.[partie];
        if (!actuel) return erreur(err.message);
        // Les deux textes sont montrés : le prochain enregistrement remplace celui de l'autre personne.
        lu = actuel;
        autre.hidden = false;
        autre.querySelector("strong").textContent = `${actuel.par} a enregistré ce texte pendant que tu écrivais :`;
        autre.querySelector("p").textContent = actuel.texte || "(vide)";
        afficher("erreur", "Ton texte n'est pas encore enregistré. Reprends ce que tu veux garder de l'autre version, puis enregistre à nouveau.");
      }
    });
  });
  return { recevoir, touche: () => !zone.disabled && touche(), texte: () => lu.texte || "", lu: () => !zone.disabled };
}

// Renvoie { montrer(evenement), charger() }.
export function installerOrganisation(adresse) {
  const groupes = installerGroupes($("panneau-organisation"), adresse);
  const notes = installerTexte($("panneau-notes"), adresse, "notes", {
    titre: "Notes", aide: "Visibles seulement par les organisateurs, les admins et les rôles qui gèrent les évènements.",
  });
  const panneau = $("panneau-feedback");
  const tot = element("p", { className: "muted" });
  const zone = element("div");
  panneau.append(tot, zone);
  const feedback = installerTexte(zone, adresse, "feedback", {
    titre: "Feedback", aide: "À compléter par les organisateurs après l'évènement : ce qui a bien marché, ce qu'il faut changer. Même visibilité que les notes.",
  });
  let evenement;

  function montrerFeedback() {
    const fin = (evenement.fin || evenement.debut + 3 * 3600) * 1000;
    const annule = evenement.etat === "annule";
    const ouvert = !annule && fin <= Date.now();
    tot.hidden = ouvert;
    zone.hidden = !ouvert;
    tot.textContent = annule ? "Cet évènement est annulé, il n'y a pas de feedback à donner." : `Le feedback se remplit une fois l'évènement terminé : ${quand.format(fin)}.`;
    $("feedback-attendu").hidden = !ouvert || !feedback.lu() || !!feedback.texte();
  }
  zone.addEventListener("enregistre", montrerFeedback);

  window.addEventListener("beforeunload", (e) => {
    if (groupes.enAttente() || notes.touche() || feedback.touche()) e.preventDefault();
  });

  return {
    montrer(e) {
      evenement = e;
      for (const nom of ["organisation", "feedback"]) {
        const onglet = document.querySelector(`[data-onglet="${nom}"]`);
        onglet.hidden = onglet.disabled = estBrouillon(e);
      }
      groupes.montrer(e);
      montrerFeedback();
    },
    // Une erreur ici n'empêche pas de se servir du reste de la page.
    async charger() {
      try {
        const lus = await api(adresse);
        groupes.recevoirPersonnages(lus.personnages);
        groupes.recevoir(lus.groupes);
        notes.recevoir(lus.notes);
        feedback.recevoir(lus.feedback);
        montrerFeedback();
      } catch (err) { afficher("erreur", `Groupes, notes et feedback : ${texteErreur(err.message)}`); }
    },
  };
}
