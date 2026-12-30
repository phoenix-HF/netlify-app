"""Lancer depuis bot/ : python -m pytest"""
import asyncio
import json
import shutil
import subprocess
import time
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from test_bot import RACINE, module, refus
import sondages
from base import Base
from sondages import AUTEUR, emoji, fabriquer_carte, reglages_vus

AIDE = "Vote avec les réactions."


def definition(**autres):
    return {"serveur": "1", "id": "9", "salon": "2", "message": "60", "question": "Quel raid ?", "options": ["Molten Core", "Ulduar", "Karazhan"],
            "image": None, "fin": int(time.time()) + 3600, "etat": "ouvert", "fuseau": "Europe/Brussels", "aide": AIDE, **autres}


class FauxSite:
    def __init__(self):
        self.definition = definition()
        self.recu = []
        self.en_panne = False

    async def sondages(self):
        return None if self.en_panne else [self.definition] if self.definition else []

    async def envoyer_votes(self, sondage, votes, clos=False, supprime=False):
        if self.en_panne:
            return None
        self.recu.append((votes, clos, supprime))
        return {"sondage": self.definition, "clos": supprime or (clos and not sondages.en_cours(self.definition))}


class Reaction:
    def __init__(self, lettre, votants, me=True):
        self.emoji, self.me = lettre, me
        self.votants = [SimpleNamespace(id=i, display_name=f"Joueur {i}", bot=i == 999) for i in votants]

    async def users(self, limit=None):
        for u in self.votants:
            yield u


@pytest.fixture
def client(tmp_path, monkeypatch):
    async def fabriquer():
        return module.Bot(Base(tmp_path / "bot.db"), FauxSite())
    client = asyncio.run(fabriquer())
    client._connection.user = SimpleNamespace(id=999)
    monkeypatch.setattr(sondages, "DELAI", 0)
    client.carte = MagicMock(edit=AsyncMock())
    client.message_lu = MagicMock(reactions=[Reaction(emoji(i), [999]) for i in range(3)], add_reaction=AsyncMock())
    salon = MagicMock(fetch_message=AsyncMock(return_value=client.message_lu))
    salon.get_partial_message.return_value = client.carte
    monkeypatch.setattr(client, "get_channel", lambda _id: salon)
    client.salon = salon
    return client


async def reagir(client, membre, i, ajoute=True, nom=None):
    payload = SimpleNamespace(message_id=60, user_id=membre, emoji=SimpleNamespace(name=emoji(i)),
                              member=SimpleNamespace(display_name=nom or f"Pseudo {membre}", bot=False) if ajoute else None)
    await (client.on_raw_reaction_add if ajoute else client.on_raw_reaction_remove)(payload)
    while client.suivi.taches:
        await asyncio.gather(*client.suivi.taches)


def affichee(client):
    return client.carte.edit.await_args.kwargs["embed"]


def ids(client):
    return [[i for i, _ in votants] for votants in client.sondages.votes(60)]


def test_votes_en_direct_avec_plusieurs_reponses(client):
    async def scenario():
        await client.sondages.actualiser()
        await reagir(client, 1, 0)
        await reagir(client, 1, 2)
        await reagir(client, 2, 0)
        await reagir(client, 2, 5)  # une lettre qui n'est pas proposée
        await reagir(client, 999, 1)  # le bot
    asyncio.run(scenario())
    assert ids(client) == [[1, 2], [], [1]]
    carte = affichee(client)
    assert carte.description == "2 participants"
    assert [c.value for c in carte.fields[:3]] == [
        "▰▰▰▰▰▰▰▰▰▰ **100 %** · 2 votes\nPseudo 1, Pseudo 2", "▱▱▱▱▱▱▱▱▱▱ **0 %** · 0 vote", "▰▰▰▰▰▱▱▱▱▱ **50 %** · 1 vote\nPseudo 1"]
    asyncio.run(reagir(client, 1, 0, ajoute=False))
    assert ids(client) == [[2], [], [1]]
    assert len(client.site.recu) == 0  # le site est prévenu une fois par minute, pas à chaque vote
    asyncio.run(client.sondages.chaque_minute())
    asyncio.run(client.sondages.chaque_minute())
    assert client.site.recu == [([[(2, "Pseudo 2")], [], [(1, "Pseudo 1")]], False, False)]


def test_votes_rattrapes_au_demarrage(client):
    async def scenario():
        await client.sondages.actualiser()
        await reagir(client, 1, 0)
        await reagir(client, 2, 1)
        client.message_lu.reactions = [Reaction(emoji(0), [999, 1, 3]), Reaction(emoji(1), [999])]  # pendant que le bot était éteint
        await client.sondages.reprendre()
    asyncio.run(scenario())
    assert client.sondages.votes(60) == [[(1, "Pseudo 1"), (3, "Joueur 3")], [], []]
    client.message_lu.add_reaction.assert_awaited_with(emoji(2))  # celle qui manquait


