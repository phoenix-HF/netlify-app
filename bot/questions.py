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


def decrire(perso, avec_role=True):
    """« 🛡️ Paladin Protection, Horde », avec l'icône de la spécialisation."""
    classe, role = CLASSES.get(perso.get("classe")), ROLES.get(perso.get("role")) if avec_role else None
    if classe:
        specialisation = specialisations(perso).get(perso.get("specialisation"))
        qui = classe["nom"] + (f" {specialisation['nom']}" if specialisation else "")
    else:
        qui = role["nom"] if role else ""
    suite = ", ".join(filter(None, [qui, perso.get("faction") and FACTIONS[perso["faction"]]["nom"]]))
    return " ".join(filter(None, [role and role["emoji"], icone(perso), suite]))


def resumer(persos):
    """Les personnages d'un membre sur une ligne : (texte complet, version courte)."""
    nombre = f"×{len(persos)}" if len(persos) > 1 else ""
    textes = [decrire(p) for p in persos]
    emojis = " ".join(filter(None, [(ROLES[p["role"]]["emoji"] if p.get("role") else "") + icone(p) for p in persos]))
    return " + ".join(t or "?" for t in textes) if any(textes) else nombre, emojis or nombre


def au_pluriel(n, mot):
    return f"{n} {mot}{'s' if n > 1 else ''}"


def bilan(membres, persos):
    """« 9 joueurs, 12 personnages » puis « 5 Horde · 4 Alliance », pour les personnages qui ont une place."""
    if not persos:
        return "Personne"
    factions = [(f"{emoji(f['icone'])} {f['nom']}".strip(), sum(p.get("faction") == f["id"] for p in persos)) for f in FACTIONS.values()]
    joueurs = au_pluriel(membres, "joueur") + (f", {au_pluriel(len(persos), 'personnage')}" if len(persos) > membres else "")
    return "\n".join(filter(None, [joueurs, " · ".join(f"{n} {nom}" for nom, n in factions if n)]))


def tableau(reglages, inscrits, personnages):
    """Ce que montre la carte d'un évènement : { compte, bilan, roles, attente }.

    reglages : { places, questions, quotas }. inscrits : {statut: [id…]}. personnages : {id: [personnage…]}.
    compte : « 12/15 », en personnages. roles : None, ou un groupe par rôle si l'évènement le demande.
    Un groupe est { nom, compte, lignes } ; une ligne est (id, texte complet, texte court).
    """
    questions, quotas, places = reglages["questions"], reglages["quotas"] or {}, reglages["places"]
    assis = [(i, [p for p in personnages.get(i, []) if p["place"]]) for i in inscrits["present"]]
    persos = [p for _, siens in assis for p in siens]

    def compter(n, maximum):
        return str(n) if maximum is None else f"{n}/{maximum}"
    roles = None
    if demande_role(questions):
        roles = []
        for role in [*ROLES, None]:
            lignes = [(i, decrire(p, False), icone(p)) for i, siens in assis for p in siens if p.get("role") == role]
            nom = f"{ROLES[role]['emoji']} {ROLES[role]['nom']}" if role else "❔ Rôle à préciser"
            if lignes or (role and quotas.get(role) != 0):
                roles.append({"nom": nom, "compte": compter(len(lignes), quotas.get(role)), "lignes": lignes})
    en_attente = [(i, siens) for i in [*inscrits["attente"], *inscrits["present"]]
                  if (siens := [p for p in personnages.get(i, []) if p["place"] is False])]
    return {
        "compte": compter(len(persos), places or None),
        "bilan": bilan(sum(bool(siens) for _, siens in assis), persos),
        "present": [(i, *resumer(siens)) for i, siens in assis],
        "roles": roles,
        "attente": {"nom": "⏳ Liste d'attente", "compte": str(sum(len(siens) for _, siens in en_attente)),
                    "lignes": [(i, *resumer(siens)) for i, siens in en_attente]},
    }
