"""Ce qui entoure un évènement publié : son fil, son rôle temporaire, l'annonce des places libres et des changements, le rappel et les messages privés."""
import asyncio
import json
import logging
import time
from datetime import datetime

import discord

from base import ATTENTE, INCOMPLET, PRESENT, fin_de, rappel_inutile
from dates import dans_combien, ecrire_heure, ecrire_moment, zone
from questions import ROLES
from textes import MAX, rediger

log = logging.getLogger("bot.suivi")

GARDE_ROLE = 48 * 3600  # le rôle est supprimé 48 h après la fin
DELAI_CHANGEMENT = 30  # secondes : une date corrigée tout de suite ne prévient les inscrits qu'une fois
DELAI_CONFIRMATION = 5  # secondes : plusieurs clics de suite ne donnent qu'un message privé
DELAI_INCOMPLET = 180  # secondes : le temps de répondre aux questions avant une relance
ENTRE_DEUX_MP = 1  # secondes : Discord bloque un bot qui écrit à trop de personnes d'un coup
PAUSE_APRES_REFUS = 600
PAR_MESSAGE = 50  # mentions, pour rester sous 2000 caractères
NOMS = {"present": "Présent", "attente": "Présent, en liste d'attente", "incomplet": "Présent, sans rôle", "absent": "Absent"}


def moment(evenement):
    return ecrire_moment(evenement["debut"], evenement["fin"], evenement["fuseau"])


def citer(ids):
    """Les membres mentionnés, en autant de messages qu'il faut."""
    return [" ".join(f"<@{i}>" for i in ids[n:n + PAR_MESSAGE]) for n in range(0, len(ids), PAR_MESSAGE)]


