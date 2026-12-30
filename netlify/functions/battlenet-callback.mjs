import { cookie, getCookie, getUser, isSecure } from "./_lib/session.mjs";
import { battlenetRedirectUri, exchangeBattlenetCode, isConfigured, region, userInfo, wowProfile } from "./_lib/battlenet.mjs";
import { saveAccount } from "./_lib/battlenet-store.mjs";

// /api/battlenet/callback : retour de Battle.net. On lit le compte et les données WoW, puis on oublie le token.
export default async (req) => {
  const page = new URL(req.url).searchParams.get("state")?.endsWith("_inscriptions") ? "/inscriptions" : "/";
  const back = (params) => new Response(null, {
    status: 302,
    headers: {
      Location: `${page}?${new URLSearchParams(params)}`,
      "Set-Cookie": cookie("battlenet_state", "", { maxAge: 0, secure: isSecure(req) }),
    },
  });
  const fail = (erreur, detail) => back(detail ? { erreur, detail } : { erreur });

  const query = new URL(req.url).searchParams;
  const user = getUser(req);
  const state = query.get("state");
  if (!user || !state || state !== getCookie(req, "battlenet_state") || !state.startsWith(`${user.id}_`)) return fail("etat_invalide");
  if (query.get("error")) return fail("battlenet_annule", query.get("error"));
  if (!isConfigured()) return fail("battlenet_config");
  if (!query.get("code")) return fail("etat_invalide");

  const token = await exchangeBattlenetCode(query.get("code"), battlenetRedirectUri(req));
  if (!token.ok) return fail("battlenet_token", token.error);
  // Sur l'écran d'accord, l'utilisateur peut décocher l'accès à son profil WoW.
  if (token.data.scope && !token.data.scope.split(/[\s,]+/).includes("wow.profile")) return fail("battlenet_acces_wow");

  const [info, wow] = await Promise.all([userInfo(token.data.access_token), wowProfile(token.data.access_token)]);
  if (!info.ok) return fail("battlenet_profil", info.error);
  if (!wow.ok) return fail("battlenet_wow", wow.error);

  await saveAccount(user.id, {
    id: info.data.id,
    battletag: info.data.battletag || null,
    region: region(),
    characters: wow.characters,
    mounts: wow.mounts,
    toys: wow.toys,
    pets: wow.pets,
    decor: wow.decor,
    achievements: wow.achievements,
    updatedAt: new Date().toISOString(),
  });
  return back({ ok: "battlenet_relie" });
};

export const config = { path: "/api/battlenet/callback" };
