// Image « Haut fait obtenu », dans l'esprit du bandeau affiché par le jeu : un bandeau doré par haut fait, l'un sous l'autre.
// Le cadre est un dessin d'origine ; le texte utilise la police Marcellus (licence OFL, dans _assets).
import sharp from "sharp";

const LARGEUR = 760;
const HAUTEUR = 150; // d'un bandeau, marge comprise
const ICONE = { x: 34, y: 27, cote: 96 };
const TEXTE = { x: 150, largeur: 484 }; // entre l'icône et l'écusson
const ECUSSON = { x: 690, y: 75 }; // centre

const echapper = (t) => t.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);

// Rameau de laurier, posé aux coins du cadre.
const feuille = (x, y, angle) => `<path d="M0 0C5-8 16-9 23-3C16 4 6 5 0 0Z" transform="translate(${x} ${y}) rotate(${angle})"/>`;
const rameau = [feuille(0, 0, -8), feuille(17, -1, -28), feuille(16, 2, 18), feuille(34, 0, -8), feuille(-2, 3, 72), feuille(-3, 20, 92)].join("");
const rameauCourt = [feuille(0, 0, -8), feuille(17, -1, -28), feuille(16, 2, 18), feuille(34, 0, -8)].join("");
const coin = (x, y, sx, sy) => `<g transform="translate(${x} ${y}) scale(${sx} ${sy})">${rameau}</g>`;

const CADRE = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${LARGEUR}" height="${HAUTEUR}">
  <defs>
    <linearGradient id="or" x2="0" y2="1"><stop offset="0" stop-color="#f7dc8b"/><stop offset=".45" stop-color="#a8741f"/><stop offset=".55" stop-color="#7a4f12"/><stop offset="1" stop-color="#d9ac4a"/></linearGradient>
    <linearGradient id="bois" x2="0" y2="1"><stop offset="0" stop-color="#3a1f08"/><stop offset=".5" stop-color="#7d4a14"/><stop offset="1" stop-color="#3b1f07"/></linearGradient>
    <radialGradient id="lueur"><stop offset="0" stop-color="#e8a03a" stop-opacity=".55"/><stop offset="1" stop-color="#e8a03a" stop-opacity="0"/></radialGradient>
    <linearGradient id="ecu" x2="1" y2="1"><stop offset="0" stop-color="#4a4a52"/><stop offset="1" stop-color="#17171b"/></linearGradient>
  </defs>
  <rect x="14" y="16" width="732" height="118" rx="12" fill="#120a03"/>
  <rect x="16" y="18" width="728" height="114" rx="11" fill="url(#or)"/>
  <rect x="22" y="24" width="716" height="102" rx="7" fill="#1c0f04"/>
  <rect x="24" y="26" width="712" height="98" rx="6" fill="url(#bois)"/>
  <ellipse cx="392" cy="82" rx="300" ry="46" fill="url(#lueur)"/>
  <rect x="${ICONE.x - 7}" y="${ICONE.y - 7}" width="${ICONE.cote + 14}" height="${ICONE.cote + 14}" rx="9" fill="#120a03"/>
  <rect x="${ICONE.x - 5}" y="${ICONE.y - 5}" width="${ICONE.cote + 10}" height="${ICONE.cote + 10}" rx="8" fill="url(#or)"/>
  <rect x="${ICONE.x}" y="${ICONE.y}" width="${ICONE.cote}" height="${ICONE.cote}" fill="#1a1a1a"/>
  <g transform="translate(${ECUSSON.x} ${ECUSSON.y})">
    <path d="M-34-36Q-17-30 0-39Q17-30 34-36V2C34 22 17 34 0 42C-17 34-34 22-34 2Z" fill="url(#or)" stroke="#120a03" stroke-width="2"/>
    <path d="M-27-28Q-14-23 0-31Q14-23 27-28V1C27 17 14 27 0 34C-14 27-27 17-27 1Z" fill="url(#ecu)" stroke="#120a03"/>
  </g>
  <g fill="url(#or)" stroke="#2a1604" stroke-width="1">
    ${coin(18, 18, 1, 1)}${coin(742, 18, -1, 1)}${coin(18, 132, 1, -1)}${coin(742, 132, -1, -1)}
    <g transform="translate(380 17) scale(1 .8)">${rameauCourt}</g><g transform="translate(380 17) scale(-1 .8)">${rameauCourt}</g>
  </g>
</svg>`);

const ETOILE = `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36"><path fill="#f3cf72" d="M18 1l5 11 12 1-9 8 3 12-11-7-11 7 3-12-9-8 12-1z"/></svg>`;

async function rendreTexte(police, contenu, taille, couleur, options) {
  const { data, info } = await sharp({
    text: { text: `<span foreground="${couleur}">${echapper(contenu)}</span>`, font: `Marcellus ${taille}`, fontfile: police, rgba: true, dpi: 72, ...options },
  }).png().toBuffer({ resolveWithObject: true });
  return { input: data, width: info.width, height: info.height };
}

// Le plus grand des essais qui tient : sur une ligne, puis sur deux. Renvoie { input, width, height }.
async function texte(police, contenu, tailles, couleur, largeurMax = Infinity) {
  let rendu;
  for (const taille of tailles) {
    rendu = await rendreTexte(police, contenu, taille, couleur);
    if (rendu.width <= largeurMax) return rendu;
  }
  return rendreTexte(police, contenu, 20, couleur, { width: largeurMax, align: "centre", wrap: "word" });
}

const centrer = ({ input, width, height }, x, y) => ({ input, left: Math.round(x - width / 2), top: Math.round(y - height / 2) });

// hautsFaits : [{ name, points, icone }], icone en WebP ou null. police : chemin de la police. Renvoie un PNG à fond transparent.
export async function imageHautsFaits(hautsFaits, police) {
  const milieu = TEXTE.x + TEXTE.largeur / 2;
  const bandeaux = await Promise.all(hautsFaits.map(async ({ name, points, icone }) => {
    const [entete, nom, valeur] = await Promise.all([
      texte(police, "Haut fait obtenu", [20], "#f3cf72"),
      texte(police, name.replace(/\s+/g, " "), [32, 28, 24], "#ffffff", TEXTE.largeur),
      points ? texte(police, String(points), [30, 22], "#ffffff", 46) : { input: Buffer.from(ETOILE), width: 36, height: 36 },
    ]);
    return [
      { input: CADRE, left: 0, top: 0 },
      icone && { input: await sharp(icone).resize(ICONE.cote, ICONE.cote, { kernel: "lanczos3" }).png().toBuffer(), left: ICONE.x, top: ICONE.y },
      centrer(entete, milieu, 48),
      centrer(nom, milieu, 90),
      centrer(valeur, ECUSSON.x, ECUSSON.y - 1),
    ].filter(Boolean);
  }));
  return sharp({ create: { width: LARGEUR, height: HAUTEUR * hautsFaits.length, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(bandeaux.flatMap((calques, i) => calques.map((c) => ({ ...c, top: c.top + i * HAUTEUR }))))
    .png().toBuffer();
}
