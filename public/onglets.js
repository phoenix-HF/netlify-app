// Onglets d'une page : <div class="onglets" role="tablist"> avec des boutons role="tab" data-onglet="nom",
// et un panneau id="panneau-nom" pour chacun. L'onglet ouvert est dans l'adresse (#nom).
export function installerOnglets(barre) {
  const onglets = [...barre.querySelectorAll("[role=tab]")];
  const nomDe = (o) => o.dataset.onglet;
  const ouvrir = (nom, { adresse = true } = {}) => {
    const choisi = onglets.find((o) => nomDe(o) === nom && !o.disabled) || onglets.find((o) => !o.disabled);
    for (const o of onglets) {
      o.setAttribute("aria-selected", o === choisi);
      o.tabIndex = o === choisi ? 0 : -1;
      document.getElementById(`panneau-${nomDe(o)}`).hidden = o !== choisi;
    }
    if (adresse) history.replaceState(null, "", `#${nomDe(choisi)}`);
  };
  for (const o of onglets) {
    const panneau = document.getElementById(`panneau-${nomDe(o)}`);
    o.id = `onglet-${nomDe(o)}`;
    o.setAttribute("aria-controls", panneau.id);
    panneau.setAttribute("role", "tabpanel");
    panneau.setAttribute("aria-labelledby", o.id);
    o.addEventListener("click", () => ouvrir(nomDe(o)));
  }
  barre.addEventListener("keydown", (e) => {
    const actifs = onglets.filter((o) => !o.disabled);
    const i = actifs.indexOf(document.activeElement);
    const vers = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: -1 }[e.key];
    if (i < 0 || vers === undefined) return;
    e.preventDefault();
    const suivant = actifs.at(vers % actifs.length);
    suivant.focus();
    ouvrir(nomDe(suivant));
  });
  const suivreAdresse = () => ouvrir(location.hash.slice(1), { adresse: false });
  window.addEventListener("hashchange", suivreAdresse);
  suivreAdresse();
  return ouvrir;
}
