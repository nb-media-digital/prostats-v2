# Änderungen

Neueste oben. Format: Datum – Version – was sich für Niclas ändert.

## 2026-12-14 (2) – Tafel-Testpaket und Messlatte an echten Daten (Phase 0) · App-Version `2026-12-14.2`
Anlass: Die Tafel-Erkennung hat am ersten ganzen echten Spiel versagt; alle Erfolge seitdem stammen aus künstlichen Videos. Ab jetzt zählt eine Verbesserung nur, wenn sie an echten Daten besser ist.
- **Neu im Reiter Scan: „Tafel-Testpaket exportieren“.** Eine ZIP-Datei mit Ausschnitten der Anzeigetafel aus dem Bereich Von/Bis: je Feld (Heim, Gast, Uhr, Viertel, Teamfouls) 2 Bilder pro Sekunde – genau die Ausschnitte, die der Scan liest –, an 10 Stellen je 8 aufeinanderfolgende Bilder (Flimmern), die Ablesung der App, Feld-Boxen, Abschnitte, App-Version, der letzte Scan und – falls geladen – der Spielbericht ohne Namen (nur Nummern, Stände, Spieluhr/Minute). Nur Tafel-Ausschnitte, keine Personen, keine gelernten Ziffernbilder. Etwa 40 MB pro Stunde. Läuft über den schnellen Weg (Lese-Worker), sonst über Springen im Video.
- **Messung an echten Daten:** `tests/tools/echtmessung.mjs` (+ `tests/tools/paket_roh.py`) misst die ganze Kette am Paket gegen eine Wahrheit: je Feld Anteil richtig gelesener Bilder, Körbe auf ±3 s und mit richtigem Spieler, falsche Körbe, Zeitabweichung, Endstand, Lücken, Flimmern. Die Wahrheit liegt nicht im Repo.
- **Messlatte** (README 6.6): am echten Clip vom 26.11. (175 s) mit Stand 2026-12-14.1 Heim/Gast 100 %, Uhr 99,4 %, Viertel 100 %, Körbe 11 von 12 (Rest: Sprünge der Bildschirmaufnahme), Endstand richtig, keine Lücken. Das ganze Spiel vom 08.12. folgt mit dem Paket.
- README: „Anzeigetafel auslesen“ steht auf 🟡, bis ein ganzes echtes Spiel bestanden hat. Phasenplan der Runde in README 4.
- Tests: `tests/testpaket.test.mjs` (ZIP auch mit Python geprüft, Zeitraster, Flimmer-Serien, Bericht ohne Namen, Kachel-Blätter).

## 2026-12-14 (1) – Tafel vor dem Scan prüfen, kein Abschnitt geht still verloren · App-Version `2026-12-14.1`
Anlass: Erster echter Test mit „Ganze Tafel markieren“: Der Verlauf begann viel zu spät, das erste Viertel fehlte ganz, auch danach wurde vieles nicht erkannt. Ziel: Ein Scan darf nie still ganze Abschnitte verlieren, und die Einrichtung der Tafel wird vor dem Scan geprüft – für beide Scan-Wege.
- **Zwei Ursachen gefunden** (im Nachbau mit künstlichem Video: 3 min Aufwärmen mit dem Stand vom Vorspiel, Kamerasprung nach 10 min):
  - **Falsche Ziffernplätze:** Der 20-Stellen-Check bestimmt feste Ziffernplätze je Feld. Auf dieser Tafel lagen sie daneben, und die Erkennung las fast überall dasselbe (Heim 2 von 58 Stellen richtig, ohne Ziffernplätze 58 von 58). Jetzt gibt es eine **Gegenprobe**: Die Plätze werden nur übernommen, wenn sie in den Stichproben deutlich plausibler lesen als ohne (sichere Zahlen, keine Rücksprünge, verschiedene Werte, gültige Uhrzeiten). Wer schon eine Tafel eingerichtet hat: „Ganze Tafel markieren“ bzw. „20 Stellen prüfen“ einmal neu machen.
  - **Kamera bewegt:** „Ganze Tafel markieren“ fand gar nichts, sobald sich die Kamera im Video einmal bewegt hatte – die Bilder danach (anderer Bildinhalt in der Box) wurden mitgezählt. Jetzt zählen nur Bilder, die an der markierten Stelle dieselbe Tafel zeigen; die App sagt, wie viele das nicht taten. Der 20-Stellen-Check markiert solche Stellen als „keine Tafel“ und lässt sie beim Einmessen weg.
