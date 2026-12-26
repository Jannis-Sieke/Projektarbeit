-- Essensliste je Termin: Jeder trägt nur das eigene Gericht ein.
CREATE TABLE meals (
  event_id TEXT NOT NULL REFERENCES events (id),
  member_id TEXT NOT NULL REFERENCES members (id),
  dish TEXT NOT NULL,
  PRIMARY KEY (event_id, member_id)
) WITHOUT ROWID;
-- meals: Wer diesen Status hat, bekommt den Knopf zum Kopieren der Liste.
ALTER TABLE statuses ADD COLUMN meals INTEGER NOT NULL DEFAULT 0;
UPDATE statuses SET meals = 1 WHERE name = 'Vorstand';
-- "Unsicher" gibt es nicht mehr. Wer so geantwortet hat, wird wieder gefragt.
DELETE FROM rsvps WHERE status = 'offen';
