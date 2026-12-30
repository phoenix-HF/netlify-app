import { requireLogin } from "./_lib/admin.mjs";
import { getBrouillon } from "./_lib/brouillons-store.mjs";
import { gereInscrits } from "./_lib/droits.mjs";
import { estId, finDe } from "./_lib/evenements.mjs";
import { getEvenement } from "./_lib/evenements-store.mjs";
import { getPartie, PARTIES, savePartie } from "./_lib/organisation-store.mjs";
import { personnagesChoisis } from "./_lib/personnages-store.mjs";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// Groupes, notes et feedback d'un évènement. Ouvert à ceux qui gèrent les évènements, et aux organisateurs pour les leurs ; personne d'autre ne les voit.
// GET /api/organisation/:serveur/:message           { groupes, notes, feedback }, voir organisation-store.mjs, et { personnages } choisis par les inscrits, voir personnages-store.mjs
// PUT /api/organisation/:serveur/:message/groupes   { groupes: [{ taille, membres, chef }], version }
// PUT /api/organisation/:serveur/:message/notes     { texte, version } ; pareil pour /feedback, une fois l'évènement fini
//   version : celle qui a été lue. Renvoie la partie enregistrée, ou « organisation_change » si quelqu'un d'autre l'a changée depuis.
// Un brouillon n'a que des notes.
const TAILLES = [4, 5, 10, 15, 20, 40]; // 4 : les groupes créés avant que la page propose 40
const GROUPES_MAX = 50;
const TEXTE_MAX = 20000;

function lireGroupes({ groupes }) {
  if (!Array.isArray(groupes) || groupes.length > GROUPES_MAX) return null;
  const places = new Set();
  for (const g of groupes) {
    if (!TAILLES.includes(g?.taille) || !Array.isArray(g.membres) || g.membres.length > g.taille) return null;
    for (const m of g.membres) {
      if (typeof m !== "string" || !/^\d{15,20}:\d{1,2}$/.test(m) || places.has(m)) return null;
      places.add(m);
    }
    if ((g.chef ?? null) !== null && !g.membres.includes(g.chef)) return null;
  }
  return { groupes: groupes.map(({ taille, membres, chef = null }) => ({ taille, membres, chef })) };
}

export default async (req, context) => {
  const { user, response } = requireLogin(req);
  if (response) return response;
  const { serveur, message, partie } = context.params;
  if (!estId(serveur) || !estId(message)) return json({ error: "evenement_introuvable" }, 404);
  const e = (await getBrouillon(serveur, message))?.brouillon || (await getEvenement(serveur, message));
  if (e?.publie) return json({ error: "deja_publie" }, 409);
  if (!e || !(await gereInscrits(user, e))) return json({ error: "evenement_introuvable" }, 404);

  if (req.method === "GET" && !partie) {
    const [personnages, ...lues] = await Promise.all([personnagesChoisis(e), ...PARTIES.map((p) => getPartie(e, p))]);
    return json({ ...Object.fromEntries(PARTIES.map((p, i) => [p, lues[i]])), personnages });
  }
  if (req.method !== "PUT" || !PARTIES.includes(partie)) return json({ error: "methode" }, 405);
  // Un autre site ne peut pas envoyer de JSON sans pré-vérification CORS.
  if (!(req.headers.get("content-type") || "").includes("application/json")) return json({ error: "json_attendu" }, 415);
  if (e.etat === "brouillon" && partie !== "notes") return json({ error: "organisation_brouillon" }, 409);
  if (partie === "feedback" && (e.etat === "annule" || finDe(e) * 1000 > Date.now())) return json({ error: "feedback_tot" }, 409);

  const body = (await req.json().catch(() => null)) || {};
  let contenu;
  if (partie === "groupes") {
    contenu = lireGroupes(body);
    if (!contenu) return json({ error: "groupes_invalides" }, 400);
  } else {
    const texte = typeof body.texte === "string" ? body.texte.trim() : "";
    if (texte.length > TEXTE_MAX) return json({ error: "organisation_longue" }, 400);
    contenu = { texte, par: user.name, le: Date.now() };
  }
  const version = await savePartie(e, partie, contenu, typeof body.version === "string" ? body.version : null);
  return version ? json({ ...contenu, version }) : json({ error: "organisation_change" }, 409);
};

export const config = { path: ["/api/organisation/:serveur/:message", "/api/organisation/:serveur/:message/:partie"] };
