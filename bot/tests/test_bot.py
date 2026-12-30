"""Lancer depuis bot/ : python -m pytest"""
import asyncio
import json
import shutil
import sqlite3
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock
from zoneinfo import ZoneInfo

import pytest

RACINE = Path(__file__).parents[2]
sys.path.insert(0, str(RACINE / "bot"))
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


class FauxSite:
    """Le site, avec un seul évènement en mémoire."""

    def __init__(self):
        self.definition = None
        self.recu = []
        self.en_panne = False

    async def envoyer(self, evenement, inscrits):
        if self.en_panne:
            return None
        self.recu.append(({c: evenement[c] for c in evenement.keys()}, inscrits))
        if evenement["a_envoyer"] or not self.definition:
            du_bot = {c: evenement[c] for c in ("titre", "debut", "etat")}
            self.definition = {**(self.definition or definition()), **du_bot}
        return self.definition

    async def lire(self, serveur_id, message_id):
        return self.definition


def definition(titre="Raid du site", debut=None, etat="ouvert"):
    return {"serveur": "1", "salon": "2", "message": "50", "createur": "3", "titre": titre, "description": "",
            "debut": debut or int(time.time()) + 3600, "etat": etat, "places": None, "image": None}


@pytest.fixture
def client(tmp_path, monkeypatch):
    async def fabriquer():
        return module.Bot(Base(tmp_path / "bot.db"), FUSEAU, FauxSite())

    client = asyncio.run(fabriquer())
    client._connection.user = SimpleNamespace(id=999)
    client.publie = MagicMock(edit=AsyncMock())
    salon = MagicMock()
    salon.get_partial_message.return_value = client.publie
    monkeypatch.setattr(client, "get_channel", lambda _id: salon)
    return client


def evenement(client, debut=None):
    numero = client.base.creer(1, 2, 3, "Raid", "", debut or int(time.time()) + 3600)
    client.base.lier_message(numero, 50)
    return numero


async def cliquer(client, membre, statut):
    interaction = MagicMock(client=client, guild_id=1, message=SimpleNamespace(id=50),
                            user=SimpleNamespace(id=membre, display_name=f"Joueur {membre}"))
    interaction.response.defer = AsyncMock()
    interaction.followup.send = AsyncMock()
    await module.Inscription.repondre(statut)(interaction)
    return interaction


def affiche(client):
    return client.publie.edit.await_args.kwargs["embed"]


def test_une_seule_reponse_par_personne(client):
    numero = evenement(client)

    async def scenario():
        await cliquer(client, 7, PRESENT)
        await cliquer(client, 7, ABSENT)
    asyncio.run(scenario())
    inscrits = client.base.inscrits(numero)
    assert inscrits[PRESENT] == [] and inscrits[ABSENT] == [(7, "Joueur 7")]
    assert client.site.recu[-1][1] == inscrits


def test_meme_reponse_deux_fois_retire(client):
    numero = evenement(client)

    async def scenario():
        await cliquer(client, 7, PRESENT)
        await cliquer(client, 7, PRESENT)
    asyncio.run(scenario())
    assert client.base.inscrits(numero)[PRESENT] == []


def test_ferme_apres_le_debut(client):
    numero = evenement(client, int(time.time()) - 5)

    async def scenario():
        interaction = await cliquer(client, 7, PRESENT)
        interaction.followup.send.assert_awaited_once()
        await module.Bot.chaque_minute.coro(client)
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
    assert affiche(client).fields[1].name == "✅ Présent (20)"
    assert client.publie.edit.await_count < 5


def test_clic_sur_un_evenement_cree_sur_le_site(client):
    client.site.definition = definition()
    asyncio.run(cliquer(client, 7, PRESENT))
    assert client.base.inscrits(client.base.par_message(50)["id"])[PRESENT] == [(7, "Joueur 7")]
    assert affiche(client).title == "Raid du site"


def test_modification_du_site_reprise_sans_boucle(client):
    numero = evenement(client)

    async def scenario():
        await cliquer(client, 7, PRESENT)
        client.site.definition = definition("Nouveau titre")
        # Le message tel que le site l'a changé, sans l'inscription qu'il ne connaissait pas encore.
        vide = {PRESENT: [], "peut_etre": [], ABSENT: []}
        embed = module.fabriquer_embed({**client.site.definition}, vide)
        payload = SimpleNamespace(message_id=50, message=SimpleNamespace(embeds=[embed]))
        await client.on_raw_message_edit(payload)
        fait = client.publie.edit.await_count
        await client.on_raw_message_edit(payload)
        payload.message.embeds = [affiche(client)]
        await client.on_raw_message_edit(payload)
        assert client.publie.edit.await_count == fait
    asyncio.run(scenario())
    assert client.base.evenement(numero)["titre"] == "Nouveau titre"
    assert affiche(client).title == "Nouveau titre" and affiche(client).fields[1].name == "✅ Présent (1)"


