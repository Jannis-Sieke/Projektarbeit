-- Name aus dem PayPal.Me-Link des Clubs, leer ohne PayPal. Ändern darf ihn nur der Besitzer.
ALTER TABLE club ADD COLUMN paypal TEXT NOT NULL DEFAULT '';
