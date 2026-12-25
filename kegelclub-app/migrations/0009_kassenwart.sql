-- cash: Wer diesen Status hat, prüft gemeldete Zahlungen und bucht Zahlungen.
ALTER TABLE statuses ADD COLUMN cash INTEGER NOT NULL DEFAULT 0;
UPDATE statuses SET cash = 1 WHERE name = 'Kassenwart';
-- Von Mitgliedern gemeldete Zahlungen. Erst die Bestätigung legt eine Buchung an.
CREATE TABLE payments (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members (id),
  cents INTEGER NOT NULL CHECK (cents > 0),
  date TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT 'offen' CHECK (state IN ('offen', 'bestaetigt', 'abgelehnt')),
  reason TEXT NOT NULL DEFAULT '',
  checked_by TEXT REFERENCES members (id),
  checked_at TEXT
);
-- Je Mitglied höchstens eine offene Meldung.
CREATE UNIQUE INDEX payments_open ON payments (member_id) WHERE state = 'offen';
