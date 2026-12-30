"""Lancer depuis bot/ : python -m pytest"""
import asyncio
import json
import re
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
import suivi  # noqa: E402
from base import ABSENT, ATTENTE, INCOMPLET, PRESENT, Base  # noqa: E402
from textes import ORIGINE, rediger, remplacer  # noqa: E402
from dates import dans_combien, ecrire_moment, lire_fin, lire_moment, zone  # noqa: E402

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

    adresse = "https://site.test"

    def __init__(self):
        self.definition = None
        self.recu = []
        self.en_panne = False
        self.comptes = {}  # membre → pseudo
        self.relies = set()

    async def envoyer(self, evenement, inscrits, personnages):
        if self.en_panne:
            return None
        self.recu.append(({c: evenement[c] for c in evenement.keys()}, inscrits, personnages))
        if evenement["a_envoyer"] or not self.definition:
            du_bot = {c: evenement[c] for c in ("titre", "debut", "fin", "etat")}
            self.definition = {**(self.definition or definition()), **du_bot}
        return self.definition

    async def creer_compte(self, membre_id, nom):
        nouveau = membre_id not in self.comptes
        self.comptes[membre_id] = nom
        return nouveau and membre_id not in self.relies

    async def lire(self, serveur_id, message_id):
        return self.definition

    async def fuseau(self, serveur_id):
        return self.definition and self.definition.get("fuseau")


def definition(titre="Raid du site", debut=None, etat="ouvert"):
    return {"serveur": "1", "salon": "2", "message": "50", "createur": "3", "titre": titre, "description": "",
            "debut": debut or int(time.time()) + 3600, "etat": etat, "places": None, "image": None, "fin": None,
            "organisateurs": [], "fuseau": "Europe/Brussels"}


@pytest.fixture
def client(tmp_path, monkeypatch):
    async def fabriquer():
        return module.Bot(Base(tmp_path / "bot.db"), FauxSite())

    client = asyncio.run(fabriquer())
    client._connection.user = SimpleNamespace(id=999)
    client.essai_icones = None
    client.publie = MagicMock(edit=AsyncMock())
    salon = MagicMock()
    salon.get_partial_message.return_value = client.publie
    monkeypatch.setattr(client, "get_channel", lambda _id: salon)
    monkeypatch.setattr(suivi, "DELAI_CONFIRMATION", 0)
    monkeypatch.setattr(suivi, "ENTRE_DEUX_MP", 0)
    monkeypatch.setattr(suivi, "DELAI_CHANGEMENT", 0)

    # Un serveur où le bot a toutes les permissions, ses fils et les messages privés.
    client.publie.create_thread = AsyncMock()
    client.role = MagicMock(id=77, mention="<@&77>")
    serveur = MagicMock(id=1, unavailable=False, create_role=AsyncMock(return_value=client.role))
    serveur.fetch_member = AsyncMock(side_effect=lambda i: SimpleNamespace(display_name=f"Orga {i}"))
    serveur.get_role.return_value = client.role
    client.role.edit = AsyncMock(side_effect=lambda name: setattr(client.role, "name", name))
    client.serveur = serveur
    monkeypatch.setattr(client, "get_guild", lambda _id: serveur)
    for nom in ("add_role", "remove_role", "delete_role", "edit_channel"):
        monkeypatch.setattr(client.http, nom, AsyncMock())
    client.fil = MagicMock(send=AsyncMock())
    monkeypatch.setattr(client, "get_partial_messageable", lambda _id, guild_id=None: client.fil)
    client.mp = []
    client.bloques = set()

    async def create_dm(membre):
        async def send(texte, **_):
            if membre.id in client.bloques:
                raise refus(403, 50007)
            client.mp.append((membre.id, texte))
        return SimpleNamespace(send=send)
    monkeypatch.setattr(client, "create_dm", create_dm)
    return client


def refus(statut, code):
    classe = {403: module.discord.Forbidden, 404: module.discord.NotFound}[statut]
    return classe(MagicMock(status=statut), {"code": code, "message": ""})


async def finir(client):
    """Attend les messages privés et les annonces en cours."""
    while client.suivi.taches:
        await asyncio.gather(*client.suivi.taches)
        await asyncio.sleep(0)


def appels(client, nom):
    return [a.args[1] for a in getattr(client.http, nom).await_args_list]


