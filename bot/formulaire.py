"""Le formulaire privé des questions d'un évènement : des menus dans un message visible du membre seul.

Chaque choix est enregistré tout de suite, il n'y a rien à valider. Les identifiants des menus portent l'évènement :
ils marchent encore après un redémarrage du bot.
"""
import json

import discord

import questions as q

INVITES = {"classe": "Classe", "specialisation": "Spécialisation", "role": "Rôle", "faction": "Faction"}


async def dire(interaction, texte, **suite):
    """Répond à la personne seule, que la commande ait déjà reçu une réponse ou non."""
    if interaction.response.is_done():
        await interaction.followup.send(texte, ephemeral=True, **suite)
    else:
        await interaction.response.send_message(texte, ephemeral=True, **suite)


def choix(question, perso):
    """[(valeur, nom, émoji)] d'un menu, selon ce qui est déjà répondu pour ce personnage."""
    if question == "classe":
        return [(c["id"], c["nom"], q.emoji(c["icone"])) for c in q.CLASSES.values()]
    if question == "specialisation":
        return [(s["id"], f"{s['nom']} ({q.ROLES[s['role']]['nom']})", q.emoji(s["icone"]) or q.ROLES[s["role"]]["emoji"]) for s in q.specialisations(perso).values()]
    if question == "role":
        return [(i, q.ROLES[i]["nom"], q.ROLES[i]["emoji"]) for i in q.roles_possibles(perso)]
    return [(f["id"], f["nom"], q.emoji(f["icone"])) for f in q.FACTIONS.values()]


def menu(cle, invite, options, choisi=None):
    """options : [(valeur, nom, émoji)]. Vide, le menu est grisé."""
    return Question(discord.ui.Select(
        custom_id=cle, placeholder=invite, disabled=not options,
        options=[discord.SelectOption(label=nom[:100], value=valeur, emoji=emoji or None, default=valeur == choisi)
                 for valeur, nom, emoji in options] or [discord.SelectOption(label="Choisis d'abord la classe", value="-")]))


def nommer(numero, perso):
    """Dans un menu, Discord ne montre pas les emojis du bot écrits dans le texte : l'icône est à part."""
    texte = q.decrire(perso).replace(q.icone(perso) or "\0", "").replace("  ", " ").strip()
    return f"Personnage {numero + 1} : {texte or 'à compléter'}"


def situation(perso, questions, quotas):
    if perso["place"]:
        return "place réservée" + (", à compléter" if q.manque(questions, perso) else "")
    return "liste d'attente" if perso["place"] is False else "rôle à choisir" if quotas else "à compléter"


def formulaire(evenement, reglages, persos, numero):
    """Le texte et les menus à montrer, pour le personnage n° numero.

    Discord accepte cinq menus : le nombre, le personnage à remplir, la classe, la spécialisation ou le rôle, et la faction.
    """
    questions, message_id = reglages["questions"], evenement["message_id"]
    plusieurs = len(persos) > 1
    par_perso = [question for question in q.ORDRE if question in questions and question != "nombre"]
    vue = discord.ui.View(timeout=None)
    if "nombre" in questions:
        vue.add_item(menu(f"question:nombre:{message_id}:{numero}", "Avec combien de personnages viens-tu ?",
                          [(str(n), f"Je viens avec {q.au_pluriel(n, 'personnage')}", None) for n in range(1, q.PERSONNAGES_MAX + 1)],
                          str(len(persos))))
    if plusieurs and par_perso:
        vue.add_item(menu(f"question:personnage:{message_id}:{numero}", "Quel personnage remplir ?",
                          [(str(n), nommer(n, p), q.icone(p)) for n, p in enumerate(persos)], str(numero)))
    perso = persos[numero]
    for question in par_perso:
        if question == "role" and len(q.roles_possibles(perso)) == 1:
            continue  # la classe le donne déjà
        options = choix(question, perso)
        # La classe est dans l'identifiant : un menu de spécialisations resté sur l'ancienne classe est ainsi reconnu.
        cle = f"question:{question}:{message_id}:{numero}" + (f":{perso['classe']}" if question == "specialisation" and options else "")
        invite = INVITES[question] if options else "Spécialisation (choisis d'abord la classe)"
        vue.add_item(menu(cle, invite + (f" (personnage {numero + 1})" if plusieurs else ""), options, perso.get(question)))

    titre, incomplet = discord.utils.escape_markdown(evenement["titre"]), any(q.manque(questions, p) for p in persos)
    lignes = [f"📝 Pour **{titre}**, il me faut encore quelques précisions." if incomplet else f"✅ C'est noté pour **{titre}**."]
    if reglages["faction"]:
        lignes.append(f"Évènement réservé à la faction {q.FACTIONS[reglages['faction']]['nom']}.")
    for n, p in enumerate(persos):
        debut = f"{n + 1}. " if plusieurs else ""
        lignes.append(f"{debut}{q.decrire(p) or 'Personnage'} : {situation(p, questions, reglages['quotas'])}")
    if any(p["place"] is False for p in persos):
        lignes.append("C'est complet pour la liste d'attente : si une place se libère, je te préviens dans le fil de l'évènement."
                      + (" Pour venir avec moins de personnages, change leur nombre : ceux en attente partent d'abord." if plusieurs else ""))
    lignes.append("Chaque choix est enregistré tout de suite. Pour changer plus tard : bouton « Mes réponses ».")
    return "\n".join(lignes), vue


