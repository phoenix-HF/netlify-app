"""Bot Discord de la communauté : évènements avec inscription par boutons, et sondages, reliés au site."""
import asyncio
import logging
import os
import sys
import time
from collections import defaultdict, deque
from datetime import datetime
from pathlib import Path

import discord
from discord import app_commands
from discord.ext import tasks

import questions as q
from base import ABSENT, ATTENTE, INCOMPLET, PRESENT, Base
from dates import FUSEAU, lire_fin, lire_moment, zone
from formulaire import BoutonReponses, Question, bouton_reponses, demander, dire
from icones import preparer_icones
from site_web import Site
from sondages import Sondages, est_sondage
from suivi import Suivi, moment
from textes import rediger

log = logging.getLogger("bot")
ADRESSE_SITE = "https://phoenix-managment-app.netlify.app"

REPONSES = {
    PRESENT: ("✅", "Présent", discord.ButtonStyle.success),
    ABSENT: ("❌", "Absent", discord.ButtonStyle.danger),
}

# Les mêmes permissions sont demandées par netlify/functions/invite-bot.mjs.
PERMISSIONS = discord.Permissions(
    view_channel=True, send_messages=True, embed_links=True, read_message_history=True,
    attach_files=True,  # utilisée par le site, pour l'image du planning de la semaine
    add_reactions=True,  # pour voter dans les sondages
    create_events=True,  # utilisée par le site, pour l'onglet « Évènements » du serveur
    create_public_threads=True, send_messages_in_threads=True, manage_roles=True,  # voir suivi.py
)
NOMS_PERMISSIONS = {
    "view_channel": "Voir le salon", "send_messages": "Envoyer des messages",
    "embed_links": "Intégrer des liens", "read_message_history": "Voir les anciens messages",
}


def numero(n):
    """Le nombre en émojis : 1️⃣, 2️⃣… 🔟, 1️⃣1️⃣."""
    return "🔟" if n == 10 else "".join(f"{chiffre}\ufe0f\u20e3" for chiffre in str(n))


def liste_membres(lignes, limite=1000):
    """Les inscrits numérotés, coupés pour tenir dans un champ Discord (1024 caractères).

    lignes : [(texte complet, texte court, nom seul)]. Si les textes complets ne tiennent pas tous, les courts servent, puis les noms.
    """
    if not lignes:
        return "Personne"
    for version in range(3):
        texte = ""
        for i, ligne in enumerate(lignes):
            ajout = f"{numero(i + 1)} {ligne[version]}\n"
            suite = f"et {len(lignes) - i} de plus"
            if len(texte) + len(ajout) + len(suite) > limite:
                break
            texte += ajout
        else:
            return texte.rstrip()
    return texte + suite


SANS_REGLAGE = {"questions": [], "quotas": {}, "faction": None}