def evenement(client, debut=None):
    numero = client.base.creer(1, 2, 3, "Raid", "", debut or int(time.time()) + 3600)
    client.base.lier_message(numero, 50)
    client.base.noter(numero, accueil=1, role_presente=1)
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
        vide = {PRESENT: [], ATTENTE: [], ABSENT: []}
        embed = module.fabriquer_embed({**client.site.definition}, vide)
        payload = SimpleNamespace(message_id=50, message=SimpleNamespace(embeds=[embed], components=[]))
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
    base.repondre(1, 8, PRESENT, "Huit")
    assert [i for i, _ in base.inscrits(1)[PRESENT]] == [7, 8]
    Base(tmp_path / "bot.db")


def presents(client):
    return [i for i, _ in client.base.inscrits(client.base.par_message(50)["id"])[PRESENT]]


def test_liste_d_attente_sans_attribution_automatique(client):
    numero = evenement(client)
    client.site.definition = {**definition(), "places": 2}

    async def scenario():
        for i in (1, 2):
            assert not (await cliquer(client, i, PRESENT)).followup.send.await_count
        for i in (3, 4):
            interaction = await cliquer(client, i, PRESENT)
        assert "liste d'attente, à la place 2" in interaction.followup.send.await_args.args[0]
        champs = affiche(client).fields
        assert champs[1].name == "✅ Présent (2/2)" and champs[1].value == "1️⃣ <@1>\n2️⃣ <@2>"
        assert champs[2].name == "⏳ Liste d'attente (2)" and champs[2].value == "1️⃣ <@3>\n2️⃣ <@4>"
        # Toujours complet : cliquer de nouveau ne fait pas perdre sa place dans la file.
        assert "toujours complet" in (await cliquer(client, 3, PRESENT)).followup.send.await_args.args[0]
        await finir(client)
        client.fil.send.assert_not_awaited()
        client.mp.clear()

        await cliquer(client, 1, ABSENT)
        await finir(client)
        assert presents(client) == [2]
        texte, envoi = client.fil.send.await_args.args[0], client.fil.send.await_args.kwargs
        assert "Une place se libère" in texte and "<@3> <@4>" in texte and envoi["view"].children[0].custom_id == "inscription:place"
        assert [m for m, _ in client.mp] == [1]
        await module.Bot.chaque_minute.coro(client)
        await finir(client)
        assert client.fil.send.await_count == 1  # annoncée une seule fois

        # Le premier qui clique, depuis le fil, prend la place ; le suivant reste en attente.
        assert "à toi" in (await prendre(client, 4)).followup.send.await_args.args[0]
        assert "déjà" in (await prendre(client, 4)).followup.send.await_args.args[0]
        assert "toujours complet" in (await prendre(client, 3)).followup.send.await_args.args[0]
        assert presents(client) == [2, 4] and client.base.statut(numero, 3) == ATTENTE
        await finir(client)
        assert "Tu es inscrit" in client.mp[-1][1] and client.mp[-1][0] == 4

        # Une nouvelle place, donnée par le site cette fois, est annoncée de nouveau.
        client.site.definition = {**client.site.definition, "places": 3}
        await client.synchroniser(numero)
        await client.rafraichir(numero)
        await finir(client)
        assert client.fil.send.await_count == 2 and presents(client) == [2, 4]
    asyncio.run(scenario())


async def prendre(client, membre):
    interaction = MagicMock(client=client, guild_id=1, channel_id=50,
                            user=SimpleNamespace(id=membre, display_name=f"Joueur {membre}"))
    interaction.response.defer = AsyncMock()
    interaction.followup.send = AsyncMock()
    await module.Invitation().prendre.callback(interaction)
    return interaction


def test_moins_de_places_ne_desinscrit_personne(client):
    numero = evenement(client)

    async def scenario():
        for i in (1, 2, 3):
            await cliquer(client, i, PRESENT)
        client.site.definition = {**client.site.definition, "places": 2}
        await client.synchroniser(numero)
        await client.rafraichir(numero)
        await finir(client)
    asyncio.run(scenario())
    assert presents(client) == [1, 2, 3] and affiche(client).fields[1].name == "✅ Présent (3/2)"


def test_fil_et_role(client):
    debut = int(datetime(2027, 1, 5, 0, 30, tzinfo=FUSEAU).timestamp())  # encore le 4 janvier en UTC
    numero = evenement(client, debut)

    async def scenario():
        await module.Bot.chaque_minute.coro(client)
        await module.Bot.chaque_minute.coro(client)
        client.publie.create_thread.assert_awaited_once_with(name="05/01 Raid", auto_archive_duration=10080)
        client.serveur.create_role.assert_awaited_once()
        assert client.serveur.create_role.await_args.kwargs["name"] == "05/01 Raid"
        client.role.name = "05/01 Raid"
        await cliquer(client, 1, PRESENT)
        await cliquer(client, 2, ABSENT)
        assert appels(client, "add_role") == [1]
        await cliquer(client, 1, ABSENT)
        assert appels(client, "remove_role") == [1]
        client.base.modifier(numero, "Donjon", "", debut + 86400)
        await client.rafraichir(numero)
        await finir(client)
        client.http.edit_channel.assert_awaited_once_with(50, name="06/01 Donjon")
        assert client.role.name == "06/01 Donjon"
    asyncio.run(scenario())


