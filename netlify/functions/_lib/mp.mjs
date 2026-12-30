import { botApi } from "./discord.mjs";

const SANS_APERCU = 4; // pas de carte sous les liens

export const enClair = (texte) => texte.replace(/[\\*_~`|>#[\]]/g, "\\$&"); // Discord n'y voit pas de mise en forme

// Écrit à un membre en privé, avec le compte du bot. Renvoie null, ou la raison de l'échec :
// "bloque" (il refuse les messages privés, ou n'est plus sur un serveur du bot), "attente" (Discord demande au bot de ralentir) ou "erreur".
// bouton : { nom, emoji, url }, un lien sous le message.
export async function envoyerMp(id, texte, bouton = null) {
  const appel = (chemin, corps) => botApi("POST", chemin, corps).catch(() => null);
  let res = await appel("/users/@me/channels", { recipient_id: id });
  if (res?.ok) {
    const salon = (await res.json()).id;
    res = await appel(`/channels/${salon}/messages`, {
      content: texte, flags: SANS_APERCU, allowed_mentions: { parse: [] },
      ...(bouton && { components: [{ type: 1, components: [{ type: 2, style: 5, label: bouton.nom, emoji: { name: bouton.emoji }, url: bouton.url }] }] }),
    });
    if (res?.ok) return null;
  }
  if (res?.status === 429) return "attente";
  const { code } = (await res?.json().catch(() => null)) || {};
  if (code === 50007 || code === 50278) return "bloque";
  console.error("Échec message privé", res?.status, code);
  return "erreur";
}
