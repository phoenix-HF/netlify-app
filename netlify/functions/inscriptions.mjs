import { requireLogin } from "./_lib/admin.mjs";
import { getArchives } from "./_lib/archives-store.mjs";
import { isConfigured } from "./_lib/battlenet.mjs";
import { getAccount } from "./_lib/battlenet-store.mjs";
import { classer, ecrireMoment, estId, finDe } from "./_lib/evenements.mjs";
import { getEvenement, getInscrits, listEvenements } from "./_lib/evenements-store.mjs";
import { getFuseau } from "./_lib/fuseaux.mjs";
import { clePersonnage, listChoix, lirePersonnage, montrerChoix, saveChoix } from "./_lib/personnages-store.mjs";
import { classeParNom, decrire } from "./_lib/questions.mjs";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// Les inscriptions de l'utilisateur connecté, tous serveurs confondus. On ne voit que les évènements auxquels on a répondu « Présent » :
// les autres peuvent être dans un salon privé. On s'inscrit toujours dans Discord ; ici, on dit avec quel personnage on vient.
// GET /api/inscriptions   { battlenet: { possible, relie }, personnages, evenements: [{ serveur, message, salon, titre, quand, statut, places }] }
//   personnages : ceux du compte Battle.net qui ne sont pas archivés, [{ cle, nom, royaume, classe, icone, niveau }]
//   places : une par personnage inscrit, { rang, reponse, idClasse, choix } ; reponse : ce qu'il a répondu aux questions du bot
// GET /api/inscriptions?passees   { evenements } finis ou annulés, le plus récent d'abord ; annule : true s'il l'a été
// PUT /api/inscriptions/:serveur/:message   { rang, personnage: { cle } | { nom, royaume } | null } ; renvoie { choix }
const STATUTS = ["present", "attente", "incomplet"];
const ouvert = (e) => e.etat === "ouvert" && finDe(e) * 1000 > Date.now();

async function lireInscription(e, membre) {
  const inscrits = classer(e, await getInscrits(e.serveur, e.message));
  for (const statut of STATUTS) {
    const m = inscrits[statut].find(({ id }) => id === membre);
    if (m) return { statut, persos: m.personnages?.length ? m.personnages : [{}] };
  }
  return null;
}

async function lister(user, passees) {
  const [account, evenements, archives] = await Promise.all([getAccount(user.id), listEvenements(), getArchives(user.id)]);
  const siens = await Promise.all(evenements.filter((e) => ouvert(e) !== passees).map(async (e) => {
    const inscription = await lireInscription(e, user.id);
    // Sans rôle choisi, il n'a jamais été inscrit.
    if (!inscription || (passees && inscription.statut === "incomplet")) return null;
    const [choix, fuseau] = await Promise.all([listChoix(e, user.id), getFuseau(e.serveur)]);
    return {
      serveur: e.serveur, message: e.message, salon: e.salon, titre: e.titre, debut: e.debut,
      quand: ecrireMoment({ ...e, fuseau }), statut: inscription.statut, annule: e.etat === "annule",
      places: inscription.persos.map((p, rang) => ({
        rang, reponse: decrire(p), idClasse: p.classe || null, choix: montrerChoix(choix[`${user.id}:${rang}`], account),
      })),
    };
  }));
  if (passees) return { evenements: siens.filter(Boolean).sort((a, b) => b.debut - a.debut) };
  return {
    battlenet: { possible: isConfigured(), relie: !!account },
    personnages: (account?.characters || []).filter((c) => !archives.includes(clePersonnage(c)))
      .map((c) => ({ cle: clePersonnage(c), nom: c.name, royaume: c.realm, classe: c.class, icone: classeParNom(c.class)?.icone || null, niveau: c.level })),
    evenements: siens.filter(Boolean).sort((a, b) => a.debut - b.debut),
  };
}

export default async (req, context) => {
  const { user, response } = requireLogin(req);
  if (response) return response;
  const { serveur, message } = context.params || {};
  if (!message) return req.method === "GET" ? json(await lister(user, new URL(req.url).searchParams.has("passees"))) : json({ error: "methode" }, 405);

  if (req.method !== "PUT") return json({ error: "methode" }, 405);
  // Un autre site ne peut pas envoyer de JSON sans pré-vérification CORS.
  if (!(req.headers.get("content-type") || "").includes("application/json")) return json({ error: "json_attendu" }, 415);
  const e = estId(serveur) && estId(message) ? await getEvenement(serveur, message) : null;
  const inscription = e && (await lireInscription(e, user.id));
  if (!inscription) return json({ error: "inscription_absente" }, 404);
  if (!ouvert(e)) return json({ error: "inscription_fermee" }, 409);

  const { rang, personnage } = (await req.json().catch(() => null)) || {};
  if (!Number.isInteger(rang) || rang < 0 || rang >= inscription.persos.length) return json({ error: "inscription_changee" }, 409);
  if (!personnage) {
    await saveChoix(e, user.id, rang, null);
    return json({ choix: null });
  }
  const account = await getAccount(user.id);
  const valeur = personnage.cle ? { cle: String(personnage.cle) } : lirePersonnage(personnage);
  const choix = montrerChoix(valeur, account);
  if (!choix) return json({ error: valeur ? "personnage_inconnu" : "personnage_invalide" }, 400);

  const memes = (a, b) => a.nom.toLowerCase() === b.nom.toLowerCase() && a.royaume.toLowerCase() === b.royaume.toLowerCase();
  const autres = Object.entries(await listChoix(e, user.id)).filter(([cle]) => {
    const r = Number(cle.split(":")[1]);
    return r !== rang && r < inscription.persos.length;
  }).map(([, v]) => montrerChoix(v, account)).filter(Boolean);
  if (autres.some((a) => memes(a, choix))) return json({ error: "personnage_pris" }, 409);
  await saveChoix(e, user.id, rang, valeur);
  return json({ choix });
};

export const config = { path: ["/api/inscriptions", "/api/inscriptions/:serveur/:message"] };