def organise(client, **autres):
    """Un évènement publié par le site, avec deux organisateurs."""
    client.site.definition = {**definition(debut=int(time.time()) + 7200), **autres,
                              "organisateurs": [{"id": "8", "nom": "Huit"}, {"id": "9", "nom": "Neuf"}]}
    client.base.importer(client.site.definition)
    return client.base.par_message(50)["id"]


def test_organisateurs_inscrits_d_office(client):
    numero = organise(client)

    async def scenario():
        await cliquer(client, 9, ABSENT)
        await finir(client)
        # 9 a répondu lui-même avant : sa réponse est gardée.
        assert client.base.inscrits(numero) == {PRESENT: [(8, "Orga 8")], ATTENTE: [], INCOMPLET: [], ABSENT: [(9, "Joueur 9")]}
        assert affiche(client).fields[1].name == "✅ Présent (1)" and client.site.recu[-1][1][PRESENT] == [(8, "Orga 8")]
        assert appels(client, "add_role") == [8]
        (texte,) = [t for m, t in client.mp if m == 8]
        assert "Tu organises **Raid du site**" in texte and "https://site.test/evenements/50?serveur=1" in texte
        client.fil.send.assert_awaited_once()
        assert client.fil.send.await_args.args[0] == "Ce rôle est dédié à l'évènement :\n<@&77>"
        # Il se désinscrit : le bot ne le réinscrit pas.
        await cliquer(client, 8, PRESENT)
        await module.Bot.chaque_minute.coro(client)
        await finir(client)
        assert presents(client) == [] and client.fil.send.await_count == 1
    asyncio.run(scenario())


def test_organisateurs_comptes_dans_le_maximum(client):
    numero = organise(client, places=1)

    async def scenario():
        await client.suivi.accompagner(numero)
        await finir(client)
    asyncio.run(scenario())
    assert presents(client) == [8] and client.base.statut(numero, 9) == ATTENTE
    assert "liste d'attente" in dict(client.mp)[9]


def test_organisateur_parti_et_createur_par_defaut(client):
    numero = client.base.creer(1, 2, 3, "Raid", "", int(time.time()) + 7200)
    client.base.lier_message(numero, 50)
    client.serveur.fetch_member.side_effect = refus(404, 10007)
    assert client.base.organisateurs(client.base.evenement(numero)) == [(3, "")]
    asyncio.run(client.suivi.accompagner(numero))
    assert presents(client) == [] and client.fil.send.await_count == 1


def test_evenements_de_la_version_3_pas_repris(tmp_path):
    base = Base(tmp_path / "bot.db")
    for fil in (None, "05/01 Raid"):
        base.noter(base.creer(1, 2, 3, "Raid", "", 4000000000), fil=fil)
    for colonne in ("accueil", "role_presente"):
        base.db.execute(f"ALTER TABLE evenements DROP COLUMN {colonne}")
    base = Base(tmp_path / "bot.db")
    assert [(base.evenement(n)["accueil"], base.evenement(n)["role_presente"]) for n in (1, 2)] == [(0, 0), (1, 1)]


def test_role_supprime_48_h_apres_la_fin(client):
    debut = int(time.time()) - 50 * 3600
    numero = client.base.creer(1, 2, 3, "Raid", "", debut, debut + 3 * 3600)
    client.base.lier_message(numero, 50)
    client.base.noter(numero, role_id=77)
    client.base.changer_etat(numero, "commence")
    asyncio.run(module.Bot.chaque_minute.coro(client))
    client.http.delete_role.assert_not_awaited()
    client.base.db.execute("UPDATE evenements SET debut = debut - 7200, fin = fin - 7200")
    asyncio.run(client.suivi.accompagner(numero))
    client.http.delete_role.assert_awaited_once()
    assert client.base.evenement(numero)["role_id"] is None and client.base.a_suivre() == []


def test_role_d_un_evenement_annule(client):
    numero = evenement(client, int(time.time()) + 30 * 86400)

    async def scenario():
        await client.suivi.accompagner(numero)
        client.base.changer_etat(numero, "annule")
        await client.suivi.accompagner(numero)
        client.http.delete_role.assert_not_awaited()
        client.base.noter(numero, annule_le=int(time.time()) - 49 * 3600)
        await client.suivi.accompagner(numero)
        client.http.delete_role.assert_awaited_once()
    asyncio.run(scenario())


