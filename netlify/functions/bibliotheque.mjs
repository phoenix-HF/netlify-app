import crypto from "node:crypto";
import { requireLogin } from "./_lib/admin.mjs";
import { accesEvenements } from "./_lib/droits.mjs";
import {
  compterImages, deleteImage, getImage, getLogo, listImages, renommerImage, saveImage, saveLogo,
} from "./_lib/bibliotheque-store.mjs";
import { estId } from "./_lib/evenements.mjs";
import { envoiDuSite, lireFormulaire } from "./_lib/images.mjs";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// Bibliothèques d'images d'un serveur Discord, pour ses admins : « fonds » et « icones ».
// GET    /api/bibliotheque/:serveur                 { fonds, icones, logo, iconeServeur }
// GET    /api/bibliotheque/:serveur/icone-discord   l'icône du serveur Discord, relayée pour pouvoir la dessiner dans l'éditeur
// PUT    /api/bibliotheque/:serveur/logo            { id } choisit le logo de la communauté ; null : l'icône Discord
// POST   /api/bibliotheque/:serveur/:genre          formulaire { nom, image, vignette }
// GET    /api/bibliotheque/:serveur/:genre/:id      l'image ; ?vignette pour la version réduite
// PATCH  /api/bibliotheque/:serveur/:genre/:id      { nom }
// DELETE /api/bibliotheque/:serveur/:genre/:id
const GENRES = ["fonds", "icones"];
const MAX = 200; // images par genre
const lireNom = (nom) => String(nom || "").trim().slice(0, 80) || "Sans nom";

const fichier = (contenu, type) => new Response(contenu, {
  // L'ID change à chaque nouvelle image : le navigateur peut la garder.
  headers: { "Content-Type": type, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=2592000" },
});

export default async (req, context) => {
  const { user, response } = requireLogin(req);
  if (response) return response;
  const { serveur, genre, id } = context.params;
  if (!estId(serveur) || !(await accesEvenements(user, serveur))) return json({ error: "evenements_reserves" }, 403);
  const { method } = req;
  const icone = user.guilds.find((g) => g.id === serveur)?.icon;

  if (!genre) {
    if (method !== "GET") return json({ error: "methode" }, 405);
    const [fonds, icones, logo] = await Promise.all([...GENRES.map((g) => listImages(serveur, g)), getLogo(serveur)]);
    return json({ fonds, icones, logo: icones.some((i) => i.id === logo) ? logo : null, iconeServeur: !!icone });
  }

  if (genre === "icone-discord" && !id) {
    if (method !== "GET") return json({ error: "methode" }, 405);
    if (!/^[0-9a-z_]+$/.test(icone || "")) return json({ error: "image_introuvable" }, 404);
    const res = await fetch(`https://cdn.discordapp.com/icons/${serveur}/${icone}.png?size=512`).catch(() => null);
    if (!res?.ok) return json({ error: "image_introuvable" }, 502);
    return fichier(await res.arrayBuffer(), "image/png");
  }

  // Un autre site ne peut pas envoyer de JSON sans pré-vérification CORS.
  if (["PUT", "PATCH"].includes(method) && !(req.headers.get("content-type") || "").includes("application/json")) {
    return json({ error: "json_attendu" }, 415);
  }

  if (genre === "logo" && !id) {
    if (method !== "PUT") return json({ error: "methode" }, 405);
    const choix = (await req.json().catch(() => null))?.id ?? null;
    if (choix !== null && !(await listImages(serveur, "icones")).some((i) => i.id === choix)) return json({ error: "image_introuvable" }, 404);
    await saveLogo(serveur, choix);
    return json({ logo: choix });
  }
  if (!GENRES.includes(genre)) return json({ error: "image_introuvable" }, 404);

  if (!id) {
    if (method !== "POST") return json({ error: "methode" }, 405);
    if (!envoiDuSite(req)) return json({ error: "image_invalide" }, 415);
    if ((await compterImages(serveur, genre)) >= MAX) return json({ error: "bibliotheque_pleine" }, 409);
    const { champs, images, error, status } = await lireFormulaire(req, ["image", "vignette"]);
    if (error) return json({ error }, status);
    if (!images.image || !images.vignette) return json({ error: "image_invalide" }, 400);
    const nouvelle = { id: crypto.randomUUID(), nom: lireNom(champs.get("nom")) };
    await saveImage(serveur, genre, nouvelle.id, { ...images, nom: nouvelle.nom });
    return json({ image: nouvelle }, 201);
  }

  if (!/^[0-9a-f-]{36}$/.test(id)) return json({ error: "image_introuvable" }, 404);
  if (method === "GET") {
    const image = await getImage(serveur, genre, id, new URL(req.url).searchParams.has("vignette"));
    return image ? fichier(image.contenu, image.type) : json({ error: "image_introuvable" }, 404);
  }
  if (method === "PATCH") {
    const nom = lireNom((await req.json().catch(() => null))?.nom);
    return (await renommerImage(serveur, genre, id, nom)) ? json({ image: { id, nom } }) : json({ error: "image_introuvable" }, 404);
  }
  if (method === "DELETE") {
    await deleteImage(serveur, genre, id);
    if (genre === "icones" && (await getLogo(serveur)) === id) await saveLogo(serveur, null);
    return json({ ok: true });
  }
  return json({ error: "methode" }, 405);
};

export const config = {
  path: ["/api/bibliotheque/:serveur", "/api/bibliotheque/:serveur/:genre", "/api/bibliotheque/:serveur/:genre/:id"],
};
