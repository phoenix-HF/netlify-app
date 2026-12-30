"""Textes des messages : ceux d'origine (messages.json), ou ceux que les admins ont écrits sur le site."""
import json
import re
from pathlib import Path

ORIGINE = {m["id"]: m["texte"] for m in json.loads((Path(__file__).parent / "messages.json").read_text("utf-8"))["messages"]}
MAX = 2000  # caractères d'un message Discord
VARIABLE = re.compile(r"\{([a-z_]+)\}", re.I | re.A)


def remplacer(modele, valeurs):
    """Même règle que remplacer() dans public/textes-commun.js : une ligne dont une variable est vide disparaît."""
    lignes = [ligne for ligne in modele.split("\n")
              if all(valeurs.get(nom.lower(), True) for nom in VARIABLE.findall(ligne))]
    texte = re.sub(r"\n{3,}", "\n\n", "\n".join(lignes)).strip()
    return VARIABLE.sub(lambda m: str(valeurs.get(m[1].lower(), m[0])), texte)


def rediger(cle, textes, valeurs):
    """Le message prêt à envoyer. textes : ceux du serveur, {clé: texte}. S'il n'en reste rien, celui d'origine part."""
    return (remplacer(textes.get(cle) or ORIGINE[cle], valeurs) or remplacer(ORIGINE[cle], valeurs))[:MAX]