- **Neue Karte „Vor dem Scan prüfen“** (Reiter Anzeigetafel, startet nach „Ganze Tafel markieren“ von selbst, sonst „Alles prüfen“):
  1. **Spielbeginn** automatisch: erstes Bild, in dem die Uhr von der vollen Viertel-Länge (10, 12 oder 8 Minuten) herunterläuft und der Stand 0:0 ist. „Von“ steht 5 s davor, Aufwärmen davor wird übersprungen – auch wenn beim Aufwärmen der Endstand vom Vorspiel oder eine laufende Aufwärm-Uhr zu sehen ist. Änderbar („Scan ab“), „Hin“ springt hin. Nicht gefunden? Nach dem Bestätigen der Felder sucht die App von selbst noch einmal.
  2. **Felder an 3 Stellen bestätigen** (Anfang, Mitte, Ende des Bereichs) mit Ausschnitt und gelesenem Wert. Stimmt er, „Bestätigen“; sonst den echten Wert eintippen – die App lernt die Ziffern dazu. **Der Scan startet erst, wenn Heim, Gast und Uhr an mindestens einer Stelle bestätigt sind** (je Abschnitt); eine neu gezogene Box braucht eine neue Bestätigung.
  3. **Lage der Tafel im ganzen Video**: alle 2 Minuten ein Bild. Verschiebt sich die Tafel stärker, als der Kamera-Ausgleich schafft, steht dort z. B. „Kamera bei 14:20 bewegt – Tafel dort neu markieren“ (auf ~2 s genau). Findet die App die Tafel an neuer Stelle, heißt der Knopf „Neue Lage übernehmen“, sonst „Dort neu markieren“. Danach gelten **ab dieser Stelle eigene Felder** (Abschnitte, als Chips oben im Reiter wählbar und löschbar). Beide Scan-Wege lesen jeden Abschnitt mit seinen Feldern.
- **60-Sekunden-Probe vor dem großen Scan** (über den schnellen Scan, dauert Sekunden; auch einzeln über „60-s-Probe“): liest die erste Minute ab Spielbeginn und zeigt, wie viel von Heim, Gast und Uhr lesbar war. Unter 90 %: Hinweise, was einzurichten ist („Zur Anzeigetafel“), oder „Trotzdem scannen“.
- **Verlauf am Anfang robuster** (`src/core/timeline.js`): Einzelne falsche hohe Ablesungen blockieren den Start nicht mehr – die Regel „Punkte sinken nie“ gilt erst ab dem ersten bestätigten Stand. Ohne Spielbeginn aus der Prüfung sucht der Verlauf ihn selbst an der Uhr.
- **Lücken stehen im Ergebnis** statt still zu fehlen: z. B. „Viertel 1: Tafel nicht lesbar von 0:00 bis 12:40“ oder „nicht gescannt“, mit „Hin“-Knopf, im Reiter Scan, in der Verlaufs-Liste (Zeilen `luecke-unlesbar`/`luecke-nicht-gescannt`) und im Prüfbericht (`tafel.luecken`, `einrichtung`). Aufwärmen vor dem Spielbeginn zählt nicht als Lücke.
- **Ergebnis im Nachbau** (15-min-Video, 3 min Aufwärmen mit 12:10, Kamerasprung bei 10:00, im Browser durchgespielt): vorher fand „Ganze Tafel markieren“ nichts bzw. die Erkennung las 24 % richtig; jetzt Spielbeginn auf die Sekunde (3:14), Kamerasprung bei 10:01 gemeldet und übernommen, 60-s-Probe 100 %, **Stand richtig: schneller Scan 100 %, alter Weg 99,7 %**, erster Korb zur richtigen Zeit, Endstand stimmt, keine Lücken. In den Logik-Tests: Aufwärmen mit Stand vom Vorspiel vorher 0–61 % richtig, jetzt 99,5–99,7 %.
- Tests: neu `tests/tafel.test.mjs` mit künstlichen Verläufen (`tests/synthgame.mjs`): Ausreißer am Anfang, Aufwärmen (Endstand vom Vorspiel, laufende Aufwärm-Uhr), unlesbares erstes Viertel, Kamerasprung, Loch im Scan, Spielbeginn grob/dicht, Abschnitte, Bestätigung, Lage, 60-s-Probe, Bilder nach Kamerasprung, Gegenprobe Ziffernplätze. `tests/tools/tafelvideo.py` kann jetzt Aufwärmen (`--aufwaermen=S`, `--aufwaermen-stand=H:G`) und Kamerasprung (`--sprung=T:DX:DY`).

