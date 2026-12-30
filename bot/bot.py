"""Bot Discord de la communauté : évènements avec inscription par boutons ou par emojis."""
import logging
import os
import sys
import time
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import discord
from discord import app_commands
from discord.ext import tasks

from base import ABSENT, PEUT_ETRE, PRESENT, Base
from dates import lire_moment

log = logging.getLogger("bot")

REPONSES = {
    PRESENT: ("✅", "Présent", discord.ButtonStyle.success),
    PEUT_ETRE: ("❔", "Peut-être", discord.ButtonStyle.secondary),
    ABSENT: ("❌", "Absent", discord.ButtonStyle.danger),
}
PAR_EMOJI = {emoji: statut for statut, (emoji, _, _) in REPONSES.items()}

# « Gérer les messages » sert à retirer l'emoji d'un membre une fois sa réponse enregistrée.
# Les mêmes permissions sont demandées par netlify/functions/invite-bot.mjs.
PERMISSIONS = discord.Permissions(
    view_channel=True, send_messages=True, embed_links=True,
    read_message_history=True, add_reactions=True, manage_messages=True,
)
NOMS_PERMISSIONS = {
    "view_channel": "Voir le salon", "send_messages": "Envoyer des messages",
    "embed_links": "Intégrer des liens", "read_message_history": "Voir les anciens messages",
    "add_reactions": "Ajouter des réactions", "manage_messages": "Gérer les messages",
}


def liste_membres(ids, limite=1024):
    """Mentions des membres, coupées pour tenir dans un champ Discord."""
    if not ids:
        return "Personne"
    texte = ""
    for i, membre_id in enumerate(ids):
        ligne = f"<@{membre_id}>\n"
        suite = f"et {len(ids) - i} de plus"
        if len(texte) + len(ligne) + len(suite) > limite:
            return texte + suite
        texte += ligne
    return texte.rstrip()


def fabriquer_embed(evenement, inscrits):
    etat = evenement["etat"]
    prefixe = {"annule": "[Annulé] ", "commence": ""}.get(etat, "")
    couleur = discord.Color.from_str("#f0803c") if etat == "ouvert" else discord.Color.dark_grey()
    embed = discord.Embed(
        title=prefixe + evenement["titre"], description=evenement["description"] or None, color=couleur
    )
    debut = evenement["debut"]
    embed.add_field(name="Quand", value=f"<t:{debut}:F> (<t:{debut}:R>)", inline=False)
    for statut, (emoji, nom, _) in REPONSES.items():
        ids = inscrits[statut]
        embed.add_field(name=f"{emoji} {nom} ({len(ids)})", value=liste_membres(ids))
    embed.set_footer(text={
        "ouvert": "Réponds avec un bouton ou un emoji. Choisis deux fois la même réponse pour la retirer.",
        "commence": "Les inscriptions sont fermées.",
        "annule": "Cet évènement est annulé.",
    }[etat])
    return embed


class Inscription(discord.ui.View):
    """Boutons sous un évènement. Sans délai, ils marchent encore après un redémarrage."""

    def __init__(self):
        super().__init__(timeout=None)
        for statut, (emoji, nom, style) in REPONSES.items():
            bouton = discord.ui.Button(label=nom, emoji=emoji, style=style, custom_id=f"inscription:{statut}")
            bouton.callback = self.repondre(statut)
            self.add_item(bouton)

    @staticmethod
    def repondre(statut):
        async def callback(interaction):
            bot = interaction.client
            evenement = bot.base.par_message(interaction.message.id)
            if not bot.accepte(evenement):
                await interaction.response.send_message("Les inscriptions sont fermées.", ephemeral=True)
                return
            bot.base.basculer(evenement["id"], interaction.user.id, statut)
            await interaction.response.defer()
            await bot.rafraichir(evenement["id"])

        return callback


