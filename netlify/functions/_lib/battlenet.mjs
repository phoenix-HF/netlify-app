// Connexion Battle.net (OAuth2) et lecture des données World of Warcraft :
// personnages, montures, jouets, mascottes, décorations de logis et hauts faits.
// Région : BATTLENET_REGION (eu par défaut ; us, kr ou tw possibles).
const OAUTH = "https://oauth.battle.net";
const REGIONS = { eu: "fr_FR", us: "en_US", kr: "ko_KR", tw: "zh_TW" };
export const SCOPES = "openid wow.profile";
const MAX_DETAILS = 50; // personnages dont on lit aussi le niveau d'objet, la spé et la guilde

export function region() {
  const r = (process.env.BATTLENET_REGION || "eu").trim().toLowerCase();
  return REGIONS[r] ? r : "eu";
}

export const isConfigured = () => !!process.env.BATTLENET_CLIENT_ID && !!process.env.BATTLENET_CLIENT_SECRET;
export const battlenetRedirectUri = (req) => `${new URL(req.url).origin}/api/battlenet/callback`;

export function authorizeUrl(req, state) {
  return `${OAUTH}/authorize?${new URLSearchParams({
    client_id: process.env.BATTLENET_CLIENT_ID,
    redirect_uri: battlenetRedirectUri(req),
    response_type: "code",
    scope: SCOPES,
    state,
  })}`;
}

// Renvoie { ok: true, data } ou { ok: false, status, error }.
async function call(url, options = {}) {
  try {
    const res = await fetch(url, { ...options, signal: AbortSignal.timeout(15000) });
    const data = await res.json().catch(() => null);
    if (res.ok && data) return { ok: true, data };
    return { ok: false, status: res.status, error: data?.error || `http_${res.status}` };
  } catch (err) {
    return { ok: false, status: 0, error: err.name === "TimeoutError" ? "delai_depasse" : "reseau" };
  }
}

async function requestToken(params) {
  const basic = Buffer.from(`${process.env.BATTLENET_CLIENT_ID}:${process.env.BATTLENET_CLIENT_SECRET}`).toString("base64");
  const res = await call(`${OAUTH}/token`, {
    method: "POST",
    headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
  });
  if (!res.ok) console.error("Échec token Battle.net", params.grant_type, res.status, res.error);
  return res;
}

export const exchangeBattlenetCode = (code, redirectUri) =>
  requestToken({ grant_type: "authorization_code", code, redirect_uri: redirectUri });

const bearer = (token) => ({ headers: { Authorization: `Bearer ${token}` } });

// { id, battletag }
export const userInfo = (token) => call(`${OAUTH}/userinfo`, bearer(token));

function blizzardGet(token, namespace, path, locale) {
  const r = region();
  return call(`https://${r}.api.blizzard.com${path}?namespace=${namespace}-${r}&locale=${locale || REGIONS[r]}`, bearer(token));
}
const wowGet = (token, path) => blizzardGet(token, "profile", path); // données d'un joueur
export const staticGet = (token, path, locale) => blizzardGet(token, "static", path, locale); // données du jeu

// Token de l'appli, pour tout ce qui est public. null si Battle.net le refuse.
export async function appToken() {
  const res = await requestToken({ grant_type: "client_credentials" });
  return res.ok ? res.data.access_token : null;
}

const byLevel = (a, b) => b.level - a.level || (b.itemLevel || 0) - (a.itemLevel || 0) || a.name.localeCompare(b.name, "fr");

const characterPath = (c) =>
  `/profile/wow/character/${encodeURIComponent(c.realmSlug)}/${encodeURIComponent(c.name.toLowerCase())}`;

// Collections : où les trouver dans la réponse, et ce qu'on garde de chaque entrée.
const COLLECTIONS = {
  mounts: (m) => ({ id: m.mount?.id, name: m.mount?.name }),
  toys: (t) => ({ id: t.toy?.id, name: t.toy?.name }),
  pets: (p) => ({ id: p.species?.id, name: p.species?.name, level: p.level || null, quality: p.quality?.name || null }),
  decor: (d) => ({ id: d.decor?.id, name: d.decor?.name, quantity: d.quantity || 0 }),
};
const CLES = { decor: "decor_collected" }; // nom de la liste dans la réponse, si ce n'est pas celui de la collection
const byName = (a, b) => (a.name || "").localeCompare(b.name || "", "fr");

