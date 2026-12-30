import { requireLogin } from "./_lib/admin.mjs";
import { effacerArchives } from "./_lib/archives-store.mjs";
import { isConfigured } from "./_lib/battlenet.mjs";
import { getCorrections } from "./_lib/corrections-store.mjs";
import { getAccount, removeAccount } from "./_lib/battlenet-store.mjs";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// GET    /api/battlenet   compte Battle.net de l'utilisateur connecté (account: null si non relié)
// GET    /api/battlenet/data/:type   liste complète : mounts, toys, pets, decor ou achievements (avec la progression des étapes)
// DELETE /api/battlenet   délie le compte et efface ses données
const TYPES = ["mounts", "toys", "pets", "decor", "achievements"];

// Les listes comptent des milliers d'entrées : la page ne reçoit d'abord que les totaux.
// Les éléments archivés par le propriétaire du site ne comptent pas.
async function summary(account) {
  if (!account) return null;
  const corrections = await getCorrections().catch((err) => {
    console.error("Corrections illisibles", err);
    return {};
  });
  const { mounts, toys, pets, decor, achievements, ...rest } = account;
  const count = (list, type) => (list ? list.filter(({ id }) => !corrections[type]?.[id]?.archived).length : null);
  return {
    ...rest,
    counts: {
      mounts: count(mounts, "mounts"), toys: count(toys, "toys"), pets: count(pets, "pets"),
      decor: count(decor, "decor"), achievements: count(achievements?.items),
    },
    achievementPoints: achievements?.points ?? null,
    achievementCharacter: achievements?.character ?? null,
  };
}

export default async (req, context) => {
  const { user, response } = requireLogin(req);
  if (response) return response;
  const { type } = context.params || {};
  if (type) {
    if (req.method !== "GET") return json({ error: "methode" }, 405);
    if (!TYPES.includes(type)) return json({ error: "introuvable" }, 404);
    const account = await getAccount(user.id);
    if (!account) return json({ error: "battlenet_non_relie" }, 404);
    // etapes : null si les données datent d'avant leur lecture ; « Actualiser » les ajoute.
    if (type === "achievements") return json({ items: account.achievements?.items || [], etapes: account.achievements?.etapes || null });
    return json({ items: account[type] || [] });
  }
  if (req.method === "GET") return json({ configured: isConfigured(), account: await summary(await getAccount(user.id)) });
  if (req.method === "DELETE") {
    await Promise.all([removeAccount(user.id), effacerArchives(user.id)]);
    return json({ ok: true });
  }
  return json({ error: "methode" }, 405);
};

export const config = { path: ["/api/battlenet", "/api/battlenet/data/:type"] };