class Bot(discord.Client):
    def __init__(self, base, fuseau):
        intents = discord.Intents.none()
        intents.guilds = intents.guild_messages = intents.guild_reactions = True
        super().__init__(intents=intents, allowed_mentions=discord.AllowedMentions.none())
        self.base = base
        self.fuseau = fuseau
        self.tree = app_commands.CommandTree(self)
        self.tree.add_command(Evenement(self))
        self.a_rafraichir = set()
        self.en_cours = set()

    async def setup_hook(self):
        self.add_view(Inscription())
        await self.tree.sync()
        self.fermer_commences.start()

    async def on_ready(self):
        log.info("Connecté : %s, sur %d serveur(s)", self.user, len(self.guilds))
        log.info("Lien d'invitation : %s", discord.utils.oauth_url(self.application_id, permissions=PERMISSIONS))
        for evenement in self.base.ouverts():
            await self.rattraper(evenement)

    @staticmethod
    def accepte(evenement):
        return bool(evenement) and evenement["etat"] == "ouvert" and evenement["debut"] > time.time()

    def message(self, evenement):
        salon = self.get_channel(evenement["salon_id"])
        return salon.get_partial_message(evenement["message_id"]) if salon else None

    async def rafraichir(self, evenement_id):
        """Met à jour le message. Des réponses simultanées ne donnent qu'une modification, la plus récente."""
        self.a_rafraichir.add(evenement_id)
        if evenement_id in self.en_cours:
            return
        self.en_cours.add(evenement_id)
        try:
            while evenement_id in self.a_rafraichir:
                self.a_rafraichir.discard(evenement_id)
                evenement = self.base.evenement(evenement_id)
                message = self.message(evenement) if evenement else None
                if not message:
                    return
                embed = fabriquer_embed(evenement, self.base.inscrits(evenement_id))
                await message.edit(embed=embed, view=Inscription() if evenement["etat"] == "ouvert" else None)
        except discord.NotFound:
            self.base.changer_etat(evenement_id, "annule")
        except discord.HTTPException:
            log.exception("Message de l'évènement %s non mis à jour", evenement_id)
        finally:
            self.en_cours.discard(evenement_id)

    async def rattraper(self, evenement):
        """Prend en compte les emojis posés pendant que le bot était éteint."""
        partiel = self.message(evenement)
        if not partiel:
            return
        try:
            message = await partiel.fetch()
            for reaction in message.reactions:
                statut = PAR_EMOJI.get(str(reaction.emoji))
                if not statut:
                    continue
                async for membre in reaction.users():
                    if membre.bot:
                        continue
                    if self.accepte(evenement):
                        self.base.inscrire(evenement["id"], membre.id, statut)
                    await message.remove_reaction(reaction.emoji, membre)
        except discord.NotFound:
            self.base.changer_etat(evenement["id"], "annule")
            return
        except discord.HTTPException:
            log.exception("Emojis de l'évènement %s non relus", evenement["id"])
        await self.rafraichir(evenement["id"])

    async def on_raw_reaction_add(self, payload):
        statut = PAR_EMOJI.get(str(payload.emoji))
        if not statut or payload.user_id == self.user.id or (payload.member and payload.member.bot):
            return
        evenement = self.base.par_message(payload.message_id)
        if not evenement:
            return
        if self.accepte(evenement):
            self.base.basculer(evenement["id"], payload.user_id, statut)
            await self.rafraichir(evenement["id"])
        message = self.message(evenement)
        if message:
            try:
                await message.remove_reaction(payload.emoji, discord.Object(payload.user_id))
            except discord.HTTPException as erreur:
                log.warning("Emoji non retiré : %s", erreur)

    async def on_raw_message_delete(self, payload):
        evenement = self.base.par_message(payload.message_id)
        if evenement and evenement["etat"] == "ouvert":
            self.base.changer_etat(evenement["id"], "annule")

    @tasks.loop(minutes=1)
    async def fermer_commences(self):
        for evenement in self.base.ouverts():
            if evenement["debut"] <= time.time():
                self.base.changer_etat(evenement["id"], "commence")
                await self.rafraichir(evenement["id"])

    @fermer_commences.before_loop
    async def attendre(self):
        await self.wait_until_ready()


