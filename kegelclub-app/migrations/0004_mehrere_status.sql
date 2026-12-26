-- Ein Mitglied kann mehrere Status haben. Die Spalte members.status_id wird nicht mehr benutzt.
CREATE TABLE member_statuses (
  member_id TEXT NOT NULL REFERENCES members (id),
  status_id TEXT NOT NULL REFERENCES statuses (id),
  PRIMARY KEY (member_id, status_id)
);
INSERT INTO member_statuses SELECT id, status_id FROM members WHERE status_id IS NOT NULL;
UPDATE members SET status_id = NULL;
