CREATE TABLE club (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT NOT NULL,
  dues_cents INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE members (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'pflege', 'mitglied')),
  active INTEGER NOT NULL DEFAULT 1,
  joined TEXT NOT NULL,
  code_hash TEXT UNIQUE
);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members (id),
  expires INTEGER NOT NULL
);
CREATE TABLE penalties (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  cents INTEGER NOT NULL CHECK (cents > 0),
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('kegeln', 'tour', 'sonstiges')),
  starts_at TEXT NOT NULL,
  place TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  cancelled INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE rsvps (
  event_id TEXT NOT NULL REFERENCES events (id),
  member_id TEXT NOT NULL REFERENCES members (id),
  status TEXT NOT NULL CHECK (status IN ('ja', 'nein', 'offen')),
  PRIMARY KEY (event_id, member_id)
);
-- Ein Kassenbuch für alles. Beträge sind immer positive ganze Cent,
-- die Richtung ergibt sich aus "kind". Gelöschtes wird nur storniert.
CREATE TABLE entries (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('strafe', 'beitrag', 'zahlung', 'einnahme', 'ausgabe')),
  member_id TEXT REFERENCES members (id),
  event_id TEXT REFERENCES events (id),
  penalty_id TEXT REFERENCES penalties (id),
  label TEXT NOT NULL,
  qty INTEGER NOT NULL DEFAULT 1 CHECK (qty > 0),
  cents INTEGER NOT NULL CHECK (cents > 0),
  date TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES members (id),
  created_at TEXT NOT NULL,
  voided_by TEXT REFERENCES members (id),
  voided_at TEXT,
  CHECK ((kind IN ('strafe', 'beitrag', 'zahlung')) = (member_id IS NOT NULL))
);
