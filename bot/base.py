"""Stockage des évènements et des inscriptions, dans un fichier SQLite."""
import sqlite3

PRESENT, PEUT_ETRE, ABSENT = "present", "peut_etre", "absent"
STATUTS = (PRESENT, PEUT_ETRE, ABSENT)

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
  a_synchroniser INTEGER NOT NULL DEFAULT 1
);
-- Une seule ligne par personne et par évènement.
CREATE TABLE IF NOT EXISTS inscriptions (
  evenement_id INTEGER NOT NULL REFERENCES evenements(id) ON DELETE CASCADE,
  membre_id INTEGER NOT NULL,
  statut TEXT NOT NULL CHECK (statut IN ('present', 'peut_etre', 'absent')),
  nom TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (evenement_id, membre_id)
);
"""
# Colonnes ajoutées depuis la première version.
# a_envoyer : titre, description, date ou état changés ici, à imposer au site.
# a_synchroniser : il y a quelque chose à envoyer au site, inscriptions comprises.
AJOUTS = {
    "evenements": {"a_envoyer": "INTEGER NOT NULL DEFAULT 1", "a_synchroniser": "INTEGER NOT NULL DEFAULT 1"},
    "inscriptions": {"nom": "TEXT NOT NULL DEFAULT ''"},
}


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

    def creer(self, serveur_id, salon_id, createur_id, titre, description, debut):
        return self.db.execute(
            "INSERT INTO evenements (serveur_id, salon_id, createur_id, titre, description, debut)"
            " VALUES (?, ?, ?, ?, ?, ?)",
            (serveur_id, salon_id, createur_id, titre, description, debut),
        ).lastrowid

    def lier_message(self, evenement_id, message_id):
        self.db.execute("UPDATE evenements SET message_id = ? WHERE id = ?", (message_id, evenement_id))

    def supprimer(self, evenement_id):
        self.db.execute("DELETE FROM evenements WHERE id = ?", (evenement_id,))

    def modifier(self, evenement_id, titre, description, debut):
        self.db.execute(
            "UPDATE evenements SET titre = ?, description = ?, debut = ?, a_envoyer = 1, a_synchroniser = 1"
            " WHERE id = ?",
            (titre, description, debut, evenement_id),
        )

    def changer_etat(self, evenement_id, etat):
        self.db.execute(
            "UPDATE evenements SET etat = ?, a_envoyer = 1, a_synchroniser = 1 WHERE id = ?", (etat, evenement_id)
        )

    def importer(self, d):
        """Ajoute un évènement créé sur le site, ou reprend ses changements. Renvoie True si quelque chose a changé."""
        actuel = self.par_message(int(d["message"]))
        if not actuel:
            self.db.execute(
                "INSERT INTO evenements (serveur_id, salon_id, message_id, createur_id, titre, description, debut,"
                " etat, a_envoyer, a_synchroniser) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)",
                (int(d["serveur"]), int(d["salon"]), int(d["message"]), int(d["createur"]),
                 d["titre"], d["description"], d["debut"], d["etat"]),
            )
            return True
        # Un changement fait ici et pas encore envoyé passe avant ; un évènement fermé ne rouvre pas.
        if actuel["a_envoyer"] or actuel["etat"] != "ouvert":
            return False
        champs = ("titre", "description", "debut", "etat")
        if all(actuel[c] == d[c] for c in champs):
            return False
        self.db.execute(
            "UPDATE evenements SET titre = ?, description = ?, debut = ?, etat = ? WHERE id = ?",
            (*(d[c] for c in champs), actuel["id"]),
        )
        return True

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

    def basculer(self, evenement_id, membre_id, statut, nom=""):
        """Enregistre la réponse d'un membre. Choisir deux fois la même réponse la retire."""
        retire = self.db.execute(
            "DELETE FROM inscriptions WHERE evenement_id = ? AND membre_id = ? AND statut = ?",
            (evenement_id, membre_id, statut),
        ).rowcount
        if not retire:
            self.db.execute(
                "INSERT INTO inscriptions (evenement_id, membre_id, statut, nom) VALUES (?, ?, ?, ?)"
                " ON CONFLICT (evenement_id, membre_id) DO UPDATE SET statut = excluded.statut, nom = excluded.nom",
                (evenement_id, membre_id, statut, nom),
            )
        self.db.execute("UPDATE evenements SET a_synchroniser = 1 WHERE id = ?", (evenement_id,))

    def inscrits(self, evenement_id):
        """{statut: [(id, nom), …]}, dans l'ordre d'inscription."""
        resultat = {s: [] for s in STATUTS}
        for ligne in self.db.execute(
            "SELECT membre_id, statut, nom FROM inscriptions WHERE evenement_id = ? ORDER BY rowid", (evenement_id,)
        ):
            resultat[ligne["statut"]].append((ligne["membre_id"], ligne["nom"]))
        return resultat
