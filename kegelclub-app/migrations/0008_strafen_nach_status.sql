-- fines: Wer diesen Status hat, darf Strafen eintragen und löschen. Außer dem Besitzer darf das sonst niemand.
ALTER TABLE statuses ADD COLUMN fines INTEGER NOT NULL DEFAULT 0;
UPDATE statuses SET fines = 1 WHERE name = 'Schriftführer';
