-- claimed: Das Profil ist belegt und steht nicht mehr zur Auswahl. photo: Version des Bilds, leer ohne Bild.
ALTER TABLE members ADD COLUMN claimed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE members ADD COLUMN photo TEXT NOT NULL DEFAULT '';
UPDATE members SET claimed = 1 WHERE id IN (SELECT member_id FROM sessions);
-- Hash des gemeinsamen Club-Codes, mit dem man beim ersten Mal sein Profil auswählt.
ALTER TABLE club ADD COLUMN join_hash TEXT;
CREATE TABLE photos (
  member_id TEXT PRIMARY KEY REFERENCES members (id),
  data TEXT NOT NULL
);
CREATE TABLE scores (
  member_id TEXT PRIMARY KEY REFERENCES members (id),
  best INTEGER NOT NULL
);
