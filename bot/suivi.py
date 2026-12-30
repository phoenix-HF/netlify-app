"""Ce qui entoure un évènement publié : son fil, son rôle temporaire, l'annonce des places libres et des changements, le rappel et les messages privés."""
import asyncio
import logging
import time
from datetime import datetime

import discord

from base import ATTENTE, PRESENT, fin_de, rappel_inutile
from dates import dans_combien, ecrire_heure, ecrire_moment, zone

log = logging.getLogger("bot.suivi")

GARDE_ROLE = 48 * 3600  # le rôle est supprimé 48 h après la fin
DELAI_CHANGEMENT = 30  # secondes : une date corrigée tout de suite ne prévient les inscrits qu'une fois
DELAI_CONFIRMATION = 5  # secondes : plusieurs clics de suite ne donnent qu'un message privé
ENTRE_DEUX_MP = 1  # secondes : Discord bloque un bot qui écrit à trop de personnes d'un coup
PAUSE_APRES_REFUS = 600
PAR_MESSAGE = 50  # mentions, pour rester sous 2000 caractères
NOMS = {"present": "Présent", "attente": "Présent, en liste d'attente", "absent": "Absent"}


def moment(evenement):
    return ecrire_moment(evenement["debut"], evenement["fin"], evenement["fuseau"])


def presenter(evenement):
    """Deux lignes communes à tous les messages privés : quand, et le lien vers l'évènement."""
    lien = f"https://discord.com/channels/{evenement['serveur_id']}/{evenement['salon_id']}/{evenement['message_id']}"
    return f"{moment(evenement)}\n{lien}"


def titre_de(evenement):
    return f"**{discord.utils.escape_markdown(evenement['titre'])}**"


def citer(ids):
    """Les membres mentionnés, en autant de messages qu'il faut."""
    return [" ".join(f"<@{i}>" for i in ids[n:n + PAR_MESSAGE]) for n in range(0, len(ids), PAR_MESSAGE)]


