"""Stockage des évènements et des inscriptions, dans un fichier SQLite."""
import json
import sqlite3
import time

# « peut_etre » a existé : ces réponses restent dans la base mais ne comptent plus.
PRESENT, ATTENTE, ABSENT = "present", "attente", "absent"
STATUTS = (PRESENT, ATTENTE, ABSENT)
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
  annonce TEXT
);
-- Une seule ligne par personne et par évènement.
CREATE TABLE IF NOT EXISTS inscriptions (
  evenement_id INTEGER NOT NULL REFERENCES evenements(id) ON DELETE CASCADE,
  membre_id INTEGER NOT NULL,
  statut TEXT NOT NULL CHECK (statut IN ('present', 'peut_etre', 'absent')),
  nom TEXT NOT NULL DEFAULT '',
  rang INTEGER,
  attente INTEGER NOT NULL DEFAULT 0,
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
# ordre : numéro du dernier classement du site appliqué ici. rang : place d'un membre dans l'ordre d'inscription.
# fin : vide pour les évènements d'avant l'heure de fin. fil : nom du fil une fois créé, son ID est celui du message.
# rappel : début pour lequel le rappel est déjà parti ; si la date change, un nouveau rappel part.
# annoncees : places libres déjà annoncées à la liste d'attente.
# organisateurs : [[id, nom]…] venus du site, vide si seul le créateur est connu.
# accueil : 1 quand les organisateurs ont été inscrits d'office. role_presente : 1 quand le fil a présenté le rôle.
# fuseau : celui du serveur, réglé sur le site, pour écrire les heures.
# annonce : ce que les inscrits savent, « début/fin » ou « annule ». Différent de l'évènement : ils sont à prévenir.
# attente : 1 pour un « présent » en liste d'attente.
AJOUTS = {
    "evenements": {
        "a_envoyer": "INTEGER NOT NULL DEFAULT 1", "a_synchroniser": "INTEGER NOT NULL DEFAULT 1",
        "places": "INTEGER", "image": "TEXT", "ordre": "INTEGER NOT NULL DEFAULT 0",
        "fin": "INTEGER", "fil": "TEXT", "role_id": "INTEGER", "rappel": "INTEGER",
        "annoncees": "INTEGER NOT NULL DEFAULT 0",
        "annule_le": "INTEGER", "organisateurs": "TEXT", "accueil": "INTEGER NOT NULL DEFAULT 0",
        "role_presente": "INTEGER NOT NULL DEFAULT 0", "fuseau": "TEXT NOT NULL DEFAULT 'Europe/Brussels'", "annonce": "TEXT",
    },
    "inscriptions": {"nom": "TEXT NOT NULL DEFAULT ''", "rang": "INTEGER", "attente": "INTEGER NOT NULL DEFAULT 0"},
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
        """Reprend le maximum, l'image, le fuseau et le classement, qui ne se changent que sur le site."""
        places, image, fuseau = d.get("places"), d.get("image"), d.get("fuseau") or evenement["fuseau"]
        change = (evenement["places"], evenement["image"], evenement["fuseau"]) != (places, image, fuseau)
        if change:
            self.db.execute("UPDATE evenements SET places = ?, image = ?, fuseau = ? WHERE id = ?",
                            (places, image, fuseau, evenement["id"]))
        if d.get("organisateurs") is not None:
            self.noter(evenement["id"], organisateurs=json.dumps([(int(o["id"]), o["nom"]) for o in d["organisateurs"]]))
        ordre = d.get("ordre")
        if ordre and ordre["numero"] > evenement["ordre"]:
            self.classer(evenement["id"], [int(i) for i in ordre["ids"]])
            self.db.execute("UPDATE evenements SET ordre = ? WHERE id = ?", (ordre["numero"], evenement["id"]))
            change = True
        return change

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
        attente = 0
        if statut == PRESENT and avant != PRESENT:
            places = self.evenement(evenement_id)["places"]
            attente = int(bool(places) and len(self.inscrits(evenement_id)[PRESENT]) >= places)
        if avant == statut and not garder:
            self.db.execute("DELETE FROM inscriptions WHERE evenement_id = ? AND membre_id = ?", (evenement_id, membre_id))
        elif avant != statut and not (avant == ATTENTE and attente):  # toujours complet : il garde sa place dans la file
            self.db.execute(
                "INSERT INTO inscriptions (evenement_id, membre_id, statut, nom, rang, attente) VALUES (?, ?, ?, ?, ?, ?)"
                " ON CONFLICT (evenement_id, membre_id) DO UPDATE SET statut = excluded.statut, nom = excluded.nom,"
                " rang = excluded.rang, attente = excluded.attente",
                (evenement_id, membre_id, statut, nom, self.rang_suivant(), attente),
            )
        self.db.execute("UPDATE evenements SET a_synchroniser = 1 WHERE id = ?", (evenement_id,))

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
            "SELECT membre_id, IIF(statut = 'present' AND attente, 'attente', statut) AS statut, nom"
            " FROM inscriptions WHERE evenement_id = ? ORDER BY rang", (evenement_id,)
        ):
            if ligne["statut"] in resultat:
                resultat[ligne["statut"]].append((ligne["membre_id"], ligne["nom"]))
        return resultat
