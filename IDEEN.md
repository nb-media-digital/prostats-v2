# Ideen-Check – Stand je Idee

Stand: 18.12.2026, App-Version `2026-12-15.6` (live). Wird am Ende jeder Runde aktualisiert (Regel in `CLAUDE.md`).

**Legende:** ✅ fertig und mit echten Daten geprüft · 🟡 gebaut, nur künstlich oder kurz geprüft · 🧪 angefangen (Teile fehlen) · ❌ fehlt
**Geplant in:** A = Tafel und Spielbericht · B = Ansehen, Markieren, Zeigen · C = Wurftraining · Später

Belege: Datei/Funktion im Code, sonst README-Zeile. „Echte Daten“ heißt: an einem echten Hallenvideo oder echten Bericht geprüft, nicht an künstlichen Testdaten.

Stand 18.12. (2): Version `2026-12-18.2` ist live (Bildholer `grabKI` mit 3-s-Fenster gegen Flackern, gedämpfte Play-by-Play-Erwartung, Protokoll mit allen Ablesungen). Am echten Spiel noch nicht neu gescannt.

## A – Tafel und Spielbericht

| Nr | Idee | Stand | Wo im Code (Datei/Funktion) | Geplant in |
|---|---|---|---|---|
| 1 | Tafel lesen: Punkte, Uhr, Viertel, Teamfouls – vollautomatisch | 🟡 | `views/tafelmenu.js` (Automatisch erkennen), `core/led.js` `findBoard`/`autoAssign`, `views/scanfast.js`, `views/kiscan.js` `kiScanCard`. Am echten Clip 26.11. gut (Heim 100 %, Uhr 97 %), an ganzen echten Spielen (08.12., 05.12.) noch falsch | A |
| 2 | Robust gegen LED-Flackern und fehlende Ziffern | 🟡 | `core/led.js` `mergeMax`, `core/scanplan.js` `burstPlan(…, spanS)`, `core/kiscan.js` `probsFor` („?“, schwache führende Leerstellen), seit 18.2 `views/burst.js` `grabKI` (Punkte/Viertel/Fouls über 3 s, Uhr über 0,3 s). Simulation: Punkte ganz lesbar 42 % → 67–70 %; echtes Spiel 05.12. mit altem Holer: Ziffern oft dunkel; neuer Scan steht aus | A |
| 3 | Eigenes Ziffern-Netz, lernt aus Korrekturen weiter (pro Halle) | 🟡 | `core/net.js` `teachSlots`, `core/model.js`, `views/correct.js` `correctionCard`, `views/tafelcheck.js` `teachField`; pro Halle über `store.js` `savePreset` (`hall_presets`). Lernt per gespeicherten Beispielen je Feld, das Netz selbst wird nicht neu trainiert. Validierung 98,3 % (README Tabelle „Ziffern-Netz“), echte Tafel: 3/4 Ausschnitte (`tests/real.test.mjs`) | A |
| 4 | Bei Unsicherheit fragen statt raten (Frageliste mit Clip) | 🧪 | `views/pruefung.js` Schnellprüfung (unsichere Körbe zuerst, Clip −8/+2 s), Lücken mit „Hin“ (`core/timeline.js` `luecken`). Fehlt: Fragen schon beim Lesen der Tafel (unsichere Stände/Uhr) | A |
| 5 | KI-Schnittstelle für schwierige Stellen, Kosten pro Spiel sichtbar | 🟡 | `core/kiscan.js` (`anfrage`, `leseAntwort`, `kostenSchaetzung`), `views/kiscan.js` (Kosten vorher/live, Test an 20 Stellen). 3 echte Läufe (05.12.: 0,12 $ / 0,15 $ / 0,45 $) – Technik und Kosten ok, Ergebnis noch ungenau. Liest heute das ganze Spiel, nicht nur schwierige Stellen | A |
| 6 | Scan schnell: 1 h Video in wenigen Minuten | 🟡 | `views/scanfast.js`, `core/wcscan.js` `decodeFeed`, `core/scanworker.js`. Schnell nur an künstlichen Videos gemessen (README 6.6); echtes Spiel 08.12. „zu langsam“, KI-Scan 05.12. bei 4/s sehr lang (Laufzeit-Zähler 7,8 h, Ursache offen) | A |
| 7 | Spielbeginn/Sprungball finden, kein Viertel verlieren | 🟡 | `core/tafel.js` `findGameStart`, `views/scan.js` `sprungball()` (Knopf, am 05.12. echt benutzt), `core/timeline.js` `periodStarts`/`luecken`. Automatisch am 05.12. nicht gefunden; Viertel-Erkennung fand dort nur 3 Viertelstarts | A |
| 8 | Abgleich mit DBB-/TeamSL-Bericht: wer hat wann gepunktet (automatisch, auf den Punkt, auf die Minute) | 🟡 | `core/match.js` `matchEvents({ modus })`, `minuteWindow`, `matchSideMinute`; `core/report-parse.js`, `core/pbp.js`; `views/events.js`. Bericht lesen ✅ (echter Bericht); „auf den Punkt“ an einem echten Viertel 51/51 (README); ganzes Spiel und „auf die Minute“ nur künstlich (`tests/abgleich.test.mjs`) | A |
| 9 | Gemeinsamer Abgleich: Stand-Reihenfolge aus dem Bericht als Gerüst | 🟡 | `core/gameopts.js` `scoreOpts` (`allowedHome/Away`, `pbpHome/Away`), `core/timeline.js` `decodeScore({ allowed, expect })`, `pbpExpect`. Am 05.12. mit echtem Bericht gelaufen: Endstand fast richtig, Verlauf springt noch (Rücksprünge) | A |
| 10 | Prüfbericht und Lern-Protokoll zum Herunterladen | 🟡 | `views/pruefung.js` + `core/pruefung.js` (Prüfbericht, Export `pruefbericht.json`), `views/protokoll.js` `baueProtokoll`. Lern-Protokoll mit echten Daten genutzt (3 ZIPs vom 05.12.) ✅; Prüfbericht an einem ganzen echten Spiel noch nicht | A |