def fabriquer_embed(evenement, inscrits, textes=None, reglages=None, personnages=None):
    """textes : ceux du serveur. reglages et personnages : voir tableau() dans questions.py. Même message que messageEvenement() dans netlify/functions/_lib/evenements.mjs."""
    etat = evenement["etat"]
    prefixe = {"annule": "[Annulé] ", "commence": ""}.get(etat, "")
    couleur = discord.Color.from_str("#f0803c") if etat == "ouvert" else discord.Color.dark_grey()
    embed = discord.Embed(
        title=prefixe + evenement["titre"], description=evenement["description"] or None, color=couleur
    )
    embed.add_field(name="Quand", value=moment(evenement), inline=False)
    reglages = {**(reglages or SANS_REGLAGE), "places": evenement["places"]}
    ids = {statut: [membre_id for membre_id, _ in membres] for statut, membres in inscrits.items()}
    if personnages is None:
        personnages = {i: [{"place": statut == PRESENT}] for statut in (PRESENT, ATTENTE) for i in ids[statut]}
    t = q.tableau(reglages, ids, personnages)
    aide = rediger("evenement_aide", textes or {}, {})
    if reglages["faction"]:
        faction = q.FACTIONS[reglages["faction"]]
        embed.add_field(name="Faction", value=f"{q.emoji(faction['icone'])} {faction['nom']} uniquement".strip(), inline=False)
    if t["colonnes"]:
        embed.add_field(name="✅ Présents", value=t["compte"], inline=False)
        # Un message entier ne peut pas dépasser 6000 caractères.
        reste = 3600 - len(evenement["titre"]) - len(evenement["description"]) - len(aide)
        for colonne in t["colonnes"]:
            part = 0.2 if "Tank" in colonne["nom"] or "Soigneur" in colonne["nom"] else 0.4
            embed.add_field(name=f"{colonne['nom']} ({colonne['compte']})", value=liste_membres(colonne["lignes"], min(950, int(reste * part))))
    else:
        embed.add_field(name=f"✅ Présent ({t['compte']})", value=liste_membres(t["present"], 950), inline=not reglages["questions"])
    for groupe in (t["sans_reponse"], t["attente"]):
        if groupe["lignes"]:
            embed.add_field(name=f"{groupe['nom']} ({groupe['compte']})", value=liste_membres(groupe["lignes"], 400), inline=not reglages["questions"])
    if evenement["image"]:
        embed.set_image(url=evenement["image"])
    embed.set_footer(text={
        "ouvert": aide,
        "commence": "Les inscriptions sont fermées.",
        "annule": "Cet évènement est annulé.",
    }[etat])
    return embed


def signature(embed):
    """Ce que montre un message d'évènement, pour voir s'il a été changé ailleurs que par le bot."""
    return (embed.title, embed.description or "", embed.footer.text, embed.image.url, tuple((c.name, c.value) for c in embed.fields))


def codes_vus(message):
    """Les questions annoncées par le bouton « Mes réponses » d'un message, « » sans ce bouton."""
    cles = [bouton.custom_id or "" for rangee in message.components for bouton in rangee.children]
    return next((cle.split(":")[1] for cle in cles if cle.startswith("reponses:")), "")


class Inscription(discord.ui.View):
    """Boutons sous un évènement. Sans délai, ils marchent encore après un redémarrage."""

    def __init__(self, questions=()):
        super().__init__(timeout=None)
        for statut, (emoji, nom, style) in REPONSES.items():
            bouton = discord.ui.Button(label=nom, emoji=emoji, style=style, custom_id=f"inscription:{statut}")
            bouton.callback = self.repondre(statut)
            self.add_item(bouton)
        if questions:
            self.add_item(BoutonReponses(q.codes(questions)))

    @staticmethod
    def repondre(statut):
        async def callback(interaction):
            await enregistrer(interaction, interaction.message.id, statut)

        return callback


class Invitation(discord.ui.View):
    """Bouton du message qui annonce une place libre, dans le fil de l'évènement."""

    def __init__(self):
        super().__init__(timeout=None)

    @discord.ui.button(label="Prendre la place", emoji="✅", style=discord.ButtonStyle.success, custom_id="inscription:place")
    async def prendre(self, interaction, _bouton):
        # Le fil d'un message a le même ID que ce message.
        await enregistrer(interaction, interaction.channel_id, PRESENT, garder=True)


