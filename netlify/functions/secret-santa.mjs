import { guildRole, isOwner, requireLogin } from "./_lib/admin.mjs";
import { nouvelId } from "./_lib/brouillons-store.mjs";
import { salonsDuBot } from "./_lib/discord.mjs";
import { accesEvenements } from "./_lib/droits.mjs";
import { estId } from "./_lib/evenements.mjs";
import { getFuseau } from "./_lib/fuseaux.mjs";
import { annoncer, direTirage, etatLocal, lireSanta, suivreAnnonce } from "./_lib/secret-santa.mjs";
import { deleteTirage, effacerSecrets, getSalonSanta, getSanta, getSouhait, getTirage, listSantas, saveSanta, saveSouhait, saveTirage } from "./_lib/secret-santa-store.mjs";
import { masquer, retirerDuTirage, suivreMasques, tirer } from "./_lib/tirage.mjs";
import { MAX, MIN_PARTICIPANTS } from "../../public/secret-santa-regles.js";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// Secret Santa d'un serveur. Tous ses membres participent ; ceux qui gèrent les évènements l'organisent.
// Le tirage est secret, même pour eux : chacun ne reçoit que sa ligne, et /tirage est réservé au propriétaire du site.
// GET    /api/secret-santa/:serveur                     { gere, bot, salon, santas } ; bot et salon pour ceux qui organisent
// POST   /api/secret-santa/:serveur                     { titre, regles, budget, fin, echange } ouvre les inscriptions et publie l'annonce
// GET    /api/secret-santa/:serveur/:id                 { gere, santa, moi: { souhait, offre } | null }
// PATCH  /api/secret-santa/:serveur/:id                 les mêmes champs, et/ou { exclusions } avant le tirage
// PUT    /api/secret-santa/:serveur/:id/participation   { souhait } s'inscrit, ou change ses idées cadeaux ; DELETE se désinscrit, avant le tirage
// DELETE /api/secret-santa/:serveur/:id/participants/:membre   retire quelqu'un, même après le tirage
// POST   /api/secret-santa/:serveur/:id/annoncer | tirer | rouvrir | annuler
// POST   /api/secret-santa/:serveur/:id/prevenir        envoie cinq messages privés ; à rappeler tant que santa.prevenir.restent > 0
// GET    /api/secret-santa/:serveur/:id/tirage          pour le propriétaire du site
// Rien ici ne doit écrire le tirage dans les journaux, ni en dire quoi que ce soit dans une erreur.
const METHODES = { participation: ["PUT", "DELETE"], participants: ["DELETE"], tirage: ["GET"] };
const ACTIONS = ["annoncer", "tirer", "rouvrir", "annuler", "prevenir"];
const PAR_APPEL = 5;
const ESSAIS = 8;

const changer = async (serveur, id, modifier) => {
  // Plusieurs personnes s'inscrivent en même temps juste après l'annonce : on relit et on recommence.
  for (let essai = 0; essai < ESSAIS; essai++) {
    const lu = await getSanta(serveur, id);
    if (!lu) return { error: "santa_introuvable", status: 404 };
    const recu = await modifier(lu.santa);
    if (recu.error) return recu;
    if (await saveSanta(recu.santa, lu.etag)) return recu;
    await recu.abandonner?.();
    await new Promise((suite) => setTimeout(suite, 30 + Math.random() * 120 * (essai + 1)));
  }
  return { error: "santa_occupe", status: 409 };
};

// Ce qu'on montre du Secret Santa. Les exclusions et l'envoi des messages privés sont pour ceux qui organisent.
async function vue(s, gere, fuseau) {
  const { serveur, id, titre, regles, budget, fin, echange, salon, message, participants, exclusions, createur } = s;
  const lu = gere && s.etat === "tire" ? await getTirage(s) : null;
  const bloques = lu ? participants.filter((p) => lu.tirage.bloques.includes(p.id)).map((p) => p.nom) : [];
  return {
    serveur, id, titre, regles, budget, fin, echange, salon, message, participants, createur, etat: etatLocal(s, fuseau),
    ...(gere && { exclusions }), ...(lu && { prevenir: { restent: lu.tirage.aPrevenir.length, bloques } }),
  };
}