// Liste triée, ou null si Blizzard ne la donne pas. La collection est commune au compte ;
// à défaut on lit celle vue par le personnage principal.
async function collection(type, userToken, publicToken, main) {
  let res = await wowGet(userToken, `/profile/user/wow/collections/${type}`);
  if (!res.ok && publicToken && main) res = await wowGet(publicToken, `${characterPath(main)}/collections/${type}`);
  if (!res.ok) {
    console.error("Échec lecture collection WoW", type, res.status, res.error);
    return null;
  }
  return (res.data[CLES[type] || type] || []).map(COLLECTIONS[type]).sort(byName);
}

// Où en est le personnage dans les étapes des hauts faits (« criteria ») :
// numéros des étapes faites, et avancement des autres, { numéro: compte }.
function progression(hautsFaits) {
  const faites = [];
  const compteurs = {};
  const lire = (critere) => {
    if (critere.is_completed) faites.push(critere.id);
    else if (critere.amount) compteurs[critere.id] = critere.amount;
    critere.child_criteria?.forEach(lire);
  };
  for (const { criteria } of hautsFaits) if (criteria) lire(criteria);
  return { faites, compteurs };
}

// Hauts faits terminés. L'API ne les donne que par personnage : on lit celui qui a le plus de points.
async function achievements(publicToken, main) {
  if (!publicToken || !main) return null;
  const { ok, status, error, data } = await wowGet(publicToken, `${characterPath(main)}/achievements`);
  if (!ok) {
    console.error("Échec lecture hauts faits", status, error);
    return null;
  }
  return {
    character: main.name,
    points: data.total_points || 0,
    etapes: progression(data.achievements || []),
    items: (data.achievements || [])
      .filter((a) => a.completed_timestamp)
      .map((a) => ({ id: a.id, name: a.achievement?.name, completedAt: a.completed_timestamp }))
      .sort((a, b) => b.completedAt - a.completedAt),
  };
}

// Tout ce qu'on lit de WoW. Renvoie { ok: true, characters, mounts, toys, pets, decor, achievements } ou { ok: false, error }.
// Une collection vaut null si Blizzard n'a pas pu la donner.
export async function wowProfile(userToken) {
  const account = await wowGet(userToken, "/profile/user/wow");
  // 404 : ce compte Battle.net n'a pas de compte WoW dans cette région.
  if (!account.ok && account.status === 404) return { ok: true, characters: [], mounts: [], toys: [], pets: [], decor: [], achievements: null };
  if (!account.ok) {
    console.error("Échec lecture compte WoW", account.status, account.error);
    return { ok: false, error: account.error };
  }

  const characters = (account.data.wow_accounts || [])
    .flatMap((a) => (a.characters || []).map((c) => ({ ...c, accountId: a.id })))
    .map((c) => ({
      accountId: c.accountId, // compte WoW (WoW1, WoW2…) ; l'API ne donne pas son nom
      id: c.id,
      name: c.name,
      realm: c.realm?.name || c.realm?.slug || "",
      realmSlug: c.realm?.slug || "",
      level: c.level || 0,
      class: c.playable_class?.name || "",
      race: c.playable_race?.name || "",
      faction: c.faction?.name || "",
    }))
    .sort(byLevel);

  // Détails publics de chaque personnage, lus avec le token de l'appli. Facultatifs :
  // Blizzard répond 404 pour les personnages inactifs, on garde alors les infos de base.
  const publicToken = characters.length ? await appToken() : null;
  if (publicToken) {
    await Promise.all(characters.slice(0, MAX_DETAILS).map(async (c) => {
      const { ok, data } = await wowGet(publicToken, characterPath(c));
      if (!ok) return;
      c.itemLevel = data.equipped_item_level || null;
      c.spec = data.active_spec?.name || null;
      c.guild = data.guild?.name || null;
      c.achievementPoints = data.achievement_points || 0;
    }));
  }
  characters.sort(byLevel);

  // Personnage principal : le plus de points de hauts faits parmi ceux que l'API sait lire.
  const main = characters
    .filter((c) => c.achievementPoints !== undefined)
    .reduce((best, c) => (!best || c.achievementPoints > best.achievementPoints ? c : best), null);
  const [mounts, toys, pets, decor, done] = await Promise.all([
    ...["mounts", "toys", "pets", "decor"].map((type) => collection(type, userToken, publicToken, main)),
    achievements(publicToken, main),
  ]);
  return { ok: true, characters, mounts, toys, pets, decor, achievements: done };
}