## B – Ansehen, Markieren, Zeigen

| Nr | Idee | Stand | Wo im Code (Datei/Funktion) | Geplant in |
|---|---|---|---|---|
| 11 | Szenen markieren mit Tags, Zeitlupe, Bild für Bild, Zoom | 🧪 | `views/game.js`: Tempo-Auswahl (`playbackRate`), „−1/+1 Bild“, Zoom (`applyZoom`); Szenen = Körbe (`views/events.js`). Fehlt: eigene Markierungen mit Tags | B |
| 12 | Zeichnen im Video | ❌ | – (Zeichnen in `live.js`/`shots.js` ist nur die App-Einblendung, kein Zeichnen durch den Nutzer) | B |
| 13 | Extended Stats aus Markierungen (Assists, Rebounds, Ballverluste, Steals, Blocks, Fouls) | 🧪 | `core/livestate.js` Methode `stat()` (oreb, dreb, ast, stl, tov, blk), Knöpfe in `views/live.js` (Live und „Video anschauen & eintragen“), Anzeige `core/gamestats.js`, `views/players.js`. Nur per Antippen, nicht aus Video-Markierungen | B |
| 14 | Ergebnis-Seite je Spiel mit Clips je Spieler | 🟡 | `views/dash.js` (Übersicht je Spiel), `views/events.js` Filter Spieler + „▶ Vorschau“ (`ctx.playList`). Nur Beispieldaten / echter Clip | B |
| 15 | Trainer-Präsentation | ❌ | – | B |
| 16 | Spieler-Highlights 9:16 mit laufender Statistik-Zeile | 🧪 | `views/tape.js` `recordTape` (Filter auf einen Spieler möglich), aber Querformat und ohne laufende Statistik-Zeile | B |
| 17 | Vereins-Clips für Social Media | 🧪 | Nur Spielerkarte als Bild 1080 × 1350 (`views/players.js` `shareCard`); keine Clips | B |
| 18 | Schiri-Szenen: Entscheidungen nachschauen und bewerten | ❌ | – | B |
| 19 | Highlight-Tape als Video | 🟡 | `views/tape.js` `tapeClips`, `recordTape`; Karte in `views/events.js`. Am echten Clip (Bildschirmaufnahme, 14 Körbe) im Browser; ganzes echtes Spiel noch nicht | B |

