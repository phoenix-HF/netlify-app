import { getUser } from "./_lib/session.mjs";
import { isAdmin } from "./_lib/admin.mjs";

export default async (req) => {
  const user = getUser(req);
  if (!user) return Response.json({ user: null }, { status: 401 });
  const { exp, ...publicUser } = user;
  return Response.json({ user: { ...publicUser, isAdmin: isAdmin(user) } }, { headers: { "Cache-Control": "no-store" } });
};

export const config = { path: "/api/me" };
