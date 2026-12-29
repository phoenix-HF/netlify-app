// Étapes d'un haut fait, montrées quand on ouvre sa carte : liste à cocher, compteurs et hauts faits à réaliser.
// Le contenu vient de /data/etapes.json (format décrit dans scripts/etapes.mjs), lu à la première ouverture.
import { api } from "/common.js";

let lecture = null;
const lireFichier = () => (lecture ??= api("/data/etapes.json").catch((err) => { lecture = null; throw err; }));

const nombre = (x) => x.toLocaleString("fr-BE");

function creer(balise, classe, ...contenu) {
  const e = document.createElement(balise);
  if (classe) e.className = classe;
  e.append(...contenu);
  return e;
}

// État d'une étape et de ses sous-étapes. fait : true, false, ou null si on ne sait pas.
// acquis : le haut fait est obtenu et cette étape était obligatoire. Elle est donc faite, même si l'API dit non
// (elle ne parle que d'un personnage, et un autre a pu la faire).
function evaluer(etape, joueur, acquis) {
  const { faites, compteurs, obtenus, faction } = joueur;
  const e = { ...etape };
  if (etape.steps) {
    const visibles = etape.steps.filter((s) => !s.faction || !faction || s.faction === faction);
    const min = etape.min && etape.min < visibles.length ? etape.min : 0;
    e.steps = visibles.map((s) => evaluer(s, joueur, acquis && !min));
    e.min = min;
    e.faites = e.steps.filter((s) => s.fait).length;
    e.inconnu = e.steps.some((s) => s.fait === null);
    // Une branche réduite à une étape (celle de sa faction) : on montre l'étape elle-même.
    if (e.steps.length === 1 && etape.id) return { ...e.steps[0], name: e.steps[0].name || etape.name };
    e.fait = acquis || !!faites?.has(etape.id) || (visibles.length > 0 && e.faites >= (min || visibles.length)) || (faites ? false : null);
    return e;
  }
  const ids = [etape.id, ...(etape.alt || [])];
  e.fait = acquis || ids.some((id) => faites?.has(id)) || obtenus.has(etape.hf) || (faites || etape.hf ? false : null);
  if (etape.total) e.compte = e.fait ? etape.total : compteurs ? Math.min(Math.max(...ids.map((id) => compteurs[id] || 0)), etape.total) : null;
  return e;
}

function rendreListe({ steps, min }, reussi) {
  const ul = creer("ul", "etapes");
  steps.forEach((s, i) => ul.append(rendreEtape(s, i, reussi && min > 0)));
  return ul;
}

// facultative : la liste demandait seulement quelques étapes et c'est réussi ; celle-ci n'est pas un manque.
function rendreEtape(etape, rang, facultative) {
  const etat = etape.fait ? ["faite", "✓", "Fait : "] : etape.fait === null || facultative ? ["", "–", ""] : ["a-faire", "✕", "Pas fait : "];
  const li = creer("li", `etape ${etat[0]}`);
  const marque = creer("span", "etape-marque", etat[1]);
  marque.setAttribute("aria-hidden", "true");
  const nom = etape.name || `Étape ${rang + 1}`;
  let titre = nom;
  if (etape.hf) {
    titre = creer("a", "", nom);
    titre.href = `#haut-fait-${etape.hf}`;
    titre.title = "Voir ce haut fait";
  }
  const contenu = creer("div", "etape-contenu", creer("span", "visually-hidden", etat[2]), titre);
  if (etape.total) contenu.append(...rendreCompteur(etape));
  if (etape.steps) {
    contenu.append(creer("span", "muted petit", ` ${resume(etape)}`));
    contenu.append(rendreListe(etape, etape.fait));
    li.classList.add("large");
  }
  li.append(marque, contenu);
  return li;
}

function rendreCompteur({ total, compte, div = 1, unit }) {
  const n = (x) => nombre(Math.floor(x / div)) + (unit ? ` ${unit}` : "");
  const texte = creer("span", "etape-compte", compte === null ? `sur ${n(total)}` : `${n(compte)} / ${n(total)}`);
  const jauge = creer("span", "hf-jauge", creer("span"));
  jauge.setAttribute("aria-hidden", "true");
  jauge.firstChild.style.width = `${((compte || 0) / total) * 100}%`;
  return [texte, jauge];
}

function resume({ steps, min, faites, fait, inconnu }) {
  if (inconnu) return min ? `au moins ${nombre(min)} sur ${nombre(steps.length)}` : nombre(steps.length);
  // Obtenu sans que l'API dise grâce à quelles étapes.
  if (min && fait && faites < min) return `il en fallait ${min > 1 ? nombre(min) : "une seule"} sur ${nombre(steps.length)}`;
  if (min) return `${nombre(faites)} faite${faites > 1 ? "s" : ""}, il en faut ${min > 1 ? `au moins ${nombre(min)}` : "une seule"} sur ${nombre(steps.length)}`;
  return `${nombre(faites)} / ${nombre(steps.length)}`;
}

// Contenu d'une carte ouverte. joueur : { faites: Set ou null, compteurs, obtenus: Set, faction, nom }.
export async function rendreEtapes(item, joueur) {
  const donnees = (await lireFichier())[item.id];
  if (!donnees) return creer("p", "muted petit", "Pas d'étape à montrer.");
  const arbre = evaluer(donnees, joueur, !!item.obtenu);
  const bloc = creer("div", "hf-detail");
  // Un compteur seul se suffit à lui-même.
  if (arbre.steps.length > 1) bloc.append(creer("p", "petit etapes-resume", `Étapes : ${resume(arbre)}`));
  // Un compteur sans nom reprend la description du haut fait.
  else if (!arbre.steps[0].name) arbre.steps[0].name = item.description;
  bloc.append(rendreListe(arbre, !!item.obtenu));
  if (!item.obtenu) {
    const note = creer("p", "muted petit");
    if (joueur.faites) note.textContent = `Progression de ${joueur.nom || "ton personnage"}. Ce que tes autres personnages ont fait peut manquer.`;
    else {
      const lien = creer("a", "", "Actualise tes données");
      lien.href = "/api/battlenet/connect";
      note.append(lien, " pour voir ce qui est déjà fait.");
    }
    bloc.append(note);
  }
  return bloc;
}
