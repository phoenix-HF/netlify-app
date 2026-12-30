"""Paramétrage avancé : questions aux inscrits, plusieurs personnages, places par rôle."""
import asyncio
import json
import random
import shutil
import subprocess
import time
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from test_bot import RACINE, affiche, client, cliquer, dans_le_fil, definition, finir, module, prendre  # noqa: F401
import formulaire
import icones
import questions as q
import suivi
from base import ABSENT, ATTENTE, INCOMPLET, PRESENT

TOUTES = ["classe", "specialisation", "faction", "nombre"]


def publier(client, **reglages):
    client.site.definition = {**definition(debut=int(time.time()) + 86400), "questions": TOUTES, **reglages}
    client.base.importer(client.site.definition)
    numero = client.base.par_message(50)["id"]
    client.base.noter(numero, accueil=1, role_presente=1, fil="fil")
    return numero


async def repondre(client, membre, question, valeur, numero=0, classe=None):
    """Choisit dans un menu, en passant par l'identifiant du menu comme le fait Discord."""
    cle = f"question:{question}:50:{numero}" + (f":{classe}" if classe else "")
    match = formulaire.Question.__discord_ui_compiled_template__.fullmatch(cle)
    interaction = MagicMock(client=client, user=SimpleNamespace(id=membre, display_name=f"Joueur {membre}"), data={"values": [str(valeur)]})
    interaction.response.edit_message = AsyncMock()
    interaction.followup.send = AsyncMock()
    item = await formulaire.Question.from_custom_id(interaction, discord_select(), match)
    await item.callback(interaction)
    return interaction.response.edit_message.await_args.kwargs


def discord_select():
    return module.discord.ui.Select(custom_id="question:classe:50:0", options=[module.discord.SelectOption(label="x")])


def menus(vue):
    return {c.item.custom_id.split(":")[1]: c.item for c in vue.children}


def places(client, numero):
    return {i: [(p.get("role"), p["place"]) for p in persos] for i, persos in client.base.personnages(numero).items()}


def test_fiche_complete():
    assert len(q.CLASSES) == 13 and sum(len(c["specialisations"]) for c in q.CLASSES.values()) == 40
    assert {s["role"] for c in q.CLASSES.values() for s in c["specialisations"]} == set(q.ROLES)
    for classe in q.CLASSES.values():
        assert len(q.par_id(classe["specialisations"])) == len(classe["specialisations"]) <= 25


def test_formulaire_du_clic_a_la_carte(client):
    numero = publier(client)

    async def scenario():
        clic = await cliquer(client, 7, PRESENT)
        vue = clic.followup.send.await_args.kwargs["view"]
        assert list(menus(vue)) == ["nombre", "classe", "specialisation", "faction"]
        assert menus(vue)["specialisation"].disabled and not menus(vue)["classe"].disabled
        assert client.base.statut(numero, 7) == INCOMPLET  # pas inscrit tant que le rôle manque
        vue = (await repondre(client, 7, "classe", "paladin"))["view"]
        assert [o.value for o in menus(vue)["specialisation"].options] == ["protection", "sacre", "vindicte"]
        await repondre(client, 7, "specialisation", "protection", classe="paladin")
        fini = await repondre(client, 7, "faction", "horde")
        assert fini["content"].startswith("✅ C'est noté")
        # Une classe changée efface la spécialisation, et un menu resté sur l'ancienne classe ne fait rien.
        await repondre(client, 7, "classe", "guerrier")
        await repondre(client, 7, "specialisation", "protection", classe="paladin")
        assert client.base.personnages(numero)[7] == [{"classe": "guerrier", "faction": "horde", "place": None}]
        await repondre(client, 7, "specialisation", "protection", classe="guerrier")
        await finir(client)
    asyncio.run(scenario())
    champs = {c.name: c.value for c in affiche(client).fields}
    assert champs["✅ Présents"] == "1"
    assert champs["🛡️ Tank (1)"] == "1️⃣ <@7> Guerrier Protection, Horde"
    assert client.site.recu[-1][2][7][0]["role"] == "tank"
    boutons = client.publie.edit.await_args.kwargs["view"].children
    assert boutons[-1].item.custom_id == "reponses:csfn"