async def enregistrer(interaction, message_id, statut, garder=False):
    """Enregistre un clic. garder : cliquer « présent » quand on l'est déjà ne désinscrit pas."""
    bot = interaction.client
    await interaction.response.defer()
    if not bot.base.par_message(message_id):
        await bot.importer(interaction.guild_id, message_id)
    evenement = bot.base.par_message(message_id)
    if not evenement:
        return await dire(interaction, "Je ne retrouve pas cet évènement. Réessaie dans quelques minutes.")
    if not bot.accepte(evenement):
        return await dire(interaction, "Les inscriptions sont fermées.")
    numero, membre = evenement["id"], interaction.user
    avant = bot.base.statut(numero, membre.id)
    questions = bot.base.reglages(numero)["questions"]
    bot.base.repondre(numero, membre.id, statut, membre.display_name, garder)
    apres, place = bot.base.statut(numero, membre.id), bot.attente(numero, membre.id)
    bot.suivi.confirmer(interaction, numero, avant)
    if questions and apres in (PRESENT, ATTENTE, INCOMPLET):
        await demander(interaction, numero)  # avant le reste, qui attend Discord et le site
        return await bot.rafraichir(numero)
    await bot.rafraichir(numero)
    if apres == ATTENTE:
        await dire(interaction, f"C'est {'toujours ' if avant == ATTENTE else ''}complet : tu es en liste d'attente, à la place {place}."
                                " Si une place se libère, je préviens la liste d'attente dans le fil de l'évènement."
                                " Pour quitter la liste, réponds « Absent ».")
    elif garder:
        await dire(interaction, "Tu es déjà inscrit." if avant == PRESENT else "C'est bon, la place est à toi.")