def test_sans_permission_les_inscriptions_marchent(client):
    evenement(client, int(time.time()) + 7200)
    client.serveur.me.guild_permissions.manage_roles = False
    client.get_channel(2).permissions_for.return_value.create_public_threads = False
    asyncio.run(cliquer(client, 1, PRESENT))
    assert presents(client) == [1]
    client.publie.create_thread.assert_not_awaited()
    client.serveur.create_role.assert_not_awaited()


def test_refus_de_discord_n_empeche_rien(client):
    evenement(client, int(time.time()) + 7200)
    client.publie.create_thread.side_effect = refus(403, 50001)
    client.serveur.create_role.side_effect = refus(403, 50013)

    async def scenario():
        await cliquer(client, 1, PRESENT)
        await cliquer(client, 2, PRESENT)
    asyncio.run(scenario())
    assert presents(client) == [1, 2] and client.publie.create_thread.await_count == 1


def test_mp_de_confirmation(client):
    evenement(client, int(time.time()) + 7200)

    async def scenario():
        for statut, attendu in ((PRESENT, "Tu es inscrit"), (ABSENT, "Tu es désinscrit"), (ABSENT, "« Absent »"), (PRESENT, "inscrit"),
                                (PRESENT, "« Présent » à **Raid** est retirée")):
            await cliquer(client, 1, statut)
            await finir(client)
            assert client.mp[-1][0] == 1 and attendu in client.mp[-1][1]
            assert "https://discord.com/channels/1/2/50" in client.mp[-1][1]
        assert len(client.mp) == 5
        # Deux clics de suite qui s'annulent : rien à confirmer.
        await asyncio.gather(cliquer(client, 1, PRESENT), cliquer(client, 1, PRESENT))
        await finir(client)
        assert len(client.mp) == 5
    asyncio.run(scenario())


def test_compte_cree_et_battlenet_propose_une_fois(client):
    numero = evenement(client, int(time.time()) + 7200)
    client.base.noter(numero, places=1)
    client.site.relies.add(3)

    async def scenario():
        await cliquer(client, 4, ABSENT)
        await finir(client)
        for membre in (1, 2, 3):  # 2 est en liste d'attente, 3 a déjà relié Battle.net
            await cliquer(client, membre, PRESENT)
            await finir(client)
        await cliquer(client, 1, ABSENT)
        await finir(client)
        await cliquer(client, 1, PRESENT)
        await finir(client)
    asyncio.run(scenario())
    assert client.site.comptes == {1: "Joueur 1", 2: "Joueur 2", 3: "Joueur 3"}
    assert [membre for membre, texte in client.mp if "Battle.net" in texte] == [1, 2]
    assert "Tu es inscrit" in client.mp[1][1]  # dans le même message que la confirmation
    assert "https://site.test/inscriptions#" in client.mp[1][1]  # pour dire avec quel personnage il vient


def test_bouton_battlenet_si_mp_bloques(client):
    evenement(client, int(time.time()) + 7200)
    client.bloques.add(1)

    async def scenario():
        interaction = await cliquer(client, 1, PRESENT)
        await finir(client)
        envoi = interaction.followup.send.await_args
        assert "Battle.net" in envoi.args[0] and envoi.kwargs["ephemeral"]
        assert [b.url for b in envoi.kwargs["view"].children] == ["https://site.test/api/battlenet/connect"]
    asyncio.run(scenario())


def test_mp_bloques(client):
    evenement(client, int(time.time()) + 7200)
    client.bloques.add(1)

    async def scenario():
        interaction = await cliquer(client, 1, PRESENT)
        await finir(client)
        assert "Tu es inscrit" in interaction.followup.send.await_args.args[0]
        assert interaction.followup.send.await_args.kwargs["ephemeral"]
    asyncio.run(scenario())
    assert presents(client) == [1]


def test_rappel_une_heure_avant_aux_presents(client):
    numero = evenement(client, int(time.time()) + 7200)
    client.base.db.execute("UPDATE evenements SET places = 2")
    client.site.definition = {**definition(debut=int(time.time()) + 7200), "places": 2}

    async def scenario():
        for i, statut in ((1, PRESENT), (2, PRESENT), (3, PRESENT), (4, ABSENT)):
            await cliquer(client, i, statut)
        await finir(client)
        client.mp.clear()
        await module.Bot.chaque_minute.coro(client)
        client.fil.send.assert_not_awaited()
        client.base.db.execute("UPDATE evenements SET debut = debut - 3660, annonce = (debut - 3660) || '/'")  # une heure passe
        client.site.definition["debut"] -= 3660
        for _ in range(2):
            await module.Bot.chaque_minute.coro(client)
            await finir(client)
        assert client.fil.send.await_count == 1 and client.fil.send.await_args.args[0].endswith("\n<@&77>")
        assert [m for m, _ in client.mp] == [1, 2]
        # L'évènement est reporté : un nouveau rappel partira.
        client.base.noter(numero, rappel=1)
        assert client.base.a_rappeler() == [numero]
        # Sans rôle, les présents sont mentionnés un par un.
        client.serveur.get_role.return_value = None
        await client.suivi.rappeler(numero)
        assert client.fil.send.await_args.args[0].endswith("\n<@1> <@2>")
        await finir(client)
    asyncio.run(scenario())