## 2026-12-08 (4) – Schneller Scan mit WebCodecs, Zeitmessung je Phase · App-Version `2026-12-08.4`
Anlass: Der erste echte Test (1 h Spielvideo) brauchte im Scan rund 2 Stunden. Ziel: 1 h Video in höchstens 3 Minuten auf dem MacBook Pro M5 Pro in Chrome (Ziel 1 Minute), ohne schlechtere Genauigkeit.
- **Erst gemessen:** Jeder Scan misst jetzt seine Phasen und zeigt sie am Ende im Kasten **„Messung“** (Reiter Scan): Laden, Abspielen/Lesen (alt) bzw. Grobdurchgang (neu), Lücken nachlesen (alt) bzw. Feindurchgang (neu), PaddleOCR, Verlauf – mit Sekunden und Anteil. Dazu Zähler: Ablesungen, ausgefallene Bilder, gelesene/dekodierte Bilder, PaddleOCR-Aufrufe, Worker/Decoder, Codec, Auflösung, Bildrate, Schlüsselbild-Abstand. Gespeichert im Spiel (`scan.stats`, `scan.runs[].phasen`) und im Export `pruefbericht.json` (`scan.weg`, `scan.phasen_ms`, `scan.video_info`, `scan.zaehler`).
- **Befund (Testumgebung, künstliches Tafel-Video):** Das Lesen einer Tafel kostet ~8 ms je Bild, das Dekodieren unter 2 ms. Der alte Weg verliert die Zeit beim Abspielen/Springen im Video: Viele Bilder fallen aus und müssen danach einzeln angesprungen werden (z. B. 4-min-Video: Lesen 23 s + Lücken nachlesen 21 s).
- **Neuer Weg „Schneller Scan“** (Häkchen im Reiter Scan, an als Standard; `src/views/scanfast.js`):
  - Video zerlegen mit eigenem MP4/MOV-Leser `src/core/mp4.js` (liest nur die Inhaltsangabe `moov`, nie das ganze Video) – **statt mp4box.js**: In der Arbeitsumgebung gab es kein Internet, um eine feste Version + SRI zu prüfen und zu testen; der eigene Leser ist mit echten Testvideos gegen ffprobe geprüft und kann später ausgetauscht werden. Keine neue externe Adresse, CSP unverändert.
  - Dekodieren mit `VideoDecoder` (Hardware bevorzugt, H.264 und HEVC), je Bild nur die Tafel-Felder auf eine kleine OffscreenCanvas, Lesen parallel in Web Workern (`src/core/scanworker.js`, Rechenkerne − 1, 2 bis 8) mit genau derselben Lese-Logik wie bisher (`src/core/fieldread.js`, von altem und neuem Weg gemeinsam benutzt). Lange Videos dekodieren bis zu 3 Decoder parallel (Schnitt an Schlüsselbildern).
  - **a) Grobdurchgang:** nur die Schlüsselbilder, wenn sie höchstens 2 s auseinander liegen, sonst 1 Bild pro Sekunde (dann wird alles dekodiert, aber nur 1 Bild/s gelesen).
  - **b) Feindurchgang:** ±3 s um jede erkannte Änderung von Punkten, Uhr-Start/-Stopp und Viertel; dort wird dekodiert und im eingestellten Abstand (1 oder 2 Ablesungen pro Sekunde) nachgelesen, was noch fehlt. **Abweichung vom Auftrag:** Standard ist *nicht* jedes Bild zu lesen – das kostete im Test 10× so viel Zeit (212 s statt 22 s) ohne Gewinn, weil der Verlauf gleichmäßige Abstände braucht. Für das Mehrbild-Lesen (Prompt 07) gibt es den Schalter `FEIN_ALLE_LESEN` in `src/core/scanplan.js`.
  - **c) PaddleOCR** erst nach dem Verlauf, nur an unsicheren Änderungen, höchstens 150 Ausschnitte (`ZWEIT_MAX`).
  - Gedreht gespeicherte Videos (90°/180°/270°, z. B. iPhone quer „andersherum“) laufen auch schnell.
- **Rückfall auf den alten Weg** (Video schnell abspielen), wenn der schnelle nicht geht: Browser ohne WebCodecs, Codec ohne Unterstützung (z. B. HEVC), WebM, fragmentiertes MP4, gespiegeltes Video, Fehler unterwegs. Über dem Start steht, welcher Weg läuft und warum; beim Rückfall mit dem Tipp „Am iPhone unter Einstellungen > Kamera > Formate ‚Maximale Kompatibilität‘ (H.264) wählen“.
- **Fortschritt** zeigt „x-fach Echtzeit“ und die Restzeit. Pausieren und Fortsetzen bleibt (schneller Scan setzt in seiner Phase fort, alte Scans auf dem alten Weg).
- **Ergebnis (Testumgebung: 2 Rechenkerne, ohne Grafikchip, künstliches Tafel-Video 1280 × 720):** 10 min Video 63 s → 22–24 s; 10 min mit 2 Ablesungen/s 117 s → 36 s; 4 min mit Schlüsselbild alle 4 s 46 s → 28 s. Genauigkeit gleich oder besser (Stand 100 % statt 99,6–99,9 %, Uhr 100 % statt 94–98 %, alle Körbe, Zeitfehler 0 s statt Ø 0,25 s). Tabelle in README 6.6. **Messung am echten Video auf dem M5 steht aus.**
- Hilfe: neue Frage „Der Scan eines Spielvideos dauert lange.“
- Tests: `tests/mp4.test.mjs` (6 Testvideos: H.264 mit B-Bildern, Inhaltsangabe am Ende, 29,97 Bilder/s MOV, HEVC hvc1/hev1, gedreht – Positionen, Größen, Zeiten, Schlüsselbilder, Codec-Kennung gegen ffprobe), `tests/scanplan.test.mjs` (Grob/Fein-Planung, Fenster um Änderungen, Fortsetzen, PaddleOCR-Auswahl, Zeitmessung, Tempo/Restzeit mit künstlichen Daten), `tests/rotate.test.mjs` (Ausschnitte aus gedrehten Videos).

