"""Dates et heures en français : lire celles qu'on tape, écrire celles des messages."""
import re
import time
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

FUSEAU = "Europe/Brussels"  # sans réglage du site
JOURS = ("lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche")
MOIS = ("janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre")


def zone(nom):
    """Le fuseau réglé sur le site, ou celui de Bruxelles si ce nom est inconnu ici."""
    try:
        return ZoneInfo(nom or FUSEAU)
    except (ZoneInfoNotFoundError, ValueError):
        return ZoneInfo(FUSEAU)


def ecrire_heure(secondes, fuseau):
    return f"{datetime.fromtimestamp(secondes, zone(fuseau)):%H h %M}"


def ecrire_moment(debut, fin, fuseau):
    """« mercredi 30 décembre 2026, de 17 h 00 à 20 h 00 ».

    En toutes lettres : Discord affiche ses propres horodatages dans la langue de chaque lecteur.
    Même texte que ecrireMoment() dans netlify/functions/_lib/evenements.mjs.
    """
    d = datetime.fromtimestamp(debut, zone(fuseau))
    jour = f"{JOURS[d.weekday()]} {'1er' if d.day == 1 else d.day} {MOIS[d.month - 1]} {d.year}"
    return f"{jour}, de {ecrire_heure(debut, fuseau)} à {ecrire_heure(fin, fuseau)}" if fin else f"{jour} à {ecrire_heure(debut, fuseau)}"


def dans_combien(debut):
    """Pour le rappel, qui part une heure avant, ou plus tard si le bot était éteint."""
    minutes = max(1, round((debut - time.time()) / 60))
    return "dans une heure" if minutes >= 58 else f"dans {minutes} minute{'s' if minutes > 1 else ''}"


def lire_heure(texte):
    h = re.fullmatch(r"(\d{1,2})(?:\s*[h:]\s*(\d{2})?)?", texte.strip().lower())
    if not h:
        raise ValueError("Je ne comprends pas l'heure. Écris-la comme `20h30` ou `20:30`.")
    return int(h[1]), int(h[2] or 0)


def lire_fin(heure, debut):
    """La première fois où il est cette heure après le début, donc le lendemain pour un évènement qui passe minuit."""
    h, m = lire_heure(heure)
    try:
        fin = debut.replace(hour=h, minute=m, second=0)
    except ValueError:
        raise ValueError("Cette heure de fin n'existe pas.") from None
    return fin if fin > debut else fin + timedelta(days=1)


def lire_moment(date, heure, maintenant):
    """« 05/01 » ou « 05/01/2027 », et « 20h30 », « 20:30 » ou « 20h ».

    Sans année, prend la prochaine fois où cette date arrive. `maintenant` porte le fuseau.
    Lève ValueError avec un message à montrer à l'utilisateur.
    """
    d = re.fullmatch(r"(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{4}))?", date.strip())
    if not d:
        raise ValueError("Je ne comprends pas la date. Écris-la comme `05/01` ou `05/01/2027`.")
    h, m = lire_heure(heure)
    jour, mois = int(d[1]), int(d[2])
    annees = [int(d[3])] if d[3] else [maintenant.year, maintenant.year + 1]
    valide = False
    for annee in annees:
        try:
            moment = datetime(annee, mois, jour, h, m, tzinfo=maintenant.tzinfo)
        except ValueError:
            continue
        valide = True
        if moment.timestamp() > maintenant.timestamp():
            return moment
    raise ValueError("Cette date est déjà passée." if valide else "Cette date ou cette heure n'existe pas.")