def test_pas_de_rappel_si_publie_moins_d_une_heure_avant(client):
    evenement(client, int(time.time()) + 1800)
    assert client.base.a_rappeler() == []


@pytest.mark.parametrize("heure, attendu", [("23h30", (4, 23, 30)), ("00h30", (5, 0, 30)), ("21h", (5, 21, 0))])
def test_heure_de_fin(heure, attendu):
    fin = lire_fin(heure, datetime(2027, 1, 4, 21, 0, tzinfo=FUSEAU))
    assert (fin.day, fin.hour, fin.minute) == attendu


def instant(*date):
    return int(datetime(*date, tzinfo=FUSEAU).timestamp())


def test_dates_ecrites_en_francais():
    assert ecrire_moment(instant(2026, 12, 30, 17, 0), instant(2026, 12, 30, 20, 5), "Europe/Brussels") == "mercredi 30 décembre 2026, de 17 h 00 à 20 h 05"
    assert ecrire_moment(instant(2027, 8, 1, 9, 30), None, "Europe/Brussels") == "dimanche 1er août 2027 à 09 h 30"
    assert ecrire_moment(instant(2027, 8, 1, 2, 30), None, "America/Toronto") == "samedi 31 juillet 2027 à 20 h 30"
    assert ecrire_moment(instant(2027, 8, 1, 9, 30), None, "Nulle/Part") == "dimanche 1er août 2027 à 09 h 30"
    assert dans_combien(time.time() + 3595) == "dans une heure" and dans_combien(time.time() + 1200) == "dans 20 minutes"


def test_aucun_horodatage_discord():
    """Discord les traduit dans la langue du lecteur."""
    for fichier in (*(RACINE / "bot").glob("*.py"), *(RACINE / "netlify/functions").rglob("*.mjs")):
        assert "<t:" not in fichier.read_text(), fichier


@pytest.mark.skipif(not shutil.which("node"), reason="node absent")
@pytest.mark.parametrize("fuseau", ["Europe/Brussels", "America/Toronto", "Pacific/Noumea"])
def test_dates_identiques_au_site(fuseau):
    moments = [(instant(2027, m, j, h, 7), fin and instant(2027, m, j, h, 7) + fin) for m in range(1, 13)
               for j, h, fin in ((1, 0, None), (9, 12, 9000), (28, 23, 7200))]
    code = """
      const { ecrireMoment } = await import(process.argv[1]);
      console.log(JSON.stringify(JSON.parse(process.argv[2]).map(([debut, fin]) => ecrireMoment({ debut, fin, fuseau: process.argv[3] }))));"""
    sortie = subprocess.run(["node", "--input-type=module", "-e", code, str(RACINE / "netlify/functions/_lib/evenements.mjs"),
                             json.dumps(moments), fuseau], capture_output=True, text=True, check=True).stdout
    assert json.loads(sortie) == [ecrire_moment(*m, fuseau) for m in moments]


def test_fuseaux_du_site_connus():
    noms = re.findall(r'^  "(\w+/\w+)":', (RACINE / "netlify/functions/_lib/fuseaux.mjs").read_text(), re.M)
    assert len(noms) > 15 and [str(zone(n)) for n in noms] == noms


def test_changement_de_fuseau(client):
    """Les évènements ne bougent pas, leurs heures sont récrites, y compris celles des évènements que le site n'a pas refaits."""
    debut = instant(2099, 1, 5, 2, 0)
    client.site.definition = definition(debut=debut)
    client.base.importer(client.site.definition)
    autre = client.base.creer(1, 2, 3, "Autre", "", debut)
    client.base.lier_message(autre, 51)
    ailleurs = client.base.creer(9, 2, 3, "Ailleurs", "", debut)
    client.base.lier_message(ailleurs, 52)
    numero = client.base.par_message(50)["id"]
    client.site.definition = {**client.site.definition, "fuseau": "America/Toronto"}

    async def scenario():
        await client.synchroniser(numero)
        await finir(client)
    asyncio.run(scenario())
    vus = [client.base.evenement(i) for i in (numero, autre, ailleurs)]
    assert [(e["debut"], e["fuseau"]) for e in vus] == [
        (debut, "America/Toronto"), (debut, "America/Toronto"), (debut, "Europe/Brussels")]
    assert any("20 h 00" in a.kwargs["embed"].fields[0].value for a in client.publie.edit.await_args_list)
    assert client.suivi.nom(vus[1]) == "04/01 Autre"