## 2026-12-08 (3) – Prüfbericht je Spiel (Messrunde, keine neuen Funktionen) · App-Version `2026-12-08.3`
Ziel: messen, ob die Kernkette an einem ganzen echten Spiel trägt – Anzeigetafel scannen → TeamSL-Bericht oder Play-by-Play → Körbe abgleichen → Clips.
- **Neuer Reiter „Prüfbericht“** in der Spiel-Auswertung (`#/spiel/<id>`, `src/views/pruefung.js`, Logik `src/core/pruefung.js`):
  - **Kennzahlen:** Videolänge, Scan-Dauer (gemessen), Anteil lesbarer Tafel-Sekunden (plus Einzelbilder passend), Körbe laut Tafel vs. laut Bericht/Play-by-Play, automatisch zugeordnete Körbe, nicht zugeordnete mit Grund, mittlere und größte Zeitabweichung, Endstand Tafel vs. Bericht.
  - **Zeitabweichung:** Play-by-Play – Videozeit der Tafel-Änderung gegen die Bericht-Spieluhr (über die gescannte Uhr ins Video gelegt); TeamSL – gescannte Spielzeit gegen die Spielminute im Bericht (0 = richtige Minute).
  - **Schnellprüfung:** unsichere Körbe zuerst (geringe Sicherheit, Abweichung > 5 s, Lücke in der Tafel, Zeit nur geschätzt), danach alle übrigen. Je Korb Clip −8 s bis +2 s. „Stimmt“ (J), „Falsch“ (K, Fehlerart 1–4: kein Korb im Clip, Zeit daneben, falsches Team, falsche Punkte), „Anderer Spieler“ (N, Nummer antippen oder eintippen + Enter, wird im Korb übernommen). ←/→ zurück/weiter, Leertaste = Clip nochmal, Esc = fertig. Große Knöpfe fürs Tablet. Prüfzeit wird gemessen.
  - **Quote nach der Prüfung:** automatisch richtig = bestätigt / geprüft, gesamt und getrennt nach Heim und Gast, dazu die Fehlerarten.
  - **Export `pruefbericht.json`:** nur Zahlen, Zeiten, Spielstände, Trikotnummern, Fehlerarten – keine Namen, keine Bilder, keine Videodaten, kein Dateiname. Dazu App-Version (`src/version.js`), Browser/Gerät, Name der Tafel-Vorlage bzw. Halle, Kamera-Einstellungen (Standort aus der Halle, Kamera-Ausgleich, Auflösung, Schritt, Spuren, Zweitmeinung). Format in README 6.5.
- **Scan misst seine Dauer:** jeder Lauf (Start bis Ende, auch nach Pausieren/Fortsetzen) landet in `scan.runs` mit Spuren, Kamera-Ausgleich, Zweitmeinung und Auflösung. Ältere Scans zeigen „–“ (einmal neu scannen).
- Beim Laden einer Tafel-Vorlage oder Halle merkt sich das Spiel deren Namen (`calibration.preset`). „Neu abgleichen“ warnt jetzt auch, wenn schon geprüft wurde.
- Spielansicht: Die 5 Reiter brechen auf schmaler Seitenspalte (Tablet) in zwei Zeilen um statt abgeschnitten zu werden.
- Tests `tests/pruefung.test.mjs` (künstliche Daten, Spieler „Test A1“ …): alle Kennzahlen genau nachgerechnet, TeamSL und ohne Bericht, Reihenfolge, Quote, Export ohne Namen, Geräte-Erkennung, dazu die ganze Kette mit einem künstlichen Spiel. Lokal im Browser geprüft: PC 1440 × 900 mit Tastatur, Tablet 1024 × 768 und 768 × 1024 mit Antippen, Export heruntergeladen und auf Namen geprüft, ein echter Scan-Lauf speichert seine Dauer – keine Fehler.

## 2026-12-08 (2) – Team und Einzelspieler getrennt, ruhigere Seiten, KI findet Korb, Spieler und Ball-Tempo
- **Zwei Bereiche statt einer vollen Leiste:** oben links Umschalter **Team | Einzelspieler** (`src/views/topbar.js`, `NAV_TEAM`/`NAV_EINZEL`). Team: Übersicht, Spiele, Spieler, Würfe, Fünfer, Video, Export, Verein. Einzelspieler: Wurftraining und Entwicklung je Spieler. Die App merkt sich den letzten Bereich (`ps2:area`); die Suche gibt es nur im Team-Bereich.
- **Einzelspieler** (`#/einzel`, `#/einzel/<name>`, `src/views/einzel.js` neu geschrieben): großer Start „Name + 🏀 Training starten“, Tipps zum Filmen, Spieler mit letzten Trainings. Je Spieler eine **Entwicklungsseite**: Quote, beste Serie, Entfernung Ø, Swish-Anteil; Quote je Training; Wurfform; Würfe nach Position; wie die Würfe enden; alle Trainings. Aus einem Training geht „Zurück“ dorthin.
- **Team-Seiten aufgeräumt:** Übersicht mit Reitern **Überblick · Würfe · Verlauf · Fünfer** statt alles untereinander (`dash.js`). Spielerseite ohne Trainingsliste (nur ein Link „Wurftraining ansehen“), Spielerkarte öffnet als Fenster. „Würfe“ zeigt nur noch Spielwürfe.
- **KI findet den Korb selbst** (`findHoop` in `src/core/rimfind.js`): sucht das **Brett** (helle, gerade Linien: Rahmen und inneres Rechteck) und daraus den Ring, sonst den Ring direkt über Form/Farbe + Netz. Läuft beim Start automatisch (bis zu 3 Versuche, braucht keine KI-Modelle) und beschriftet **Brett, Ring, Netz**. Antippen bleibt als Weg, wenn sie nichts Sicheres findet. Am Testvideo: Ring ohne Antippen genau gefunden; an Niclas' Hallen-Screenshots: 2 von 3 (die Aufnahme vom Boden schräg nach oben klappt nicht).
- **Mehrere Spieler mit Skelett:** bis zu 3 Personen (`vision.poses`). Werfer = wer den Ball in der Hand hat, sonst wer es zuletzt war, sonst der Größte; er wird hell gezeichnet, die anderen blass. Wurfform und Entfernung kommen nur vom Werfer.
- **Ball-Tempo:** live neben dem Ball in km/h (Maßstab am Korb über den Ring 0,46 m, sonst über die Körpergröße des Werfers) und je Wurf das **Abwurf-Tempo** (in Liste, Statistik und CSV). Schätzung: nur die Bewegung quer zur Kamera ist sichtbar.
- Hilfe erklärt die beiden Bereiche und die neue Erkennung.

