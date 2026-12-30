import { estId, estLeBot, MAX } from "./_lib/evenements.mjs";
import { nettoyer, nettoyerEmojis } from "./_lib/questions.mjs";
import { getFuseau } from "./_lib/fuseaux.mjs";
import { reglagesMessages } from "./_lib/textes-store.mjs";
import { salonsDuBot } from "./_lib/discord.mjs";
import { suivreOnglet } from "./_lib/onglet-discord.mjs";
import { getEvenement, listEvenements, saveEmojis, saveEvenement, saveInscrits, saveVersionBot, VIDE } from "./_lib/evenements-store.mjs";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// Réservé au bot du NAS (voir estLeBot).
// GET /api/bot/evenements                     évènements ouverts, lus au démarrage du bot
// PUT /api/bot/evenements                     { emojis: { icône: ID } }, les emojis du bot pour les icônes du jeu
// GET /api/bot/evenements/:serveur            { fuseau }, pour lire les heures tapées dans une commande
// GET /api/bot/evenements/:serveur/:message   { evenement }
// PUT /api/bot/evenements/:serveur/:message   { evenement, prioritaire, inscrits, ordre, retraits } enregistre les inscrits, et renvoie
//     l'évènement du site. Celui du bot ne le remplace que s'il est prioritaire (changé dans Discord) ou inconnu ici.
//     Le maximum, l'image, le paramétrage avancé, le classement et l'affichage dans l'onglet « Évènements » ne viennent que du site : le bot ne les change jamais.
// Chaque évènement renvoyé porte aussi le fuseau et les textes changés de son serveur.
const avecReglages = async (e) => {
  const { fuseau, textes } = await reglagesMessages(e.serveur);
  return { ...e, fuseau, textes };
};

export default async (req, context) => {
  if (!estLeBot(req)) return json({ error: "bot_inconnu" }, 401);
  const { serveur, message } = context.params || {};
  await saveVersionBot(Number(req.headers.get("x-bot-version")) || 1);

  if (!serveur) {
    if (req.method === "PUT") {
      await saveEmojis(nettoyerEmojis((await req.json().catch(() => null))?.emojis));
      return json({ ok: true });
    }
    if (req.method !== "GET") return json({ error: "methode" }, 405);
    return json({ evenements: await Promise.all((await listEvenements()).filter((e) => e.etat === "ouvert").map(avecReglages)) });
  }
  if (estId(serveur) && !message) return req.method === "GET" ? json({ fuseau: await getFuseau(serveur) }) : json({ error: "methode" }, 405);
  if (!estId(serveur) || !estId(message)) return json({ error: "evenement_introuvable" }, 404);

  let evenement = await getEvenement(serveur, message);
  if (req.method === "GET") return evenement ? json({ evenement: await avecReglages(evenement) }) : json({ error: "evenement_introuvable" }, 404);
  if (req.method !== "PUT") return json({ error: "methode" }, 405);

  const body = (await req.json().catch(() => null)) || {};
  const inscrits = {};
  for (const statut of Object.keys(VIDE)) {
    if (["attente", "incomplet"].includes(statut) && !body.inscrits?.[statut]) continue; // ancien bot : voir classer()
    inscrits[statut] = (Array.isArray(body.inscrits?.[statut]) ? body.inscrits[statut] : [])
      .filter((m) => estId(m?.id)).map(({ id, nom, personnages }) => ({ id, nom: String(nom || "").slice(0, 100), ...nettoyer(personnages) }));
  }

  inscrits.ordre = Number(body.ordre) || 0; // dernier classement du site que le bot a appliqué
  inscrits.retraits = Number(body.retraits) || 0; // dernière personne retirée sur le site, pour le bot

  if (!evenement || body.prioritaire) {
    const { salon, createur, titre, description, debut, fin, etat } = body.evenement || {};
    if (!estId(salon) || !estId(createur) || !titre || !Number.isInteger(debut)) return json({ error: "evenement_invalide" }, 400);
    // Créé avec une commande Discord : montré dans l'onglet « Évènements », sauf si son salon est privé.
    const onglet = evenement ? evenement.onglet : (await salonsDuBot(serveur)).salons.some((s) => s.id === salon && !s.prive);
    evenement = {
      ...evenement, serveur, message, salon, createur, debut, onglet,
      // Un ancien bot ne connaît pas l'heure de fin : la durée est gardée.
      fin: Number.isInteger(fin) && fin > debut ? fin : evenement?.fin ? evenement.fin + debut - evenement.debut : null,
      titre: String(titre).slice(0, MAX.titre),
      description: String(description || "").slice(0, MAX.description),
      etat: etat === "annule" ? "annule" : "ouvert",
    };
    await saveEvenement(evenement);
  }
  await saveInscrits(serveur, message, inscrits);
  await suivreOnglet(evenement);
  return json({ evenement: await avecReglages(evenement) });
};

export const config = { path: ["/api/bot/evenements", "/api/bot/evenements/:serveur", "/api/bot/evenements/:serveur/:message"] };
