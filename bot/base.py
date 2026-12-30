"""Stockage des évènements et des inscriptions, dans un fichier SQLite."""
import json
import sqlite3
import time

import questions as q

# « peut_etre » a existé : ces réponses restent dans la base mais ne comptent plus.
# INCOMPLET : a répondu « présent », mais n'est pas inscrit tant que son rôle manque.
PRESENT, ATTENTE, INCOMPLET, ABSENT = "present", "attente", "incomplet", "absent"
STATUTS = (PRESENT, ATTENTE, INCOMPLET, ABSENT)
DUREE = 3 * 3600  # pour les évènements d'avant l'heure de fin
AVANCE_RAPPEL = 3600

SCHEMA = """
CREATE TABLE IF NOT EXISTS evenements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  serveur_id INTEGER NOT NULL,
  salon_id INTEGER NOT NULL,
  message_id INTEGER UNIQUE,
  createur_id INTEGER NOT NULL,
  titre TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  debut INTEGER NOT NULL,
  etat TEXT NOT NULL DEFAULT 'ouvert' CHECK (etat IN ('ouvert', 'commence', 'annule')),
  a_envoyer INTEGER NOT NULL DEFAULT 1,
  a_synchroniser INTEGER NOT NULL DEFAULT 1,
  places INTEGER,
  image TEXT,
  ordre INTEGER NOT NULL DEFAULT 0,
  fin INTEGER,
  fil TEXT,
  role_id INTEGER,
  rappel INTEGER,
  annoncees INTEGER NOT NULL DEFAULT 0,
  annule_le INTEGER,
  organisateurs TEXT,
  accueil INTEGER NOT NULL DEFAULT 0,
  role_presente INTEGER NOT NULL DEFAULT 0,
  fuseau TEXT NOT NULL DEFAULT 'Europe/Brussels',
  annonce TEXT,
  questions TEXT NOT NULL DEFAULT '[]',
  quotas TEXT NOT NULL DEFAULT '{}',
  faction TEXT,
  annoncees_roles TEXT NOT NULL DEFAULT '{}'
);
-- Une seule ligne par personne et par évènement.
CREATE TABLE IF NOT EXISTS inscriptions (
  evenement_id INTEGER NOT NULL REFERENCES evenements(id) ON DELETE CASCADE,
  membre_id INTEGER NOT NULL,
  statut TEXT NOT NULL CHECK (statut IN ('present', 'peut_etre', 'absent')),
  nom TEXT NOT NULL DEFAULT '',
  rang INTEGER,
  attente INTEGER NOT NULL DEFAULT 0,
  personnages TEXT NOT NULL DEFAULT '[]',
  PRIMARY KEY (evenement_id, membre_id)
);
-- Textes des messages changés par les admins d'un serveur sur le site, {clé: texte}. Gardés ici si le site ne répond pas.
CREATE TABLE IF NOT EXISTS textes (
  serveur_id INTEGER PRIMARY KEY,
  textes TEXT NOT NULL
);
-- Qui a reçu le rôle de l'évènement dans Discord.
CREATE TABLE IF NOT EXISTS roles_donnes (
  evenement_id INTEGER NOT NULL REFERENCES evenements(id) ON DELETE CASCADE,
  membre_id INTEGER NOT NULL,
  PRIMARY KEY (evenement_id, membre_id)
);
"""
# Colonnes ajoutées depuis la première version.
# a_envoyer : titre, description, date ou état changés ici, à imposer au site.
# a_synchroniser : il y a quelque chose à envoyer au site, inscriptions comprises.
# places (vide : sans limite), image et ordre viennent du site, seul endroit où ils se règlent.
# ordre : numéro du dernier classement du site appliqué ici. retraits : celui de la dernière personne retirée sur le site. rang : place d'un membre dans l'ordre d'inscription.
# fin : vide pour les évènements d'avant l'heure de fin. fil : nom du fil une fois créé, son ID est celui du message.
# rappel : début pour lequel le rappel est déjà parti ; si la date change, un nouveau rappel part.
# annoncees : places libres déjà annoncées à la liste d'attente.
# organisateurs : [[id, nom]…] venus du site, vide si seul le créateur est connu.
# accueil : 1 quand les organisateurs ont été inscrits d'office. role_presente : 1 quand le fil a présenté le rôle.
# fuseau : celui du serveur, réglé sur le site, pour écrire les heures.
# annonce : ce que les inscrits savent, « début/fin » ou « annule ». Différent de l'évènement : ils sont à prévenir.
# questions, quotas ({rôle: places}) et faction : le paramétrage avancé, réglé sur le site. annoncees_roles : comme annoncees, par rôle.
# attente : 1 pour un « présent » en liste d'attente, 2 s'il lui manque son rôle ; il se déduit des places de ses personnages.
# personnages : ceux avec qui il vient, voir questions.py. Vide pour les inscriptions d'avant : il en a un.
AJOUTS = {
    "evenements": {
        "a_envoyer": "INTEGER NOT NULL DEFAULT 1", "a_synchroniser": "INTEGER NOT NULL DEFAULT 1",
        "places": "INTEGER", "image": "TEXT", "ordre": "INTEGER NOT NULL DEFAULT 0",
        "fin": "INTEGER", "fil": "TEXT", "role_id": "INTEGER", "rappel": "INTEGER",
        "annoncees": "INTEGER NOT NULL DEFAULT 0",
        "annule_le": "INTEGER", "organisateurs": "TEXT", "accueil": "INTEGER NOT NULL DEFAULT 0",
        "role_presente": "INTEGER NOT NULL DEFAULT 0", "fuseau": "TEXT NOT NULL DEFAULT 'Europe/Brussels'", "annonce": "TEXT",
        "questions": "TEXT NOT NULL DEFAULT '[]'", "quotas": "TEXT NOT NULL DEFAULT '{}'", "faction": "TEXT",
        "annoncees_roles": "TEXT NOT NULL DEFAULT '{}'", "retraits": "INTEGER NOT NULL DEFAULT 0",
    },
    "inscriptions": {"nom": "TEXT NOT NULL DEFAULT ''", "rang": "INTEGER", "attente": "INTEGER NOT NULL DEFAULT 0",
                     "personnages": "TEXT NOT NULL DEFAULT '[]'"},
}