def test_annulation_du_site(client):
    numero = evenement(client)

    async def scenario():
        await client.synchroniser(numero)
        client.site.definition = definition(etat="annule")
        await cliquer(client, 7, PRESENT)
    asyncio.run(scenario())
    assert client.base.evenement(numero)["etat"] == "annule"
    assert client.publie.edit.await_args.kwargs["view"] is None


def test_site_en_panne_puis_rattrapage(client):
    numero = evenement(client)

    async def scenario():
        await client.synchroniser(numero)
        client.site.en_panne = True
        client.base.modifier(numero, "Changé dans Discord", "", int(time.time()) + 7200)
        await cliquer(client, 7, PRESENT)
        assert client.base.en_attente() == [numero]
        client.site.en_panne = False
        await module.Bot.chaque_minute.coro(client)
    asyncio.run(scenario())
    assert client.base.en_attente() == []
    assert client.site.definition["titre"] == "Changé dans Discord"
    assert client.site.recu[-1][1][PRESENT] == [(7, "Joueur 7")]


def test_base_de_la_premiere_version_gardee(tmp_path):
    ancienne = sqlite3.connect(tmp_path / "bot.db")
    ancienne.executescript("""
        CREATE TABLE evenements (id INTEGER PRIMARY KEY AUTOINCREMENT, serveur_id INTEGER NOT NULL,
          salon_id INTEGER NOT NULL, message_id INTEGER UNIQUE, createur_id INTEGER NOT NULL, titre TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '', debut INTEGER NOT NULL, etat TEXT NOT NULL DEFAULT 'ouvert');
        CREATE TABLE inscriptions (evenement_id INTEGER NOT NULL, membre_id INTEGER NOT NULL, statut TEXT NOT NULL,
          PRIMARY KEY (evenement_id, membre_id));
        INSERT INTO evenements VALUES (1, 1, 2, 50, 3, 'Ancien', '', 4000000000, 'ouvert');
        INSERT INTO inscriptions VALUES (1, 7, 'present');
    """)
    ancienne.close()
    base = Base(tmp_path / "bot.db")
    assert base.en_attente() == [1] and base.par_message(50)["a_envoyer"] == 1
    assert base.inscrits(1)[PRESENT] == [(7, "")] and base.evenement(1)["places"] is None
    base.basculer(1, 8, PRESENT, "Huit")
    assert [i for i, _ in base.inscrits(1)[PRESENT]] == [7, 8]
    Base(tmp_path / "bot.db")


def presents(client):
    return [i for i, _ in client.base.inscrits(client.base.par_message(50)["id"])[PRESENT]]


def test_maximum_et_liste_d_attente(client):
    evenement(client)
    client.site.definition = {**definition(), "places": 2}

    async def scenario():
        for i in (1, 2):
            assert not (await cliquer(client, i, PRESENT)).followup.send.await_count
        interaction = await cliquer(client, 3, PRESENT)
        assert "liste d'attente, à la place 1" in interaction.followup.send.await_args.args[0]
        champs = affiche(client).fields
        assert champs[1].name == "✅ Présent (2/2)" and champs[1].value == "1️⃣ <@1>\n2️⃣ <@2>"
        assert champs[2].name == "⏳ Liste d'attente (1)" and champs[2].value == "1️⃣ <@3>"
        await cliquer(client, 1, ABSENT)
        champs = affiche(client).fields
        assert champs[1].value == "1️⃣ <@2>\n2️⃣ <@3>" and "attente" not in champs[2].name
        await cliquer(client, 1, PRESENT)  # revient à la fin, sans reprendre sa place
    asyncio.run(scenario())
    assert presents(client) == [2, 3, 1]