def test_sans_question_rien_ne_change(client):
    publier(client, questions=[])

    async def scenario():
        clic = await cliquer(client, 7, PRESENT)
        clic.followup.send.assert_not_awaited()
        await finir(client)
    asyncio.run(scenario())
    assert affiche(client).fields[1].name == "✅ Présent (1)" and len(client.publie.edit.await_args.kwargs["view"].children) == 2


def test_plusieurs_personnages_prennent_plusieurs_places(client):
    numero = publier(client, questions=["classe", "nombre"], places=3)

    async def scenario():
        await cliquer(client, 1, PRESENT)
        await cliquer(client, 2, PRESENT)
        vue = await repondre(client, 1, "nombre", 3)
        assert "liste d'attente" in vue["content"] and "personnage" in menus(vue["view"])
        assert [p["place"] for p in client.base.personnages(numero)[1]] == [True, True, False]
        await cliquer(client, 3, PRESENT)
        assert client.base.statut(numero, 3) == ATTENTE and client.base.statut(numero, 1) == PRESENT
        # Moins de personnages : celui qui attend part d'abord.
        await repondre(client, 1, "nombre", 2)
        assert [p["place"] for p in client.base.personnages(numero)[1]] == [True, True]
        await repondre(client, 1, "nombre", 1)
        await finir(client)
        await prendre(client, 3)
        await finir(client)
    asyncio.run(scenario())
    assert client.base.statut(numero, 3) == PRESENT
    assert affiche(client).fields[1].name == "✅ Présent (3/3)"
    assert [t for t in dans_le_fil(client) if "<@3>" in t]


QUOTAS = {"questions": ["role"], "quotas": {"tank": 1, "soigneur": 1, "dps": 2}, "places": 4}


def test_places_par_role(client, monkeypatch):
    monkeypatch.setattr(suivi, "DELAI_INCOMPLET", 0)
    numero = publier(client, **QUOTAS)

    async def scenario():
        for membre in (1, 2, 3):
            await cliquer(client, membre, PRESENT)
            assert client.base.statut(numero, membre) == INCOMPLET
        assert {c.name: c.value for c in affiche(client).fields}["✅ Présents"] == "0/4" and "<@" not in str(affiche(client).to_dict())
        await finir(client)
        assert client.mp[0][1].startswith("📝 Il manque ton rôle") and len(client.mp) == 3
        await repondre(client, 1, "role", "tank")
        await repondre(client, 2, "role", "tank")
        await repondre(client, 3, "role", "dps")
        assert places(client, numero) == {1: [("tank", True)], 3: [("dps", True)], 2: [("tank", False)]}
        await finir(client)
        assert dans_le_fil(client) == []  # des places de DPS sont libres, mais personne ne les attend
        # Le tank change de rôle : sa place est proposée à celui qui attend un rôle de tank, et à lui seul.
        await repondre(client, 1, "role", "dps")
        await finir(client)
        assert client.base.statut(numero, 2) == ATTENTE
        assert dans_le_fil(client)[-1].startswith("🎟️ Une place de Tank se libère") and dans_le_fil(client)[-1].endswith("<@2>")
        await prendre(client, 2)
        await finir(client)
        assert len(dans_le_fil(client)) == 1
    asyncio.run(scenario())
    assert places(client, numero)[2] == [("tank", True)]
    champs = {c.name: c.value for c in affiche(client).fields}
    assert champs["✅ Présents"] == "3/4"
    assert {"🛡️ Tank (1/1)", "💚 Soigneur (0/1)", "⚔️ DPS (2/2)"} <= set(champs)


def colonnes(client):
    return [(c.name, c.value) for c in affiche(client).fields[1:]]