def fin_de(evenement):
    return evenement["fin"] or evenement["debut"] + DUREE


def rappel_inutile(debut):
    """Publié moins d'une heure avant : pas de rappel, la date est déjà sous les yeux de ceux qui s'inscrivent."""
    return debut if debut - time.time() <= AVANCE_RAPPEL else None


ANNONCE = "IIF(etat = 'annule', 'annule', debut || '/' || IFNULL(fin, ''))"


class Base:
    def __init__(self, chemin):
        self.db = sqlite3.connect(chemin, isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.a_prevenir = {}  # {évènement: [membres retirés sur le site]}
        self.a_relancer = {}  # {évènement: [membres qui ne sont plus inscrits, faute de rôle]}
        self.db.execute("PRAGMA foreign_keys = ON")
        self.db.executescript(SCHEMA)
        for table, colonnes in AJOUTS.items():
            presentes = {c["name"] for c in self.db.execute(f"PRAGMA table_info({table})")}
            for nom, definition in colonnes.items():
                if nom not in presentes:
                    self.db.execute(f"ALTER TABLE {table} ADD COLUMN {nom} {definition}")
                    if nom == "attente":
                        self.reprendre_attente()
                    if nom in ("accueil", "role_presente"):  # fil ou rôle créé par la version 3 : trop tard
                        self.db.execute(f"UPDATE evenements SET {nom} = 1 WHERE fil IS NOT NULL OR role_id IS NOT NULL")
        self.db.execute("UPDATE inscriptions SET rang = rowid WHERE rang IS NULL")
        self.db.execute(f"UPDATE evenements SET annonce = {ANNONCE} WHERE annonce IS NULL")

    def reprendre_attente(self):
        """Avant cette colonne, les présents au-delà du maximum étaient en liste d'attente."""
        self.db.execute("UPDATE inscriptions SET rang = rowid WHERE rang IS NULL")
        self.db.execute("""
            UPDATE inscriptions SET attente = 1 WHERE statut = 'present' AND (
              SELECT COUNT(*) FROM inscriptions a WHERE a.evenement_id = inscriptions.evenement_id
              AND a.statut = 'present' AND a.rang < inscriptions.rang
            ) >= (SELECT places FROM evenements WHERE id = inscriptions.evenement_id)""")

    def creer(self, serveur_id, salon_id, createur_id, titre, description, debut, fin=None):
        return self.db.execute(
            "INSERT INTO evenements (serveur_id, salon_id, createur_id, titre, description, debut, fin, rappel, annonce)"
            " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (serveur_id, salon_id, createur_id, titre, description, debut, fin, rappel_inutile(debut), f"{debut}/{fin or ''}"),
        ).lastrowid

    def lier_message(self, evenement_id, message_id):
        self.db.execute("UPDATE evenements SET message_id = ? WHERE id = ?", (message_id, evenement_id))

    def supprimer(self, evenement_id):
        self.db.execute("DELETE FROM evenements WHERE id = ?", (evenement_id,))

    def modifier(self, evenement_id, titre, description, debut, fin=None):
        self.db.execute(
            "UPDATE evenements SET titre = ?, description = ?, debut = ?, fin = ?, a_envoyer = 1, a_synchroniser = 1"
            " WHERE id = ?",
            (titre, description, debut, fin, evenement_id),
        )

    def changer_etat(self, evenement_id, etat):
        self.db.execute(
            "UPDATE evenements SET etat = ?, a_envoyer = 1, a_synchroniser = 1 WHERE id = ?", (etat, evenement_id)
        )

    def textes(self, serveur_id):
        ligne = self.db.execute("SELECT textes FROM textes WHERE serveur_id = ?", (serveur_id,)).fetchone()
        return json.loads(ligne["textes"]) if ligne else {}

    def garder_textes(self, d):
        """Reprend les textes du serveur, joints à chaque évènement du site."""
        if isinstance(d.get("textes"), dict):
            self.db.execute("INSERT INTO textes (serveur_id, textes) VALUES (?, ?)"
                            " ON CONFLICT (serveur_id) DO UPDATE SET textes = excluded.textes",
                            (int(d["serveur"]), json.dumps(d["textes"])))

    def importer(self, d):
        """Ajoute un évènement créé sur le site, ou reprend ses changements. Renvoie True si quelque chose a changé."""
        self.garder_textes(d)
        actuel = self.par_message(int(d["message"]))
        if not actuel:
            self.db.execute(
                "INSERT INTO evenements (serveur_id, salon_id, message_id, createur_id, titre, description, debut,"
                " etat, fin, rappel, a_envoyer, a_synchroniser) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0)",
                (int(d["serveur"]), int(d["salon"]), int(d["message"]), int(d["createur"]),
                 d["titre"], d["description"], d["debut"], d["etat"], d.get("fin"), rappel_inutile(d["debut"])),
            )
            self.reprendre_reglages(self.par_message(int(d["message"])), d)
            self.db.execute(f"UPDATE evenements SET annonce = {ANNONCE} WHERE message_id = ?", (int(d["message"]),))
            return True
        change = self.reprendre_reglages(actuel, d)
        # Un changement fait ici et pas encore envoyé passe avant ; un évènement fermé ne rouvre pas.
        if actuel["a_envoyer"] or actuel["etat"] != "ouvert":
            return change
        champs = ("titre", "description", "debut", "etat", "fin")
        if all(actuel[c] == d.get(c) for c in champs):
            return change
        self.db.execute(
            "UPDATE evenements SET titre = ?, description = ?, debut = ?, etat = ?, fin = ? WHERE id = ?",
            (*(d.get(c) for c in champs), actuel["id"]),
        )
        return True

    def reprendre_reglages(self, evenement, d):
        """Reprend le maximum, l'image, le fuseau, le paramétrage avancé et le classement, qui ne se changent que sur le site."""
        reglages = {
            "places": d.get("places"), "image": d.get("image"), "fuseau": d.get("fuseau") or evenement["fuseau"],
            "faction": d.get("faction"), "questions": json.dumps(d.get("questions") or []), "quotas": json.dumps(d.get("quotas") or {}),
        }
        change = any(evenement[colonne] != valeur for colonne, valeur in reglages.items())
        if change:
            self.noter(evenement["id"], **reglages)
        if d.get("organisateurs") is not None:
            self.noter(evenement["id"], organisateurs=json.dumps([(int(o["id"]), o["nom"]) for o in d["organisateurs"]]))
        for retrait in d.get("retraits") or []:
            if retrait["numero"] > evenement["retraits"]:
                change = True
                self.retirer(evenement["id"], int(retrait["id"]))
                self.noter(evenement["id"], retraits=retrait["numero"])
        change = self.ajuster(evenement["id"]) or change
        ordre = d.get("ordre")
        if ordre and ordre["numero"] > evenement["ordre"]:
            self.classer(evenement["id"], [int(i) for i in ordre["ids"]])
            self.db.execute("UPDATE evenements SET ordre = ? WHERE id = ?", (ordre["numero"], evenement["id"]))
            change = True
        return change

    def retirer(self, evenement_id, membre_id):
        """Un organisateur l'a retiré sur le site. Rien ne l'empêche de répondre à nouveau."""
        if self.db.execute("DELETE FROM inscriptions WHERE evenement_id = ? AND membre_id = ? AND statut = 'present'",
                           (evenement_id, membre_id)).rowcount:
            self.a_prevenir.setdefault(evenement_id, []).append(membre_id)

    def ajuster(self, evenement_id):
        """Applique la règle du rôle après un changement de questions ou d'organisateurs : sans rôle, pas de place, sauf la réserve d'un organisateur.

        Ceux qui perdent leur place sont à relancer (a_relancer). Renvoie True si quelqu'un a changé de situation.
        """
        change = False
        for membre_id, persos in self.personnages(evenement_id).items():
            avant = [p["place"] for p in persos]
            if self.manque_un_role(evenement_id, persos) and membre_id not in self.ids_organisateurs(evenement_id):
                for p in persos:
                    p["place"] = p["place"] if p.get("role") else None
            if None in avant or [p["place"] for p in persos] != avant:
                self.placer(evenement_id, membre_id, persos)
            if [p["place"] for p in persos] != avant:
                change = True
                if self.statut(evenement_id, membre_id) == INCOMPLET:
                    self.a_relancer.setdefault(evenement_id, []).append(membre_id)
        return change

    def manque_un_role(self, evenement_id, persos):
        return q.demande_role(self.reglages(evenement_id)["questions"]) and any(not p.get("role") for p in persos)

    def ids_organisateurs(self, evenement_id):
        return {i for i, _ in self.organisateurs(self.evenement(evenement_id))}

    def classer(self, evenement_id, ids):
        """Remet les présents dans cet ordre. Ceux qui n'y sont pas encore restent à la suite."""
        position = {membre_id: i for i, membre_id in enumerate(ids)}
        presents = [membre_id for membre_id, _ in self.inscrits(evenement_id)[PRESENT]]
        presents.sort(key=lambda membre_id: position.get(membre_id, len(ids)))
        for rang, membre_id in enumerate(presents, self.rang_suivant()):
            self.db.execute("UPDATE inscriptions SET rang = ? WHERE evenement_id = ? AND membre_id = ?",
                            (rang, evenement_id, membre_id))

    def rang_suivant(self):
        return self.db.execute("SELECT COALESCE(MAX(rang), 0) + 1 FROM inscriptions").fetchone()[0]

    def marquer(self, evenement_id, a_envoyer, a_synchroniser):
        self.db.execute(
            "UPDATE evenements SET a_envoyer = ?, a_synchroniser = ? WHERE id = ?",
            (a_envoyer, a_synchroniser, evenement_id),
        )

    def en_attente(self):
        return [ligne["id"] for ligne in self.db.execute(
            "SELECT id FROM evenements WHERE a_synchroniser = 1 AND message_id IS NOT NULL")]

    def evenement(self, evenement_id):
        return self.db.execute("SELECT * FROM evenements WHERE id = ?", (evenement_id,)).fetchone()

    def par_message(self, message_id):
        return self.db.execute("SELECT * FROM evenements WHERE message_id = ?", (message_id,)).fetchone()

    def ouverts(self, serveur_id=None):
        return self.db.execute(
            "SELECT * FROM evenements WHERE etat = 'ouvert' AND message_id IS NOT NULL"
            " AND (? IS NULL OR serveur_id = ?) ORDER BY debut",
            (serveur_id, serveur_id),
        ).fetchall()

    def repondre(self, evenement_id, membre_id, statut, nom="", garder=False):
        """Enregistre la réponse d'un membre. Choisir deux fois la même la retire (sauf garder), en changer met à la suite.

        Complet : « présent » met en liste d'attente. Personne n'en sort seul : il faut répondre « présent »
        de nouveau quand il y a une place.
        """
        avant = self.statut(evenement_id, membre_id)
        ligne = self.db.execute("SELECT personnages FROM inscriptions WHERE evenement_id = ? AND membre_id = ?",
                                (evenement_id, membre_id)).fetchone()
        if avant == statut and not garder:
            self.db.execute("DELETE FROM inscriptions WHERE evenement_id = ? AND membre_id = ?", (evenement_id, membre_id))
        elif statut == PRESENT:
            # Ses réponses données avant un « absent » sont reprises, sans leur place.
            persos = self.personnages(evenement_id).get(membre_id) or [
                {**p, "place": None} for p in json.loads(ligne["personnages"] if ligne else "[]")] or [{"place": None}]
            self.placer(evenement_id, membre_id, persos, nom, reclamer=True)
        elif avant != statut:
            self.ecrire(evenement_id, membre_id, statut, nom, 0, json.loads(ligne["personnages"] if ligne else "[]"), self.rang_suivant())
        self.db.execute("UPDATE evenements SET a_synchroniser = 1 WHERE id = ?", (evenement_id,))

    def ecrire(self, evenement_id, membre_id, statut, nom, attente, persos, rang):
        """nom ou rang vide : l'ancien est gardé."""
        self.db.execute(
            "INSERT INTO inscriptions (evenement_id, membre_id, statut, nom, rang, attente, personnages) VALUES (?, ?, ?, ?, ?, ?, ?)"
            " ON CONFLICT (evenement_id, membre_id) DO UPDATE SET statut = excluded.statut, nom = IIF(excluded.nom = '', nom, excluded.nom),"
            " rang = IFNULL(excluded.rang, rang), attente = excluded.attente, personnages = excluded.personnages",
            (evenement_id, membre_id, statut, nom, rang, attente, json.dumps(persos)))

    # ---- Personnages et places : chaque personnage en prend une ----

    def reglages(self, evenement_id):
        """Le paramétrage avancé, avec le maximum : { places, questions, quotas, faction }."""
        e = self.evenement(evenement_id)
        return {"places": e["places"], "faction": e["faction"], "questions": json.loads(e["questions"]), "quotas": json.loads(e["quotas"])}

    def personnages(self, evenement_id):
        """{membre: [personnage…]} de ceux qui ont répondu « présent », dans l'ordre d'inscription."""
        questions = self.reglages(evenement_id)["questions"]
        resultat = {}
        for ligne in self.db.execute("SELECT membre_id, attente, personnages FROM inscriptions"
                                     " WHERE evenement_id = ? AND statut = 'present' ORDER BY rang", (evenement_id,)):
            # Inscrit avant que le bot connaisse les personnages : il en a un.
            persos = json.loads(ligne["personnages"]) or [{"place": not ligne["attente"]}]
            resultat[ligne["membre_id"]] = [{**q.lire(questions, p), "place": p.get("place")} for p in persos]
        return resultat

    def placer(self, evenement_id, membre_id, persos, nom="", reclamer=False):
        """Donne une place, ou une attente, aux personnages qui n'en ont pas encore, et enregistre le tout.

        reclamer : cherche aussi une place à ceux qui attendaient. Une place prise n'est jamais retirée ici.
        Si le rôle est demandé, un personnage sans rôle n'a ni place ni attente. Seul un organisateur garde alors une place, une seule.
        Elle compte dans le maximum de l'évènement, mais dans aucun rôle : quand il choisit un rôle complet, il passe en attente.
        """
        r, organisateur = self.reglages(evenement_id), membre_id in self.ids_organisateurs(evenement_id)
        prises = [p.get("role") for i, siens in self.personnages(evenement_id).items() if i != membre_id for p in siens if p["place"]]
        prises += [p.get("role") for p in persos if p["place"]]
        for p in persos:
            role = p.get("role")
            if p["place"] or (p["place"] is False and not reclamer):
                continue
            libre = r["places"] is None or len(prises) < r["places"]
            if q.demande_role(r["questions"]) and not role:
                p["place"] = True if organisateur and libre and not any(autre["place"] for autre in persos) else None
            else:
                quota = r["quotas"].get(role)
                p["place"] = libre and (quota is None or prises.count(role) < quota)
            if p["place"]:
                prises.append(role)
        places = [p["place"] for p in persos]
        statut = PRESENT if True in places else ATTENTE if False in places else INCOMPLET
        change = statut != self.statut(evenement_id, membre_id)
        self.ecrire(evenement_id, membre_id, PRESENT, nom, (PRESENT, ATTENTE, INCOMPLET).index(statut), persos,
                    self.rang_suivant() if change else None)

    def noter_reponse(self, evenement_id, membre_id, numero, question, valeur):
        """Enregistre un choix d'un inscrit pour son personnage n° numero, ou le nombre de ses personnages."""
        r, persos = self.reglages(evenement_id), self.personnages(evenement_id)[membre_id]
        if question == "nombre":
            while len(persos) < valeur:
                # Le plus souvent, tous les personnages d'un joueur sont de la même faction.
                persos.append({"place": None, **({"faction": persos[0]["faction"]} if "faction" in persos[0] else {})})
            # Avec moins de personnages, ceux qui n'ont pas de place partent d'abord.
            gardes = sorted(range(len(persos)), key=lambda n: not persos[n]["place"])[:valeur]
            persos = [p for n, p in enumerate(persos) if n in gardes]
        else:
            avant = persos[numero]
            p = {**avant, question: valeur}
            if question == "classe":
                p.pop("specialisation", None)
            p = {**q.lire(r["questions"], p), "place": avant["place"]}
            if p.get("role") != avant.get("role") and (r["quotas"] or not p.get("role")):
                p["place"] = None  # sa place était celle de l'ancien rôle
            persos[numero] = p
        self.placer(evenement_id, membre_id, persos)
        self.db.execute("UPDATE evenements SET a_synchroniser = 1 WHERE id = ?", (evenement_id,))

    def places_libres(self, evenement_id):
        """{rôle: (places libres, [membres qui l'attendent])}, s'il y a des personnes en attente. Le rôle est « » sans places par rôle."""
        r, personnages = self.reglages(evenement_id), self.personnages(evenement_id)
        tous = [(i, p) for i, siens in personnages.items() for p in siens]
        # La place réservée d'un organisateur sans rôle en prend une à tous les rôles.
        restantes = float("inf") if r["places"] is None else max(0, r["places"] - sum(bool(p["place"]) for _, p in tous))
        resultat = {}
        for role in q.ROLES if r["quotas"] else [""]:
            du_role = [(i, p) for i, p in tous if not role or p.get("role") == role]
            attente = [i for i, p in du_role if p["place"] is False]
            maximum = r["quotas"].get(role) if role else r["places"]
            if attente:
                # Sans maximum, il y en a pour tous.
                libres = len(attente) if maximum is None else max(0, maximum - sum(bool(p["place"]) for _, p in du_role))
                libres = min(libres, restantes)
                resultat[role] = (libres, list(dict.fromkeys(attente)))
        return resultat

    def statut(self, evenement_id, membre_id):
        for statut, membres in self.inscrits(evenement_id).items():
            if any(i == membre_id for i, _ in membres):
                return statut
        return None

    def fuseau(self, serveur_id):
        """Le dernier fuseau connu d'un serveur, si le site ne répond pas."""
        ligne = self.db.execute("SELECT fuseau FROM evenements WHERE serveur_id = ? ORDER BY id DESC LIMIT 1", (serveur_id,)).fetchone()
        return ligne and ligne["fuseau"]

    def organisateurs(self, evenement):
        """[(id, nom), …]. Un évènement créé dans Discord n'en a pas d'autre que son créateur."""
        if evenement["organisateurs"] is None:
            return [(evenement["createur_id"], "")]
        return [tuple(o) for o in json.loads(evenement["organisateurs"])]

    def a_suivre(self):
        """Évènements dont le fil et le rôle sont à créer, à tenir à jour ou à nettoyer."""
        return [ligne["id"] for ligne in self.db.execute(
            "SELECT id FROM evenements WHERE message_id IS NOT NULL AND (etat = 'ouvert' OR role_id IS NOT NULL)")]

    def a_rappeler(self):
        maintenant = time.time()
        return [ligne["id"] for ligne in self.db.execute(
            "SELECT id FROM evenements WHERE etat = 'ouvert' AND message_id IS NOT NULL AND debut > ? AND debut <= ?"
            " AND rappel IS NOT debut", (maintenant, maintenant + AVANCE_RAPPEL))]

    def a_annoncer(self):
        """Évènements annulés ou déplacés dont les inscrits ne sont pas encore prévenus."""
        return [ligne["id"] for ligne in self.db.execute(
            f"SELECT id FROM evenements WHERE message_id IS NOT NULL AND etat != 'commence' AND annonce IS NOT {ANNONCE}")]

    def noter(self, evenement_id, **valeurs):
        """Retient ce que le bot a fait pour un évènement : fil, rôle, rappel, etc."""
        for colonne, valeur in valeurs.items():
            self.db.execute(f"UPDATE evenements SET {colonne} = ? WHERE id = ?", (valeur, evenement_id))

    def roles_donnes(self, evenement_id):
        return {ligne["membre_id"] for ligne in self.db.execute(
            "SELECT membre_id FROM roles_donnes WHERE evenement_id = ?", (evenement_id,))}

    def noter_role(self, evenement_id, membre_id, donne):
        self.db.execute("INSERT OR IGNORE INTO roles_donnes (evenement_id, membre_id) VALUES (?, ?)" if donne
                        else "DELETE FROM roles_donnes WHERE evenement_id = ? AND membre_id = ?", (evenement_id, membre_id))

    def inscrits(self, evenement_id):
        """{statut: [(id, nom), …]}, dans l'ordre d'inscription."""
        resultat = {s: [] for s in STATUTS}
        for ligne in self.db.execute(
            "SELECT membre_id, IIF(statut = 'present' AND attente, IIF(attente = 2, 'incomplet', 'attente'), statut) AS statut, nom"
            " FROM inscriptions WHERE evenement_id = ? ORDER BY rang", (evenement_id,)
        ):
            if ligne["statut"] in resultat:
                resultat[ligne["statut"]].append((ligne["membre_id"], ligne["nom"]))
        return resultat