class Suivi:
    def __init__(self, bot, bouton_place, bouton_reponses):
        self.bot = bot
        self.bouton_place = bouton_place
        self.bouton_reponses = bouton_reponses  # évènement → bouton « Mes réponses », ou None sans question
        self.base = bot.base
        self.verrous = {}
        self.confirmations = set()  # (évènement, membre) dont le message privé va partir
        self.incomplets = set()  # (évènement, membre) à relancer si leur rôle manque toujours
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

    def texte(self, cle, evenement, **valeurs):
        """Le message de messages.json, ou celui que les admins du serveur ont écrit sur le site."""
        return rediger(cle, self.base.textes(evenement["serveur_id"]), {
            "titre": discord.utils.escape_markdown(evenement["titre"]),
            "date": moment(evenement),
            "heure": ecrire_heure(evenement["debut"], evenement["fuseau"]),
            "lien": f"https://discord.com/channels/{evenement['serveur_id']}/{evenement['salon_id']}/{evenement['message_id']}",
            "personnage": self.bot.site.adresse and f"{self.bot.site.adresse}/inscriptions#{evenement['message_id']}",
            **valeurs,
        })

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
            cle = {ATTENTE: "mp_organisateur_attente", INCOMPLET: "mp_organisateur_role"}.get(self.base.statut(numero, membre_id), "mp_organisateur")
            if self.base.manque_un_role(numero, self.base.personnages(numero)[membre_id]):
                cle = "mp_organisateur_role"
            adresse = self.bot.site.adresse
            page = adresse and f"{adresse}/evenements/{evenement['message_id']}?serveur={evenement['serveur_id']}"
            texte = self.texte(cle, evenement, page=page)
            self.lancer(self.mp(membre_id, texte, self.bouton_reponses(evenement)))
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
        await self.ecrire_dans_le_fil(evenement, self.texte("fil_role", evenement), [f"<@&{evenement['role_id']}>"], silencieux=True)

    # ---- Messages privés ----

    async def mp(self, membre_id, texte, vue=None):
        """Renvoie False si le message n'est pas arrivé, le plus souvent parce que le membre bloque les MP."""
        try:
            salon = await self.bot.create_dm(discord.Object(membre_id))
            await salon.send(texte, suppress_embeds=True, **({"view": vue} if vue else {}))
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
        if apres == avant and apres != INCOMPLET:
            return
        if apres == INCOMPLET:
            # Il répond peut-être aux questions en ce moment. Relancé une seule fois par clic.
            if (evenement_id, membre_id) in self.incomplets:
                return
            self.incomplets.add((evenement_id, membre_id))
            try:
                await asyncio.sleep(DELAI_INCOMPLET)
            finally:
                self.incomplets.discard((evenement_id, membre_id))
            if self.base.statut(evenement_id, membre_id) != INCOMPLET or not self.bot.accepte(self.base.evenement(evenement_id)):
                return
        evenement = self.base.evenement(evenement_id)
        if apres is None:
            texte = self.texte("mp_retiree", evenement, reponse=NOMS[avant])
        elif apres == INCOMPLET:
            texte = self.texte("mp_role", evenement)
        elif apres == ATTENTE:
            texte = self.texte("mp_attente", evenement, rang=self.bot.attente(evenement_id, membre_id))
        elif apres == PRESENT:
            texte = self.texte("mp_inscrit", evenement)
        else:
            texte = self.texte("mp_desinscrit" if avant in (PRESENT, ATTENTE, INCOMPLET) else "mp_absent", evenement)
        vue = self.bouton_reponses(evenement) if apres in (PRESENT, ATTENTE, INCOMPLET) else None
        if apres in (PRESENT, ATTENTE) and await self.bot.site.creer_compte(membre_id, interaction.user.display_name):
            texte = f"{texte}\n\n{self.texte('mp_battlenet', evenement)}"[:MAX]
            vue = vue or discord.ui.View(timeout=None)
            vue.add_item(discord.ui.Button(label="Relier Battle.net", emoji="🎮", url=f"{self.bot.site.adresse}/api/battlenet/connect"))
        if not await self.mp(membre_id, texte, vue):
            # Les MP sont bloqués : la même confirmation, visible de lui seul dans le salon.
            await interaction.followup.send(texte, ephemeral=True, suppress_embeds=True,
                                            **({"view": vue} if vue else {}))

    def prevenir_du_site(self, evenement_id):
        """Prévient ceux qu'un organisateur a retirés sur le site, et ceux à qui le site demande maintenant leur rôle."""
        membres, evenement = self.base.a_relancer.pop(evenement_id, []), self.base.evenement(evenement_id)
        for membre_id in self.base.a_prevenir.pop(evenement_id, []):
            self.lancer(self.mp(membre_id, self.texte("mp_retrait", evenement)))
        if self.bot.accepte(evenement):
            for membre_id in membres:
                if self.base.statut(evenement_id, membre_id) == INCOMPLET:
                    self.lancer(self.mp(membre_id, self.texte("mp_role", evenement), self.bouton_reponses(evenement)))

    # ---- Places libérées ----

    def annoncer_places(self, evenement_id):
        """Prévient bientôt la liste d'attente s'il y a une place : quelqu'un qui se trompe de bouton a le temps de revenir."""
        if evenement_id not in self.annonces and self.places_libres(evenement_id):
            self.annonces.add(evenement_id)
            self.lancer(self.inviter(evenement_id))

    def places_libres(self, evenement_id):
        """{rôle: (places, membres à prévenir)} pas encore annoncées. Le rôle est « » sans places par rôle."""
        evenement = self.base.evenement(evenement_id)
        annoncees = {"": evenement["annoncees"], **json.loads(evenement["annoncees_roles"])}
        libres = self.base.places_libres(evenement_id)
        # Une place reprise pourra être annoncée de nouveau si elle se libère encore.
        self.noter_annoncees(evenement_id, {role: min(n, libres.get(role, (0,))[0]) for role, n in annoncees.items()})
        if not self.bot.accepte(evenement):
            return {}
        return {role: (n, membres) for role, (n, membres) in libres.items() if n > annoncees.get(role, 0)}

    def noter_annoncees(self, evenement_id, annoncees):
        self.base.noter(evenement_id, annoncees=annoncees.get("", 0),
                        annoncees_roles=json.dumps({role: n for role, n in annoncees.items() if role}))

    async def inviter(self, evenement_id):
        try:
            await asyncio.sleep(DELAI_CONFIRMATION)
        finally:
            self.annonces.discard(evenement_id)
        a_annoncer = self.places_libres(evenement_id)
        evenement = self.base.evenement(evenement_id)
        if not a_annoncer or not evenement["fil"]:
            return  # sans fil, réessayé chaque minute : la permission peut arriver
        self.noter_annoncees(evenement_id, {"": evenement["annoncees"], **json.loads(evenement["annoncees_roles"]),
                                            **{role: n for role, (n, _) in a_annoncer.items()}})
        for role, (libres, attente) in a_annoncer.items():
            sorte = f" de {ROLES[role]['nom']}" if role else ""
            texte = self.texte("fil_place", evenement,
                               places=f"Une place{sorte} se libère" if libres == 1 else f"{libres} places{sorte} se libèrent")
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
        inscrits = self.base.inscrits(evenement_id)
        presents, attente, incomplets = ([membre_id for membre_id, _ in inscrits[statut]] for statut in (PRESENT, ATTENTE, INCOMPLET))
        nom = "annulation" if annule else "horaire"
        self.lancer(self.prevenir_en_prive(evenement, f"mp_{nom}", avant, presents, attente, incomplets))
        if evenement["fil"]:
            texte = self.texte(f"fil_{nom}", evenement, ancienne_date=avant)
            await self.ecrire_dans_le_fil(evenement, texte, citer(presents + attente + incomplets))

    async def prevenir_en_prive(self, evenement, cle, avant, presents, attente, incomplets):
        for membre_id in presents + attente + incomplets:
            situation = ("Tu restes inscrit" if membre_id in presents else "Tu restes en liste d'attente" if membre_id in attente
                         else "Il manque toujours ton rôle pour t'inscrire")
            await self.mp(membre_id, self.texte(cle, evenement, ancienne_date=avant, situation=situation))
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
            evenement, self.texte("fil_rappel", evenement, delai=dans_combien(evenement["debut"])),
            [role.mention] if complet else citer(presents))

    async def ecrire_dans_le_fil(self, evenement, texte, mentions, vue=None, silencieux=False):
        fil = self.bot.get_partial_messageable(evenement["message_id"], guild_id=evenement["serveur_id"])
        if not mentions:
            return  # personne à prévenir
        if len(texte) + 1 + len(mentions[0]) <= MAX:
            envois = [f"{texte}\n{mentions[0]}", *mentions[1:]]
        else:
            envois = [texte, *mentions]
        try:
            for i, envoi in enumerate(envois):
                await fil.send(envoi, **({"view": vue} if vue and i == 0 else {}), silent=silencieux,
                               allowed_mentions=discord.AllowedMentions(everyone=False, users=True, roles=True))
        except discord.HTTPException:
            log.exception("Message non envoyé dans le fil de l'évènement %s", evenement["id"])

    async def rappeler_en_prive(self, evenement, presents):
        texte = self.texte("mp_rappel", evenement, delai=dans_combien(evenement["debut"]))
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
