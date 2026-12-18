import { getUser } from "./session.mjs";

// Liste des ID Discord admins, dans la variable ADMIN_IDS (séparés par des virgules).
export function adminIds() {
  return (process.env.ADMIN_IDS || "").split(/[\s,;]+/).filter(Boolean);
}

export const isAdmin = (user) => !!user && adminIds().includes(user.id);

// Renvoie { user } si admin, sinon { response } à renvoyer tel quel.
export function requireAdmin(req) {
  const user = getUser(req);
  if (!user) return { response: Response.json({ error: "non_connecte" }, { status: 401 }) };
  if (!isAdmin(user)) return { response: Response.json({ error: "pas_admin" }, { status: 403 }) };
  return { user };
}
