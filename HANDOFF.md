# Übergabe – Stand 2026-12-01

## Was zuletzt passiert ist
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
- `src/main.js` Router: `#/` Start, `#/spiel/<id>` Auswertung, `#/live|zaehlen/<id>` Mitzählen, `#/wurf/<id>` Wurftraining, `#/teams`, `#/fern/<id>/<code>` Fernbedienung.
- `src/core/` Logik ohne Oberfläche (testbar), `src/views/` Ansichten, `src/store.js` Supabase/lokal.