class Suivi:
    def __init__(self, bot, bouton_place):
        self.bot = bot
        self.bouton_place = bouton_place
        self.base = bot.base
        self.verrous = {}
        self.confirmations = set()  # (évènement, membre) dont le message privé va partir
        self.annonces = set()  # évènements dont une place libre va être annoncée
        self.changements = set()  # évènements annulés ou déplacés dont l'annonce va partir
        self.taches = set()
        self.pauses = {}  # évènement → heure du prochain essai, après un refus de Discord
        self.signales = set()

    def lancer(self, coroutine):
        tache = asyncio.create_task(coroutine)
        self.taches.add(tache)
        tache.add_done_callback(self.finir)

    def finir(self, tache):
        self.taches.discard(tache)
        if not tache.cancelled() and tache.exception():
            log.error("Tâche en erreur", exc_info=tache.exception())

    def signaler(self, texte):
        """Une seule fois par démarrage : le même manque revient à chaque minute."""
        if texte not in self.signales:
            self.signales.add(texte)
            log.warning(texte)

    def presents(self, evenement):
        """Ceux qui ont une place, sans la liste d'attente."""
        return [membre_id for membre_id, _ in self.base.inscrits(evenement["id"])[PRESENT]]

    # ---- Fil et rôle ----

    async def accompagner(self, evenement_id):
        """Crée ce qui manque, met le rôle à jour et le supprime à la fin. Sans changement, n'appelle pas Discord."""
        async with self.verrous.setdefault(evenement_id, asyncio.Lock()):
            if self.pauses.get(evenement_id, 0) > time.time():
                return
            evenement = self.base.evenement(evenement_id)
            serveur = self.bot.get_guild(evenement["serveur_id"])
            if not serveur or serveur.unavailable or not evenement["message_id"]:
                return
            nouveaux = await self.inscrire_organisateurs(evenement, serveur)
            for etape in (self.suivre_fil, self.suivre_role, self.presenter_role):
                try:
                    await etape(evenement, serveur)
                except discord.HTTPException:
                    log.exception("Fil ou rôle de l'évènement %s : Discord a refusé, nouvel essai plus tard", evenement_id)
                    self.pauses[evenement_id] = time.time() + PAUSE_APRES_REFUS
        if nouveaux:
            await self.bot.rafraichir(evenement_id)

    async def inscrire_organisateurs(self, evenement, serveur):
        """Une seule fois, à la publication. Renvoie True si le message est à refaire."""
        numero, inscrits = evenement["id"], False
        if evenement["accueil"] or not self.bot.accepte(evenement):
            return False
        self.base.noter(numero, accueil=1)
        for membre_id, nom in self.base.organisateurs(evenement):
            try:
                nom = (await serveur.fetch_member(membre_id)).display_name
            except discord.NotFound:
                continue  # il a quitté le serveur
            except discord.HTTPException:
                log.warning("Nom de l'organisateur %s non lu", membre_id)
            if self.base.statut(numero, membre_id):
                continue  # il a déjà répondu lui-même
            self.base.repondre(numero, membre_id, PRESENT, nom, garder=True)
            inscrits = True
            suite = ("C'est complet : tu es en liste d'attente." if self.base.statut(numero, membre_id) == ATTENTE
                     else "Je t'ai inscrit d'office. Si tu ne viens pas, réponds « Absent » sous l'évènement.")
            page = f"{self.bot.site.adresse}/evenements/{evenement['message_id']}?serveur={evenement['serveur_id']}"
            texte = f"📋 Tu organises {titre_de(evenement)}. {suite}\n{presenter(evenement)}"
            if self.bot.site.adresse:
                texte += f"\nPour écrire aux inscrits : {page}"
            self.lancer(self.mp(membre_id, texte))
        return inscrits

    def nom(self, evenement):
        """« 05/01 Titre », pour le fil et pour le rôle. Discord accepte 100 caractères."""
        return f"{datetime.fromtimestamp(evenement['debut'], zone(evenement['fuseau'])):%d/%m} {evenement['titre']}"[:100].strip()

    async def suivre_fil(self, evenement, serveur):
        if evenement["etat"] != "ouvert":
            return
        nom = self.nom(evenement)
        if evenement["fil"]:
            if evenement["fil"] != nom:
                # Discord n'accepte que deux changements de nom par dix minutes : l'attente ne doit rien bloquer.
                self.base.noter(evenement["id"], fil=nom)
                self.lancer(self.renommer_fil(evenement["message_id"], nom))
            return
        salon = self.bot.get_channel(evenement["salon_id"])
        if not salon:
            return
        droits = salon.permissions_for(serveur.me)
        if not (droits.create_public_threads and droits.send_messages_in_threads):
            self.signaler(f"Pas de fil dans #{salon.name} ({serveur.name}) : il me manque « Créer des fils publics »"
                          " ou « Envoyer des messages dans les fils ».")
            return
        try:
            await salon.get_partial_message(evenement["message_id"]).create_thread(
                name=nom, auto_archive_duration=10080)
        except discord.HTTPException as erreur:
            if erreur.code != 160004:  # ce message a déjà un fil
                raise
        self.base.noter(evenement["id"], fil=nom)

    async def renommer_fil(self, fil_id, nom):
        try:
            await self.bot.http.edit_channel(fil_id, name=nom)
        except discord.HTTPException as erreur:
            log.warning("Fil %s non renommé : %s", fil_id, erreur)

    async def suivre_role(self, evenement, serveur):
        numero = evenement["id"]
        if evenement["etat"] == "annule" and not evenement["annule_le"]:
            self.base.noter(numero, annule_le=int(time.time()))
            evenement = self.base.evenement(numero)
        fin = min(fin_de(evenement), evenement["annule_le"] or float("inf"))
        role_id = evenement["role_id"]
        if role_id is None and evenement["etat"] != "ouvert":
            return
        if not serveur.me.guild_permissions.manage_roles:
            self.signaler(f"Pas de rôle d'évènement sur {serveur.name} : il me manque « Gérer les rôles ».")
            return
        if role_id and fin + GARDE_ROLE <= time.time():
            try:
                await self.bot.http.delete_role(serveur.id, role_id, reason="Évènement terminé depuis 48 h")
            except discord.NotFound:
                pass  # déjà supprimé à la main
            self.base.noter(numero, role_id=None)
            return
        if role_id is None:
            # « mentionable » : sans cela, il faudrait donner au bot le droit de mentionner @everyone.
            role = await serveur.create_role(name=self.nom(evenement), mentionable=True,
                                             permissions=discord.Permissions.none(), reason="Rôle temporaire d'un évènement")
            role_id = role.id
            self.base.noter(numero, role_id=role_id)
        elif (role := serveur.get_role(role_id)) and role.name != self.nom(evenement) and evenement["etat"] == "ouvert":
            await role.edit(name=self.nom(evenement))
        if evenement["etat"] == "annule":
            return
        voulus, donnes = set(self.presents(evenement)), self.base.roles_donnes(numero)
        for membre_id in voulus ^ donnes:
            donner = membre_id in voulus
            appel = self.bot.http.add_role if donner else self.bot.http.remove_role
            try:
                await appel(serveur.id, membre_id, role_id, reason="Inscription à l'évènement")
            except discord.NotFound:
                pass  # le membre est parti, ou le rôle a été supprimé à la main
            self.base.noter_role(numero, membre_id, donner)

    async def presenter_role(self, evenement, serveur):
        evenement = self.base.evenement(evenement["id"])  # le fil et le rôle viennent peut-être d'être créés
        if evenement["role_presente"] or evenement["etat"] != "ouvert" or not evenement["fil"] or not evenement["role_id"]:
            return
        self.base.noter(evenement["id"], role_presente=1)
        # Silencieux : la mention fait entrer les porteurs du rôle dans le fil sans les faire sonner.
        await self.ecrire_dans_le_fil(evenement, "Ce rôle est dédié à l'évènement :", [f"<@&{evenement['role_id']}>"], silencieux=True)

    # ---- Messages privés ----

    async def mp(self, membre_id, texte):
        """Renvoie False si le message n'est pas arrivé, le plus souvent parce que le membre bloque les MP."""
        try:
            salon = await self.bot.create_dm(discord.Object(membre_id))
            await salon.send(texte, suppress_embeds=True)
            return True
        except discord.HTTPException as erreur:
            log.info("MP non reçu par %s : %s", membre_id, erreur)
            return False

    def confirmer(self, interaction, evenement_id, avant):
        """Confirme bientôt la réponse d'un membre. avant : sa réponse d'avant ce clic."""
        cle = (evenement_id, interaction.user.id)
        if cle not in self.confirmations:
            self.confirmations.add(cle)
            self.lancer(self.envoyer_confirmation(interaction, evenement_id, avant))

    async def envoyer_confirmation(self, interaction, evenement_id, avant):
        membre_id = interaction.user.id
        try:
            await asyncio.sleep(DELAI_CONFIRMATION)
        finally:
            self.confirmations.discard((evenement_id, membre_id))
        apres = self.base.statut(evenement_id, membre_id)
        if apres == avant:
            return
        evenement = self.base.evenement(evenement_id)
        titre = titre_de(evenement)
        if apres is None:
            texte = f"Ta réponse « {NOMS[avant]} » à {titre} est retirée."
        elif apres == ATTENTE:
            texte = (f"⏳ {titre} est complet : tu es en liste d'attente, à la place {self.bot.attente(evenement_id, membre_id)}."
                     " Si une place se libère, je te mentionne dans le fil de l'évènement.")
        elif apres == PRESENT:
            texte = f"✅ Tu es inscrit à {titre}."
        elif avant in (PRESENT, ATTENTE):
            texte = f"❌ Tu es désinscrit de {titre}. Ta réponse est maintenant « Absent »."
        else:
            texte = f"❌ Ta réponse à {titre} est enregistrée : « Absent »."
        texte += f"\n{presenter(evenement)}"
        if not await self.mp(membre_id, texte):
            # Les MP sont bloqués : la même confirmation, visible de lui seul dans le salon.
            await interaction.followup.send(texte, ephemeral=True, suppress_embeds=True)

    # ---- Places libérées ----

    def annoncer_places(self, evenement_id):
        """Prévient bientôt la liste d'attente s'il y a une place : quelqu'un qui se trompe de bouton a le temps de revenir."""
        if evenement_id not in self.annonces and self.places_libres(evenement_id):
            self.annonces.add(evenement_id)
            self.lancer(self.inviter(evenement_id))

    def places_libres(self, evenement_id):
        """Places libres pas encore annoncées, s'il y a des personnes en attente. Sans maximum, il y en a pour tous."""
        evenement = self.base.evenement(evenement_id)
        inscrits = self.base.inscrits(evenement_id)
        attente = len(inscrits[ATTENTE])
        libres = max(0, evenement["places"] - len(inscrits[PRESENT])) if evenement["places"] else attente
        if libres < evenement["annoncees"]:
            self.base.noter(evenement_id, annoncees=libres)
        return libres if attente and libres > evenement["annoncees"] and self.bot.accepte(evenement) else 0

    async def inviter(self, evenement_id):
        try:
            await asyncio.sleep(DELAI_CONFIRMATION)
        finally:
            self.annonces.discard(evenement_id)
        libres = self.places_libres(evenement_id)
        evenement = self.base.evenement(evenement_id)
        if not libres or not evenement["fil"]:
            return  # sans fil, réessayé chaque minute : la permission peut arriver
        self.base.noter(evenement_id, annoncees=libres)
        attente = [membre_id for membre_id, _ in self.base.inscrits(evenement_id)[ATTENTE]]
        texte = (f"🎟️ {'Une place se libère' if libres == 1 else f'{libres} places se libèrent'} pour {titre_de(evenement)} !"
                 " Les premiers qui cliquent sont inscrits, les autres restent en liste d'attente.")
        await self.ecrire_dans_le_fil(evenement, texte, citer(attente), self.bouton_place())

    # ---- Évènement annulé ou déplacé ----

    def annoncer_changement(self, evenement_id):
        if evenement_id not in self.changements and evenement_id in self.base.a_annoncer():
            self.changements.add(evenement_id)
            self.lancer(self.prevenir(evenement_id))

    async def prevenir(self, evenement_id):
        """Prévient les présents et la liste d'attente, dans le fil et en privé."""
        try:
            if self.base.evenement(evenement_id)["etat"] != "annule":
                await asyncio.sleep(DELAI_CHANGEMENT)
        finally:
            self.changements.discard(evenement_id)
        if evenement_id not in self.base.a_annoncer():
            return  # l'ancienne date a été remise
        evenement = self.base.evenement(evenement_id)
        annule = evenement["etat"] == "annule"
        # Noté avant l'envoi, comme le rappel.
        self.base.noter(evenement_id, annonce="annule" if annule else f"{evenement['debut']}/{evenement['fin'] or ''}")
        connu = [int(s) if s else None for s in evenement["annonce"].split("/")]
        if max(connu[0], evenement["debut"]) <= time.time():
            return  # déjà passé : il n'y a plus personne à prévenir
        if not annule and (rappel := rappel_inutile(evenement["debut"])):
            self.base.noter(evenement_id, rappel=rappel)  # cette annonce le remplace
        avant = ecrire_moment(*connu, evenement["fuseau"])
        if annule:
            texte = f"🚫 {titre_de(evenement)} est annulé. C'était prévu {avant}."
        else:
            texte = f"📅 {titre_de(evenement)} change d'horaire.\nAvant : {avant}\nMaintenant : {moment(evenement)}"
        inscrits = self.base.inscrits(evenement_id)
        presents, attente = ([membre_id for membre_id, _ in inscrits[statut]] for statut in (PRESENT, ATTENTE))
        self.lancer(self.prevenir_en_prive(evenement, texte, presents, attente))
        if evenement["fil"]:
            suite = "" if annule else "\nVos réponses sont gardées. Si vous ne pouvez plus venir, répondez « Absent » sous l'évènement."
            await self.ecrire_dans_le_fil(evenement, texte + suite, citer(presents + attente))

    async def prevenir_en_prive(self, evenement, texte, presents, attente):
        lien = presenter(evenement).split("\n")[1]
        for membre_id in presents + attente:
            suite = ""
            if evenement["etat"] != "annule":
                place = "Tu restes inscrit" if membre_id in presents else "Tu restes en liste d'attente"
                suite = f"\n{place}. Si tu ne peux plus venir, réponds « Absent ».\n{lien}"
            await self.mp(membre_id, texte + suite)
            await asyncio.sleep(ENTRE_DEUX_MP)

    # ---- Rappel, une heure avant ----

    async def rappeler(self, evenement_id):
        if await self.bot.synchroniser(evenement_id):  # la date a pu changer sur le site
            await self.bot.rafraichir(evenement_id)
        if evenement_id not in self.base.a_rappeler() or evenement_id in self.base.a_annoncer():
            return  # si la date vient de changer, l'annonce part d'abord
        evenement = self.base.evenement(evenement_id)
        # Noté avant l'envoi : mieux vaut un rappel perdu dans une panne que deux rappels.
        self.base.noter(evenement_id, rappel=evenement["debut"])
        presents = self.presents(evenement)
        if not presents:
            return
        await self.accompagner(evenement_id)
        self.lancer(self.rappeler_en_prive(evenement, presents))
        await self.rappeler_dans_le_fil(self.base.evenement(evenement_id), presents)

    async def rappeler_dans_le_fil(self, evenement, presents):
        if not evenement["fil"]:
            return
        serveur = self.bot.get_guild(evenement["serveur_id"])
        role = serveur and evenement["role_id"] and serveur.get_role(evenement["role_id"])
        # Le rôle ne suffit que si tous les présents l'ont reçu.
        complet = role and set(presents) <= self.base.roles_donnes(evenement["id"])
        await self.ecrire_dans_le_fil(
            evenement, f"⏰ {titre_de(evenement)} commence {dans_combien(evenement['debut'])}, à {ecrire_heure(evenement['debut'], evenement['fuseau'])}.",
            [role.mention] if complet else citer(presents))

    async def ecrire_dans_le_fil(self, evenement, texte, mentions, vue=None, silencieux=False):
        fil = self.bot.get_partial_messageable(evenement["message_id"], guild_id=evenement["serveur_id"])
        try:
            for i, mention in enumerate(mentions):
                await fil.send(f"{texte}\n{mention}" if i == 0 else mention, **({"view": vue} if vue and i == 0 else {}), silent=silencieux,
                               allowed_mentions=discord.AllowedMentions(everyone=False, users=True, roles=True))
        except discord.HTTPException:
            log.exception("Message non envoyé dans le fil de l'évènement %s", evenement["id"])

    async def rappeler_en_prive(self, evenement, presents):
        texte = f"⏰ {titre_de(evenement)} commence {dans_combien(evenement['debut'])}.\n{presenter(evenement)}"
        for membre_id in presents:
            await self.mp(membre_id, texte)
            await asyncio.sleep(ENTRE_DEUX_MP)

    async def chaque_minute(self):
        # Une erreur imprévue ici ne doit pas arrêter la boucle du bot.
        for evenement in self.base.ouverts():
            self.annoncer_places(evenement["id"])
        for evenement_id in self.base.a_annoncer():
            self.annoncer_changement(evenement_id)
        for liste, etape in ((self.base.a_suivre, self.accompagner), (self.base.a_rappeler, self.rappeler)):
            for evenement_id in liste():
                try:
                    await etape(evenement_id)
                except Exception:
                    log.exception("Suivi de l'évènement %s", evenement_id)