## C – Wurftraining (Solo-Tracker)

| Nr | Idee | Stand | Wo im Code (Datei/Funktion) | Geplant in |
|---|---|---|---|---|
| 20 | Treffer/Fehlwurf, Entfernung, Ball-Tempo | 🟡 | `views/shots.js`, `core/shotlogic.js`, `core/shotgeo.js` (`distanceFor`), `views/shots.js` `releaseSpeed`, `core/rimfind.js`, `core/vision.js`. Nur künstliche Bahnen + Standbild; neuer Hallentest steht aus (README „Wurftraining mit KI“) | C |
| 21 | Prüfmodus mit Korrektur, Analyse-Video, Lern-Paket | 🧪 | `views/shots.js`: Liste mit „Treffer/Fehlwurf umdrehen“, Kennzeichen unsicher/korrigiert, Analyse-Video (`MediaRecorder`, `finishRec`), CSV. Fehlt: Lern-Paket | C |
| 22 | Wurf-Biomechanik: Ellbogen-/Kniewinkel, Abwurfhöhe | 🧪 | `views/shots.js` `form.elbow`, `form.knee`, `form.angle`, Eintrittswinkel. Fehlt: Abwurfhöhe | C |
| 23 | Wurfkarte mit Richtung | ❌ | Entfernung je Wurf gibt es, Richtung nicht (README „Wurfkarte im Wurftraining“ ⏳) | C |

## Später

| Nr | Idee | Stand | Wo im Code (Datei/Funktion) | Geplant in |
|---|---|---|---|---|
| 24 | Spieler im Video erkennen und verfolgen, Teams trennen | ❌ | – (README „Spieler-/Objekt-Tracking“ ⏳) | Später |
| 25 | Spieler über den Spielbericht zuordnen | 🟡 | `core/match.js` (Korb → Nr./Name aus dem Bericht), `core/club.js` (Kader über Nummer). Echt: ein Viertel 51/51; ganzes Spiel offen | Später |
| 26 | Spielfeld kalibrieren, Draufsicht, Heatmap | 🧪 | Heatmap/Wurfkarte aus angetippten Wurforten (`views/court.js` `shotCourt`, `views/sections.js`). Fehlt: Spielfeld im Video kalibrieren, Draufsicht | Später |
| 27 | Wurfversuche im Spiel inkl. Fehlwürfe mit Wurfort | 🧪 | Von Hand: `views/live.js` (Fehlwurf-Knöpfe, „Wurfort antippen“ `askSpot`). Fehlt: automatisch aus dem Video (Versuch ohne Punkte-Änderung) | Später |
| 28 | Skelett beim Werfer im Spiel | ❌ | Skelett nur im Wurftraining (`core/vision.js`, `views/shots.js`) | Später |
| 29 | Ballbesitz und Pässe | ❌ | – | Später |
| 30 | Match-Rating ohne KI | ❌ | – (es gibt Kennzahlen wie eFG, +/–, aber kein Rating) | Später |
| 31 | Kamera-Check vor dem Spiel | 🧪 | Nur danach: `views/tafelcheck.js` (Lage der Tafel alle 2 min, Kamerabewegung). Fehlt: Check beim Aufbauen vor dem Filmen | Später |
| 32 | KI-Schiri: Vorschlag Foul / kein Foul | ❌ | – | Später |
| 33 | Cloud und Video-Board fürs Team, Teilen | 🧪 | Daten in Supabase je Nutzer (`store.js`), Fernbedienung (`views/remote.js`). Fehlt: Team-Board, Teilen mit dem Team; Videos bleiben bewusst lokal | Später |
| 34 | Ein gemeinsames Ereignis-Format für alle Quellen | 🧪 | `game.events` mit `src` (Tafel, Spieluhr, Minute, geschätzt – `core/match.js`) und `report.quelle` (`views/report.js`); Live-Ereignisse haben ein eigenes Format (`core/livestate.js`). Fehlt: ein Format für alle | Später |