@app_commands.guild_only()
@app_commands.default_permissions(manage_events=True)
class Evenement(app_commands.Group):
    def __init__(self, bot):
        super().__init__(name="evenement", description="Gérer les évènements du serveur")
        self.bot = bot

    def moment(self, date, heure):
        return int(lire_moment(date, heure, datetime.now(self.bot.fuseau)).timestamp())

    def choisi(self, interaction, valeur):
        """L'évènement choisi dans la liste, seulement s'il est ouvert et sur ce serveur."""
        for evenement in self.bot.base.ouverts(interaction.guild_id):
            if str(evenement["id"]) == valeur:
                return evenement
        return None

    async def proposer(self, interaction, saisie):
        choix = []
        for e in self.bot.base.ouverts(interaction.guild_id):
            quand = datetime.fromtimestamp(e["debut"], self.bot.fuseau).strftime("%d/%m %H:%M")
            nom = f"{quand} {e['titre']}"[:100]
            if saisie.lower() in nom.lower():
                choix.append(app_commands.Choice(name=nom, value=str(e["id"])))
        return choix[:25]

    @app_commands.command(name="creer", description="Publier un évènement avec inscriptions")
    @app_commands.describe(
        titre="Nom de l'évènement", date="Par exemple 05/01", heure="Par exemple 20h30",
        description="Détails, point de rendez-vous…", salon="Où publier (ce salon par défaut)",
    )
    async def creer(
        self, interaction: discord.Interaction,
        titre: app_commands.Range[str, 1, 200], date: str, heure: str,
        description: app_commands.Range[str, 0, 2000] = "", salon: discord.TextChannel | None = None,
    ):
        salon = salon or interaction.channel
        if not isinstance(salon, discord.TextChannel):
            return await dire(interaction, "Choisis un salon textuel avec l'option `salon`.")
        if not salon.permissions_for(interaction.user).send_messages:
            return await dire(interaction, f"Tu ne peux pas écrire dans {salon.mention}.")
        droits = salon.permissions_for(interaction.guild.me)
        manque = [nom for cle, nom in NOMS_PERMISSIONS.items() if not getattr(droits, cle)]
        if manque:
            return await dire(interaction, f"Il me manque des permissions dans {salon.mention} : {', '.join(manque)}.")
        try:
            debut = self.moment(date, heure)
        except ValueError as erreur:
            return await dire(interaction, str(erreur))

        await interaction.response.defer(ephemeral=True)
        base = self.bot.base
        numero = base.creer(interaction.guild_id, salon.id, interaction.user.id, titre, description, debut)
        try:
            message = await salon.send(
                embed=fabriquer_embed(base.evenement(numero), base.inscrits(numero)), view=Inscription()
            )
        except discord.HTTPException:
            base.supprimer(numero)
            raise
        base.lier_message(numero, message.id)
        for emoji in PAR_EMOJI:
            await message.add_reaction(emoji)
        await dire(interaction, f"C'est publié : {message.jump_url}")

    @app_commands.command(name="modifier", description="Changer un évènement, les inscriptions sont gardées")
    @app_commands.describe(evenement="L'évènement à changer", date="Par exemple 05/01", heure="Par exemple 20h30")
    async def modifier(
        self, interaction: discord.Interaction, evenement: str,
        titre: app_commands.Range[str, 1, 200] | None = None, date: str | None = None, heure: str | None = None,
        description: app_commands.Range[str, 0, 2000] | None = None,
    ):
        actuel = self.choisi(interaction, evenement)
        if not actuel:
            return await dire(interaction, "Choisis un évènement dans la liste.")
        debut = actuel["debut"]
        if date or heure:
            avant = datetime.fromtimestamp(debut, self.bot.fuseau)
            try:
                debut = self.moment(date or avant.strftime("%d/%m/%Y"), heure or avant.strftime("%H:%M"))
            except ValueError as erreur:
                return await dire(interaction, str(erreur))
        self.bot.base.modifier(
            actuel["id"], titre or actuel["titre"],
            actuel["description"] if description is None else description, debut,
        )
        await interaction.response.defer(ephemeral=True)
        await self.bot.rafraichir(actuel["id"])
        await dire(interaction, "L'évènement est à jour.")

    @app_commands.command(name="annuler", description="Annuler un évènement et fermer les inscriptions")
    @app_commands.describe(evenement="L'évènement à annuler")
    async def annuler(self, interaction: discord.Interaction, evenement: str):
        actuel = self.choisi(interaction, evenement)
        if not actuel:
            return await dire(interaction, "Choisis un évènement dans la liste.")
        self.bot.base.changer_etat(actuel["id"], "annule")
        await interaction.response.defer(ephemeral=True)
        await self.bot.rafraichir(actuel["id"])
        await dire(interaction, "L'évènement est annulé.")

    @modifier.autocomplete("evenement")
    async def proposer_modifier(self, interaction: discord.Interaction, saisie: str):
        return await self.proposer(interaction, saisie)

    @annuler.autocomplete("evenement")
    async def proposer_annuler(self, interaction: discord.Interaction, saisie: str):
        return await self.proposer(interaction, saisie)

    async def on_error(self, interaction, error):
        log.error("Commande en erreur", exc_info=error)
        await dire(interaction, "Quelque chose n'a pas marché. Le détail est dans le journal du bot.")


async def dire(interaction, texte):
    """Répond à la personne seule, que la commande ait déjà reçu une réponse ou non."""
    if interaction.response.is_done():
        await interaction.followup.send(texte, ephemeral=True)
    else:
        await interaction.response.send_message(texte, ephemeral=True)


def main():
    discord.utils.setup_logging()
    jeton = os.environ.get("DISCORD_BOT_TOKEN", "").strip()
    if not jeton:
        sys.exit("DISCORD_BOT_TOKEN est vide : colle le jeton du bot dans config.env.")
    dossier = Path(__file__).parent / "data"
    dossier.mkdir(exist_ok=True)
    bot = Bot(Base(dossier / "bot.db"), ZoneInfo(os.environ.get("FUSEAU") or "Europe/Brussels"))
    try:
        bot.run(jeton, log_handler=None)
    except discord.LoginFailure:
        sys.exit("Discord refuse le jeton : refais « Reset Token » et recolle-le dans config.env.")


if __name__ == "__main__":
    main()