## 2026-12-08 – Dashboard wie im Design, neutrales Aussehen, Wurf-Tracking neu
- **Ganze App neutral statt grün:** dunkle Grautöne, Weiß als Akzent (Knöpfe, Treffer, Heatmap). Fehlwurf/Fehler bleiben rot, Warnungen gelb.
- **Seitenrahmen wie im Design-Template:** Kopfzeile mit Suche (Spieler, Spiele, Gegner), Mannschaft wählen, Saison, Hinweise (offene Schritte je Spiel), Nutzer-Menü (Einrichtung, Hilfe, Abmelden). Links eine Icon-Leiste **Übersicht · Spiele · Spieler · Würfe · Fünfer · Video · Export · Verein · Hilfe**, am Handy unten vier Punkte + „Mehr“ (`src/views/topbar.js`).
- **Übersicht** (`#/`, `#/uebersicht/<id>`, `src/views/dash.js`) – Spielanalyse wie im Design: Spielkopf mit Ergebnis, Spiel wählen, Viertel (Gesamt/V1–V4) und Ansicht (Würfe/Heatmap); **Spielerliste** zum Antippen; **Taktikboard** mit Treffern/Fehlwürfen oder Heatmap nach 9 Zonen und Spielerkarte; **Spielübersicht** (Feldwurfquote mit Viertel-Linie, Dreier je Viertel, Rebounds Off/Def, Ballverluste, effektive Wurfquote, Freiwürfe); **Wurfverteilung** (Zone/Mitteldistanz/Dreier); **Punkte im Spielverlauf** je 2 Minuten mit stärkster Phase; **Punkte pro Viertel**; **Beste Aufstellungen**; **Letzte Aktionen**; **DBB-Abgleich** (Körbe mit Videostelle, Viertel synchronisiert). Fehlen Daten (z. B. Fehlwürfe im TeamSL-Bericht), steht das ehrlich dran statt erfundener Zahlen.
- **Wurforte:** beim Mitzählen optional „Wurfort antippen“ (Halbfeld erscheint nach jedem Wurf, Einstellung in ⚙), sonst in der Übersicht „Wurforte eintragen“. Gespeichert in `calibration.wurforte`.
- **Spieler** (`#/spieler`, `#/spieler/<name>`, `src/views/players.js`): Kader mit Punkteschnitt; Spieler-Dashboard wie im Design – Saison/Letztes Spiel, Würfe/Heatmap, 7 Kennzahlen, Wurfkarte, **Zonen im Vergleich zum Team**, Punkte pro Spiel mit Schnittlinie, Woher die Punkte kommen, **Spielerkarte als PNG 1080 × 1350** (teilen/herunterladen). Darunter das Wurftraining des Spielers.
- **Würfe** (`#/wuerfe`): Wurfkarte/Heatmap aus allen Spielen mit Filter Spiel/Spieler/Viertel, Zonen-Tabelle, offene Wurforte – und das Wurftraining (ersetzt „Einzelspieler“, `#/einzel` leitet um).
- **Fünfer** (`#/fuenfer`): beste Aufstellungen der Saison (Minuten, Punkte, Gegnerpunkte, +/–, pro 10 Min) und **Spieler-Einfluss** (+/– auf 40 Minuten). **Video** (`#/video`): alle Spiele mit Anzahl Szenen. **Export** (`#/export`): Saison-Statistik, Spiele und alle Würfe als CSV, Sicherung als JSON.
- **Verein:** Kopf wie im Design, links Mannschaften zum Auswählen, rechts **Kader-Tabelle** mit „Verknüpft: Bericht / Video“.
- Rechenkern `src/core/gamestats.js` (eine Statistik für alle Quellen: selbst gezählt, Play-by-Play, TeamSL-Bericht, Video-Körbe; Zonen, Fünfer, Saison je Spieler). Tests `tests/gamestats.test.mjs`.
- **Wurf-Tracking deutlich verbessert** (`src/core/shotlogic.js`, neu `src/core/rimfind.js`, `src/core/shotgeo.js`):
  - **Ring setzen genau:** linken und rechten Ringrand antippen, mit **Lupe** (3-fach); Ellipsenhöhe einstellbar (Ring von unten/oben gesehen); die App schärft über das Bild nach. **„Automatisch suchen“** findet Ring + Netz über Form, Farbe und Maschen. Netz-Rahmen gestrichelt sichtbar. Ursache der Fehler vom 07.12.: Der gesetzte Ring lag über bzw. unter dem echten Ring → alles „daneben“.
  - **Ring folgt der Kamera** (Bildmuster um den Ring, nicht die Farbe), falls das Stativ verrutscht.
  - **Wurf erkennen:** Abwurf über das Skelett (Ball verlässt die Hände nach oben), Ball darf **oben aus dem Bild** fliegen, kurze Ballpausen werden überbrückt; Dribbeln zählt nicht.
  - **Treffer erkennen:** Kreuzung der Ringebene, **Ball im Netz** (auch bei wenigen Bildern pro Sekunde) oder **Netz bewegt sich**, während der Ball verdeckt ist. Fehlwurf, Ring raus, links/rechts vorbei und **Airball** werden unterschieden.
  - **Wie gut war der Wurf:** Art (Swish, Ring rein, Ring raus, vorbei, Airball), **Eintrittswinkel**, Scheitelhöhe über dem Ring, Wurfform wie bisher.
  - **Entfernung zum Korb** je Wurf (Schätzung aus Ring- und Körpergröße, Kamera-Neigung über die Ellipsenform), Einstellung Körpergröße und Linse; Position **„Auto“** ordnet nach Entfernung (Korbleger, Mitteldistanz, Freiwurf, Dreier).
  - Skelett geglättet (weniger Zittern), optional **genaueres Skelett** (MediaPipe Pose full, 9,4 MB, mit Prüfsumme).
  - Tests: `tests/shots2.test.mjs` (oben raus, Ball im Netz, Netz-Bewegung, Airball, Swish/Seite, Dribbeln), `tests/rimfind.test.mjs`, `tests/shotgeo.test.mjs`. Ring-Suche an den echten Hallen-Screenshots geprüft: 1 von 3 automatisch gefunden (Gegenlicht und rote Wand erschweren es) – deshalb ist Antippen mit Lupe der Hauptweg.

