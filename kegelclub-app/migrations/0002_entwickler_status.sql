-- Der Besitzer ist genau eine Person. Nur er kommt in den Entwicklerbereich.
ALTER TABLE club ADD COLUMN owner_id TEXT;
-- Kurzfassung der Satzung, eine Regel je Zeile im Format "Titel: Text".
ALTER TABLE club ADD COLUMN info TEXT NOT NULL DEFAULT '';
ALTER TABLE club ADD COLUMN dev_salt TEXT;
ALTER TABLE club ADD COLUMN dev_hash TEXT;
ALTER TABLE club ADD COLUMN dev_fails INTEGER NOT NULL DEFAULT 0;
ALTER TABLE club ADD COLUMN dev_lock INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sessions ADD COLUMN dev_until INTEGER NOT NULL DEFAULT 0;
CREATE TABLE statuses (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  color INTEGER NOT NULL DEFAULT 0
);
ALTER TABLE members ADD COLUMN status_id TEXT REFERENCES statuses (id);
-- Wer zahlt: "einer" (der Verursacher), "andere" (alle außer ihm) oder "alle".
ALTER TABLE penalties ADD COLUMN scope TEXT NOT NULL DEFAULT 'einer';
-- Bei Strafen für andere: wer geworfen hat und welche Buchungen zu einem Wurf gehören.
ALTER TABLE entries ADD COLUMN cause_id TEXT REFERENCES members (id);
ALTER TABLE entries ADD COLUMN group_id TEXT;
UPDATE club SET owner_id = (SELECT id FROM members WHERE role = 'admin' ORDER BY rowid LIMIT 1);