def test_classement_du_site(client):
    numero = evenement(client)

    async def scenario():
        for i in (1, 2, 3):
            await cliquer(client, i, PRESENT)
        # 9 est parti entre-temps, 3 est arrivé pendant que l'admin classait.
        client.site.definition = {**client.site.definition, "ordre": {"numero": 10, "ids": ["9", "2", "1"]}}
        await client.synchroniser(numero)
        assert presents(client) == [2, 1, 3]
        # Appliqué une seule fois : celui qui part et revient est à la suite.
        await cliquer(client, 2, PRESENT)
        await cliquer(client, 2, PRESENT)
        assert presents(client) == [1, 3, 2]
    asyncio.run(scenario())


def test_retour_en_arriere_du_site_repris(client):
    evenement(client)

    async def scenario():
        await cliquer(client, 1, PRESENT)
        await cliquer(client, 2, PRESENT)
        avant = affiche(client)
        for n, ids in ((1, ["2", "1"]), (2, ["1", "2"])):
            client.site.definition = {**client.site.definition, "ordre": {"numero": n, "ids": ids}}
            embed = avant if n == 2 else module.discord.Embed(title="autre")
            await client.on_raw_message_edit(SimpleNamespace(message_id=50, message=SimpleNamespace(embeds=[embed])))
            assert presents(client) == [int(i) for i in ids]
        assert affiche(client).fields[1].value == avant.fields[1].value
    asyncio.run(scenario())


def test_reglages_du_site_gardes_malgre_un_changement_dans_discord(client):
    numero = evenement(client)
    client.site.definition = {**definition(), "places": 5, "image": "https://site.test/i.jpg"}
    client.base.marquer(numero, 1, 1)
    client.base.importer(client.site.definition)
    e = client.base.evenement(numero)
    assert (e["titre"], e["places"], e["image"]) == ("Raid", 5, "https://site.test/i.jpg")


def test_message_le_plus_long_accepte_par_discord():
    e = {**definition("T" * 200, etat="annule"), "description": "d" * 2000, "places": 100, "image": "https://site.test/i"}
    embed = module.fabriquer_embed(e, {s: [(10**19 + i, "") for i in range(999)] for s in module.REPONSES})
    assert len(embed) <= 6000 and all(len(c.value) <= 1024 for c in embed.fields)


def test_grande_liste_tient_dans_un_champ():
    texte = module.liste_membres([10**18 + i for i in range(200)])
    assert len(texte) <= 1024 and texte.endswith("de plus")


def test_un_autre_serveur_ne_voit_pas_l_evenement(client):
    numero = evenement(client)
    groupe = client.tree.get_command("evenement")
    assert groupe.choisi(SimpleNamespace(guild_id=1), str(numero))
    assert groupe.choisi(SimpleNamespace(guild_id=42), str(numero)) is None


def test_permissions_identiques_au_site():
    site = (RACINE / "netlify/functions/invite-bot.mjs").read_text()
    assert f'permissions: "{module.PERMISSIONS.value}"' in site


@pytest.mark.skipif(not shutil.which("node"), reason="node absent")
@pytest.mark.parametrize("etat", ["ouvert", "annule"])
@pytest.mark.parametrize("nombre, places", [(0, None), (2, None), (200, None), (0, 5), (12, 11), (200, 100)])
def test_message_identique_au_site(etat, nombre, places):
    membres = [10**18 + i for i in range(nombre)]
    e = {**definition(etat=etat), "places": places, "image": "https://site.test/i.jpg" if places else None}
    code = """
      const { messageEvenement } = await import(process.argv[1]);
      const { e, present } = JSON.parse(process.argv[2]);
      console.log(JSON.stringify(messageEvenement(e, { present, peut_etre: [], absent: [] })));"""
    sortie = subprocess.run(
        ["node", "--input-type=module", "-e", code, str(RACINE / "netlify/functions/_lib/evenements.mjs"),
         json.dumps({"e": e, "present": [{"id": str(m)} for m in membres]})],
        capture_output=True, text=True, check=True).stdout
    site = json.loads(sortie)

    async def vue():
        return module.Inscription().to_components()
    inscrits = {PRESENT: [(m, "") for m in membres], "peut_etre": [], ABSENT: []}
    embed = module.fabriquer_embed(e, inscrits)
    assert module.signature(module.discord.Embed.from_dict(site["embeds"][0])) == module.signature(embed)
    assert site["embeds"][0]["color"] == embed.color.value
    if etat == "ouvert":
        cles = ("custom_id", "label", "style")
        assert [[b[c] for c in cles] for b in site["components"][0]["components"]] == \
            [[b[c] for c in cles] for b in asyncio.run(vue())[0]["components"]]