## Leitplanken

| Nr | Leitplanke | Stand | Beleg |
|---|---|---|---|
| 35 | Videos mit Minderjährigen bleiben auf dem Gerät; vor jedem Teilen/Export ein Hinweis | ✅ jetzt eingehalten (am 18.12. behoben) | Videos werden nie hochgeladen (CLAUDE.md). **Fehlte:** Hinweis vor Teilen/Export. Behoben: `ui/dom.js` `videoHinweis()`/`VIDEO_HINWEIS` vor „In Fotos/Dateien sichern“ und „Herunterladen“ in `views/live.js` und `views/shots.js` und vor dem Highlight-Tape (`views/events.js`). Spielerkarte (Bild, kein Video) hat keinen Hinweis |
| 36 | API-Schlüssel nur im Browser, solange nur ich die App nutze; vor weiteren Nutzern Server-Funktion | ✅ eingehalten | `views/kiscan.js` (`localStorage ps2:ki-key`), CLAUDE.md-Regel. Server-Funktion gibt es nicht → „Neu eingeplant“. Achtung: Registrierung ist offen (`store.js` `signUp`) |
| 37 | Nur Modelle/Bibliotheken mit kommerziell nutzbarer Lizenz (keine AGPL) | ✅ eingehalten | `core/cdn.js`, `core/vision.js`, `core/paddle.js`, `core/pdf-words.js`: supabase-js (MIT), tesseract.js (Apache-2.0), onnxruntime-web (MIT), qrcode-generator (MIT), MediaPipe Tasks + EfficientDet-Lite/Pose-Landmarker (Apache-2.0), PaddleOCR-Modell (Apache-2.0), pdf.js (Apache-2.0), eigenes Ziffern-Netz. Kein YOLO/Ultralytics, nichts unter AGPL |
| 38 | Jede Analyse hat Prüfmodus, Download und Kennzahlen | 🟡 teilweise | Tafel/Abgleich: Prüfbericht + Schnellprüfung + Lern-Protokoll + Messung. Wurftraining: Korrektur + CSV + Kennzahlen, kein Lern-Paket. Live/Eintragen: CSV-Protokoll, kein Prüfmodus |
| 39 | Kosten pro Spiel nahe 0 Euro | ✅ eingehalten | Lokaler Scan 0 €. KI-Scan echt 0,12–0,45 $ je Spiel (05.12.), Ziel mit 2 Ablesungen/s ≈ 0,20 € |
| 40 | Öffentliches Repo: alte Commits mit echten Spielernamen? | ❌ ja | **Ja: 2 Dateien** in alten Commits (eine Testdaten-Datei vor dem Anonymisieren am 30.11., ein Beispieltext in einer Ansicht). Im aktuellen Stand nicht mehr. Zusätzlich 1 Testdaten-Datei im aktuellen Stand mit Namen, die erfunden sein können – bitte prüfen (`tests/fixtures/ref.json`) |

## Neu eingeplant (passt in keine Überschrift)

| Was | Warum | Vorschlag |
|---|---|---|
| Server-Funktion für den KI-Schlüssel (Supabase Edge Function mit Kostendeckel) | Leitplanke 36, bevor weitere Nutzer die App bekommen | A |
| Git-Verlauf von echten Namen bereinigen (Verlauf neu schreiben oder Repo privat) | Leitplanke 40 | sofort, eigene kleine Runde |
| KI nur an schwierigen Stellen (lokal lesen, KI nur bei Änderungen/Unsicherheit) | Idee 5 verlangt „schwierige Stellen“; spart Zeit und Geld | A |
| Lern-Paket Wurftraining | Idee 21 und Leitplanke 38 | C |
