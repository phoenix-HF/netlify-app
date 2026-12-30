import { getImage } from "./_lib/evenements-store.mjs";

// GET /api/images-evenements/:nom   l'image d'un évènement. Publique : c'est Discord qui la lit.
// Le nom est tiré au hasard et change à chaque nouvelle image, elle peut donc rester en cache.
export default async (req, context) => {
  const { nom } = context.params;
  const image = /^[0-9a-f-]{36}$/.test(nom) ? await getImage(nom) : null;
  if (!image) return new Response("Image introuvable", { status: 404 });
  return new Response(image.contenu, {
    headers: {
      "Content-Type": image.type,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
};

export const config = { path: "/api/images-evenements/:nom" };
