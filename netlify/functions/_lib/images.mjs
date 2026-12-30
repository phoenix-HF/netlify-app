// Type d'une image, d'après ses premiers octets. null si Discord ne sait pas l'afficher.
export function typeImage(octets) {
  const debut = octets.subarray(0, 12).toString("latin1");
  if (debut.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (debut.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (/^GIF8[79]a/.test(debut)) return "image/gif";
  if (/^RIFF[^]{4}WEBP/.test(debut)) return "image/webp";
  return null;
}

// Netlify refuse les envois de plus de 6 Mo, encodage compris.
export const ENVOI_MAX = 4.25 * 1024 * 1024;

// Un formulaire multipart part d'un autre site sans pré-vérification CORS : on vérifie d'où il vient.
export const envoiDuSite = (req) =>
  (req.headers.get("content-type") || "").startsWith("multipart/form-data")
  && ["same-origin", null].includes(req.headers.get("sec-fetch-site"));

// Lit les images d'un formulaire. Renvoie { champs, images: { nom: { contenu, type } } } ou { error, status }.
export async function lireFormulaire(req, noms) {
  const champs = await req.formData().catch(() => null);
  if (!champs) return { error: "image_invalide", status: 400 };
  const images = {};
  let total = 0;
  for (const nom of noms) {
    const fichier = champs.get(nom);
    if (!(fichier instanceof Blob)) continue;
    const contenu = Buffer.from(await fichier.arrayBuffer());
    total += contenu.length;
    if (total > ENVOI_MAX) return { error: "image_trop_lourde", status: 413 };
    const type = typeImage(contenu);
    if (!type) return { error: "image_invalide", status: 400 };
    images[nom] = { contenu, type };
  }
  return { champs, images };
}