## 2026-12-06 (5) – Bilder lesen repariert, Gegneranalyse, Vereinslogo, Play-by-Play Bild für Bild
- **Fehler behoben: Foto/Screenshot einer Kaderliste wurde nicht gelesen** („keine Namen erkannt“). Ursache: Tesseract im Browser stolpert über Tabellenlinien und farbige Zeilen. Neu `src/core/ocrprep.js`: Text gegen den lokalen Hintergrund schwarz/weiß, lange Linien entfernen, dunkles Design umkehren, vergrößern; mehrere Versuche, bestes Ergebnis zählt. Reste von Linien („|“, „/“) werden ignoriert. Auf der Live-Seite mit dem echten Screenshot geprüft: 18/18 Namen.
- **Gegneranalyse** (`#/gegner/<id>`, `src/views/scout.js`, `src/core/scout.js`, Verein → Gegner → „🔎 Analysieren“): Daten füttern – Spielberichte (PDF, mehrere), Fotos/Screenshots (DBB-App, basketball-bund.net), eingefügter Text, CSV/Textdatei, eigene Spiele mit Spielbericht. Erkennt selbst Ergebnisse, Tabelle, Spielerstatistik. Auswertung mit festen Regeln (ohne KI-Schlüssel): Bilanz, Punkte pro Spiel, Heim/Auswärts, hohe Siege/Niederlagen, enge Spiele, Form, je Tabellenregion und gegen Teams auf eigener Höhe, bester Spieler, Abhängigkeit von wenigen, Dreier, Zweier-Anteil, Freiwurfquote (schwache/sichere Werfer), Foulgefährdete, „zuletzt stark“, Viertel. Gespeichert beim Gegner (`scout`). Test `tests/scout.test.mjs`.
- **Logos** für Verein und Gegner (auf dem Gerät auf 192 px verkleinert, als Daten-URL gespeichert).
- **Play-by-Play-Aufnahme:** Leser geht jetzt **Bild für Bild** durch das Video (Springen statt Echtzeit) mit anpassender Schrittweite; bei schnellem Scrollen bis zum Einzelbild zurück (`Stitcher.probe`). Noch nicht mit einer echten Aufnahme im Browser geprüft.

## 2026-12-06 (4) – Kaderliste per Screenshot: Vor- und Nachname richtig
- Texterkennung nutzt jetzt die **Position jedes Wortes** (`ocrToLines`): Spalten einer Tabelle (z. B. „Nachname | Vorname“ von der Verbandsseite) bleiben getrennt, Doppelnamen bleiben zusammen („Maroto Rodeiro | Rodrigo Florencio“ wurde vorher auf zwei Zeilen verteilt).
- **Kopfzeile erkennen** (`headerRoles`): „Nachname/Vorname“, „Name/Vorname“, „Nr/Name/Vorname/Jahrgang“, auch mit Sortier-Pfeilen oder auf zwei Zeilen verteilt → Spalten werden richtig zugeordnet, Name als „Vorname Nachname“.
- Ohne Kopfzeile ist die Reihenfolge nicht sicher: Knopf **„↔ Vor- und Nachname tauschen“** nach dem Erkennen.
- Geprüft mit einem echten Screenshot (18 Spieler, Tesseract 5 wie in der App): alle richtig, inkl. zwei Vornamen und Doppel-Nachname. Testdaten anonymisiert (`tests/fixtures/ocr_kaderliste.json`).

