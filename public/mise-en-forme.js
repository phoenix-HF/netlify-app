// Mise en forme courante de Discord, pour l'aperçu. Tout passe par textContent, jamais par du HTML.
const C = "((?:\\\\.|[^\\\\])+?)"; // contenu, en sautant les caractères précédés d'un \
const STYLES = new RegExp([
  "\\\\([\\\\*_~`|])", `\\*\\*${C}\\*\\*`, `__${C}__`, `~~${C}~~`, `\\*${C}\\*`, `(?<!\\w)_${C}_(?!\\w)`,
  "`([^`]+)`", "\\[([^\\]]+)\\]\\((https?://[^\\s)]+)\\)", "(https?://[^\\s<]+)",
].join("|"), "s");
export function mettreEnForme(texte) {
  const noeuds = [];
  let reste = texte;
  for (let m; (m = STYLES.exec(reste)); reste = reste.slice(m.index + m[0].length)) {
    noeuds.push(reste.slice(0, m.index));
    const [, echappe, gras, souligne, barre, ital1, ital2, code, lien, adresse, url] = m;
    if (echappe) { noeuds.push(echappe); continue; }
    const balise = gras ? "strong" : souligne ? "u" : barre ? "s" : ital1 || ital2 ? "em" : code ? "code" : "a";
    const el = document.createElement(balise);
    if (balise === "a") {
      el.href = adresse || url;
      el.target = "_blank";
      el.rel = "noopener";
    }
    if (code || url) el.textContent = code || url;
    else el.append(...mettreEnForme(gras || souligne || barre || ital1 || ital2 || lien));
    noeuds.push(el);
  }
  return [...noeuds, reste];
}
