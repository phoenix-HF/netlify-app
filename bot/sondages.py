"""Sondages publiés par le site : on vote avec les réactions 🇦, 🇧…, et la carte montre les votes en direct.

Le site garde les sondages. Le bot ne retient que ceux qui sont en cours, le temps de compter.
"""
import asyncio
import json
import logging
import re
import time
from collections import Counter

import discord

from dates import ecrire_moment

log = logging.getLogger("bot.sondages")

AUTEUR = "📊 Sondage"  # même texte dans netlify/functions/_lib/sondages.mjs
NOMS_MAX = 300
DELAI = 1  # secondes : des votes simultanés ne donnent qu'une modification de la carte

SCHEMA = """
-- definition : celle du site, en JSON. a_envoyer : des votes que le site n'a pas encore. supprime : le message n'existe plus.
CREATE TABLE IF NOT EXISTS sondages (
  message_id INTEGER PRIMARY KEY,
  definition TEXT NOT NULL,
  a_envoyer INTEGER NOT NULL DEFAULT 1,
  supprime INTEGER NOT NULL DEFAULT 0
);
-- choix : numéro de l'option. Une personne peut en choisir plusieurs.
CREATE TABLE IF NOT EXISTS votes (
  numero INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id INTEGER NOT NULL REFERENCES sondages(message_id) ON DELETE CASCADE,
  choix INTEGER NOT NULL,
  membre_id INTEGER NOT NULL,
  nom TEXT NOT NULL,
  UNIQUE (message_id, choix, membre_id)
);
"""


def emoji(i):
    return chr(0x1F1E6 + i)


def est_sondage(message):
    return bool(message.embeds) and message.embeds[0].author.name == AUTEUR


def en_cours(sondage):
    return sondage["etat"] == "ouvert" and sondage["fin"] > time.time()


# ---- La carte : mêmes règles et mêmes textes que public/sondages-regles.js et netlify/functions/_lib/sondages.mjs ----

def part(nombre, total, sur):
    return (2 * sur * nombre + total) // (2 * total) if total else 0  # arrondi


def ecrire_noms(votants):
    texte = ""
    for i, (_, nom) in enumerate(votants):
        ajout = (", " if i else "") + re.sub(r"[\\*_~`|>#\[\]]", r"\\\g<0>", nom or "Membre")
        suite = f" et {len(votants) - i} de plus"
        if len(texte + ajout + suite) > NOMS_MAX:
            return texte + suite
        texte += ajout
    return texte


def fabriquer_carte(sondage, votes):
    """votes : une liste de (id, nom) par option. Les pourcentages sont ceux des votants, qui peuvent choisir plusieurs options."""
    ouvert = en_cours(sondage)
    fini = sondage["etat"] == "ouvert" and not ouvert
    participants = len({membre_id for votants in votes for membre_id, _ in votants})
    meilleur = max(1, *(len(votants) for votants in votes))
    embed = discord.Embed(
        title=("" if ouvert else "[Terminé] " if fini else "[Annulé] ") + sondage["question"],
        description=f"{participants} participant{'s' if participants > 1 else ''}" if participants else "Aucun vote pour le moment",
        color=0xF0803C if ouvert else 0x607D8B,
    )
    embed.set_author(name=AUTEUR)
    for i, (option, votants) in enumerate(zip(sondage["options"], votes)):
        n, blocs = len(votants), part(len(votants), participants, 10)
        valeur = f"{'▰' * blocs}{'▱' * (10 - blocs)} **{part(n, participants, 100)} %** · {n} vote{'s' if n > 1 else ''}"
        if votants:
            valeur += "\n" + ecrire_noms(votants)
        embed.add_field(name=f"{'🏆 ' if fini and n == meilleur else ''}{emoji(i)} {option}", value=valeur, inline=False)
    embed.add_field(name="Vote terminé" if fini else "Fin du vote", value=ecrire_moment(sondage["fin"], None, sondage["fuseau"]), inline=False)
    if sondage.get("image"):
        embed.set_image(url=sondage["image"])
    embed.set_footer(text=sondage["aide"] if ouvert else "Le vote est terminé." if fini else "Ce sondage est annulé.")
    return embed


def reglages_vus(embed):
    """Ce que le site peut changer sur une carte publiée : l'état et la fin. Les votes n'en font pas partie."""
    return embed.title, embed.footer.text, embed.fields[-1].value if embed.fields else ""


