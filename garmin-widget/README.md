# Garmin Tagesaktivität (iOS-Widget und Dashboard)

Homescreen-Widget und Dashboard für die kostenlose App Scriptable, mit Daten aus der
Garmin Connect Personal API. Das Widget zeigt Schritte, Kalorien, Trainingsminuten
und aktive Zeit von heute.
Das Dashboard hat drei Bereiche:

- **Heute:** Schritte, Kalorien, Training, aktive Zeit, Schritte der letzten 7 Tage
- **Gesundheit:** Schlaf der letzten 14 Nächte, HRV der letzten 28 Nächte
- **Workouts:** Wochenumfang der letzten 4 Wochen, letzte 10 Einheiten

Alle Daten gehen direkt von Garmin auf das iPhone.

## Einrichtung

1. In Garmin Connect einen Personal API Key erstellen: https://connect.garmin.com/app/settings/personalApiToken
   Garmin zeigt ihn nur einmal an.
2. Scriptable aus dem App Store laden, mit **+** ein neues Skript anlegen und den Inhalt von
   `GarminWidget.js` einfügen. Skript zum Beispiel "Garmin" nennen.
3. Skript starten und Schlüssel einfügen. Danach öffnet sich das Dashboard.
4. Homescreen gedrückt halten, Widget hinzufügen, Scriptable, Größe wählen.
5. Widget gedrückt halten, "Widget bearbeiten", bei "Script" das Skript auswählen.

Antippen des Widgets öffnet das Dashboard. Für ein eigenes Icon in Scriptable die Einstellungen
des Skripts öffnen und "Add to Home Screen" wählen.

Den Schlüssel nie in die Datei schreiben. Er liegt im iOS-Schlüsselbund, ebenso der letzte Datenstand.
Zum Ändern oder Löschen im Dashboard oben rechts auf das Menü tippen und das Dashboard schließen.

## Aktualisieren auf eine neue Version

Den gesamten Inhalt des Skripts in Scriptable durch die neue `GarminWidget.js` ersetzen.
Name und gespeicherter Schlüssel bleiben erhalten.

## Einstellungen

Ganz oben im Skript bei `DESIGN` entweder `"schwarz"` oder `"blau"` eintragen.
Bei `KALORIEN` steht `"aktiv"` für Aktivkalorien, `"gesamt"` schließt den Grundumsatz ein.

## Bedeutung der Werte

| Anzeige | Garmin-Feld |
|---|---|
| Schritte | `totalSteps`, Ring und Balken gegen `dailyStepGoal` |
| Aktivkalorien | `activeKilocalories` (ohne Grundumsatz), umstellbar auf `totalKilocalories` |
| Training | `moderateIntensityMinutes` + 2 x `vigorousIntensityMinutes` |
| Stand | `wellnessEndTimeLocal`, letzte an Garmin übertragene Daten |
| Aktive Zeit | `activeSeconds` + `highlyActiveSeconds`, als Stunden:Minuten |
| Schlaf | `sleepTimeSeconds` und die Phasen Tief, Leicht, REM |
| HRV | `lastNightAvg`, Normalbereich `balancedLow` bis `balancedUpper` |
| Workouts | `duration`, `distance`, `averageHR` je Einheit |

Garmin liefert keine Stehstunden. Die aktive Zeit ist der nächstliegende Wert,
aber nicht dasselbe wie der Stehen-Ring der Apple Watch.

## Grenzen

- Neue Werte erscheinen erst, wenn die Uhr mit Garmin Connect synchronisiert hat.
- Das Widget bittet iOS alle 5 Minuten um eine Aktualisierung, von 0 bis 6 Uhr stündlich.
  iOS entscheidet selbst und begrenzt die Zahl pro Tag, die Abstände sind also oft länger.
- Das Dashboard lädt bei jedem Öffnen neu.
- "Gestört (504)" heißt: Garmins Server hat nicht rechtzeitig geantwortet. Das Skript versucht es
  selbst erneut und weicht bei den Tageswerten notfalls auf eine zweite Abfrage aus.
  Dann fehlt nur die aktive Zeit ("–").
- Bleibt ein Bereich leer oder meldet "Unbekanntes Format": im Menü "Diagnose kopieren" wählen.
  Kopiert werden nur Feldnamen und Fehlermeldungen, keine Messwerte und kein Schlüssel.
- Der API-Schlüssel läuft nach der bei Garmin gewählten Frist ab. Dann einen neuen eintragen.