async function maPart(s, user) {
  if (!s.participants.some((p) => p.id === user.id)) return null;
  const [souhait, lu] = await Promise.all([getSouhait(s, user.id), s.etat === "tire" ? getTirage(s) : null]);
  const recoit = lu && s.participants.find((p) => p.id === lu.tirage.liens[user.id]);
  return { souhait, offre: recoit ? { ...recoit, souhait: await getSouhait(s, recoit.id) } : null };
}

function lireExclusions(recues, { participants }) {
  const connu = (id) => participants.some((p) => p.id === id);
  const valable = (paire) => Array.isArray(paire) && paire.length === 2 && paire[0] !== paire[1] && paire.every(connu);
  if (!Array.isArray(recues) || recues.length > 1000 || !recues.every(valable)) return null;
  return [...new Map(recues.map((paire) => [[...paire].sort().join(), [...paire].sort()])).values()];
}

async function prevenir(s) {
  const lu = await getTirage(s);
  if (!lu) return { error: "santa_sans_tirage", status: 409 };
  const { tirage } = lu;
  const lot = tirage.aPrevenir.slice(0, PAR_APPEL);
  if (!lot.length) return {};
  // Retirés de la liste avant l'envoi : deux personnes qui cliquent n'écrivent pas deux fois.
  if (!(await saveTirage(s, { ...tirage, aPrevenir: tirage.aPrevenir.slice(PAR_APPEL) }, lu.etag))) return { error: "santa_occupe", status: 409 };
  const [bloques, reste] = [[], []];
  for (const id of lot) {
    const recoit = s.participants.find((p) => p.id === tirage.liens[id]);
    const raison = reste.length || !recoit ? "erreur" : await direTirage(s, id, recoit);
    if (raison === "bloque") bloques.push(id);
    else if (raison) reste.push(id);
  }
  for (let essai = 0; essai < ESSAIS && (bloques.length || reste.length); essai++) {
    const actuel = await getTirage(s);
    if (!actuel) break;
    const { aPrevenir, bloques: deja, ...autres } = actuel.tirage;
    if (await saveTirage(s, { ...autres, aPrevenir: [...reste, ...aPrevenir], bloques: [...deja, ...bloques] }, actuel.etag)) break;
  }
  return reste.length ? { error: "santa_mp", status: 502 } : {};
}