def test_colonnes_par_faction_ou_par_role(client, monkeypatch):
    monkeypatch.setattr(q, "EMOJIS", {icone: 10**17 for icone in q.ICONES})
    horde, alliance = (f"<:{f}:{10**17}>" for f in ("horde", "alliance"))
    publier(client, questions=["faction"])

    async def scenario():
        for membre in (1, 2, 3, 4):
            await cliquer(client, membre, PRESENT)
        await repondre(client, 1, "faction", "alliance")
        await repondre(client, 2, "faction", "horde")
        await cliquer(client, 4, ABSENT)
        await finir(client)
        assert colonnes(client) == [("✅ Présents", "3"), (f"{horde} Horde (1)", "1️⃣ <@2>"), (f"{alliance} Alliance (1)", "1️⃣ <@1>"),
                                    ("📝 En attente de réponse (1)", "1️⃣ <@3>")]
        # Le rôle est demandé en plus : personne ne l'a donné, donc plus personne n'est inscrit, et chacun est prévenu.
        client.mp.clear()
        client.site.definition = {**client.site.definition, "questions": ["role", "faction"]}
        await client.synchroniser(1)
        await client.rafraichir(1)
        await finir(client)
        assert sorted(membre for membre, _ in client.mp) == [1, 2, 3] and all("Il manque ton rôle" in t for _, t in client.mp)
        assert colonnes(client)[0] == ("✅ Présents", "0")
        await repondre(client, 2, "role", "dps")
        await finir(client)
    asyncio.run(scenario())
    assert colonnes(client) == [("✅ Présents", "1"), ("🛡️ Tank (0)", "Personne"), ("💚 Soigneur (0)", "Personne"), ("⚔️ DPS (1)", f"1️⃣ {horde} <@2>")]


def test_place_reservee_a_un_organisateur_sans_role(client):
    numero = publier(client, questions=["role"], quotas={"tank": 1, "soigneur": 0, "dps": 1}, places=2, organisateurs=[{"id": "8", "nom": "Orga"}])

    async def scenario():
        await cliquer(client, 8, PRESENT)
        await repondre_role(1, "tank")
        await repondre_role(2, "dps")  # la dernière place est celle de l'organisateur
        await finir(client)
        assert places(client, numero) == {8: [(None, True)], 1: [("tank", True)], 2: [("dps", False)]}
        assert dans_le_fil(client) == [] and ("📝 En attente de réponse (1)", "1️⃣ <@8>") in colonnes(client)
        assert colonnes(client)[0] == ("✅ Présents", "2/2")
        # Il choisit un rôle complet : il attend ce rôle, et sa réserve revient au DPS qui attendait.
        await repondre(client, 8, "role", "tank")
        await finir(client)
        assert places(client, numero)[8] == [("tank", False)]
        assert dans_le_fil(client)[-1].startswith("🎟️ Une place de DPS se libère") and dans_le_fil(client)[-1].endswith("<@2>")

    async def repondre_role(membre, role):
        await cliquer(client, membre, PRESENT)
        await repondre(client, membre, "role", role)
    asyncio.run(scenario())


def test_retire_sur_le_site(client):
    numero = publier(client, questions=[], places=1)

    async def scenario():
        for membre in (1, 2, 3):
            await cliquer(client, membre, PRESENT)
        await finir(client)
        client.mp.clear()
        client.site.definition = {**client.site.definition, "retraits": [{"id": "1", "numero": 10}, {"id": "3", "numero": 11}, {"id": "4", "numero": 12}]}
        await client.rafraichir(numero)
        await finir(client)
        assert sorted(client.mp)[0][0] == 1 and [m for m, _ in client.mp] == [1, 3] and "Tu as été retiré de" in client.mp[0][1]
        assert client.base.statut(numero, 1) is None and client.base.statut(numero, 2) == ATTENTE
        assert len(dans_le_fil(client)) == 1 and dans_le_fil(client)[0].endswith("<@2>")  # la place est proposée
        assert client.base.evenement(numero)["retraits"] == 12
        # Le même retrait ne sert qu'une fois : la personne peut se réinscrire.
        await cliquer(client, 1, PRESENT)
        await finir(client)
        assert client.base.statut(numero, 1) == PRESENT
    asyncio.run(scenario())


def test_absent_garde_ses_reponses_pas_sa_place(client):
    numero = publier(client, **QUOTAS)

    async def scenario():
        await cliquer(client, 1, PRESENT)
        await repondre(client, 1, "role", "tank")
        await cliquer(client, 1, ABSENT)
        await cliquer(client, 2, PRESENT)
        await repondre(client, 2, "role", "tank")
        await cliquer(client, 1, PRESENT)
        await finir(client)
    asyncio.run(scenario())
    assert places(client, numero) == {2: [("tank", True)], 1: [("tank", False)]}


