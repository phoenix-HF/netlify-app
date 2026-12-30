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
  etat TEXT NOT NULL DEFAULT 'ouvert' CHECK (etat IN ('ouvert', 'commence', 'annule'))
);
-- Une seule ligne par personne et par évènement : bouton ou emoji, c'est la même inscription.
CREATE TABLE IF NOT EXISTS inscriptions (
  evenement_id INTEGER NOT NULL REFERENCES evenements(id) ON DELETE CASCADE,
  membre_id INTEGER NOT NULL,
  statut TEXT NOT NULL CHECK (statut IN ('present', 'peut_etre', 'absent')),
  PRIMARY KEY (evenement_id, membre_id)
);
"""


class Base:
    def __init__(self, chemin):
        self.db = sqlite3.connect(chemin, isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA foreign_keys = ON")
        self.db.executescript(SCHEMA)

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
            "UPDATE evenements SET titre = ?, description = ?, debut = ? WHERE id = ?",
            (titre, description, debut, evenement_id),
        )

    def changer_etat(self, evenement_id, etat):
        self.db.execute("UPDATE evenements SET etat = ? WHERE id = ?", (etat, evenement_id))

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

    def inscrire(self, evenement_id, membre_id, statut):
        self.db.execute(
            "INSERT INTO inscriptions VALUES (?, ?, ?)"
            " ON CONFLICT (evenement_id, membre_id) DO UPDATE SET statut = excluded.statut",
            (evenement_id, membre_id, statut),
        )

    def basculer(self, evenement_id, membre_id, statut):
        """Choisir deux fois la même réponse la retire."""
        retire = self.db.execute(
            "DELETE FROM inscriptions WHERE evenement_id = ? AND membre_id = ? AND statut = ?",
            (evenement_id, membre_id, statut),
        ).rowcount
        if not retire:
            self.inscrire(evenement_id, membre_id, statut)

    def inscrits(self, evenement_id):
        resultat = {s: [] for s in STATUTS}
        for ligne in self.db.execute(
            "SELECT membre_id, statut FROM inscriptions WHERE evenement_id = ? ORDER BY rowid", (evenement_id,)
        ):
            resultat[ligne["statut"]].append(ligne["membre_id"])
        return resultat
