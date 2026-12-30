import { isOwner } from "./_lib/admin.mjs";
import { getUser } from "./_lib/session.mjs";

export default async (req) => {
  const user = getUser(req);
  if (!user) return Response.json({ user: null }, { status: 401 });
  const { exp, ...publicUser } = user;
  // proprietaire : seul à voir les messages sur la technique du site (NAS, Netlify, jeton du bot).
  return Response.json({ user: { ...publicUser, proprietaire: isOwner(user) } }, { headers: { "Cache-Control": "no-store" } });
};

export const config = { path: "/api/me" };