class Sondages:
    def __init__(self, bot):
        self.bot = bot
        self.db = bot.base.db
        self.db.executescript(SCHEMA)
        self.a_rafraichir = set()
        self.en_cours = set()
        self.bouges = Counter()  # votes reçus par sondage, pour refaire un comptage pendant lequel quelqu'un a voté

    # ---- Ce que le bot retient ----

    def connu(self, message_id):
        return self.db.execute("SELECT 1 FROM sondages WHERE message_id = ?", (message_id,)).fetchone() is not None

    def lire(self, message_id):
        ligne = self.db.execute("SELECT definition FROM sondages WHERE message_id = ?", (message_id,)).fetchone()
        return json.loads(ligne["definition"]) if ligne else None

    def votes(self, message_id):
        votes = [[] for _ in self.lire(message_id)["options"]]
        for v in self.db.execute("SELECT choix, membre_id, nom FROM votes WHERE message_id = ? ORDER BY numero", (message_id,)):
            votes[v["choix"]].append((v["membre_id"], v["nom"]))
        return votes

    def importer(self, definition):
        """Renvoie True si le sondage est nouveau ou a changé sur le site."""
        message_id = int(definition["message"])
        if self.lire(message_id) == definition:
            return False
        self.db.execute("INSERT INTO sondages (message_id, definition) VALUES (?, ?)"
                        " ON CONFLICT (message_id) DO UPDATE SET definition = excluded.definition", (message_id, json.dumps(definition)))
        return True

    def oublier(self, message_id):
        self.db.execute("DELETE FROM sondages WHERE message_id = ?", (message_id,))
        self.bouges.pop(message_id, None)

    # ---- Ce qui change sur le site ----

    async def actualiser(self):
        """Reprend les nouveaux sondages et ceux qui ont changé."""
        for definition in await self.bot.site.sondages() or []:
            message_id = int(definition["message"])
            nouveau = not self.connu(message_id)
            if not self.importer(definition):
                continue
            if nouveau:
                await self.recompter(message_id)
            else:
                await self.rafraichir(message_id)

    async def reprendre(self):
        """Au démarrage : des votes ont pu arriver pendant que le bot était éteint."""
        await self.actualiser()
        for ligne in self.db.execute("SELECT message_id FROM sondages WHERE supprime = 0").fetchall():
            await self.recompter(ligne["message_id"])

    async def decouvrir(self, message_id):
        for attente in (3, 15):  # le site enregistre le sondage juste après l'avoir publié
            await asyncio.sleep(attente)
            if not self.connu(message_id):
                await self.actualiser()
            if self.connu(message_id):
                return

    async def message_modifie(self, payload):
        """La carte est refaite seulement si le site a vraiment changé quelque chose, pour ne jamais tourner en boucle."""
        embeds = payload.message.embeds
        attendue = fabriquer_carte(self.lire(payload.message_id), self.votes(payload.message_id))
        if embeds and reglages_vus(embeds[0]) != reglages_vus(attendue):
            await self.actualiser()

    async def message_supprime(self, message_id):
        self.db.execute("UPDATE sondages SET supprime = 1, a_envoyer = 1 WHERE message_id = ?", (message_id,))
        await self.envoyer(message_id)

    # ---- Les votes ----

    def voter(self, payload, ajoute):
        """Une réaction ajoutée ou retirée. Après la fin, ou sur une autre lettre que celles proposées, elle ne compte pas."""
        sondage = self.lire(payload.message_id)
        if not sondage or payload.user_id == self.bot.user.id or (payload.member and payload.member.bot) or not en_cours(sondage):
            return
        choix = next((i for i in range(len(sondage["options"])) if emoji(i) == payload.emoji.name), None)
        if choix is None:
            return
        self.bouges[payload.message_id] += 1
        if ajoute:
            self.ajouter(payload.message_id, choix, payload.user_id, payload.member.display_name if payload.member else "")
        else:
            self.db.execute("DELETE FROM votes WHERE message_id = ? AND choix = ? AND membre_id = ?", (payload.message_id, choix, payload.user_id))
        self.bot.suivi.lancer(self.rafraichir(payload.message_id))

    def ajouter(self, message_id, choix, membre_id, nom):
        # Son pseudo sur ce serveur, s'il a déjà voté pour une autre option, plutôt que son nom général.
        connu = self.db.execute("SELECT nom FROM votes WHERE message_id = ? AND membre_id = ?", (message_id, membre_id)).fetchone()
        self.db.execute("INSERT OR IGNORE INTO votes (message_id, choix, membre_id, nom) VALUES (?, ?, ?, ?)",
                        (message_id, choix, membre_id, connu["nom"] if connu else nom))

    async def recompter(self, message_id):
        """Relit les réactions dans Discord, remet celles du bot qui manquent, puis refait la carte."""
        sondage = self.lire(message_id)
        if not sondage:
            return
        salon = self.bot.get_channel(int(sondage["salon"]))
        for _ in range(3 if salon and sondage["etat"] == "ouvert" else 0):
            avant = self.bouges[message_id]
            try:
                votants = await self.lire_reactions(await salon.fetch_message(message_id), sondage)
            except discord.NotFound:
                return await self.message_supprime(message_id)
            except discord.HTTPException:
                log.exception("Votes du sondage %s non relus", message_id)
                break
            if self.bouges[message_id] != avant or not self.connu(message_id):
                continue
            for choix, presents in enumerate(votants):
                for membre_id, _nom in self.votes(message_id)[choix]:
                    if membre_id not in presents:
                        self.db.execute("DELETE FROM votes WHERE message_id = ? AND choix = ? AND membre_id = ?", (message_id, choix, membre_id))
                for membre_id, nom in presents.items():
                    self.ajouter(message_id, choix, membre_id, nom)
            break
        await self.rafraichir(message_id)

    async def lire_reactions(self, message, sondage):
        """[{membre: nom}, …], un par option."""
        reactions = {str(r.emoji): r for r in message.reactions}
        votants = []
        for i in range(len(sondage["options"])):
            reaction = reactions.get(emoji(i))
            if en_cours(sondage) and not (reaction and reaction.me):
                try:
                    await message.add_reaction(emoji(i))
                except discord.HTTPException as erreur:
                    log.warning("Réaction %s non ajoutée au sondage %s : %s", emoji(i), message.id, erreur)
            votants.append({u.id: u.display_name async for u in reaction.users(limit=None) if not u.bot} if reaction else {})
        return votants

    # ---- La carte et le site ----

    async def rafraichir(self, message_id):
        """Met la carte à jour. Des votes simultanés ne donnent qu'une modification, la plus récente. Le site suit dans la minute."""
        self.a_rafraichir.add(message_id)
        if message_id in self.en_cours:
            return
        self.en_cours.add(message_id)
        try:
            while message_id in self.a_rafraichir:
                await asyncio.sleep(DELAI)
                self.a_rafraichir.discard(message_id)
                if not self.connu(message_id):
                    return
                self.db.execute("UPDATE sondages SET a_envoyer = 1 WHERE message_id = ?", (message_id,))
                await self.dessiner(message_id)
        finally:
            self.a_rafraichir.discard(message_id)
            self.en_cours.discard(message_id)

    async def dessiner(self, message_id):
        """Renvoie True si la carte est à jour, ou n'existe plus."""
        sondage = self.lire(message_id)
        salon = self.bot.get_channel(int(sondage["salon"]))
        if not salon:
            return False
        try:
            await salon.get_partial_message(message_id).edit(embed=fabriquer_carte(sondage, self.votes(message_id)))
        except discord.NotFound:
            await self.message_supprime(message_id)
        except discord.HTTPException:
            log.exception("Carte du sondage %s non mise à jour", message_id)
            return False
        return True

    async def envoyer(self, message_id, clos=False):
        """Envoie les votes au site et reprend sa définition. Renvoie True si elle a changé."""
        ligne = self.db.execute("SELECT * FROM sondages WHERE message_id = ?", (message_id,)).fetchone()
        if not ligne:
            return False
        self.db.execute("UPDATE sondages SET a_envoyer = 0 WHERE message_id = ?", (message_id,))
        reponse = await self.bot.site.envoyer_votes(json.loads(ligne["definition"]), self.votes(message_id), clos, bool(ligne["supprime"]))
        if reponse is None:
            self.db.execute("UPDATE sondages SET a_envoyer = 1 WHERE message_id = ?", (message_id,))
            return False
        if not reponse.get("sondage") or reponse.get("clos"):
            self.oublier(message_id)
            return False
        return self.connu(message_id) and self.importer(reponse["sondage"])

    async def chaque_minute(self):
        for ligne in self.db.execute("SELECT message_id, a_envoyer, supprime FROM sondages").fetchall():
            message_id = ligne["message_id"]
            sondage = self.lire(message_id)
            if not sondage:
                continue
            if ligne["supprime"] or en_cours(sondage):
                if ligne["a_envoyer"] and await self.envoyer(message_id):
                    await self.rafraichir(message_id)
                continue
            # Fini ou annulé : la fin a pu être repoussée sur le site, sinon la carte finale est affichée et le site garde les votes.
            if await self.envoyer(message_id) and en_cours(self.lire(message_id)):
                await self.rafraichir(message_id)
            elif self.connu(message_id) and await self.dessiner(message_id):
                await self.envoyer(message_id, clos=True)