def test_reglage_retire_place_les_incomplets(client):
    numero = publier(client, **QUOTAS)
    asyncio.run(cliquer(client, 1, PRESENT))
    client.base.importer({**client.site.definition, "questions": [], "quotas": None, "places": None})
    assert client.base.statut(numero, 1) == PRESENT


def test_reponse_refusee(client):
    publier(client)

    async def scenario():
        assert "Réponds d'abord" in (await repondre(client, 9, "classe", "mage"))["content"]
        await cliquer(client, 9, PRESENT)
        client.base.changer_etat(client.base.par_message(50)["id"], "annule")
        assert "fermées" in (await repondre(client, 9, "classe", "mage"))["content"]
    asyncio.run(scenario())


def test_questions_changees_sur_le_site_sans_autre_changement(client):
    numero = publier(client, questions=["classe"])
    client.site.definition = {**client.site.definition, "questions": ["faction"]}
    bouton = SimpleNamespace(custom_id="reponses:f")
    message = SimpleNamespace(embeds=[client.embed(client.base.evenement(numero))], components=[SimpleNamespace(children=[bouton])])
    asyncio.run(client.on_raw_message_edit(SimpleNamespace(message_id=50, message=message)))
    assert client.base.reglages(numero)["questions"] == ["faction"]


def test_cinq_menus_au_plus(client):
    evenement = {"titre": "Raid", "message_id": 50}
    for questions in (["classe", "specialisation", "faction", "nombre"], ["classe", "role", "faction", "nombre"]):
        reglages = {"questions": questions, "quotas": {}, "faction": None}
        for perso in ({"place": True}, {"place": True, "classe": "druide"}):
            async def vue(reglages=reglages, perso=perso):
                return formulaire.formulaire(evenement, reglages, [dict(perso) for _ in range(10)], 0)
            texte, montree = asyncio.run(vue())
            assert len(montree.children) == 5 and len(texte) < 2000


# ---- Icônes ----

def test_images_des_icones():
    assert len(set(q.ICONES)) == len(q.ICONES) == 55
    assert {f.stem for f in (RACINE / "public/icones-jeu").glob("*.png")} == set(q.ICONES)


def test_icones_creees_une_fois_puis_affichees(client, monkeypatch):
    monkeypatch.setattr(q, "EMOJIS", {})
    publier(client, questions=["classe", "role"])
    deja, creees = q.ICONES[:50], []

    async def creer(name, image):
        creees.append(name)
        return SimpleNamespace(id=10**18)
    client.fetch_application_emojis = AsyncMock(return_value=[SimpleNamespace(name=n, id=10**17) for n in [*deja, "autre"]])
    client.create_application_emoji = creer
    client.site.image = AsyncMock(return_value=b"png")
    client.site.envoyer_emojis = AsyncMock(return_value=False)
    client.essai_icones = 0

    async def scenario():
        await cliquer(client, 7, PRESENT)
        await repondre(client, 7, "classe", "mage")
        await icones.preparer_icones(client)
        assert not q.EMOJIS and client.essai_icones is not None  # le site n'a pas répondu
        client.site.envoyer_emojis.return_value = True
        await icones.preparer_icones(client)
        await finir(client)
    asyncio.run(scenario())
    assert creees[:5] == q.ICONES[50:] and set(q.EMOJIS) == set(q.ICONES) and client.essai_icones is None
    assert {c.name: c.value for c in affiche(client).fields}["⚔️ DPS (1)"] == f"1️⃣ <:mage:{q.EMOJIS['mage']}> <@7>"

    async def options():
        return [(o.label, o.emoji.id) for o in formulaire.menu("question:specialisation:50:0:mage", "x", formulaire.choix("specialisation", {"classe": "mage"})).item.options]
    assert asyncio.run(options())[0] == ("Arcanes (DPS)", q.EMOJIS["mage_arca"])


# ---- Même carte sur le site ----

