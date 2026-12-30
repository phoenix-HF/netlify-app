"""Lecture des dates et heures tapées en français."""
import re
from datetime import datetime, timedelta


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
