import { guildRole, requireLogin } from "./_lib/admin.mjs";
import { getAccount, listAccountIds } from "./_lib/battlenet-store.mjs";
import { TYPES } from "./_lib/corrections-store.mjs";
import { isMember, saveGuildsIfMissing } from "./_lib/membres-store.mjs";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// GET /api/taux/:serveur/:type   qui possède quoi (mounts, toys, pets, decor ou achievements) parmi les membres d'un serveur Discord
//     { joueurs: 12, items: { "6": 5 } } : 5 des 12 joueurs ont l'élément 6. Jamais de nom.
// Un joueur compte s'il a relié Battle.net et si Blizzard a donné sa liste.
export default async (req, context) => {
  const { user, response } = requireLogin(req);
  if (response) return response;
  if (req.method !== "GET") return json({ error: "methode" }, 405);
  const { serveur, type } = context.params;
  if (type !== "achievements" && !TYPES.includes(type)) return json({ error: "element_introuvable" }, 404);
  if (!guildRole(user, serveur)) return json({ error: "serveur_inconnu" }, 403);

  await saveGuildsIfMissing(user);
  const listes = await Promise.all((await listAccountIds()).map(async (id) => {
    const account = (await isMember(id, serveur)) ? await getAccount(id) : null;
    return type === "achievements" ? account?.achievements?.items : account?.[type];
  }));

  let joueurs = 0;
  const items = {};
  for (const liste of listes) {
    if (!liste) continue;
    joueurs++;
    // On peut avoir plusieurs fois la même mascotte : elle ne compte qu'une fois.
    for (const id of new Set(liste.map((item) => item.id))) items[id] = (items[id] || 0) + 1;
  }
  return json({ joueurs, items });
};

export const config = { path: "/api/taux/:serveur/:type" };
