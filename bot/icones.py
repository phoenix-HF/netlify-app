"""Icônes des classes, des spécialisations et des factions dans Discord : des emojis qui appartiennent au bot.

Ils ne prennent pas de place parmi ceux du serveur. Les images viennent du site, qui montre les mêmes.
"""
import logging

import discord

import questions as q

log = logging.getLogger("bot.icones")


async def preparer_icones(bot):
    """Crée les emojis qui manquent, donne leurs ID au site, puis refait les évènements. En cas d'échec, le bot réessaie plus tard."""
    try:
        connus = {e.name: e.id for e in await bot.fetch_application_emojis()}
        for icone in q.ICONES:
            if icone not in connus:
                image = await bot.site.image(icone)
                if not image:
                    return
                connus[icone] = (await bot.create_application_emoji(name=icone, image=image)).id
    except discord.HTTPException as erreur:
        log.warning("Icônes pas encore prêtes, nouvel essai plus tard : %s", erreur)
        return
    emojis = {icone: connus[icone] for icone in q.ICONES}
    # Le site d'abord : il écrit aussi les cartes, avec les mêmes emojis.
    if not await bot.site.envoyer_emojis(emojis):
        return
    q.EMOJIS.update(emojis)
    bot.essai_icones = None
    log.info("Icônes prêtes : %d", len(emojis))
    for evenement in bot.base.ouverts():
        if evenement["questions"] != "[]" or evenement["faction"]:
            await bot.rafraichir(evenement["id"])
