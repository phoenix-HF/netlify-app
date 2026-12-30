// Bloc « Paramétrage avancé » d'un formulaire d'évènement ou de modèle : questions posées par le bot, places par rôle, faction.
const QUESTIONS = {
  role: "Rôle (Tank, Soigneur, DPS)",
  faction: "Faction (Horde ou Alliance)",
  classe: "Classe",
  specialisation: "Spécialisation",
  nombre: "Avec combien de personnages il vient",
};
const ROLES = { tank: "Tank", soigneur: "Soigneur", dps: "DPS" };
const FACTIONS = { horde: "Horde", alliance: "Alliance" };

// « Recherche : 2 Tank, 3 Soigneur, 10 DPS. Horde uniquement. », ou "".
export function recherche({ quotas, faction }) {
  const places = Object.entries(ROLES).filter(([role]) => quotas?.[role]).map(([role, nom]) => `${quotas[role]} ${nom}`);
  return [places.length && `Recherche : ${places.join(", ")}.`, faction && `${FACTIONS[faction]} uniquement.`].filter(Boolean).join(" ");
}

// Remplit le bloc, dans un formulaire qui a un champ « places ». Sinon « onglet » est ce formulaire : le bloc a son propre onglet, donc il ne se replie pas.
// Renvoie { valeurs(), montrer(evenement), bloquer(estFerme) }.
export function installerAvance(bloc, onglet = null) {
  bloc.innerHTML = `
    <details class="avance">
      <summary>Paramétrage avancé</summary>
      <fieldset>
        <legend>Questions du bot</legend>
        <p class="muted petit">Posées en privé dans Discord à ceux qui répondent « Présent ». Sans rien cocher, un clic suffit pour s'inscrire.</p>
        ${Object.entries(QUESTIONS).map(([q, nom]) => `<label class="case"><input type="checkbox" value="${q}"> ${nom} <span class="muted petit"></span></label>`).join("")}
        <p class="muted petit">Chaque personnage prend une place, et le bot pose les questions pour chacun. Si le rôle est demandé, sans réponse on n'est pas inscrit ; seuls les organisateurs gardent une place.</p>
      </fieldset>
      <fieldset>
        <legend>Composition recherchée</legend>
        <div class="places-role">${Object.entries(ROLES).map(([role, nom]) => `<label>${nom} <input type="number" min="0" max="500" step="1" placeholder="Libre" data-role="${role}"></label>`).join("")}</div>
        <p class="muted petit">Le maximum d'inscrits devient la somme des trois. Un rôle complet a sa propre liste d'attente. « Libre » : pas de limite pour ce rôle.</p>
        <label class="faction">Faction <select><option value="">Les deux</option>${Object.entries(FACTIONS).map(([id, nom]) => `<option value="${id}">${nom} uniquement</option>`).join("")}</select></label>
      </fieldset>
    </details>`;
  const details = bloc.querySelector("details");
  const cases = Object.fromEntries([...bloc.querySelectorAll("[type=checkbox]")].map((c) => [c.value, c]));
  const champs = [...bloc.querySelectorAll("[data-role]")];
  const faction = bloc.querySelector("select");
  const { places } = onglet || bloc.closest("form");
  if (onglet) {
    details.classList.add("en-onglet");
    details.open = true;
    for (const c of bloc.querySelectorAll("input, select")) c.setAttribute("form", onglet.id);
  }
  let voulues = new Set(); // cochées par l'admin, sans celles qu'un autre réglage impose
  let estFerme = false;
  let maximum = null; // celui tapé avant de choisir des places par rôle

  const quotas = () => (champs.some((c) => c.value !== "")
    ? Object.fromEntries(champs.map((c) => [c.dataset.role, c.value === "" ? null : Number(c.value)])) : null);

  function actualiser() {
    const q = quotas();
    // Ce que les autres réglages décident : [cochée ou non, pourquoi].
    const imposees = {
      ...(q && { role: [true, "nécessaire aux places par rôle"] }),
      ...(voulues.has("specialisation") && { role: [true, "donné par la spécialisation"], classe: [true, "nécessaire à la spécialisation"] }),
      ...(faction.value && { faction: [false, "déjà choisie plus bas"] }),
    };
    for (const [nom, c] of Object.entries(cases)) {
      c.checked = imposees[nom]?.[0] ?? voulues.has(nom);
      c.disabled = estFerme || !!imposees[nom];
      c.parentElement.querySelector("span").textContent = imposees[nom] ? `(${imposees[nom][1]})` : "";
    }
    for (const c of [...champs, faction]) c.disabled = estFerme;
    if (q && maximum === null) maximum = places.value;
    if (q) {
      const nombres = Object.values(q);
      places.value = nombres.includes(null) ? "" : nombres.reduce((a, b) => a + b, 0);
    } else if (maximum !== null) {
      places.value = maximum;
      maximum = null;
    }
    places.disabled = estFerme || !!q;
    places.title = q ? "Calculé avec les places par rôle du paramétrage avancé" : "";
  }
  details.addEventListener("input", ({ target }) => {
    if (target.type === "checkbox") voulues[target.checked ? "add" : "delete"](target.value);
    actualiser();
  });

  return {
    valeurs: () => ({ questions: Object.values(cases).filter((c) => c.checked).map((c) => c.value), quotas: quotas(), faction: faction.value || null }),
    montrer(e) {
      voulues = new Set(e.questions || []);
      for (const c of champs) c.value = e.quotas?.[c.dataset.role] ?? "";
      faction.value = e.faction || "";
      maximum = e.quotas ? "" : null;
      details.open = !!onglet || matchMedia("(min-width: 900px)").matches || !!(voulues.size || e.quotas || e.faction);
      actualiser();
    },
    bloquer(ferme) { estFerme = ferme; actualiser(); },
  };
}
