import { requireLogin } from "./_lib/admin.mjs";
import { isConfigured } from "./_lib/battlenet.mjs";
import { getAccount, removeAccount } from "./_lib/battlenet-store.mjs";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// GET    /api/battlenet   compte Battle.net de l'utilisateur connecté (account: null si non relié)
// GET    /api/battlenet/data/:type   liste complète : mounts, toys, pets ou achievements
// DELETE /api/battlenet   délie le compte et efface ses données
const TYPES = ["mounts", "toys", "pets", "achievements"];

// Les listes comptent des milliers d'entrées : la page ne reçoit d'abord que les totaux.
function summary(account) {
  if (!account) return null;
  const { mounts, toys, pets, achievements, ...rest } = account;
  const count = (list) => (list ? list.length : null);
  return {
    ...rest,
    counts: { mounts: count(mounts), toys: count(toys), pets: count(pets), achievements: count(achievements?.items) },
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
    return json({ items: (type === "achievements" ? account.achievements?.items : account[type]) || [] });
  }
  if (req.method === "GET") return json({ configured: isConfigured(), account: summary(await getAccount(user.id)) });
  if (req.method === "DELETE") {
    await removeAccount(user.id);
    return json({ ok: true });
  }
  return json({ error: "methode" }, 405);
};

export const config = { path: ["/api/battlenet", "/api/battlenet/data/:type"] };
