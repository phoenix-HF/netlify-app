import crypto from "node:crypto";
import { cookie, isSecure, redirectUri } from "./_lib/session.mjs";

export default async (req) => {
  const state = crypto.randomBytes(16).toString("hex");
  const params = new URLSearchParams({
    client_id: process.env.DISCORD_CLIENT_ID,
    redirect_uri: redirectUri(req),
    response_type: "code",
    scope: "identify",
    state,
    prompt: "none",
  });
  return new Response(null, {
    status: 302,
    headers: {
      Location: `https://discord.com/oauth2/authorize?${params}`,
      "Set-Cookie": cookie("oauth_state", state, { maxAge: 600, secure: isSecure(req) }),
    },
  });
};

export const config = { path: "/api/auth/login" };
