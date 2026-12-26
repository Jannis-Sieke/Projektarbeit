-- "name" ist der Clubname, "real_name" der bürgerliche Name.
ALTER TABLE members ADD COLUMN real_name TEXT NOT NULL DEFAULT '';
