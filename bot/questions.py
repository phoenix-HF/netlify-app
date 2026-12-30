"""Paramétrage avancé d'un évènement : questions posées aux inscrits, places par rôle, faction. Il se règle sur le site.

Un inscrit vient avec un ou plusieurs personnages, et chacun prend une place : {classe, specialisation, role, faction, place}.
place : True quand il l'a, False en liste d'attente, None tant que son rôle manque pour lui en chercher une.
Les choix possibles sont dans questions.json. Mêmes règles et mêmes textes que netlify/functions/_lib/questions.mjs.
"""
import json
from pathlib import Path

FICHE = json.loads((Path(__file__).parent / "questions.json").read_text("utf-8"))
ORDRE = ("classe", "specialisation", "role", "faction", "nombre")


def par_id(liste):
    return {element["id"]: element for element in liste}


ROLES, FACTIONS, CLASSES = (par_id(FICHE[cle]) for cle in ("roles", "factions", "classes"))
PERSONNAGES_MAX = FICHE["personnages_max"]
# Une icône est une image de public/icones-jeu sur le site, et un emoji de l'application dans Discord.
ICONES = [e["icone"] for e in [*FACTIONS.values(), *CLASSES.values(), *(s for c in CLASSES.values() for s in c["specialisations"])]]
EMOJIS = {}  # {icône: ID de l'emoji}, rempli par icones.py. Vide : les textes restent sans icône.


def emoji(icone):
    return f"<:{icone}:{EMOJIS[icone]}>" if icone in EMOJIS else ""


def codes(questions):
    """« cs » pour classe et spécialisation : écrit dans le bouton « Mes réponses », il dit au bot si le site a changé les questions."""
    return "".join(question[0] for question in ORDRE if question in questions)


def demande_role(questions):
    return "role" in questions or "specialisation" in questions


def specialisations(perso):
    return par_id(CLASSES[perso["classe"]]["specialisations"]) if perso.get("classe") in CLASSES else {}


def roles_possibles(perso):
    """Une spécialisation donne le rôle ; une classe en laisse un ou plusieurs."""
    choix = specialisations(perso)
    if perso.get("specialisation") in choix:
        return [choix[perso["specialisation"]]["role"]]
    roles = {s["role"] for s in choix.values()} or set(ROLES)
    return [role for role in ROLES if role in roles]


def lire(questions, brut):
    """Les réponses valables d'un personnage aux questions de l'évènement, avec le rôle quand il se déduit du reste."""
    r = {}
    if {"classe", "specialisation"} & set(questions) and brut.get("classe") in CLASSES:
        r["classe"] = brut["classe"]
        if "specialisation" in questions and brut.get("specialisation") in specialisations(r):
            r["specialisation"] = brut["specialisation"]
    if demande_role(questions):
        roles = roles_possibles(r)
        if len(roles) == 1:
            r["role"] = roles[0]
        elif "specialisation" not in questions and brut.get("role") in roles:
            r["role"] = brut["role"]
    if "faction" in questions and brut.get("faction") in FACTIONS:
        r["faction"] = brut["faction"]
    return r


def manque(questions, perso):
    """True s'il reste une question sans réponse pour ce personnage. Le nombre de personnages vaut 1 d'office."""
    return any(question not in perso for question in questions if question != "nombre")


def icone(perso):
    """L'emoji de sa spécialisation, sinon de sa classe."""
    return emoji((specialisations(perso).get(perso.get("specialisation")) or CLASSES.get(perso.get("classe")) or {}).get("icone"))


def decrire(perso, sauf=()):
    """« 🛡️ Paladin Protection, Horde ». sauf : « role » ou « faction », déjà dit par le titre d'une colonne."""
    classe, role = CLASSES.get(perso.get("classe")), None if "role" in sauf else ROLES.get(perso.get("role"))
    faction = None if "faction" in sauf else FACTIONS.get(perso.get("faction"))
    if classe:
        specialisation = specialisations(perso).get(perso.get("specialisation"))
        qui = classe["nom"] + (f" {specialisation['nom']}" if specialisation else "")
    else:
        qui = role["nom"] if role else ""
    return " ".join(filter(None, [role and role["emoji"], ", ".join(filter(None, [qui, faction and faction["nom"]]))]))


