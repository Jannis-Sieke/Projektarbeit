# Kegelclub-App

Web-App für den Kegelclub: Strafen, Kasse, Termine mit Zusagen und Statistik.
Sie läuft auf iPhone, Android und am Rechner und lässt sich auf den Home-Bildschirm legen.

## Ausprobieren

```bash
npm install
npm run demo        # Entwurf mit erfundenen Daten, ohne Server
```

Mit echtem Server und lokaler Datenbank, in zwei Terminals:

```bash
cp .dev.vars.example .dev.vars   # Einrichtungsschlüssel für lokal: nur-lokal
npm run db:local
npm run build && npm run dev:api # Server auf Port 8787
npm run dev                      # Oberfläche mit Live-Neuladen
```

Tests: `npm test`

## Veröffentlichen (Cloudflare)

Du brauchst ein Cloudflare-Konto. Für einen Club sollte der kostenlose Tarif reichen.

1. `npx wrangler login`
2. `npx wrangler d1 create kegelclub --jurisdiction eu` (Daten bleiben in der EU) und die ausgegebene `database_id` in `wrangler.jsonc` eintragen
3. `npm run deploy` (scheitert der Datei-Upload mit 401, stattdessen `npm run deploy:embed`)
4. `npx wrangler secret put SETUP_KEY` und einen langen, zufälligen Schlüssel eingeben
5. Die angezeigte Adresse öffnen, Club mit dem Schlüssel anlegen, dich als Besitzer anmelden
6. Unter „Club“ den Entwicklerbereich öffnen, Passwort festlegen und unter „System“ die Clubdaten importieren
7. `npx wrangler secret delete SETUP_KEY`, denn der Schlüssel wird danach nicht mehr gebraucht
8. Unter „Club“ und „Mitglieder einladen“ den Club-Link erstellen und in die Gruppe schicken

Erstelle gleich einen Zugangscode für dich selbst und bewahre ihn sicher auf. Andere Admins können deinen
Zugang aus Sicherheitsgründen nicht zurücksetzen.

Sicherung der Daten: `npx wrangler d1 export kegelclub --remote --output sicherung.sql`
Die Datei enthält Namen und Beträge und gehört nicht ins Repository.

## Rollen

| Rolle | Darf |
| --- | --- |
| Mitglied | alles sehen, für sich zu- und absagen, das eigene Essen eintragen |
| Eintragen | zusätzlich Beiträge, Einnahmen und Ausgaben, Termine, Teilnahme und Strafenkatalog pflegen |
| Admin | zusätzlich Mitglieder, Zugangscodes und Clubdaten verwalten |
| Besitzer | alles, dazu der Entwicklerbereich. Das ist, wer den Club einrichtet |

Der **Status** (etwa Vorstand) ist ein sichtbarer Titel. Jedes Mitglied kann mehrere haben.
**Strafen** eintragen und löschen darf unabhängig von der Rolle nur, wer einen Status mit diesem Recht hat, und der Besitzer.
Vorgesehen ist das für den Schriftführer. **Zahlungen** prüft und bucht genauso nur, wer Kassenwart ist. Dazu gehören auch Einnahmen und Ausgaben
und die Kasse als Excel-Datei.
Bezahlt wird nur per PayPal, über den PayPal.Me-Link des Clubs. Danach melden Mitglieder den gesendeten Betrag. Den hinterlegt der Besitzer im Entwicklerbereich. Die App fragt bei PayPal nichts ab. Erst die Bestätigung senkt den offenen Betrag.
Die Essensliste für den nächsten Kegelabend sehen alle, kopieren kann sie der Vorstand.
Nach einem Kegelabend zeigt die Startseite zwei Wochen lang einen Rückblick zum Durchwischen.
Welcher Status welche Funktion hat, steht beim jeweiligen Status. Vergeben lässt er sich an alle, die sich schon angemeldet haben.
Der Import legt beide Status an, vergibt sie aber nicht.
Beides ändert nur der Besitzer im Entwicklerbereich, der zusätzlich ein Passwort verlangt.
Der Server speichert davon nur einen Hash und sperrt nach fünf Fehlversuchen für 15 Minuten.

Passwort vergessen: `npx wrangler d1 execute kegelclub --remote --command "UPDATE club SET dev_hash = NULL, dev_lock = 0"`.
Danach legst du beim nächsten Öffnen ein neues fest.

## Clubdaten

Dieses Repository ist öffentlich. Echte Namen und der Strafenkatalog liegen deshalb in `club.local.json`,
das git ignoriert. Dieselbe Datei wird im Entwicklerbereich importiert und, falls vorhanden, im Entwurf benutzt.
Jeder Teil der Datei ist einzeln importierbar, zum Beispiel nur `events` und `entries` aus einer alten Tabelle.
`slip` legt Zeile (Strafe) und Spalte (Mitglied) in der Ansicht „Strafenzettel“ fest.
Der Beitrag gilt je Monat: Beim Abrechnen eines Abends wird er nur gebucht, wenn er noch fehlt.

Mitglieder brauchen kein Passwort. Mit dem Club-Link wählt jeder beim ersten Öffnen ein freies Profil, danach ist es belegt.
Wer mehr als „Ansehen“ darf, steht nicht zur Auswahl und bekommt einen persönlichen Code. Weitere Geräte
verbindet man mit einem eigenen Code unter „Dein Profil“.
Ein neuer Code sperrt den alten und meldet andere Geräte ab.

## Wie gerechnet wird

- Offen je Mitglied = Strafen + Beiträge − Zahlungen
- Kassenstand = Zahlungen + Einnahmen − Ausgaben. Offene Strafen zählen erst, wenn sie bezahlt sind.
- Teilnahme zählt Zusagen zu vergangenen Kegelabenden ab dem Eintrittsdatum. Wer anders als angekündigt da war, wird unter „Termine“ korrigiert.
- Abrechnung eines Abends: Beitrag für alle. Wer fehlt, zahlt zusätzlich den Durchschnitt der Anwesenden, unentschuldigt kommt die Strafe dafür dazu, Notfälle zahlen nichts.
- Strafen können für den Verursacher, für alle anderen (Kranz) oder für alle gelten. Bei der Königspartie zählen sie doppelt.
- Beträge sind ganze Cent. Gelöschte Buchungen bleiben als storniert in der Datenbank.

## Aufbau

- `shared/` Datentypen und Rechenlogik, von Server und Oberfläche genutzt
- `worker/` Server (Cloudflare Worker), prüft Rechte und Eingaben
- `migrations/` Datenbankschema (D1, SQLite)
- `src/` Oberfläche (React), `src/demo.ts` enthält die erfundenen Daten