def bouton_reponses(evenement):
    """Le bouton « Mes réponses » à joindre à un message privé, ou None si l'évènement n'a pas de question."""
    questions = json.loads(evenement["questions"])
    if not questions:
        return None
    vue = discord.ui.View(timeout=None)
    vue.add_item(BoutonReponses(q.codes(questions), evenement["message_id"]))
    return vue


def refus(bot, evenement, membre_id):
    """Pourquoi ce membre ne peut pas répondre aux questions, ou None."""
    if not evenement:
        return "Je ne retrouve pas cet évènement. Réessaie dans quelques minutes."
    if not bot.accepte(evenement):
        return "Les inscriptions sont fermées."
    if not bot.base.reglages(evenement["id"])["questions"]:
        return "Il n'y a plus de question pour cet évènement."
    if membre_id not in bot.base.personnages(evenement["id"]):
        return "Réponds d'abord « Présent » sous l'évènement."
    return None


def a_remplir(questions, persos, numero=0):
    """Ce personnage s'il n'est pas complet, sinon le premier qui ne l'est pas, sinon lui."""
    numero = min(numero, len(persos) - 1)
    return next((n for n in [numero, *range(len(persos))] if q.manque(questions, persos[n])), numero)


def contenu(bot, evenement_id, membre_id, numero=None):
    reglages, persos = bot.base.reglages(evenement_id), bot.base.personnages(evenement_id)[membre_id]
    if numero is None:
        numero = a_remplir(reglages["questions"], persos)
    return formulaire(bot.base.evenement(evenement_id), reglages, persos, numero)


async def demander(interaction, evenement_id):
    texte, vue = contenu(interaction.client, evenement_id, interaction.user.id)
    await dire(interaction, texte, view=vue)


class BoutonReponses(discord.ui.DynamicItem[discord.ui.Button], template=r"reponses:(?P<codes>[a-z]+)(?::(?P<message>\d+))?"):
    """« Mes réponses », sous l'évènement ou dans un message privé. Même bouton que messageEvenement() sur le site."""

    def __init__(self, codes, message_id=None):
        cle = f"reponses:{codes}" + (f":{message_id}" if message_id else "")
        super().__init__(discord.ui.Button(label="Mes réponses", emoji="📝", style=discord.ButtonStyle.secondary, custom_id=cle))
        self.message_id = message_id

    @classmethod
    async def from_custom_id(cls, interaction, item, match):
        return cls(match["codes"], int(match["message"] or interaction.message.id))

    async def callback(self, interaction):
        bot = interaction.client
        await interaction.response.defer(ephemeral=True, thinking=True)
        if not bot.base.par_message(self.message_id) and interaction.guild_id:
            await bot.importer(interaction.guild_id, self.message_id)
        evenement = bot.base.par_message(self.message_id)
        if probleme := refus(bot, evenement, interaction.user.id):
            return await dire(interaction, probleme)
        await demander(interaction, evenement["id"])


class Question(discord.ui.DynamicItem[discord.ui.Select],
               template=r"question:(?P<question>[a-z]+):(?P<message>\d+):(?P<numero>\d+)(?::(?P<classe>[a-z-]+))?"):
    """Un menu du formulaire. numero : le personnage montré, à partir de 0."""

    def __init__(self, select, match=None):
        super().__init__(select)
        self.match = match

    @classmethod
    async def from_custom_id(cls, interaction, item, match):
        return cls(item, match)

    async def callback(self, interaction):
        bot, membre_id = interaction.client, interaction.user.id
        evenement = bot.base.par_message(int(self.match["message"]))
        if probleme := refus(bot, evenement, membre_id):
            return await interaction.response.edit_message(content=probleme, view=None)
        evenement_id, question, valeur = evenement["id"], self.match["question"], interaction.data["values"][0]
        questions = bot.base.reglages(evenement_id)["questions"]
        avant, statut = bot.base.personnages(evenement_id)[membre_id], bot.base.statut(evenement_id, membre_id)
        numero = min(int(self.match["numero"]), len(avant) - 1)
        if question == "personnage":
            texte, vue = contenu(bot, evenement_id, membre_id, min(int(valeur), len(avant) - 1))
            return await interaction.response.edit_message(content=texte, view=vue)
        if question == "nombre":
            valeur = int(valeur)
        if question in questions and (question != "specialisation" or self.match["classe"] == avant[numero].get("classe")):
            bot.base.noter_reponse(evenement_id, membre_id, numero, question, valeur)
        apres = bot.base.personnages(evenement_id)[membre_id]
        texte, vue = contenu(bot, evenement_id, membre_id, a_remplir(questions, apres, numero))
        await interaction.response.edit_message(content=texte, view=vue)
        if bot.base.statut(evenement_id, membre_id) != statut:
            bot.suivi.confirmer(interaction, evenement_id, statut)
        # Le message du salon n'est pas refait à chaque menu : seulement si une place change ou si tout est rempli.
        # Un formulaire laissé en route part vers le site à la minute suivante.
        complet = not any(q.manque(questions, p) for p in apres)
        if apres != avant and (complet or [p["place"] for p in apres] != [p["place"] for p in avant]):
            await bot.rafraichir(evenement_id)