def test_commande_modifier_au_fuseau_du_serveur(client):
    numero = evenement(client, instant(2099, 1, 5, 21, 0))
    client.site.definition = {**definition(debut=instant(2099, 1, 5, 21, 0)), "fuseau": "America/Toronto"}
    groupe = client.tree.get_command("evenement")
    interaction = MagicMock(guild_id=1)
    interaction.response.defer = interaction.followup.send = AsyncMock()

    async def scenario():
        await groupe.modifier.callback(groupe, interaction, str(numero), heure="20h")
        await finir(client)
    asyncio.run(scenario())
    assert client.base.evenement(numero)["debut"] == instant(2099, 1, 6, 2, 0)


def avec_attente(client, debut):
    """1 et 2 présents, 3 en attente, 4 absent."""
    client.site.definition = {**definition(debut=debut), "places": 2, "fin": debut + 7200}
    client.base.importer(client.site.definition)
    numero = client.base.par_message(50)["id"]
    client.base.noter(numero, accueil=1, role_presente=1)
    for membre, statut in ((1, PRESENT), (2, PRESENT), (3, PRESENT), (4, ABSENT)):
        client.base.repondre(numero, membre, statut)
    return numero


def dans_le_fil(client):
    return [a.args[0] for a in client.fil.send.await_args_list]


def test_evenement_annule_previent_les_inscrits(client):
    numero = avec_attente(client, instant(2099, 1, 5, 21, 0))

    async def scenario():
        await client.rafraichir(numero)
        client.site.definition = {**client.site.definition, "etat": "annule"}
        await client.synchroniser(numero)
        for _ in range(2):  # une seule annonce
            await client.rafraichir(numero)
            await client.suivi.chaque_minute()
            await finir(client)
    asyncio.run(scenario())
    texte = "🚫 **Raid du site** est annulé. C'était prévu lundi 5 janvier 2099, de 21 h 00 à 23 h 00."
    assert dans_le_fil(client) == [f"{texte}\n<@1> <@2> <@3>"]
    assert client.mp == [(i, texte) for i in (1, 2, 3)]


def test_message_supprime_dans_discord_previent_les_inscrits(client):
    avec_attente(client, instant(2099, 1, 5, 21, 0))

    async def scenario():
        await client.on_raw_message_delete(SimpleNamespace(message_id=50))
        await finir(client)
    asyncio.run(scenario())
    assert [i for i, _ in client.mp] == [1, 2, 3]


def test_changement_d_horaire_previent_les_inscrits(client):
    numero = avec_attente(client, instant(2099, 1, 5, 21, 0))
    client.base.noter(numero, rappel=instant(2099, 1, 5, 21, 0))
    nouveau = instant(2099, 1, 6, 20, 30)

    async def scenario():
        await client.rafraichir(numero)
        client.site.definition = {**client.site.definition, "debut": nouveau, "fin": nouveau + 7200}
        await client.synchroniser(numero)
        for _ in range(2):
            await client.rafraichir(numero)
            await finir(client)
    asyncio.run(scenario())
    horaires = ("📅 **Raid du site** change d'horaire.\nAvant : lundi 5 janvier 2099, de 21 h 00 à 23 h 00"
                "\nMaintenant : mardi 6 janvier 2099, de 20 h 30 à 22 h 30\n")
    assert len(dans_le_fil(client)) == 1 and dans_le_fil(client)[0].startswith(horaires)
    assert dans_le_fil(client)[0].endswith("\n<@1> <@2> <@3>")
    assert [i for i, _ in client.mp] == [1, 2, 3] and all(t.startswith(horaires) for _, t in client.mp)
    assert "Tu restes inscrit" in client.mp[0][1] and "Tu restes en liste d'attente" in client.mp[2][1]
    # Le fil et le rappel suivent.
    assert client.http.edit_channel.await_args.kwargs["name"] == "06/01 Raid du site"
    e = client.base.evenement(numero)
    assert e["rappel"] != e["debut"]