def test_vote_pendant_le_comptage_garde(client):
    async def scenario():
        await client.sondages.actualiser()
        lecture = client.salon.fetch_message

        async def lire(_id):
            client.salon.fetch_message = lecture
            client.sondages.voter(SimpleNamespace(message_id=60, user_id=4, emoji=SimpleNamespace(name=emoji(1)),
                                                  member=SimpleNamespace(display_name="Tard", bot=False)), True)
            ancien = MagicMock(reactions=[Reaction(emoji(i), [999]) for i in range(3)])
            client.message_lu.reactions = [Reaction(emoji(0), [999]), Reaction(emoji(1), [999, 4]), Reaction(emoji(2), [999])]
            return ancien
        client.salon.fetch_message = lire
        await client.sondages.recompter(60)
    asyncio.run(scenario())
    assert client.sondages.votes(60) == [[], [(4, "Tard")], []]


def test_fin_du_vote(client):
    async def scenario():
        await client.sondages.actualiser()
        await reagir(client, 1, 1)
        client.site.definition = definition(fin=int(time.time()) - 1)
        client.sondages.importer(client.site.definition)
        await reagir(client, 2, 0)  # trop tard
        await client.sondages.chaque_minute()
    asyncio.run(scenario())
    carte = affichee(client)
    assert carte.title == "[Terminé] Quel raid ?"
    assert carte.fields[1].name == f"🏆 {emoji(1)} Ulduar"
    assert client.site.recu[-1] == ([[], [(1, "Pseudo 1")], []], True, False)
    assert not client.sondages.connu(60)


def test_fin_repoussee_sur_le_site(client):
    async def scenario():
        await client.sondages.actualiser()
        client.sondages.importer(definition(fin=int(time.time()) - 1))  # le bot n'a pas vu le changement
        await client.sondages.chaque_minute()
    asyncio.run(scenario())
    assert client.sondages.connu(60)
    assert affichee(client).title == "Quel raid ?"


def test_annulation_du_site_sans_boucle(client):
    async def scenario():
        await client.sondages.actualiser()
        client.carte.edit.reset_mock()
        client.site.definition = definition(etat="annule")
        carte = fabriquer_carte(client.site.definition, [[], [], []])
        payload = SimpleNamespace(message_id=60, message=SimpleNamespace(embeds=[carte]))
        await client.on_raw_message_edit(payload)
        assert client.carte.edit.await_count == 1
        await client.on_raw_message_edit(payload)  # la modification du bot lui-même
        assert client.carte.edit.await_count == 1
        await client.sondages.chaque_minute()
    asyncio.run(scenario())
    assert affichee(client).title == "[Annulé] Quel raid ?"
    assert not client.sondages.connu(60)


def test_message_supprime_et_site_en_panne(client):
    async def scenario():
        await client.sondages.actualiser()
        client.site.en_panne = True
        await client.on_raw_message_delete(SimpleNamespace(message_id=60))
        assert client.sondages.connu(60)
        client.site.en_panne = False
        await client.sondages.chaque_minute()
    asyncio.run(scenario())
    assert client.site.recu[-1][2] is True
    assert not client.sondages.connu(60)


def test_message_introuvable_au_comptage(client):
    client.salon.fetch_message = AsyncMock(side_effect=refus(404, 10008))
    asyncio.run(client.sondages.actualiser())
    assert client.site.recu[-1][2] is True


def test_un_sondage_n_est_pas_un_evenement(client, monkeypatch):
    monkeypatch.setattr(sondages.asyncio, "sleep", AsyncMock())
    client.site.lire = AsyncMock()
    carte = fabriquer_carte(definition(), [[], [], []])
    asyncio.run(client.on_message(SimpleNamespace(id=60, author=SimpleNamespace(id=999), guild=SimpleNamespace(id=1), embeds=[carte])))
    assert client.sondages.connu(60)
    client.site.lire.assert_not_awaited()


@pytest.mark.skipif(not shutil.which("node"), reason="node absent")
@pytest.mark.parametrize("etat, dans", [("ouvert", 3600), ("ouvert", -5), ("annule", 3600)])
@pytest.mark.parametrize("nombres", [[0, 0, 0], [1, 2, 3], [200, 7, 0], [3, 3, 1]])
def test_carte_identique_au_site(etat, dans, nombres):
    s = definition(etat=etat, fin=int(time.time()) + dans, image="https://site.test/i.jpg")
    votes = [[(10**18 + i, ["Al_ice*", "Zoé 🐉", ""][i % 3]) for i in range(n)] for n in nombres]
    code = """
      const { messageSondage } = await import(process.argv[1]);
      const { s, votes } = JSON.parse(process.argv[2]);
      console.log(JSON.stringify(messageSondage(s, votes)));"""
    sortie = subprocess.run(
        ["node", "--input-type=module", "-e", code, str(RACINE / "netlify/functions/_lib/sondages.mjs"),
         json.dumps({"s": s, "votes": [[{"id": str(i), "nom": nom} for i, nom in v] for v in votes]})],
        capture_output=True, text=True, check=True).stdout
    site = module.discord.Embed.from_dict(json.loads(sortie)["embeds"][0])
    carte = fabriquer_carte(s, votes)
    assert module.signature(site) == module.signature(carte)
    assert reglages_vus(site) == reglages_vus(carte)
    assert (site.description, site.color, site.author.name) == (carte.description, carte.color, AUTEUR)
    assert len(carte) <= 6000


def test_carte_la_plus_longue():
    s = definition(question="q" * 240, options=["o" * 100] * 10, aide="a" * 1000)
    assert len(fabriquer_carte(s, [[(i, "_" * 32) for i in range(500)]] * 10)) <= 6000