def tirer(hasard, questions, place):
    classe = hasard.choice([None, *q.CLASSES.values()])
    brut = {"role": hasard.choice([None, *q.ROLES]), "faction": hasard.choice([None, *q.FACTIONS])}
    if classe:
        brut |= {"classe": classe["id"], "specialisation": hasard.choice([None, *classe["specialisations"]])}
        brut["specialisation"] = brut["specialisation"] and brut["specialisation"]["id"]
    return {**q.lire(questions, brut), "place": place}


@pytest.mark.skipif(not shutil.which("node"), reason="node absent")
@pytest.mark.parametrize("avec_icones", [False, True])
def test_carte_identique_au_site(monkeypatch, avec_icones):
    emojis = {icone: str(10**18 + n) for n, icone in enumerate(q.ICONES)} if avec_icones else {}
    monkeypatch.setattr(q, "EMOJIS", emojis)
    hasard, cas = random.Random(1), []
    for questions in (["role"], ["classe", "role", "nombre"], TOUTES, ["faction"], ["nombre"], ["classe"], ["classe", "specialisation"]):
        for taille in (0, 3, 60):
            for quotas in ({}, {"tank": 2, "soigneur": 0, "dps": None}):
                if quotas and not q.demande_role(questions):
                    continue
                e = {**definition(), "questions": questions, "quotas": quotas or None, "faction": hasard.choice([None, "horde"]),
                     "places": hasard.choice([None, 20]), "description": "é" * hasard.choice([0, 2000]), "textes": {"evenement_aide": "a" * 900}, "emojis": emojis}
                nombre = lambda: hasard.randint(1, 3) if "nombre" in questions else 1  # noqa: E731
                present = {10**18 + i: [tirer(hasard, questions, hasard.choice([True, False, None])) for _ in range(nombre())] for i in range(taille)}
                attente = {10**17 + i: [tirer(hasard, questions, False) for _ in range(nombre())] for i in range(taille // 3)}
                cas.append((e, present, attente, [10**16 + i for i in range(taille)], [10**15 + i for i in range(taille)]))
    code = """
      const { classer, messageEvenement } = await import(process.argv[1]);
      let texte = ""; for await (const bout of process.stdin) texte += bout;
      console.log(JSON.stringify(JSON.parse(texte).map(([e, i]) => messageEvenement(e, classer(e, i)))));"""
    entree = [[e, {"present": [{"id": str(i), "personnages": p} for i, p in present.items()],
                   "attente": [{"id": str(i), "personnages": p} for i, p in attente.items()],
                   "incomplet": [{"id": str(i)} for i in incomplet], "absent": [{"id": str(i)} for i in absent]}]
              for e, present, attente, incomplet, absent in cas]
    sortie = subprocess.run(["node", "--input-type=module", "-e", code, str(RACINE / "netlify/functions/_lib/evenements.mjs")],
                            input=json.dumps(entree), capture_output=True, text=True, check=True).stdout
    for (e, present, attente, incomplet, absent), site in zip(cas, json.loads(sortie)):
        inscrits = {PRESENT: [(i, "") for i in present], ATTENTE: [(i, "") for i in attente],
                    INCOMPLET: [(i, "") for i in incomplet], ABSENT: [(i, "") for i in absent]}
        embed = module.fabriquer_embed(e, inscrits, e["textes"], e, {**present, **attente})
        assert module.signature(module.discord.Embed.from_dict(site["embeds"][0])) == module.signature(embed)
        assert [c["inline"] for c in site["embeds"][0]["fields"]] == [c.inline for c in embed.fields]
        assert all(len(c.value.encode("utf-16-le")) // 2 <= 1024 for c in embed.fields)
        assert len(str(embed.title).encode("utf-16-le")) // 2 + sum(
            len(t.encode("utf-16-le")) // 2 for t in [embed.description or "", embed.footer.text, *[c.name + c.value for c in embed.fields]]) <= 6000

        async def composants(questions=e["questions"]):
            return module.Inscription(questions).to_components()
        cles = ("custom_id", "label", "style")
        assert [[b[c] for c in cles] for b in site["components"][0]["components"]] == \
            [[b[c] for c in cles] for b in asyncio.run(composants())[0]["components"]]