class Bot(discord.Client):
    def __init__(self, base, site):
        intents = discord.Intents.none()
        intents.guilds = intents.guild_messages = intents.guild_reactions = True
        super().__init__(intents=intents, allowed_mentions=discord.AllowedMentions.none())
        self.base = base
        self.site = site
        self.suivi = Suivi(self, Invitation, bouton_reponses)
        self.sondages = Sondages(self)
        self.tree = app_commands.CommandTree(self)
        self.tree.add_command(Evenement(self))
        self.essai_icones = 0  # heure du prochain essai, None quand les icônes sont prêtes
        self.a_rafraichir = set()
        self.en_cours = set()
        self.vus = defaultdict(lambda: deque(maxlen=20))  # derniers contenus posés ou déjà traités, par évènement

    async def setup_hook(self):
        self.add_view(Inscription())
        self.add_view(Invitation())
        self.add_dynamic_items(BoutonReponses, Question)
        await self.tree.sync()
        self.chaque_minute.start()

    async def close(self):
        await self.site.fermer()
        await super().close()

    async def on_ready(self):
        log.info("Connecté : %s, sur %d serveur(s)", self.user, len(self.guilds))
        log.info("Lien d'invitation : %s", discord.utils.oauth_url(self.application_id, permissions=PERMISSIONS))
        # Ce qui a changé sur le site pendant que le bot était éteint.
        definitions = await self.site.lister()
        if definitions is not None:
            log.info("Site relié : %d évènement(s) ouvert(s)", len(definitions))
        for definition in definitions or []:
            self.base.importer(definition)
        for evenement in self.base.ouverts():
            await self.rafraichir(evenement["id"])
        await self.sondages.reprendre()

    @staticmethod
    def accepte(evenement):
        return bool(evenement) and evenement["etat"] == "ouvert" and evenement["debut"] > time.time()

    def attente(self, evenement_id, membre_id):
        """Place du membre dans la liste d'attente, tous rôles compris, ou 0 s'il n'y est pas."""
        ids = [i for i, _ in self.base.inscrits(evenement_id)[ATTENTE]]
        return ids.index(membre_id) + 1 if membre_id in ids else 0

    def message(self, evenement):
        salon = self.get_channel(evenement["salon_id"])
        return salon.get_partial_message(evenement["message_id"]) if salon else None

    def embed(self, evenement):
        numero = evenement["id"]
        return fabriquer_embed(evenement, self.base.inscrits(numero), self.base.textes(evenement["serveur_id"]),
                               self.base.reglages(numero), self.base.personnages(numero))

    async def rafraichir(self, evenement_id):
        """Met à jour le message, puis le site. Des réponses simultanées ne donnent qu'une modification, la plus récente."""
        self.a_rafraichir.add(evenement_id)
        if evenement_id in self.en_cours:
            return
        self.en_cours.add(evenement_id)
        try:
            while evenement_id in self.a_rafraichir:
                self.a_rafraichir.discard(evenement_id)
                evenement = self.base.evenement(evenement_id)
                message = self.message(evenement)
                if message:
                    embed = self.embed(evenement)
                    self.vus[evenement_id].append(signature(embed))
                    vue = Inscription(self.base.reglages(evenement_id)["questions"]) if evenement["etat"] == "ouvert" else None
                    try:
                        await message.edit(embed=embed, view=vue)
                    except discord.NotFound:
                        if evenement["etat"] == "ouvert":
                            self.base.changer_etat(evenement_id, "annule")
                    except discord.HTTPException:
                        log.exception("Message de l'évènement %s non mis à jour", evenement_id)
                if await self.synchroniser(evenement_id):
                    self.a_rafraichir.add(evenement_id)
        finally:
            self.en_cours.discard(evenement_id)
        await self.suivi.accompagner(evenement_id)
        self.suivi.prevenir_du_site(evenement_id)
        self.suivi.annoncer_places(evenement_id)
        self.suivi.annoncer_changement(evenement_id)

    async def synchroniser(self, evenement_id):
        """Envoie l'évènement et ses inscrits au site. Renvoie True si le site avait des changements."""
        evenement = self.base.evenement(evenement_id)
        self.base.marquer(evenement_id, 0, 0)
        definition = await self.site.envoyer(evenement, self.base.inscrits(evenement_id), self.base.personnages(evenement_id))
        if definition is None:
            # À refaire plus tard, sans oublier un changement arrivé pendant l'envoi.
            a_envoyer = evenement["a_envoyer"] or self.base.evenement(evenement_id)["a_envoyer"]
            self.base.marquer(evenement_id, a_envoyer, 1)
            return False
        serveur_id = evenement["serveur_id"]
        aide = rediger("evenement_aide", self.base.textes(serveur_id), {})
        change = self.base.importer(definition)
        if rediger("evenement_aide", self.base.textes(serveur_id), {}) != aide:
            # Ce texte est sous tous les évènements du serveur.
            change = True
            for autre in self.base.ouverts(serveur_id):
                if autre["id"] != evenement_id:
                    self.suivi.lancer(self.rafraichir(autre["id"]))
        fuseau = self.base.evenement(evenement_id)["fuseau"]
        if fuseau != evenement["fuseau"]:
            # Réglage changé sur le site : les heures des autres évènements du serveur sont à récrire aussi.
            for autre in self.base.ouverts(evenement["serveur_id"]):
                if autre["fuseau"] != fuseau:
                    self.base.noter(autre["id"], fuseau=fuseau)
                    self.suivi.lancer(self.rafraichir(autre["id"]))
        return change

    async def importer(self, serveur_id, message_id):
        """Va chercher sur le site un évènement que le bot ne connaît pas."""
        definition = await self.site.lire(serveur_id, message_id)
        if definition:
            self.base.importer(definition)

    async def on_message(self, message):
        """Le site publie avec le compte du bot : un message inconnu du bot est un évènement ou un sondage créé là-bas."""
        if message.author.id != self.user.id or not message.embeds or not message.guild:
            return
        if est_sondage(message):
            return await self.sondages.decouvrir(message.id)
        for attente in (3, 15):  # le site enregistre l'évènement juste après l'avoir publié
            await asyncio.sleep(attente)
            if self.base.par_message(message.id):
                return
            await self.importer(message.guild.id, message.id)
            if evenement := self.base.par_message(message.id):
                return await self.suivi.accompagner(evenement["id"])

    async def on_raw_message_edit(self, payload):
        """Le site modifie aussi le message : le bot reprend alors les changements."""
        if self.sondages.connu(payload.message_id):
            return await self.sondages.message_modifie(payload)
        evenement = self.base.par_message(payload.message_id)
        if not evenement or not payload.message.embeds:
            return
        vue = signature(payload.message.embeds[0])
        attendue = signature(self.embed(evenement))
        # Un changement de questions peut ne se voir que dans le bouton « Mes réponses ».
        if vue == attendue and codes_vus(payload.message) == q.codes(self.base.reglages(evenement["id"])["questions"]):
            return
        # Un contenu déjà vu est une ancienne modification du bot, ou un retour en arrière fait sur le site.
        # Le message n'est alors refait que si le site a vraiment changé, pour ne jamais tourner en boucle.
        deja_vu = vue in self.vus[evenement["id"]]
        self.vus[evenement["id"]].append(vue)
        if await self.synchroniser(evenement["id"]) or not deja_vu:
            await self.rafraichir(evenement["id"])

    async def on_raw_reaction_add(self, payload):
        self.sondages.voter(payload, True)

    async def on_raw_reaction_remove(self, payload):
        self.sondages.voter(payload, False)

    async def on_raw_reaction_clear(self, payload):
        await self.sondages.recompter(payload.message_id)

    async def on_raw_reaction_clear_emoji(self, payload):
        await self.sondages.recompter(payload.message_id)

    async def on_raw_message_delete(self, payload):
        if self.sondages.connu(payload.message_id):
            return await self.sondages.message_supprime(payload.message_id)
        evenement = self.base.par_message(payload.message_id)
        if evenement and evenement["etat"] == "ouvert":
            self.base.changer_etat(evenement["id"], "annule")
            self.suivi.annoncer_changement(evenement["id"])
            await self.synchroniser(evenement["id"])

    @tasks.loop(minutes=1)
    async def chaque_minute(self):
        for evenement in self.base.ouverts():
            if evenement["debut"] > time.time():
                continue
            await self.synchroniser(evenement["id"])  # l'heure a pu changer sur le site
            evenement = self.base.evenement(evenement["id"])
            if evenement["etat"] == "ouvert" and evenement["debut"] <= time.time():
                self.base.changer_etat(evenement["id"], "commence")
            await self.rafraichir(evenement["id"])
        for evenement_id in self.base.en_attente():
            if evenement_id not in self.en_cours and await self.synchroniser(evenement_id):
                await self.rafraichir(evenement_id)
        await self.suivi.chaque_minute()
        await self.sondages.chaque_minute()
        if self.essai_icones is not None and self.essai_icones <= time.time():
            self.essai_icones = time.time() + 600
            self.suivi.lancer(preparer_icones(self))

    @chaque_minute.before_loop
    async def attendre(self):
        await self.wait_until_ready()


