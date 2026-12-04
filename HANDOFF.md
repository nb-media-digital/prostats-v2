# Übergabe – Stand 2026-12-04

## Was zuletzt passiert ist
- **Neue Struktur** (04.12.): Start · Team · Einzelspieler · Hilfe, Spiele nach Mannschaft, Trainings nach Spieler mit Spielerprofil. Mit Beispieldaten im lokalen Modus (Playwright, Handy + PC) geprüft. Startseite war vorher `renderGames` in `games.js` – jetzt `home.js`; `games.js` enthält die gemeinsamen Bausteine + Team-Bereich.
- **Wurftraining mit KI** eingebaut (siehe CHANGELOG). Mit künstlichen Bahnen und zwei künstlichen Testvideos getestet (48/48); mit echten Würfen in der Halle **noch nicht** → Niclas testet am Handy. Simulation der Pipeline ohne Browser: Videoframes mit ffmpeg als RGBA einlesen, Ausschnitt 192×192, `estimateShift` + `findBallBlobs` + `pickBall` + `ShotTracker`.
- Sicherheit für das öffentliche Repo erledigt (30.11.).

## Offen / nächste Schritte
1. Wurftraining in der Halle testen: Erkennung prüfen, ggf. `DEFAULTS` in `src/core/shotlogic.js` (Toleranz, Wartezeiten, `armScore`) oder `isBallColor` in `src/core/motionball.js` (Ballfarbe bei Hallenlicht) nachjustieren. Am besten ein echtes Wurfvideo von Niclas als Testdatei nehmen.
2. Idee: Wurfposition aus dem Skelett (Füße, `form.spot`) auf ein Halbfeld abbilden → Wurfkarte.
3. Idee: Seite „Spieler-Einfluss & beste Fünfer“ aus vorhandenen Boxscore-Daten.
4. Neu scannen mit aktueller Version → Genauigkeit im Scan-Tab; Originalvideo-Ausschnitt + Korrekturen → Ziffern-Netz nachtrainieren.
5. Optional: `supabase/teams.sql` ausführen. Spieler-Tracking (NVIDIA) – Entscheidung bei Niclas.
6. Alte Commits enthalten noch echte Spielernamen (nur durch Repo neu anlegen entfernbar) – Entscheidung bei Niclas.

## Aufbau (kurz)
- `src/main.js` Router: `#/` Start, `#/team`, `#/teams`, `#/einzel`, `#/spieler/<name>`, `#/hilfe`, `#/spiel/<id>` Auswertung, `#/live|zaehlen/<id>` Mitzählen, `#/wurf/<id>` Wurftraining, `#/fern/<id>/<code>` Fernbedienung.
- Testen ohne Konto: Kopie mit leerer `src/config.js` per `python3 -m http.server` starten, `localStorage` `ps2:games`/`ps2:teams` mit Beispieldaten füllen.
- `src/core/` Logik ohne Oberfläche (testbar), `src/views/` Ansichten, `src/store.js` Supabase/lokal.
