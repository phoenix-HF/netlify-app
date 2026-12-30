"""Lancer depuis bot/ : python -m pytest"""
import asyncio
import sys
import time
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock
from zoneinfo import ZoneInfo

import pytest

sys.path.insert(0, str(Path(__file__).parents[1]))
import bot as module  # noqa: E402
from base import ABSENT, PRESENT, Base  # noqa: E402
from dates import lire_moment  # noqa: E402

FUSEAU = ZoneInfo("Europe/Brussels")
MAINTENANT = datetime(2026, 12, 30, 12, 0, tzinfo=FUSEAU)


@pytest.mark.parametrize("date, heure, attendu", [
    ("05/01", "20h30", datetime(2027, 1, 5, 20, 30)),
    ("31/12", "21h", datetime(2026, 12, 31, 21, 0)),
    ("5/1/2027", "9:05", datetime(2027, 1, 5, 9, 5)),
    ("30/12", "20", datetime(2026, 12, 30, 20, 0)),
])
def test_dates(date, heure, attendu):
    assert lire_moment(date, heure, MAINTENANT) == attendu.replace(tzinfo=FUSEAU)


@pytest.mark.parametrize("date, heure", [
    ("demain", "20h"), ("05/01", "ce soir"), ("31/02", "20h"), ("05/01", "25h"), ("01/01/2020", "20h"),
])
def test_dates_refusees(date, heure):
    with pytest.raises(ValueError):
        lire_moment(date, heure, MAINTENANT)


@pytest.fixture
def client(tmp_path, monkeypatch):
    async def fabriquer():
        return module.Bot(Base(tmp_path / "bot.db"), FUSEAU)

    client = asyncio.run(fabriquer())
    client._connection.user = SimpleNamespace(id=999)
    client.publie = MagicMock(edit=AsyncMock(), remove_reaction=AsyncMock())
    salon = MagicMock()
    salon.get_partial_message.return_value = client.publie
    monkeypatch.setattr(client, "get_channel", lambda _id: salon)
    return client


def evenement(client, debut=None):
    numero = client.base.creer(1, 2, 3, "Raid", "", debut or int(time.time()) + 3600)
    client.base.lier_message(numero, 50)
    return numero


async def cliquer(client, membre, statut):
    interaction = MagicMock(client=client, user=SimpleNamespace(id=membre), message=SimpleNamespace(id=50))
    interaction.response.defer = AsyncMock()
    interaction.response.send_message = AsyncMock()
    await module.Inscription.repondre(statut)(interaction)
    return interaction


def reagir(client, membre, emoji):
    return client.on_raw_reaction_add(
        SimpleNamespace(emoji=emoji, user_id=membre, member=None, message_id=50))


def test_bouton_et_emoji_font_une_seule_inscription(client):
    numero = evenement(client)

    async def scenario():
        await cliquer(client, 7, PRESENT)
        await reagir(client, 7, "❌")
    asyncio.run(scenario())
    inscrits = client.base.inscrits(numero)
    assert inscrits[PRESENT] == [] and inscrits[ABSENT] == [7]
    client.publie.remove_reaction.assert_awaited_once()


def test_meme_reponse_deux_fois_retire(client):
    numero = evenement(client)

    async def scenario():
        await cliquer(client, 7, PRESENT)
        await reagir(client, 7, "✅")
    asyncio.run(scenario())
    assert client.base.inscrits(numero)[PRESENT] == []


def test_ferme_apres_le_debut(client):
    numero = evenement(client, int(time.time()) - 5)

    async def scenario():
        interaction = await cliquer(client, 7, PRESENT)
        interaction.response.send_message.assert_awaited_once()
        await reagir(client, 8, "✅")
        await module.Bot.fermer_commences.coro(client)
    asyncio.run(scenario())
    assert client.base.inscrits(numero)[PRESENT] == []
    assert client.base.evenement(numero)["etat"] == "commence"
    assert client.publie.edit.await_args.kwargs["view"] is None


def test_clics_simultanes_affichent_le_dernier_etat(client):
    evenement(client)

    async def lent(**_):
        await asyncio.sleep(0.01)
    client.publie.edit = AsyncMock(side_effect=lent)

    async def scenario():
        await asyncio.gather(*(cliquer(client, i, PRESENT) for i in range(1, 21)))
    asyncio.run(scenario())
    assert client.publie.edit.await_args.kwargs["embed"].fields[1].name == "✅ Présent (20)"
    assert client.publie.edit.await_count < 5


def test_grande_liste_tient_dans_un_champ():
    texte = module.liste_membres([10**18 + i for i in range(200)])
    assert len(texte) <= 1024 and texte.endswith("de plus")


def test_un_autre_serveur_ne_voit_pas_l_evenement(client):
    numero = evenement(client)
    groupe = client.tree.get_command("evenement")
    assert groupe.choisi(SimpleNamespace(guild_id=1), str(numero))
    assert groupe.choisi(SimpleNamespace(guild_id=42), str(numero)) is None


def test_permissions_identiques_au_site():
    site = (Path(__file__).parents[2] / "netlify/functions/invite-bot.mjs").read_text()
    assert f'permissions: "{module.PERMISSIONS.value}"' in site