def test_date_corrigee_aussitot_ou_autre_changement(client):
    """Rien à annoncer si l'ancienne date est remise, ou si seul le titre, le fuseau ou une réponse change."""
    debut = instant(2099, 1, 5, 21, 0)
    numero = avec_attente(client, debut)

    async def scenario():
        client.base.modifier(numero, "Raid", "", debut + 3600, debut + 7200)
        client.suivi.annoncer_changement(numero)
        client.base.modifier(numero, "Autre titre", "", debut, debut + 7200)
        client.base.noter(numero, fuseau="America/Toronto")
        await finir(client)
        await client.rafraichir(numero)
        await client.suivi.chaque_minute()
        await finir(client)
    asyncio.run(scenario())
    assert dans_le_fil(client) == [] and client.mp == []


def test_avance_a_moins_d_une_heure_un_seul_message(client):
    numero = avec_attente(client, int(time.time()) + 86400)
    bientot = int(time.time()) + 1800
    client.site.definition = {**client.site.definition, "debut": bientot, "fin": bientot + 7200}

    async def scenario():
        await client.synchroniser(numero)
        for _ in range(2):
            await client.suivi.chaque_minute()
            await finir(client)
    asyncio.run(scenario())
    assert [t[0] for t in dans_le_fil(client)] == ["📅"] and len(client.mp) == 3


def test_mise_a_jour_du_bot_n_annonce_rien(tmp_path):
    base = Base(tmp_path / "bot.db")
    for n, etat in enumerate(("ouvert", "annule", "commence")):
        base.lier_message(base.creer(1, 2, 3, "Raid", "", 4000000000), 50 + n)
        base.db.execute("UPDATE evenements SET etat = ? WHERE message_id = ?", (etat, 50 + n))
    base.db.execute("ALTER TABLE evenements DROP COLUMN annonce")
    assert Base(tmp_path / "bot.db").a_annoncer() == []


def test_annonces_du_fil_sous_2000_caracteres():
    moment = ecrire_moment(instant(2026, 9, 30, 17, 0), instant(2026, 9, 30, 20, 0), "Europe/Brussels")
    fixe = len(moment) * 2 + 200 + 2 * 200  # phrases, et un titre fait seulement de caractères à protéger
    assert fixe + max(len(t) for t in suivi.citer([10**19 + i for i in range(300)])) < 2000


def test_liste_d_attente_de_la_version_2_reprise(tmp_path):
    base = Base(tmp_path / "bot.db")
    numero = base.creer(1, 2, 3, "Raid", "", 4000000000)
    base.db.execute("ALTER TABLE inscriptions DROP COLUMN attente")
    base.db.execute("UPDATE evenements SET places = 2")
    base.db.executemany("INSERT INTO inscriptions (evenement_id, membre_id, statut, rang) VALUES (1, ?, ?, ?)",
                        [(1, "present", 1), (5, "peut_etre", 2), (2, "present", 3), (3, "present", 4)])
    base = Base(tmp_path / "bot.db")
    assert {s: [i for i, _ in m] for s, m in base.inscrits(numero).items()} == {PRESENT: [1, 2], ATTENTE: [3], INCOMPLET: [], ABSENT: []}
    base.repondre(numero, 5, PRESENT)
    assert base.statut(numero, 5) == ATTENTE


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
            await client.on_raw_message_edit(SimpleNamespace(message_id=50, message=SimpleNamespace(embeds=[embed], components=[])))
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
    embed = module.fabriquer_embed(e, {s: [(10**19 + i, "") for i in range(999)] for s in (PRESENT, ATTENTE, ABSENT)})
    assert len(embed) <= 6000 and all(len(c.value) <= 1024 for c in embed.fields)


def test_grande_liste_tient_dans_un_champ():
    texte = module.liste_membres([(f"<@{10**18 + i}>",) * 3 for i in range(200)])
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
    e = {**definition(etat=etat), "places": places, "image": "https://site.test/i.jpg" if places else None,
         "fin": 1893456000 if places else None}
    retenus, attente = membres[:places or None], membres[places:] if places else []
    code = """
      const { classer, messageEvenement } = await import(process.argv[1]);
      const { e, present, attente } = JSON.parse(process.argv[2]);
      console.log(JSON.stringify(messageEvenement(e, classer(e, { present, attente, absent: [] }))));"""
    sortie = subprocess.run(
        ["node", "--input-type=module", "-e", code, str(RACINE / "netlify/functions/_lib/evenements.mjs"),
         json.dumps({"e": e, "present": [{"id": str(m)} for m in retenus], "attente": [{"id": str(m)} for m in attente]})],
        capture_output=True, text=True, check=True).stdout
    site = json.loads(sortie)

    async def vue():
        return module.Inscription().to_components()
    inscrits = {PRESENT: [(m, "") for m in retenus], ATTENTE: [(m, "") for m in attente], ABSENT: []}
    embed = module.fabriquer_embed(e, inscrits)
    assert module.signature(module.discord.Embed.from_dict(site["embeds"][0])) == module.signature(embed)
    assert site["embeds"][0]["color"] == embed.color.value
    if etat == "ouvert":
        cles = ("custom_id", "label", "style")
        assert [[b[c] for c in cles] for b in site["components"][0]["components"]] == \
            [[b[c] for c in cles] for b in asyncio.run(vue())[0]["components"]]


