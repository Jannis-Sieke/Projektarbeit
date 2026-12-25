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
2. `npx wrangler d1 create kegelclub` und die ausgegebene `database_id` in `wrangler.jsonc` eintragen
3. `npm run deploy`
4. `npx wrangler secret put SETUP_KEY` und einen langen, zufälligen Schlüssel eingeben
5. Die angezeigte Adresse öffnen, Club mit dem Schlüssel anlegen, Mitglieder unter „Club“ einladen
6. `npx wrangler secret delete SETUP_KEY`, denn der Schlüssel wird danach nicht mehr gebraucht

Lege gleich einen zweiten Admin an. Ohne Admin kann niemand neue Zugangscodes erstellen.

Sicherung der Daten: `npx wrangler d1 export kegelclub --remote --output sicherung.sql`
Die Datei enthält Namen und Beträge und gehört nicht ins Repository.

## Rollen

| Rolle | Darf |
| --- | --- |
| Mitglied | alles sehen, für sich zu- und absagen |
| Kassenwart | zusätzlich Strafen, Buchungen, Termine, Teilnahme und Strafenkatalog pflegen |
| Admin | zusätzlich Mitglieder, Zugangscodes und Clubdaten verwalten |

Es gibt keine Passwörter. Jedes Mitglied bekommt einen persönlichen Code als Link.
Ein neuer Code sperrt den alten und meldet andere Geräte ab.

## Wie gerechnet wird

- Offen je Mitglied = Strafen + Beiträge − Zahlungen
- Kassenstand = Zahlungen + Einnahmen − Ausgaben. Offene Strafen zählen erst, wenn sie bezahlt sind.
- Teilnahme zählt Zusagen zu vergangenen Kegelabenden ab dem Eintrittsdatum. Wer anders als angekündigt da war, wird unter „Termine“ korrigiert.
- Beträge sind ganze Cent. Gelöschte Buchungen bleiben als storniert in der Datenbank.

## Aufbau

- `shared/` Datentypen und Rechenlogik, von Server und Oberfläche genutzt
- `worker/` Server (Cloudflare Worker), prüft Rechte und Eingaben
- `migrations/` Datenbankschema (D1, SQLite)
- `src/` Oberfläche (React), `src/demo.ts` enthält die erfundenen Daten