@app_commands.guild_only()
@app_commands.default_permissions(manage_events=True)
class Evenement(app_commands.Group):
    def __init__(self, bot):
        super().__init__(name="evenement", description="Gérer les évènements du serveur")
        self.bot = bot

    async def fuseau(self, interaction):
        """Fuseau des heures tapées dans une commande : celui réglé sur le site, qui a pu changer."""
        serveur = interaction.guild_id
        return await self.bot.site.fuseau(serveur) or self.bot.base.fuseau(serveur) or FUSEAU

    @staticmethod
    def moment(date, heure, fuseau):
        return int(lire_moment(date, heure, datetime.now(zone(fuseau))).timestamp())

    @staticmethod
    def fin(heure, debut, fuseau):
        return int(lire_fin(heure, datetime.fromtimestamp(debut, zone(fuseau))).timestamp())

    def choisi(self, interaction, valeur):
        """L'évènement choisi dans la liste, seulement s'il est ouvert et sur ce serveur."""
        for evenement in self.bot.base.ouverts(interaction.guild_id):
            if str(evenement["id"]) == valeur:
                return evenement
        return None

    async def proposer(self, interaction, saisie):
        choix = []
        for e in self.bot.base.ouverts(interaction.guild_id):
            quand = datetime.fromtimestamp(e["debut"], zone(e["fuseau"])).strftime("%d/%m %H:%M")
            nom = f"{quand} {e['titre']}"[:100]
            if saisie.lower() in nom.lower():
                choix.append(app_commands.Choice(name=nom, value=str(e["id"])))
        return choix[:25]

    @app_commands.command(name="creer", description="Publier un évènement avec inscriptions")
    @app_commands.describe(
        titre="Nom de l'évènement", date="Par exemple 05/01", heure="Par exemple 20h30", fin="Heure de fin, par exemple 23h",
        description="Détails, point de rendez-vous…", salon="Où publier (ce salon par défaut)",
    )
    async def creer(
        self, interaction: discord.Interaction,
        titre: app_commands.Range[str, 1, 200], date: str, heure: str, fin: str,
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
        titre, description = titre.strip(), description.strip()
        if not titre:
            return await dire(interaction, "Donne un titre à l'évènement.")
        await interaction.response.defer(ephemeral=True)
        fuseau = await self.fuseau(interaction)
        try:
            debut = self.moment(date, heure, fuseau)
            fin = self.fin(fin, debut, fuseau)
        except ValueError as erreur:
            return await dire(interaction, str(erreur))

        base = self.bot.base
        numero = base.creer(interaction.guild_id, salon.id, interaction.user.id, titre, description, debut, fin)
        base.noter(numero, fuseau=fuseau)
        try:
            message = await salon.send(
                embed=self.bot.embed(base.evenement(numero)), view=Inscription()
            )
        except discord.HTTPException:
            base.supprimer(numero)
            raise
        base.lier_message(numero, message.id)
        if await self.bot.synchroniser(numero):
            await self.bot.rafraichir(numero)
        await self.bot.suivi.accompagner(numero)
        await dire(interaction, f"C'est publié : {message.jump_url}")

    @app_commands.command(name="modifier", description="Changer un évènement, les inscriptions sont gardées")
    @app_commands.describe(evenement="L'évènement à changer", date="Par exemple 05/01", heure="Par exemple 20h30",
                           fin="Heure de fin, par exemple 23h")
    async def modifier(
        self, interaction: discord.Interaction, evenement: str,
        titre: app_commands.Range[str, 1, 200] | None = None, date: str | None = None, heure: str | None = None,
        fin: str | None = None,
        description: app_commands.Range[str, 0, 2000] | None = None,
    ):
        await interaction.response.defer(ephemeral=True)
        fuseau = await self.fuseau(interaction)
        actuel = self.choisi(interaction, evenement)
        if not actuel:
            return await dire(interaction, "Choisis un évènement dans la liste.")
        debut, nouvelle_fin = actuel["debut"], actuel["fin"]
        if date or heure:
            avant = datetime.fromtimestamp(debut, zone(fuseau))
            try:
                debut = self.moment(date or avant.strftime("%d/%m/%Y"), heure or avant.strftime("%H:%M"), fuseau)
            except ValueError as erreur:
                return await dire(interaction, str(erreur))
            if nouvelle_fin:  # sans nouvelle heure de fin, la durée est gardée
                nouvelle_fin += debut - actuel["debut"]
        if fin:
            try:
                nouvelle_fin = self.fin(fin, debut, fuseau)
            except ValueError as erreur:
                return await dire(interaction, str(erreur))
        self.bot.base.modifier(
            actuel["id"], (titre or "").strip() or actuel["titre"],
            actuel["description"] if description is None else description.strip(), debut, nouvelle_fin,
        )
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


def main():
    discord.utils.setup_logging()
    jeton = os.environ.get("DISCORD_BOT_TOKEN", "").strip()
    if not jeton:
        sys.exit("DISCORD_BOT_TOKEN est vide : colle le jeton du bot dans config.env.")
    dossier = Path(__file__).parent / "data"
    dossier.mkdir(exist_ok=True)
    bot = Bot(Base(dossier / "bot.db"), Site(os.environ.get("SITE_URL", ADRESSE_SITE), jeton))
    try:
        bot.run(jeton, log_handler=None)
    except discord.LoginFailure:
        sys.exit("Discord refuse le jeton : refais « Reset Token » et recolle-le dans config.env.")


if __name__ == "__main__":
    main()
