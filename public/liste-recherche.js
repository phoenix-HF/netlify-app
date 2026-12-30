// Menu déroulant où l'on tape les premières lettres (« combobox »).

const simple = (texte) => texte.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
let compteur = 0;

// bloc : un élément qui contient le champ (input) et une liste vide (ul).
// options : [{ valeur, nom, texte, detail, icone, fixe }]. nom : ce que la recherche lit ; fixe : toujours proposée, à la fin.
// choisir(valeur) est appelée quand une option est choisie. Renvoie { montrer(texte, valeur) } : ce que dit le champ fermé.
export function installerListe(bloc, { options, vide, choisir }) {
  const [champ, liste] = [bloc.querySelector("input"), bloc.querySelector("ul")];
  const base = `liste-${++compteur}`;
  let affiche = "";
  let actuelle = null; // la valeur choisie
  let active = -1;
  let tapee = false; // tant que rien n'est tapé, tout est proposé
  liste.id = base;
  liste.setAttribute("role", "listbox");
  for (const [nom, valeur] of Object.entries({ role: "combobox", "aria-autocomplete": "list", "aria-controls": base, "aria-expanded": "false" })) champ.setAttribute(nom, valeur);

  const lignes = () => [...liste.querySelectorAll("[role=option]")];
  function activer(i) {
    const toutes = lignes();
    active = toutes.length ? (i + toutes.length) % toutes.length : -1;
    toutes.forEach((li, j) => li.classList.toggle("active", j === active));
    if (active < 0) return champ.removeAttribute("aria-activedescendant");
    champ.setAttribute("aria-activedescendant", toutes[active].id);
    toutes[active].scrollIntoView({ block: "nearest" });
  }
  function trouver() {
    const q = tapee ? simple(champ.value.trim()) : "";
    const [libres, fixes] = [options().filter((o) => !o.fixe), options().filter((o) => o.fixe)];
    const debut = libres.filter((o) => simple(o.nom).startsWith(q));
    const dedans = libres.filter((o) => !debut.includes(o) && simple(o.nom).includes(q));
    return { trouvees: [...debut, ...dedans], fixes };
  }
  function ouvrir() {
    const { trouvees, fixes } = trouver();
    liste.replaceChildren(...[...trouvees, ...fixes].map((o, i) => {
      const li = document.createElement("li");
      li.id = `${base}-${i}`;
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", o.valeur === actuelle);
      li.classList.toggle("fixe", !!o.fixe);
      if (o.icone) li.append(Object.assign(document.createElement("img"), { src: `/icones-jeu/${o.icone}.png`, alt: "", width: 20, height: 20 }));
      li.append(o.texte);
      if (o.detail) li.append(Object.assign(document.createElement("span"), { className: "muted petit", textContent: o.detail }));
      li.addEventListener("click", () => { fermer(); choisir(o.valeur); });
      return li;
    }));
    if (!trouvees.length && vide && tapee) liste.prepend(Object.assign(document.createElement("li"), { className: "vide muted petit", textContent: vide }));
    liste.hidden = false;
    champ.setAttribute("aria-expanded", "true");
    const choisie = lignes().findIndex((li) => li.getAttribute("aria-selected") === "true");
    activer(tapee || choisie < 0 ? 0 : choisie);
  }
  function fermer() {
    liste.hidden = true;
    tapee = false;
    champ.value = affiche;
    champ.setAttribute("aria-expanded", "false");
    champ.removeAttribute("aria-activedescendant");
  }
  // Cliquer dans la liste ne retire pas le focus du champ, qui la fermerait.
  liste.addEventListener("mousedown", (e) => e.preventDefault());
  champ.addEventListener("click", () => { if (liste.hidden) { champ.select(); ouvrir(); } });
  champ.addEventListener("input", () => { tapee = true; ouvrir(); });
  champ.addEventListener("blur", fermer);
  champ.addEventListener("keydown", (e) => {
    const pas = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (pas) {
      e.preventDefault();
      if (liste.hidden) ouvrir(); else activer(active + pas);
    } else if (e.key === "Enter" && !liste.hidden) {
      e.preventDefault();
      lignes()[active]?.click();
    } else if (e.key === "Escape" && !liste.hidden) {
      e.preventDefault();
      fermer();
    }
  });
  return {
    montrer(texte, valeur) {
      affiche = champ.value = texte;
      actuelle = valeur;
    },
  };
}