export default async (req, context) => {
  const { user, response } = requireLogin(req);
  if (response) return response;
  const { serveur, id, action, membre } = context.params;
  if (!estId(serveur) || !guildRole(user, serveur)) return json({ error: "santa_membres" }, 403);
  if (id && !estId(id)) return json({ error: "santa_introuvable" }, 404);
  const methodes = !id ? ["GET", "POST"] : !action ? ["GET", "PATCH"] : ACTIONS.includes(action) ? ["POST"] : METHODES[action];
  if (!methodes || (membre && action !== "participants")) return json({ error: "santa_introuvable" }, 404);
  if (!methodes.includes(req.method)) return json({ error: "methode" }, 405);
  // Un autre site ne peut pas envoyer de JSON sans pré-vérification CORS.
  if (!["GET", "DELETE"].includes(req.method) && !(req.headers.get("content-type") || "").includes("application/json")) return json({ error: "json_attendu" }, 415);
  const body = ["GET", "DELETE"].includes(req.method) ? {} : (await req.json().catch(() => null)) || {};
  const [gere, fuseau] = await Promise.all([accesEvenements(user, serveur).then(Boolean), getFuseau(serveur)]);
  const proprietaire = process.env.OWNER_DISCORD_ID?.trim();
  const refus = ({ error, status = 400 }) => json({ error }, status);
  const repondre = async (s, status = 200) => json({ gere, santa: await vue(s, gere, fuseau), moi: await maPart(s, user) }, status);

  // L'annonce montre le nombre d'inscrits, mais personne n'attend Discord pour être inscrit.
  const actualiserAnnonce = async (s) => {
    const suite = suivreAnnonce(s).catch((err) => console.error("Annonce Secret Santa non mise à jour", err.message));
    if (context.waitUntil) context.waitUntil(suite); else await suite;
  };
  const publierAnnonce = async (s) => {
    const { error, ...place } = await annoncer(s);
    if (error) return { error, status: 502 };
    return changer(serveur, s.id, (actuel) => ({ santa: { ...actuel, ...place } }));
  };

  if (!id && req.method === "GET") {
    const [santas, etat] = await Promise.all([listSantas(serveur), gere ? Promise.all([salonsDuBot(serveur), getSalonSanta(serveur)]) : null]);
    const [discord, choisi] = etat || [];
    const salon = discord?.salons.find((s) => s.id === choisi);
    return json({
      gere, ...(etat && { bot: discord.bot, salon: salon ? { id: salon.id, nom: salon.nom } : null }),
      santas: santas.map((s) => ({ id: s.id, titre: s.titre, budget: s.budget, fin: s.fin, echange: s.echange, etat: etatLocal(s, fuseau), nombre: s.participants.length, inscrit: s.participants.some((p) => p.id === user.id) })),
    });
  }

  if (!id) {
    if (!gere) return json({ error: "santa_reserve" }, 403);
    const { champs, error } = lireSanta(body, fuseau);
    if (error) return json({ error }, 400);
    const santa = { serveur, id: nouvelId(), ...champs, etat: "ouvert", createur: user.name, participants: [], exclusions: [], tirage: null, salon: null, message: null };
    if (!(await saveSanta(santa))) return json({ error: "santa_occupe" }, 409);
    // Sans annonce, le Secret Santa existe quand même : la page propose de la publier.
    const publie = await publierAnnonce(santa);
    return json({ santa: { id: santa.id }, annonce: publie.error || null }, 201);
  }

  const lu = await getSanta(serveur, id);
  if (!lu) return json({ error: "santa_introuvable" }, 404);
  const { santa } = lu;
  if (!action && req.method === "GET") return repondre(santa);

  if (action === "tirage") {
    if (!isOwner(user)) return json({ error: "santa_secret" }, 403);
    const secret = await getTirage(santa);
    if (!secret) return json({ error: "santa_sans_tirage" }, 409);
    const nom = (membreId) => santa.participants.find((p) => p.id === membreId)?.nom || "?";
    const { liens, masques } = secret.tirage;
    return json({
      participe: !!liens[user.id],
      // Par ordre alphabétique : l'ordre de la ronde en dirait trop.
      lignes: santa.participants.map((p) => ({ offre: p.nom, recoit: masques.includes(p.id) ? null : nom(liens[p.id]) }))
        .sort((a, b) => a.offre.localeCompare(b.offre, "fr")),
    });
  }

  const etat = etatLocal(santa, fuseau);
  if (action === "participation") {
    if (req.method === "DELETE") {
      const recu = await changer(serveur, id, (s) => (s.etat !== "ouvert" ? { error: "santa_deja_tire", status: 409 }
        : { santa: { ...s, participants: s.participants.filter((p) => p.id !== user.id), exclusions: s.exclusions.filter((paire) => !paire.includes(user.id)) } }));
      if (recu.error) return refus(recu);
      await saveSouhait(santa, user.id, "");
      await actualiserAnnonce(recu.santa);
      return repondre(recu.santa);
    }
    const souhait = String(body.souhait ?? "").trim();
    if (souhait.length > MAX.souhait) return json({ error: "santa_trop_long" }, 400);
    if (["annule", "termine"].includes(etat)) return json({ error: "santa_ferme" }, 409);
    let nouveau = false;
    const recu = await changer(serveur, id, (s) => {
      nouveau = !s.participants.some((p) => p.id === user.id);
      if (!nouveau) return { santa: s };
      if (etatLocal(s, fuseau) !== "ouvert") return { error: "santa_ferme", status: 409 };
      if (s.participants.length >= MAX.participants) return { error: "santa_complet", status: 409 };
      return { santa: { ...s, participants: [...s.participants, { id: user.id, nom: user.name }] } };
    });
    if (recu.error) return refus(recu);
    await saveSouhait(santa, user.id, souhait);
    if (nouveau) await actualiserAnnonce(recu.santa);
    return repondre(recu.santa);
  }

  if (!gere) return json({ error: "santa_reserve" }, 403);
  if (["annule", "termine"].includes(etat)) return json({ error: "santa_ferme" }, 409);

  if (!action) {
    const recu = await changer(serveur, id, (s) => {
      let suite = s;
      if ("titre" in body) {
        const { champs, error } = lireSanta(body, fuseau, s);
        if (error) return { error };
        suite = { ...suite, ...champs };
      }
      if ("exclusions" in body) {
        if (s.etat !== "ouvert") return { error: "santa_deja_tire", status: 409 };
        const exclusions = lireExclusions(body.exclusions, s);
        if (!exclusions) return { error: "santa_exclusion_inconnue" };
        suite = { ...suite, exclusions };
      }
      return { santa: suite };
    });
    if (recu.error) return refus(recu);
    if ("titre" in body) await actualiserAnnonce(recu.santa);
    return repondre(recu.santa);
  }

  if (action === "annoncer") {
    if (santa.message) return json({ error: "santa_deja_annonce" }, 409);
    const recu = await publierAnnonce(santa);
    return recu.error ? refus(recu) : repondre(recu.santa);
  }

  if (action === "tirer") {
    const recu = await changer(serveur, id, async (s) => {
      if (s.etat !== "ouvert") return { error: "santa_deja_tire", status: 409 };
      const { liens, error } = tirer(s.participants, s.exclusions);
      if (error) return { error, status: 409 };
      const suite = { ...s, etat: "tire", tirage: nouvelId() };
      await saveTirage(suite, { liens, masques: masquer(liens, proprietaire, s.exclusions), aPrevenir: s.participants.map((p) => p.id), bloques: [] });
      return { santa: suite, abandonner: () => deleteTirage(suite) };
    });
    if (recu.error) return refus(recu);
    await actualiserAnnonce(recu.santa);
    return repondre(recu.santa);
  }

  if (action === "prevenir") {
    const recu = await prevenir(santa);
    return recu.error ? refus(recu) : repondre(santa);
  }

  if (action === "rouvrir" || action === "annuler") {
    const recu = await changer(serveur, id, (s) => (action === "rouvrir" && s.etat !== "tire" ? { error: "santa_sans_tirage", status: 409 }
      : { santa: { ...s, etat: action === "rouvrir" ? "ouvert" : "annule", tirage: null }, ancien: s }));
    if (recu.error) return refus(recu);
    if (action === "annuler") await effacerSecrets(santa);
    else await deleteTirage(recu.ancien);
    await actualiserAnnonce(recu.santa);
    return repondre(recu.santa);
  }

  // Retirer quelqu'un. Après le tirage, seul celui qui lui offrait un cadeau est prévenu ; la réponse ne dit jamais qui.
  let aPrevenir = [];
  const recu = await changer(serveur, id, async (s) => {
    aPrevenir = [];
    if (!s.participants.some((p) => p.id === membre)) return { error: "santa_parti", status: 404 };
    const suite = { ...s, participants: s.participants.filter((p) => p.id !== membre), exclusions: s.exclusions.filter((paire) => !paire.includes(membre)) };
    if (s.etat !== "tire") return { santa: suite };
    if (suite.participants.length < MIN_PARTICIPANTS) return { error: "santa_retrait_peu", status: 409 };
    const ancien = await getTirage(s);
    if (!ancien) return { error: "santa_sans_tirage", status: 409 };
    const { liens: avant, masques, aPrevenir: attendent, bloques } = ancien.tirage;
    const liens = retirerDuTirage(avant, membre, suite.exclusions);
    suite.tirage = nouvelId();
    aPrevenir = Object.keys(liens).filter((qui) => liens[qui] !== avant[qui] && !attendent.includes(qui)).map((qui) => [qui, liens[qui]]);
    const partis = (liste) => liste.filter((qui) => qui !== membre);
    await saveTirage(suite, { liens, masques: suivreMasques(masques, avant, liens, membre, proprietaire), aPrevenir: partis(attendent), bloques: partis(bloques) });
    return { santa: suite, ancien: s, abandonner: () => deleteTirage(suite) };
  });
  if (recu.error) return refus(recu);
  await saveSouhait(santa, membre, "");
  if (recu.ancien) await deleteTirage(recu.ancien);
  await Promise.all(aPrevenir.map(([qui, recoit]) => direTirage(recu.santa, qui, recu.santa.participants.find((p) => p.id === recoit), { change: true })));
  await actualiserAnnonce(recu.santa);
  return repondre(recu.santa);
};

export const config = { path: ["/api/secret-santa/:serveur", "/api/secret-santa/:serveur/:id", "/api/secret-santa/:serveur/:id/:action", "/api/secret-santa/:serveur/:id/:action/:membre"] };
