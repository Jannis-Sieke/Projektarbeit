# Garmin Tagesaktivität (iOS-Widget)

Homescreen-Widget für die kostenlose App Scriptable. Es zeigt Schritte, Kalorien,
Trainingsminuten und aktive Zeit des heutigen Tages aus der Garmin Connect Personal API.

## Einrichtung

1. In Garmin Connect einen Personal API Key erstellen: https://connect.garmin.com/app/settings/personalApiToken
   Garmin zeigt ihn nur einmal an.
2. Scriptable aus dem App Store laden, mit **+** ein neues Skript anlegen und den Inhalt von
   `GarminWidget.js` einfügen. Skript zum Beispiel "Garmin" nennen.
3. Skript starten, Schlüssel einfügen, "Vorschau mittel" wählen.
4. Homescreen gedrückt halten, Widget hinzufügen, Scriptable, Größe wählen.
5. Widget gedrückt halten, "Widget bearbeiten", bei "Script" das Skript auswählen.

Den Schlüssel nie in die Datei schreiben. Er liegt im iOS-Schlüsselbund und lässt sich
über das Menü des Skripts ändern oder löschen.

## Einstellungen

Ganz oben im Skript bei `DESIGN` entweder `"schwarz"` oder `"blau"` eintragen.
Bei `KALORIEN` steht `"aktiv"` für Aktivkalorien, `"gesamt"` schließt den Grundumsatz ein.

## Bedeutung der Werte

| Anzeige | Garmin-Feld |
|---|---|
| Schritte | `totalSteps`, Ring und Balken gegen `dailyStepGoal` |
| Aktivkalorien | `activeKilocalories` (ohne Grundumsatz), umstellbar auf `totalKilocalories` |
| Training | `moderateIntensityMinutes` + 2 x `vigorousIntensityMinutes` |
| Aktive Zeit | `activeSeconds` + `highlyActiveSeconds`, als Stunden:Minuten |
| Stand | `wellnessEndTimeLocal`, letzte an Garmin übertragene Daten |

Garmin liefert keine Stehstunden. Die aktive Zeit ist der nächstliegende Wert,
aber nicht dasselbe wie der Stehen-Ring der Apple Watch.

## Grenzen

- Neue Werte erscheinen erst, wenn die Uhr mit Garmin Connect synchronisiert hat.
- Das Skript bittet iOS alle 20 Minuten um eine Aktualisierung. iOS entscheidet selbst.
- "Gestört (504)" heißt: Garmins Server hat nicht rechtzeitig geantwortet. Das Skript versucht es
  selbst erneut und weicht notfalls auf eine zweite Abfrage aus. Dann fehlt nur die aktive Zeit ("–").
- Der API-Schlüssel läuft nach der bei Garmin gewählten Frist ab. Dann einen neuen eintragen.