def au_pluriel(n, mot):
    return f"{n} {mot}{'s' if n > 1 else ''}"


def ligne(membre_id, persos, sauf=()):
    """Un inscrit sur la carte, du plus complet au plus court : les icônes de ses réponses devant son nom, la première seulement, le nom seul."""
    nom = f"<@{membre_id}>"
    avec_nombre = nom + (f" ×{len(persos)}" if len(persos) > 1 else "")
    textes = [decrire(p, sauf) for p in persos]
    roles = ["" if "role" in sauf or not p.get("role") else ROLES[p["role"]]["emoji"] for p in persos]
    if not EMOJIS:
        court = " ".join(filter(None, [*roles, avec_nombre]))
        return f"{nom} {' + '.join(t or '?' for t in textes)}" if any(textes) else avec_nombre, court, nom
    versions = []
    for combien in (2, 1):
        icones = [[icone(p), "" if "faction" in sauf or not p.get("faction") else emoji(FACTIONS[p["faction"]]["icone"])] for p in persos]
        icones = [" ".join([i for i in siennes if i][:combien]) for siennes in icones]
        versions.append(" ".join(filter(None, [*(role + i for role, i in zip(roles, icones)), avec_nombre])))
    return (*versions, nom)


def tableau(reglages, inscrits, personnages):
    """Ce que montre la carte d'un évènement : { compte, present, colonnes, sans_reponse, attente }.

    reglages : { places, questions, quotas }. inscrits : {statut: [id…]}. personnages : {id: [personnage…]}.
    compte : « 12/15 », en personnages. colonnes : une par rôle si l'évènement le demande, sinon une par faction, sinon None.
    sans_reponse : ceux qui ont une place sans avoir dit leur colonne. Pour le rôle, seuls les organisateurs peuvent y être.
    Une colonne ou un groupe est { nom, compte, lignes }, voir ligne().
    """
    questions, quotas, places = reglages["questions"], reglages["quotas"] or {}, reglages["places"]
    assis = [(i, [p for p in personnages.get(i, []) if p["place"]]) for i in inscrits["present"]]
    question, groupes = ("role", ROLES) if demande_role(questions) else ("faction", FACTIONS) if "faction" in questions else (None, {})

    def compter(n, maximum):
        return str(n) if maximum is None else f"{n}/{maximum}"

    def lignes(valeur):
        return [ligne(i, [p], [question]) for i, siens in assis for p in siens if p.get(question) == valeur]

    colonnes = []
    for valeur, groupe in groupes.items():
        siennes, maximum = lignes(valeur), quotas.get(valeur)
        if siennes or maximum != 0:
            symbole = groupe.get("emoji") or emoji(groupe["icone"])
            colonnes.append({"nom": f"{symbole} {groupe['nom']}".strip(), "compte": compter(len(siennes), maximum), "lignes": siennes})
    sans_reponse = lignes(None) if question else []
    en_attente = [(i, siens) for i in [*inscrits["attente"], *inscrits["present"]]
                  if (siens := [p for p in personnages.get(i, []) if p["place"] is False])]
    return {
        "compte": compter(sum(len(siens) for _, siens in assis), places or None),
        "present": [ligne(i, siens) for i, siens in assis],
        "colonnes": colonnes or None,
        "sans_reponse": {"nom": "📝 En attente de réponse", "compte": str(len(sans_reponse)), "lignes": sans_reponse},
        "attente": {"nom": "⏳ Liste d'attente", "compte": str(sum(len(siens) for _, siens in en_attente)),
                    "lignes": [ligne(i, siens) for i, siens in en_attente]},
    }