# ---- Textes choisis sur le site ----

@pytest.mark.skipif(not shutil.which("node"), reason="node absent")
def test_textes_identiques_au_site():
    valeurs = {"titre": "Raid $& {date}", "date": "lundi", "attente": "", "rang": 0, "message": "a\n\n\nb"}
    cas = [*ORIGINE.values(), "{TITRE} {inconnue}", "{attente}", "a\n{attente}\n\n\n{message}\n ", "{ titre } {{titre}}"]
    code = """
      const { remplacer } = await import(process.argv[1]);
      const { cas, valeurs } = JSON.parse(process.argv[2]);
      console.log(JSON.stringify(cas.map((c) => remplacer(c, valeurs))));"""
    sortie = subprocess.run(["node", "--input-type=module", "-e", code, str(RACINE / "public/textes-commun.js"),
                             json.dumps({"cas": cas, "valeurs": valeurs})], capture_output=True, text=True, check=True).stdout
    assert json.loads(sortie) == [remplacer(c, valeurs) for c in cas]


def test_messages_json_coherent():
    fiche = json.loads((RACINE / "bot/messages.json").read_text("utf-8"))
    for m in fiche["messages"]:
        assert set(re.findall(r"\{(\w+)\}", m["texte"])) <= set(m["variables"]) <= set(fiche["variables"]), m["id"]


def test_texte_vide_ou_trop_long():
    assert rediger("mp_inscrit", {"mp_inscrit": "{page}"}, {"page": "", "titre": "Raid"}).startswith("✅ Tu es inscrit")
    assert len(rediger("mp_inscrit", {"mp_inscrit": "{titre}" * 100}, {"titre": "x" * 200})) == 2000


def test_textes_du_serveur_dans_les_messages(client):
    client.site.definition = {**definition(debut=int(time.time()) + 86400), "textes": {
        "mp_inscrit": "Salut, {titre} t'attend !", "fil_annulation": "Tant pis pour {titre}."}}
    client.base.importer(client.site.definition)
    numero = client.base.par_message(50)["id"]
    client.base.noter(numero, accueil=1, role_presente=1)
    client.site.relies.add(1)

    async def scenario():
        clic = SimpleNamespace(user=SimpleNamespace(id=1, display_name="Joueur 1"), followup=AsyncMock())
        client.base.repondre(numero, 1, PRESENT)
        client.suivi.confirmer(clic, numero, None)
        await finir(client)
        await client.rafraichir(numero)
        client.site.definition = {**client.site.definition, "etat": "annule"}
        await client.synchroniser(numero)
        await client.rafraichir(numero)
        await finir(client)
    asyncio.run(scenario())
    assert client.mp[0] == (1, "Salut, Raid du site t'attend !")
    assert client.mp[1][1].startswith("🚫 **Raid du site** est annulé")  # celui-là n'a pas été changé
    assert dans_le_fil(client) == ["Tant pis pour Raid du site.\n<@1>"]


def test_ligne_d_aide_changee_refait_tous_les_evenements(client):
    client.site.definition = definition(debut=int(time.time()) + 86400)
    client.base.importer(client.site.definition)
    autre = client.base.creer(1, 2, 3, "Autre", "", int(time.time()) + 86400)
    client.base.lier_message(autre, 51)
    numero = client.base.par_message(50)["id"]
    refaits = []
    vrai = client.rafraichir

    async def rafraichir(evenement_id):
        refaits.append(evenement_id)
        await vrai(evenement_id)
    client.rafraichir = rafraichir
    client.site.definition = {**client.site.definition, "textes": {"evenement_aide": "Clique !"}}

    async def scenario():
        assert await client.synchroniser(numero)
        await finir(client)
    asyncio.run(scenario())
    assert autre in refaits
    assert client.embed(client.base.evenement(autre)).footer.text == "Clique !"


def test_mentions_a_part_si_le_texte_est_long(client):
    numero = evenement(client)
    texte = "x" * 1995
    asyncio.run(client.suivi.ecrire_dans_le_fil(client.base.evenement(numero), texte, ["<@1> <@2>"], "bouton"))
    assert dans_le_fil(client) == [texte, "<@1> <@2>"]
    assert client.fil.send.await_args_list[0].kwargs["view"] == "bouton"