## 2026-12-06 (3) – Onboarding, Kader automatisch, KI zuerst
- **Onboarding** beim ersten Start (`#/willkommen`, `src/views/onboarding.js`): Willkommen („Die KI trägt ein – du bestätigst“) → Wofür? **Trainer/Team, Einzelspieler oder beides** → Verein + **Heimhalle** → Mannschaft + **Jahrgang** → Kader → Fertig mit „Erstes Spielvideo mit KI analysieren“. Einzelspieler: Name, Jahrgang, Trainingshalle. Jeder Schritt speichert sofort, „Später einrichten“ geht immer. Handy, Tablet und PC.
- **Kader automatisch erstellen** (`src/views/kaderimport.js`) – im Onboarding und in Verein → Mannschaft/Gegner:
  - 📄 **Spielbericht (TeamSL-PDF):** beide Teams werden gelesen, das eigene am Vereinsnamen erkannt (Allerweltswörter wie „TSV“ zählen nicht), Altersklasse wird übernommen. Ein PDF, das kein Spielbericht ist (z. B. Kaderliste), wird als Liste gelesen.
  - 📷 **Foto / Screenshot** einer Kaderliste, der Verbandsseite oder eines Spielberichtsbogens: Texterkennung im Browser (Tesseract).
  - 📋 **Liste einfügen**, z. B. von basketball-bund.net kopiert: versteht Nummer vorne/hinten, „Nachname, Vorname“, Spalten Nachname/Vorname, Geburtsdatum → Jahrgang, ignoriert Passnummern und Kopfzeilen (`parseRosterSmart`).
  - **Spieler ohne Nummer** (typisch bei Verbandslisten) werden gemerkt (`ohneNr`) und bekommen ihre Nummer automatisch beim Kader-Abgleich des ersten Spielberichts (`absorbPending`, strenger Namensvergleich).
- **Startseite** richtet sich nach der Rolle (Einzelspieler zuerst bzw. „Hallo Max“), Hinweis „In 2 Minuten eingerichtet“ solange nicht eingerichtet; beim allerersten Start direkt ins Onboarding.
- **KI zuerst:** „Spielvideo mit KI analysieren“ steht im Team-Bereich und auf der Startseite vorne; Kennzeichnung „KI-Analyse“.
- Profil (`store.profile`, Rolle/Name/Jahrgang) wie der Verein in `hall_presets` (`§profile:`) bzw. lokal `ps2:profile`. Tests in `tests/club.test.mjs` erweitert (Kader aus echtem Bericht, Listen-Formate, Spieler ohne Nummer).

## 2026-12-06 (2) – Verein & Voreinstellungen
- Neue Seite **Verein** (`#/verein`, `src/views/verein.js`, Menüpunkt 🛡️): einmal anlegen, bei jedem Spiel dabei.
  - **Verein:** Name, Kürzel, Farbe, Saison. Mannschaften heißen automatisch „Verein + Mannschaft“ (TSV Peiting U16).
  - **Mannschaften:** Bezeichnung, Jahrgang, Liga, Saison, Trainer, Farbe; **Kader mit fester Nummer**, Position, Jahrgang, Zähler „Spiele“; Schnell-Eingabe „7 Max Muster, 2010“.
  - **Hallen:** Name, Ort, Heimhalle, Spielfeld (Länge, Breite, Dreierlinie), Kamera-Standort, Notiz und die **Anzeigetafel** (Felder + Gelerntes).
  - **Gegner:** „Frei“ (nur Name, Kader je Spiel aus dem Bericht) oder „Kader merken“ (sammelt Nummern/Namen aus den Spielberichten).
- **Neues Spiel:** Mannschaft, Heim-/Auswärtsspiel, Gegner (Vorschläge, optional speichern) und Halle wählen. Kader und Farben (Live/Video) bzw. die **Anzeigetafel der Halle** (automatisch) werden übernommen. Gespeichert in `calibration.setup` = { teamId, oppId, hallId, side }.
- **Anzeigetafel:** „In Halle speichern“ / „Aus Halle laden“; Spiele ohne Halle können in einer Halle speichern. Laden einer Vorlage behält die Spiel-Zuordnung.
- **Spielbericht → Kader-Abgleich** über die Nummer: passt / neu / anderer Name (Trikottausch, gilt nur für dieses Spiel) / nicht gespielt. „Kader aktualisieren“ ergänzt neue Nummern und zählt das Spiel bei jedem Spieler; Gegner-Kader merken. Alte Spiele lassen sich dort einer Mannschaft zuordnen.
- Speicher ohne Datenbank-Änderung: Verein/Hallen/Gegner in `hall_presets` (Präfix `§club:`/`§hall:`/`§opp:`), Mannschaften wie bisher (`§team:` bzw. Tabelle `teams`, neu optional Spalte `meta`). Lokal: `ps2:club`, `ps2:halls`, `ps2:opps`.
- `#/teams` leitet auf `#/verein` um; `src/views/teams.js` entfernt. Logik in `src/core/club.js`, Test `tests/club.test.mjs`.

