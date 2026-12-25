-- Position auf dem Strafenzettel: Zeile der Strafe, Spalte des Mitglieds. 0 heißt: ohne festen Platz.
ALTER TABLE penalties ADD COLUMN slip INTEGER NOT NULL DEFAULT 0;
ALTER TABLE members ADD COLUMN slip INTEGER NOT NULL DEFAULT 0;
