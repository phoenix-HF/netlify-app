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
  a_synchroniser INTEGER NOT NULL DEFAULT 1,
  places INTEGER,
  image TEXT,
  ordre INTEGER NOT NULL DEFAULT 0
);
-- Une seule ligne par personne et par évènement.
CREATE TABLE IF NOT EXISTS inscriptions (
  evenement_id INTEGER NOT NULL REFERENCES evenements(id) ON DELETE CASCADE,
  membre_id INTEGER NOT NULL,
  statut TEXT NOT NULL CHECK (statut IN ('present', 'peut_etre', 'absent')),
  nom TEXT NOT NULL DEFAULT '',
  rang INTEGER,
  PRIMARY KEY (evenement_id, membre_id)
);
"""
# Colonnes ajoutées depuis la première version.
# a_envoyer : titre, description, date ou état changés ici, à imposer au site.
# a_synchroniser : il y a quelque chose à envoyer au site, inscriptions comprises.
# places (vide : sans limite), image et ordre viennent du site, seul endroit où ils se règlent.
# ordre : numéro du dernier classement du site appliqué ici. rang : place d'un membre dans l'ordre d'inscription.
AJOUTS = {
    "evenements": {
        "a_envoyer": "INTEGER NOT NULL DEFAULT 1", "a_synchroniser": "INTEGER NOT NULL DEFAULT 1",
        "places": "INTEGER", "image": "TEXT", "ordre": "INTEGER NOT NULL DEFAULT 0",
    },
    "inscriptions": {"nom": "TEXT NOT NULL DEFAULT ''", "rang": "INTEGER"},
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
        self.db.execute("UPDATE inscriptions SET rang = rowid WHERE rang IS NULL")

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
            self.reprendre_reglages(self.par_message(int(d["message"])), d)
            return True
        change = self.reprendre_reglages(actuel, d)
        # Un changement fait ici et pas encore envoyé passe avant ; un évènement fermé ne rouvre pas.
        if actuel["a_envoyer"] or actuel["etat"] != "ouvert":
            return change
        champs = ("titre", "description", "debut", "etat")
        if all(actuel[c] == d[c] for c in champs):
            return change
        self.db.execute(
            "UPDATE evenements SET titre = ?, description = ?, debut = ?, etat = ? WHERE id = ?",
            (*(d[c] for c in champs), actuel["id"]),
        )
        return True

    def reprendre_reglages(self, evenement, d):
        """Reprend le maximum, l'image et le classement, qui ne se changent que sur le site."""
        places, image = d.get("places"), d.get("image")
        change = (evenement["places"], evenement["image"]) != (places, image)
        if change:
            self.db.execute("UPDATE evenements SET places = ?, image = ? WHERE id = ?", (places, image, evenement["id"]))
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

    def basculer(self, evenement_id, membre_id, statut, nom=""):
        """Enregistre la réponse d'un membre. Choisir deux fois la même réponse la retire, en changer met à la suite."""
        retire = self.db.execute(
            "DELETE FROM inscriptions WHERE evenement_id = ? AND membre_id = ? AND statut = ?",
            (evenement_id, membre_id, statut),
        ).rowcount
        if not retire:
            self.db.execute(
                "INSERT INTO inscriptions (evenement_id, membre_id, statut, nom, rang) VALUES (?, ?, ?, ?, ?)"
                " ON CONFLICT (evenement_id, membre_id) DO UPDATE SET statut = excluded.statut, nom = excluded.nom,"
                " rang = excluded.rang",
                (evenement_id, membre_id, statut, nom, self.rang_suivant()),
            )
        self.db.execute("UPDATE evenements SET a_synchroniser = 1 WHERE id = ?", (evenement_id,))

    def inscrits(self, evenement_id):
        """{statut: [(id, nom), …]}, dans l'ordre d'inscription."""
        resultat = {s: [] for s in STATUTS}
        for ligne in self.db.execute(
            "SELECT membre_id, statut, nom FROM inscriptions WHERE evenement_id = ? ORDER BY rang", (evenement_id,)
        ):
            resultat[ligne["statut"]].append((ligne["membre_id"], ligne["nom"]))
        return resultat
