# Änderungen

Neueste oben. Format: Datum – Version – was sich für Niclas ändert.

## 2026-12-01 – Wurftraining mit KI
- Neuer Bereich **🏀 Wurftraining** (`#/wurf/<id>`, `src/views/shots.js`): Handy aufs Stativ, Ring einmal antippen, werfen. Ball-Erkennung doppelt: KI im Browser (MediaPipe EfficientDet) **und** klassisch über Bewegung + Ballfarbe am Korb mit Wackel-Ausgleich (`src/core/motionball.js`). Treffer/Fehlwurf über die Ballbahn am Ring (`src/core/shotlogic.js`), über kurze Lücken mit berechneter Flugkurve.
- Geprüft mit zwei künstlichen Testvideos (normal und hart: dunkel, Rauschen, verwischter Ball, wackelndes Stativ, Spieler unterm Korb), je 4 Ring-Einstellungen: 48/48 Würfe richtig. Das KI-Modell allein fand den gemalten Ball kaum – deshalb die zweite Erkennung.
- Skelett (33 Körperpunkte) eingeblendet; pro Wurf Ellbogen beim Abwurf, tiefste Kniebeuge, Abwurfwinkel; Vergleich Treffer vs. Fehlwurf.
- Positionen (Freiwurf, Dreier …) mit Quote je Position, Serien, letzte 10 Würfe, Ton/Vibration.
- KI schlägt vor, du bestätigst: ✓/✗ von Hand, jeden Wurf umdrehen/löschen, unsichere Würfe markiert.
- Auch mit fertigem Video vom Gerät (mit ▶ zum Wurf springen). Aufnahme mit eingebranntem Skelett, Ballbahn und Zähler.
- Gespeichert in `games.calibration.wurf` (keine Datenbank-Änderung). CSV-Export.
- Fehler behoben (ganze App): Beim Zurückkehren in den Tab meldet Supabase erneut „angemeldet“ – die App hat dann die Ansicht neu aufgebaut und damit z. B. eine laufende Aufnahme beim Live-Filmen abgebrochen. Jetzt nur noch Neuaufbau, wenn sich der Nutzer wirklich ändert (`src/main.js`).
- CSP: Modelle von `storage.googleapis.com/mediapipe-models/` erlaubt (mit Prüfsumme).
- Tests: `tests/shots.test.mjs` (künstliche Wurfbahnen: Treffer, kurz, lang, Ring raus, Brett rein, Airball, Aussetzer, Wurfform; Bewegung/Farbe, Wackel-Ausgleich).

## 2026-11-30 – Sicherheit (Repo öffentlich)
- CSP und Sicherheits-Header, Bibliotheken mit fester Version + SRI, Modell-Prüfsumme, Fernbedienungs-Code 16 Zeichen, CSV-Injection-Schutz, Testdaten anonymisiert, `SECURITY.md`.
- GitHub: Private vulnerability reporting, Secret Protection, Push protection, Ruleset gegen Löschen/Force-Push auf `main`.

## 2026-11-27 – Mannschaften, Fernbedienung, Kamera-Ausgleich
- Mannschaften mit Kader, Spieler nach Korb antippen, erweiterte Statistik, Fernbedienung per zweitem Handy, Kamera-Ausgleich beim Scan, Genauigkeit gegen Play-by-Play.

## 2026-11-26 – Selbst mitzählen
- Live filmen mit eingeblendetem Spielstand, Video anschauen & eintragen, Startseite mit drei Wegen.
- Punkte nie rückwärts, Play-by-Play-gestützter Verlauf, PaddleOCR-Zweitmeinung, Boxscore mit Minuten und +/-, Highlights.

## 2026-11-25 – Version 1
- Anzeigetafel-Sync mit TeamSL-Spielbericht, Supabase-Login, Hosting auf Cloudflare Pages.
