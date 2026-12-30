import crypto from "node:crypto";
import { empeche } from "../../../public/secret-santa-regles.js";

// Le tirage au sort du Secret Santa : { celui qui offre: celui qui reçoit }, avec des ID Discord.
// Il forme une seule grande ronde : personne ne s'offre à soi-même, et deux personnes ne s'offrent jamais l'une à l'autre.
const ESSAIS = 5000;

function melanger(liste) {
  const m = [...liste];
  for (let i = m.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [m[i], m[j]] = [m[j], m[i]];
  }
  return m;
}
const relier = (ronde) => Object.fromEntries(ronde.map((id, i) => [id, ronde[(i + 1) % ronde.length]]));
const interdit = (exclusions, a, b) => exclusions.some((paire) => paire.includes(a) && paire.includes(b));
const permise = (ronde, exclusions) => ronde.every((id, i) => !interdit(exclusions, id, ronde[(i + 1) % ronde.length]));

// participants : [{ id }]. exclusions : [[id, id]], ceux qui ne doivent pas se tirer. Renvoie { liens } ou { error }.
export function tirer(participants, exclusions) {
  const error = empeche(participants, exclusions);
  if (error) return { error };
  const ids = participants.map((p) => p.id);
  // On retire tout à chaque essai : tous les tirages permis ont la même chance.
  for (let essai = 0; essai < ESSAIS; essai++) {
    const ronde = melanger(ids);
    if (permise(ronde, exclusions)) return { liens: relier(ronde) };
  }
  return { error: "santa_exclusions" };
}

// Quelqu'un part après le tirage : celui qui lui offrait un cadeau reprend sa personne. Les autres ne changent pas.
// Si une exclusion l'empêche, une seule autre personne change de place dans la ronde.
export function retirerDuTirage(liens, parti, exclusions) {
  const ronde = [];
  for (let id = liens[parti]; id !== parti; id = liens[id]) ronde.push(id);
  if (permise(ronde, exclusions)) return relier(ronde);
  const possibles = [];
  for (const id of ronde) {
    const reste = ronde.filter((autre) => autre !== id);
    for (let i = 0; i < reste.length; i++) {
      const essai = [...reste.slice(0, i), id, ...reste.slice(i)];
      if (permise(essai, exclusions)) possibles.push(essai);
    }
  }
  const change = (r) => { const l = relier(r); return Object.keys(l).filter((id) => l[id] !== liens[id]).length; };
  const [mieux] = melanger(possibles).sort((a, b) => change(a) - change(b));
  return relier(mieux || ronde); // rien ne convient : mieux vaut une exclusion oubliée que quelqu'un sans cadeau
}

// Le propriétaire du site peut consulter le tirage. S'il participe, la ligne de celui qui lui offre un cadeau est cachée, avec d'autres
// prises au hasard : cachée seule, elle se devinerait par élimination. Renvoie les ID de ceux dont la ligne est cachée.
const SUSPECTS = 3;
export function masquer(liens, proprietaire, exclusions) {
  if (!liens[proprietaire]) return [];
  const sonPereNoel = Object.keys(liens).find((id) => liens[id] === proprietaire);
  const caches = new Set([sonPereNoel]);
  // Le bout de la chaîne qu'il voit à partir de lui ne peut pas lui offrir : la ronde se fermerait trop tôt.
  const suspects = () => {
    let bout = liens[proprietaire];
    while (!caches.has(bout)) bout = liens[bout];
    return [...caches].filter((id) => id !== bout && !interdit(exclusions, id, proprietaire)).length;
  };
  for (const id of melanger(Object.keys(liens).filter((autre) => autre !== proprietaire && autre !== sonPereNoel))) {
    if (caches.size > SUSPECTS && suspects() >= SUSPECTS) break;
    caches.add(id);
  }
  return melanger([...caches]); // la première ajoutée est la bonne : l'ordre ne doit pas le dire
}

// Après un départ : si une des lignes changées, ou celle de la personne partie, était cachée, elles le restent toutes.
export function suivreMasques(masques, anciens, liens, parti, proprietaire) {
  if (!liens[proprietaire]) return [];
  const changes = Object.keys(liens).filter((id) => liens[id] !== anciens[id]);
  const gardes = masques.filter((id) => id !== parti);
  if (![parti, ...changes].some((id) => masques.includes(id))) return gardes;
  return melanger(new Set([...gardes, ...changes.filter((id) => id !== proprietaire)]));
}
