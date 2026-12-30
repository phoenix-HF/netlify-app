"""Échanges avec le site Netlify. Le site ne peut pas joindre le NAS : c'est toujours le bot qui appelle."""
import hashlib
import hmac
import logging
import time

import aiohttp

log = logging.getLogger("bot.site")
VERSION = "13"  # à augmenter quand le site a besoin de savoir que le bot connaît une nouveauté


def cle(jeton):
    """Clé que le site calcule aussi, à partir du même jeton Discord : le jeton lui-même n'est jamais envoyé."""
    return hmac.new(jeton.encode(), b"phoenix-bot-site", hashlib.sha256).hexdigest()


class Site:
    def __init__(self, adresse, jeton):
        self.adresse = adresse.strip().rstrip("/")
        self.cle = cle(jeton)
        self.session = None
        self.echecs = 0
        self.pause = 0

    async def fermer(self):
        if self.session:
            await self.session.close()

    async def appeler(self, methode, chemin="", corps=None, ressource="evenements"):
        """Réponse JSON, ou None si le site ne répond pas bien. Après un échec, attend de plus en plus longtemps."""
        if not self.adresse or time.time() < self.pause:
            return None
        if not self.session:
            self.session = aiohttp.ClientSession(
                timeout=aiohttp.ClientTimeout(total=10), headers={
                    "Authorization": f"Bearer {self.cle}", "X-Bot-Version": VERSION})
        try:
            async with self.session.request(
                methode, f"{self.adresse}/api/bot/{ressource}{chemin}", json=corps, allow_redirects=False
            ) as reponse:
                if reponse.status == 404 and methode == "GET":
                    return {}
                if reponse.status == 200:
                    donnees = await reponse.json()
                    self.echecs = 0
                    return donnees
                probleme = f"code {reponse.status}"
                if reponse.status == 401:
                    probleme = "DISCORD_BOT_TOKEN n'est pas le même sur Netlify et dans config.env"
        except (aiohttp.ClientError, TimeoutError, ValueError) as erreur:
            probleme = repr(erreur)
        self.pause = time.time() + min(60 * 2**self.echecs, 1800)
        self.echecs = min(self.echecs + 1, 10)
        log.warning("Le site n'est pas à jour, nouvel essai plus tard : %s", probleme)
        return None

    async def image(self, icone):
        """Le contenu d'une icône du jeu, ou None. Une icône manquante n'arrête pas les autres échanges avec le site."""
        if not self.adresse or not self.session:
            return None
        try:
            async with self.session.get(f"{self.adresse}/icones-jeu/{icone}.png", allow_redirects=False) as reponse:
                if reponse.status == 200 and reponse.content_type == "image/png":
                    return await reponse.read()
                probleme = f"code {reponse.status}"
        except (aiohttp.ClientError, TimeoutError) as erreur:
            probleme = repr(erreur)
        log.warning("Icône %s non lue, nouvel essai plus tard : %s", icone, probleme)
        return None

    async def envoyer_emojis(self, emojis):
        """Donne au site les ID des emojis du bot. Renvoie True si le site les a reçus."""
        return await self.appeler("PUT", corps={"emojis": {nom: str(i) for nom, i in emojis.items()}}) is not None

    async def creer_compte(self, membre_id, nom):
        """Crée le compte du membre sur le site s'il n'en a pas. Renvoie True s'il faut lui proposer de relier Battle.net."""
        return bool((await self.appeler("PUT", f"/{membre_id}", {"nom": nom}, "comptes") or {}).get("proposer"))

    async def sondages(self):
        """Sondages publiés que le bot doit suivre, ou None si le site ne répond pas."""
        return (await self.appeler("GET", ressource="sondages") or {}).get("sondages")

    async def envoyer_votes(self, sondage, votes, clos=False, supprime=False):
        """votes : une liste de (id, nom) par option. Renvoie {sondage, clos}, avec sondage à None s'il n'existe plus sur le site, ou None en cas d'échec."""
        return await self.appeler("PUT", f"/{sondage['serveur']}/{sondage['id']}", {
            "votes": [[{"id": str(i), "nom": nom} for i, nom in votants] for votants in votes], "clos": clos, "supprime": supprime,
        }, "sondages")

    async def lister(self):
        """Évènements ouverts sur le site, ou None s'il ne répond pas."""
        return (await self.appeler("GET") or {}).get("evenements")

    async def fuseau(self, serveur_id):
        """Le fuseau horaire choisi pour ce serveur, ou None si le site ne répond pas."""
        return (await self.appeler("GET", f"/{serveur_id}") or {}).get("fuseau")

    async def lire(self, serveur_id, message_id):
        return (await self.appeler("GET", f"/{serveur_id}/{message_id}") or {}).get("evenement")

    async def envoyer(self, evenement, inscrits, personnages):
        """Envoie un évènement. personnages : {membre: [personnage…]}, voir questions.py. Renvoie la version du site, ou None en cas d'échec."""
        reponse = await self.appeler("PUT", f"/{evenement['serveur_id']}/{evenement['message_id']}", {
            "prioritaire": bool(evenement["a_envoyer"]),
            "evenement": {
                "salon": str(evenement["salon_id"]),
                "createur": str(evenement["createur_id"]),
                "titre": evenement["titre"],
                "description": evenement["description"],
                "debut": evenement["debut"],
                "fin": evenement["fin"],
                # Le site déduit lui-même de l'heure qu'un évènement a commencé.
                "etat": "annule" if evenement["etat"] == "annule" else "ouvert",
            },
            "inscrits": {
                statut: [{"id": str(membre_id), "nom": nom, "personnages": personnages.get(membre_id, [])} for membre_id, nom in membres]
                for statut, membres in inscrits.items()
            },
            "ordre": evenement["ordre"],
            "retraits": evenement["retraits"],
        })
        return reponse["evenement"] if reponse else None