## 2026-12-06 – Anzeigetafel: Uhr mit Gedächtnis, Korrekturen, Verlaufs-Liste
- **Uhr mit Gedächtnis** (`decodeClockFull` in `src/core/timeline.js`): Zeigt die Tafel bei Auszeit/Pause einen Zähler, merkt sich die Suche die Spielzeit und erwartet danach die Rückkehr genau dorthin. Zähler von 0:00 hoch, von 1:00/0:30 runter, 2:00/15:00 Pausen-Zähler nach Viertelende, Tafel dunkel. Neue Ausgabe `clock.game` = echte Spielzeit (auch während des Zählers), `clock.detour`, Modi `aus-up|aus-down|aus-stop|aus-dunkel|korr|unlesbar`.
- **Spielregeln in der Suche:** Auszeit nur bei stehender Uhr, Viertel beginnt erst, wenn seine Uhr läuft (nach dem Schlusspfiff kein falsches „10:00“), Uhr-Korrekturen des Kampfgerichts, Videoschnitte selten (teuer).
- **Unlesbare Tafel** (Kamera verschoben/verdeckt): zählt nicht mehr mit; die Uhr meldet „unlesbar“ statt eine Zeit zu erfinden; Viertel/Teamfouls lesen dort nicht mit; Körbe in der Lücke werden am Ende der Lücke mit „Zeit unbekannt“ gemeldet.
- **Punkte-Korrekturen:** Nimmt das Kampfgericht 1–3 Punkte zurück, erkennt der Verlauf das (Markierung `korrektur`). Schutz: nur ein Schritt, nicht mehrere hintereinander, nicht bei unlesbarer Tafel – Lesefehler erzeugen keine Rücksprünge.
- **Verlaufs-Liste zum Synchronisieren** (`verlauf()` + Knöpfe „Verlauf als CSV/JSON“ im Scan-Tab): eine Zeile je Ereignis (Start, Korb, Korrektur, Auszeit/Pause Beginn+Ende, Viertelbeginn, Uhr-Korrektur, unlesbar/lesbar, jede volle Minute, Ende) mit Videozeit, Viertel, Spieluhr, gespielter Zeit seit Spielbeginn, Stand, Teamfouls. Format `prostats-v2/verlauf`.
- „Stand hier“ zeigt die echte Spielzeit, bei Auszeit den Zähler in Klammern. Der Abgleich mit Play-by-Play nutzt jetzt die echte Spielzeit.
- Schneller: 80-Minuten-Spiel in ~2 s statt ~24 s (Wahrscheinlichkeiten einmal je Bild lesen, nur sinnvolle Nachfolger prüfen).
- Neuer Test `tests/halle.test.mjs` (hartes simuliertes Spiel, 10 Zufallsspiele geprüft): Punkte 98–100 %, echte Spielzeit meist 97–99 % auf ±1 s, Auszeiten (hoch/runter/dunkel) 7–9 von 8–9, Punkte-Korrekturen alle erkannt, 0 falsche Rücksprünge. `tests/game.test.mjs`: Uhr 90 → 93 %, Auszeiten 4/8 → 8/8.

## 2026-12-04 – Übersichtlichere Struktur
- Zwei getrennte Bereiche **Team** und **Einzelspieler** mit Navigation (Handy unten, PC oben): Start · Team · Einzelspieler · Hilfe.
- **Start** (`home.js`): Einführung beim ersten Besuch (später über Hilfe wieder einblendbar), beide Bereiche mit Kennzahlen, zuletzt bearbeitet, „Wo liegt was?“.
- **Team** (`#/team`): neue Spiele mit „Du brauchst …“, Mannschaften, alle Spiele **gruppiert nach Mannschaft** mit Suche und Filter.
- **Einzelspieler** (`#/einzel`, `einzel.js`): Wurftraining, alle **Spieler** mit Quote und Mini-Verlauf; **Spielerprofil** (`#/spieler/<name>`) mit Quote gesamt, Entwicklung je Training, Positionen, Wurfform, allen Trainings.
- **Hilfe** (`#/hilfe`, `help.js`): Wege, wo die Daten liegen, Tipps, häufige Fragen.
- Zurück aus einem Spiel → Team, aus einem Training → Spielerprofil. `store.areaOf`, `store.db.getMany`.

## 2026-12-02 – README ausführlich
- README neu: alle Bereiche mit Reifegrad und Testständen, Eingangsmaterial (was wofür kam und wo es umgesetzt ist), Vision und Roadmap (kurz/mittel/lang), offene Entscheidungen, Datenmodell, Bibliotheken/Modelle, Anleitung „So fügt man etwas hinzu“, alle Tests mit Befehlen, Grenzen.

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
