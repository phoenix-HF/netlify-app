import { clearSessionCookie } from "./_lib/session.mjs";

export default async (req) => {
  if (req.method !== "POST") return new Response("Méthode non autorisée", { status: 405 });
  return new Response(null, {
    status: 303,
    headers: { Location: "/", "Set-Cookie": clearSessionCookie(req) },
  });
};

export const config = { path: "/api/auth/logout" };
