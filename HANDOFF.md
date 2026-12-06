# Übergabe – Stand 2026-12-06

## Was zuletzt passiert ist
- **06.12. spät:** OCR-Aufbereitung (`ocrprep.js`), Gegneranalyse (`scout.js`), Logos, Play-by-Play Bild für Bild. Siehe CHANGELOG (5).
- **Offen – Verein gemeinsam verwalten (Wunsch Niclas):** mehrere Trainer in einem Verein; Rollen: Vorstand (alle Teams), Trainer (nur eigene Mannschaften); Mannschaften sperrbar; Verein/Hallen/Gegner für alle Mitglieder. Braucht echte Tabellen in Supabase (clubs, club_members mit Rolle, team_members, Spalten club_id/team_id an games) + RLS + Einladung per Code. Geht NICHT über `hall_presets` (das ist pro Nutzer). Erst Konzept mit Niclas abstimmen, SQL muss in seinem Supabase-Konto laufen (Claude hat dort keinen Zugriff).
- **Offen – „schnell abgespieltes Video“ (Niclas 06.12.):** unklar, welcher Schritt scheiterte; im Konto lag ein KI-Analyse-Spiel ohne Video/Tafel/Bericht. Nachfragen: welcher Reiter, welche Meldung; Video als Testdatei.
- **Ausrichtung V2 (Niclas, 06.12.):** Anders als V1 (alles von Hand) soll V2 vor allem **KI-Features** haben, die eintragen. Erste Funktionen: Onboarding (Team/Einzelspieler), Teams/Spieler/Jahrgang/Heimstätte ganz leicht anlegen (Kader aus Spielbericht, Verbandsliste oder Foto), Videos analysieren, mit Spielbericht synchronisieren. Optimiert für PC, Tablet, Handy.
- **Onboarding + Kader automatisch** (06.12. abends, siehe CHANGELOG): `#/willkommen`, `kaderimport.js`, Spieler ohne Nummer bekommen sie aus dem ersten Spielbericht. Lokal mit Playwright in Handy/Tablet/PC durchgespielt; PDF- und Foto-Import im Browser nicht getestet (nur die Lese-Logik mit dem Bericht-Beispiel), da pdf.js/Tesseract hier nicht laden.
- **Verein & Voreinstellungen** (06.12. abends, siehe CHANGELOG): `#/verein` mit Verein, Mannschaften (Jahrgang, Kader mit fester Nummer), Hallen (Tafel, Spielfeld, Kamera), Gegner (frei/Kader merken). Neues Spiel wählt Mannschaft/Gegner/Halle → `calibration.setup`. Tafel in Halle speichern/laden (`boardOf`/`withBoard` in `src/core/club.js`). Kader-Abgleich im Spielbericht (`rosterSync`/`mergeRoster`). Lokal mit Playwright (Handy + PC) durchgespielt; mit echtem Konto noch nicht.
- **Anzeigetafel-Verlauf überarbeitet** (06.12., siehe CHANGELOG): Uhr mit Gedächtnis für Auszeit-/Pausen-Zähler, unlesbare Strecken, Punkte- und Uhr-Korrekturen, Verlaufs-Liste (CSV/JSON) zum Synchronisieren. Kosten der Uhr-Suche stehen in `step()` in `decodeClockFull`; Grundregel: ein Umweg (Zähler) darf nie billiger sein als das Gleiche mit der Spieluhr, sonst „erklärt“ die Suche echte Spielzeit als Zähler. Diagnose: `tests/halle.test.mjs <seed> <rauschen>`, `DBG=1` zeigt Verlaufszeilen. Achtung: der Generator liest Seed/Rauschen aus `process.argv`.
- **Neue Struktur** (04.12.): Start · Team · Einzelspieler · Hilfe, Spiele nach Mannschaft, Trainings nach Spieler mit Spielerprofil. Mit Beispieldaten im lokalen Modus (Playwright, Handy + PC) geprüft. Startseite war vorher `renderGames` in `games.js` – jetzt `home.js`; `games.js` enthält die gemeinsamen Bausteine + Team-Bereich.
- **Wurftraining mit KI** eingebaut (siehe CHANGELOG). Mit künstlichen Bahnen und zwei künstlichen Testvideos getestet (48/48); mit echten Würfen in der Halle **noch nicht** → Niclas testet am Handy. Simulation der Pipeline ohne Browser: Videoframes mit ffmpeg als RGBA einlesen, Ausschnitt 192×192, `estimateShift` + `findBallBlobs` + `pickBall` + `ShotTracker`.
- Sicherheit für das öffentliche Repo erledigt (30.11.).

## Offen / nächste Schritte
1. Wurftraining in der Halle testen: Erkennung prüfen, ggf. `DEFAULTS` in `src/core/shotlogic.js` (Toleranz, Wartezeiten, `armScore`) oder `isBallColor` in `src/core/motionball.js` (Ballfarbe bei Hallenlicht) nachjustieren. Am besten ein echtes Wurfvideo von Niclas als Testdatei nehmen.
2. Verein mit echtem Konto testen (Cloud-Speicher in `hall_presets`). Ideen: Spielerseite mit Punkten aus allen Spielberichten je Nummer; Spielfeldmaße der Halle für die Wurfkarte nutzen.
3. Idee: Wurfposition aus dem Skelett (Füße, `form.spot`) auf ein Halbfeld abbilden → Wurfkarte.
3. Idee: Seite „Spieler-Einfluss & beste Fünfer“ aus vorhandenen Boxscore-Daten.
4. Neu scannen mit aktueller Version → Genauigkeit im Scan-Tab, Verlauf-CSV prüfen (Auszeiten, Viertel, Minuten). Originalvideo-Ausschnitt + Korrekturen → Ziffern-Netz nachtrainieren (bringt am meisten für noch bessere Einzelbilder).
5. Optional: `supabase/teams.sql` ausführen. Spieler-Tracking (NVIDIA) – Entscheidung bei Niclas.
6. Alte Commits enthalten noch echte Spielernamen (nur durch Repo neu anlegen entfernbar) – Entscheidung bei Niclas.

## Aufbau (kurz)
- `src/main.js` Router: `#/` Start, `#/team`, `#/teams`, `#/einzel`, `#/spieler/<name>`, `#/hilfe`, `#/spiel/<id>` Auswertung, `#/live|zaehlen/<id>` Mitzählen, `#/wurf/<id>` Wurftraining, `#/fern/<id>/<code>` Fernbedienung.
- Testen ohne Konto: Kopie mit leerer `src/config.js` per `python3 -m http.server` starten, `localStorage` `ps2:games`/`ps2:teams` mit Beispieldaten füllen.
- `src/core/` Logik ohne Oberfläche (testbar), `src/views/` Ansichten, `src/store.js` Supabase/lokal.
