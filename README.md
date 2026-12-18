# ProStats V2 – Basketball-Analyse im Browser

**Live:** https://prostats-v2.pages.dev · Web-App ohne Installation, fürs Handy gebaut, läuft auch am PC.

ProStats V2 macht aus Spiel- und Trainingsvideos Statistiken – ohne Stat-Crew und ohne teure Analyse-Dienste.
Die Grundidee für Amateurvereine: **Der Trainer wertet in 20 Minuten statt in 2 Stunden aus. Die App schlägt vor, der Trainer bestätigt.**

Drei Grundsätze gelten für jede Funktion:

- **Videos bleiben auf dem Gerät.** Auch 4K-Dateien mit mehreren GB werden direkt im Browser abgespielt und ausgewertet. Hochgeladen werden nur Spieldaten (ein paar KB pro Spiel). Wichtig bei Videos von Jugendspielern.
- **Keine KI-Kosten, keine API-Schlüssel.** Alle Erkennung läuft im Browser: eigene Bildverarbeitung, ein eigenes kleines neuronales Netz und frei verfügbare Modelle (PaddleOCR, MediaPipe).
- **Deutsch, DBB-Alltag, Handy zuerst.** TeamSL-Spielbericht, Play-by-Play aus der Spiel-App, Halle mit Handy auf dem Stativ.

---

## Inhalt

1. [Was die App heute kann – mit Reifegrad](#1-was-die-app-heute-kann--mit-reifegrad)
2. [Die Bereiche im Detail](#2-die-bereiche-im-detail)
3. [Eingangsmaterial: Was in die Entwicklung eingeflossen ist](#3-eingangsmaterial-was-in-die-entwicklung-eingeflossen-ist)
4. [Ziele und Roadmap](#4-ziele-und-roadmap)
5. [Offene Entscheidungen](#5-offene-entscheidungen)
6. [Technik und Aufbau](#6-technik-und-aufbau)
7. [Erweitern: So fügt man etwas hinzu](#7-erweitern-so-fügt-man-etwas-hinzu)
8. [Tests](#8-tests)
9. [Starten, verbinden, online stellen](#9-starten-verbinden-online-stellen)
10. [Grenzen und bekannte Probleme](#10-grenzen-und-bekannte-probleme)
11. [Sicherheit](#11-sicherheit)

---

## 1. Was die App heute kann – mit Reifegrad

Alle Ideen mit Stand und Plan (A Tafel/Bericht, B Ansehen/Zeigen, C Wurftraining, Später, Leitplanken): **[IDEEN.md](IDEEN.md)**.

**Legende:** ✅ fertig und mit echten Daten geprüft · 🟡 fertig, aber nur mit künstlichen Daten oder kurz im Browser geprüft – braucht einen Praxistest · 🧪 Grundgerüst / experimentell · ⏳ geplant

| Bereich | Was es macht | Reifegrad | Woran geprüft |
|---|---|---|---|
| **Tafel-Menü** (Einrichten) | Ein Menü für die Anzeigetafel: **Automatisch erkennen** (Tafel im Bild finden, Heim, Gast, Uhr, Viertel, Fouls zuordnen), **Von Hand einrichten** und **Ansehen / korrigieren** in einer großen Zoom-Ansicht (dünne Rahmen, Griffe, Pfeiltasten = 1 Bildpunkt, Stellen ±, „Liest falsch? – Merken“). Kennt die Regeln (4 × 10 min, Punkte steigen, Fouls 0–5, Viertel 1–4) und zeigt Verstöße je Feld. Liest flackernde LEDs aus 3 Bildern je Stelle | 🟡 | Echter Clip 26.11. vollautomatisch im Browser: 6/6 Felder, Heim 100 %, Gast 98,8 %, Uhr 97,4 % je Bild, Körbe 11/12, Endstand ✓. Künstliches Hallenvideo (4K und 1080p, Flackern): automatisch 6/6, von Hand 6/6, Korrigieren geprüft. **Niclas' echtes 4K-Spiel steht aus** |
| **KI-Scan** (Claude Haiku) | Liest die Anzeigetafel im ganzen Video mit Claude Haiku 5.5: Punkte, Uhr, Viertel, Teamfouls. 1–4 Ablesungen pro Sekunde (je 3 Bilder zusammengefasst), Mehrheit + Spielregeln über den Verlauf. Eigener Schlüssel nur im Browser, nur Tafel-Ausschnitte gehen raus. Test an 20 Stellen, Kosten vorher und live (≈ 30–40 Cent für 2 h bei 2/s), Pause/Fortsetzen | 🟡 | Künstliches Spiel mit 15 % falschen + 10 % fehlenden KI-Antworten: alle Körbe ±2 s; Browser mit Schein-KI am echten Clip 26.11.: Endstand ✓, Körbe ±0,5 s. **Mit dem echten Haiku noch nicht gelaufen** |
| **Lern-Protokoll** | ZIP mit den kniffligen Stellen eines Scans (Tafel-Bild, Ablesung, Ergebnis, Grund), Trefferquote je Feld, Kosten – zum Hochladen im Chat | 🟡 | Browser (Schein-KI, echter Clip): 60 Stellen mit Bildern |
| **Anzeigetafel auslesen** (automatisch) | Liest Punkte, Spieluhr, Viertel und Teamfouls aus dem Spielvideo, macht daraus einen sauberen Spielverlauf | 🟡 | **Am ersten ganzen echten Spiel (08.12.) gescheitert:** 1. Viertel fehlte, vieles falsch, zu langsam. Seit 15.12. neu einrichten mit dem Tafel-Menü, Mehrbild-Lesen gegen Flackern, Regeln beim Lesen (Viertel 1–4, Fouls 0–5). Bleibt 🟡, bis ein ganzes echtes Spiel bestanden hat (Messung mit dem Tafel-Testpaket, [6.6](#66-scan-tempo-messung-alt-vs-neu)). Bisher: echter Hallen-Clip (175 s): Heim 100 %, Gast 98–100 %, Uhr ~99 % sekundengenau, alle Körbe gefunden. Simuliertes Spiel mit Auszeit-Zählern, dunkler Tafel, Korrekturen, verschobener Kamera: Punkte 98–100 %, echte Spielzeit 97–99 % (±1 s), Auszeiten fast alle, Korrekturen erkannt, keine falschen Rücksprünge. Verlaufs-Liste (CSV/JSON) zum Synchronisieren |
| **Schneller Scan (WebCodecs)** | Video direkt dekodieren (Hardware), nur die Tafel ausschneiden, in mehreren Rechenkernen lesen: erst Schlüsselbilder bzw. 1 Bild/s, dann ±3 s um jede Änderung; PaddleOCR nur an unsicheren Stellen (max. 150); Messung je Phase; Rückfall auf den alten Weg mit iPhone-Tipp | 🟡 | Künstliche Tafel-Videos in Chrome (2 Rechenkerne, ohne Hardware-Dekodierung): 1,6- bis 3,3-mal schneller als der alte Weg (4 min → 28 s, 10 min → 22–36 s), Genauigkeit 100 % (alt 99,6–99,9 %), auch gedrehte Videos, Pausieren/Fortsetzen. Tabelle in [6.6](#66-scan-tempo-messung-alt-vs-neu). **Messung am echten 1-h-Video auf dem M5 steht aus** |
| **Tafel-Testpaket** (Export) | ZIP aus dem Reiter Scan: je Feld 2 Bilder/s genau die Ausschnitte, die der Scan liest, 10 Flimmer-Serien à 8 Bilder, Ablesung der App, Feld-Boxen, letzter Scan, Bericht ohne Namen – zum Messen an echten Spielen (`tests/tools/echtmessung.mjs`) | 🟡 | Am echten Clip (175 s) im Browser: schneller Weg 16 s, alter Weg 134 s, 2 MB (≈ 40 MB/h); Messung des Pakets = Messung im Browser. Erstes ganzes Spiel steht aus |
| **Vor dem Scan** (Karte unter dem Tafel-Menü) | Läuft nach „Stimmt – übernehmen“ von selbst: Spielbeginn finden (Uhr läuft von 10:00, Stand 0:0; Aufwärmen wird übersprungen), Lage der Tafel alle 2 min prüfen → Kamerabewegung melden, ab dort eigene Tafel. 60-s-Probe vor dem großen Scan; Lücken stehen im Ergebnis. Bestätigt wird in der Zoom-Ansicht (kein „3 Stellen bestätigen“ und kein „20-Stellen-Check“ mehr) | 🟡 | `tafel.test.mjs`, `regeln.test.mjs`; im Browser mit künstlichen Videos und dem echten Clip. **Echtes ganzes Spiel steht aus** |
| Ziffern-Netz | Eigenes kleines neuronales Netz für LED-Ziffern, lernt Korrekturen der eigenen Tafel | ✅ | Validierung 98,3 %; 297/300 künstliche Ziffern |
| PaddleOCR-Zweitmeinung | Großes fertiges Texterkennungs-Modell für unsichere Stellen | ✅ | Im Browser unter den Sicherheitsregeln geprüft |
| Kamera-Ausgleich (Tafel) | Findet die Tafel wieder, wenn das Stativ verrutscht | ✅ | Test mit verschobenen Bildern |
| **TeamSL-Spielbericht** (PDF) | Liest den FIBA-Bogen: Spieler, Punkte, Fouls, alle Körbe in Reihenfolge | ✅ | Echter Bericht, identisch mit dem Python-Original |
| **Play-by-Play aus der Spiel-App** | Liest eine Bildschirmaufnahme der Play-by-Play-Liste per Texterkennung | ✅ | Echte Aufnahme: 231 Aktionen, Endstand stimmt |
| **Körbe abgleichen** | Verknüpft „wann“ (Video) mit „wer“ (Bericht): **Automatisch**, **Auf den Punkt** (Stand) oder **Auf die Minute** (Spielminute laut Bericht → Uhr im Video). Export JSON/CSV | ✅ | 51/51 Körbe richtig, max. 1,9 s daneben (ein Viertel). **Ganzes echtes Spiel: Messung mit dem Prüfbericht steht aus** |
| **Prüfbericht & Schnellprüfung** | Misst die Kette je Spiel (Videolänge, Scan-Dauer, lesbare Tafel-Sekunden, Körbe Tafel vs. Bericht, zugeordnet/nicht mit Grund, Zeitabweichung, Endstand); Schnellprüfung unsichere Körbe zuerst, Clip −8/+2 s, Stimmt/Falsch/Anderer Spieler, Quote Heim/Gast; Export `pruefbericht.json` ohne Namen | 🟡 | `pruefung.test.mjs` (künstliche Daten + ganze Kette mit künstlichem Spiel), lokal im Browser auf PC (Tastatur) und Tablet quer/hoch (Antippen). Noch kein echtes Spiel |
| **Boxscore** | Minuten, Plus/Minus, Punkte, Würfe, Fouls je Spieler | ✅ | Echte Play-by-Play-Daten |
| **Highlights** | Szenen anspringen und als Clip-Folge abspielen | ✅ | Im Browser |
| **Highlight-Tape als Video** | Körbe (Filter Team/Spieler) hintereinander als ein Video mit Titelbild und Einblendung: Punkte, Schütze, Viertel/Uhr, Stand danach, „Korb 3/24“; mit Ton; MP4 (sonst WebM), bleibt auf dem Gerät | 🟡 | Browser (echter Clip, 14 Körbe → 62 s Video mit Ton) |
| **Live filmen & mitzählen** | Spiel mit dem Handy filmen, Punkte per Knopf, Spielstand wird eingeblendet und ins Video eingebrannt | 🟡 | Logik-Tests, im Browser getestet; erste echte Nutzung steht aus |
| **Video anschauen & eintragen** | Fertiges Video abspielen und Aktionen mit Videozeit antippen | 🟡 | Logik-Tests, im Browser |
| **Onboarding** | Erster Start: Team, Einzelspieler oder beides → Verein, Heimhalle, Mannschaft mit Jahrgang, Kader → erstes Video mit KI analysieren | 🟡 | Lokal im Browser (Handy, Tablet, PC) |
| **Kader automatisch** | Aus Spielbericht-PDF, Foto/Screenshot (Texterkennung) oder kopierter Verbandsliste; Spieler ohne Nummer bekommen sie aus dem ersten Spielbericht | 🟡 | Logik am echten Bericht-Beispiel + Listen-Formate; PDF/Foto im Browser noch nicht |
| **Gegneranalyse** | Daten füttern (Spielberichte, Screenshots, Listen, CSV, eigene Spiele) → Bilanz, bester Spieler, Dreier, Freiwürfe, hohe Siege/Niederlagen, Form, Tabellenregionen, Viertel | 🟡 | Logik-Tests (`scout.test.mjs`), lokal im Browser |
| **Verein & Voreinstellungen** | Verein → Mannschaften (Jahrgang, Liga) → Kader mit fester Nummer; Hallen mit Anzeigetafel, Spielfeld, Kamera; Gegner frei oder mit gemerktem Kader. Neues Spiel übernimmt alles, Spielbericht wird über die Nummer mit dem Kader abgeglichen | 🟡 | Logik-Tests (`club.test.mjs`), lokal im Browser (Handy + PC) |
| **Mannschaften & Kader** | Spieler nach jedem Korb antippen, erweiterte Statistik | 🟡 | Logik-Tests, im Browser |
| **Fernbedienung** | Zweites Handy steuert den Spielstand (QR-Code, ohne Login) | 🟡 | Im Browser mit zwei Fenstern |
| **Wurftraining mit KI** | Handy aufs Stativ, KI findet Brett/Ring/Netz selbst (oder Ring mit Lupe setzen), bis zu 3 Skelette mit Werfer-Wahl, Ball-Tempo: Abwurf über das Skelett, Ball auch oben aus dem Bild, Treffer über Ringebene, Ball im Netz oder Netz-Bewegung; Wurfart (Swish/Ring/vorbei/Airball), Eintrittswinkel, Entfernung, Wurfform | 🟡 | Unit-Tests mit künstlichen Bahnen (`shots`, `shots2`, `rimfind`, `shotgeo`), Ring-Setzen an einem Hallen-Standbild. Erster Hallentest (07.12., alte Version) scheiterte am falsch gesetzten Ring → neu gebaut, **neuer Hallentest steht aus** |
| Login & Cloud-Speicher | Supabase, jeder sieht nur seine eigenen Spiele | ✅ | Zugriff von außen geprüft |
| Spieler-/Objekt-Tracking | Spieler im Video verfolgen | ⏳ | Entscheidung offen, siehe [5.](#5-offene-entscheidungen) |
| **Übersicht (Spielanalyse)** | Wie im Design-Template: Spielerliste, Taktikboard mit Würfen/Heatmap, Kennzahlen, Wurfverteilung, Spielverlauf, Viertel, Fünfer, letzte Aktionen, DBB-Abgleich | 🟡 | Lokal mit Beispieldaten (Handy + PC), `gamestats.test.mjs` |
| **Spieler-Dashboard** | Saison/letztes Spiel, 7 Kennzahlen, Wurfkarte, Zonen vs. Team, Punkte pro Spiel, Woher die Punkte, Spielerkarte als PNG | 🟡 | Lokal mit Beispieldaten |
| **Würfe, Fünfer, Video, Export** | Wurfkarte aller Spiele, beste Aufstellungen + Spieler-Einfluss, Szenen je Spiel, CSV/JSON | 🟡 | Lokal mit Beispieldaten |
| Wurfkarte (Shot Chart) im Wurftraining | Wurfposition auf dem Halbfeld | ⏳ | Entfernung je Wurf gibt es schon, Richtung fehlt noch |
| **Seitenrahmen & Aussehen** | Kopfzeile mit Suche, Mannschaft, Saison, Hinweisen; Icon-Leiste links (PC) bzw. unten (Handy); neutrale Farben ohne Grün | 🟡 | Im Browser (Handy- und PC-Größe) mit Beispieldaten |

---

## 2. Die Bereiche im Detail

### Aufbau der App (für neue Nutzer)

Zwei Bereiche, oben links umschaltbar: **Team** (Spiele, Mannschaft, Verein) und **Einzelspieler** (Wurftraining, Entwicklung je Spieler). Die App merkt sich den letzten Bereich. Navigation wie im Design-Template: am PC/Tablet eine Icon-Leiste links, am Handy unten (Team: Übersicht, Spiele, Spieler, Würfe, „Mehr“; Einzelspieler: 3 Punkte). Oben: Suche über Spieler, Spiele und Gegner, Mannschaft wählen (gilt für Übersicht, Spieler, Würfe, Fünfer), Saison, Hinweise zu offenen Schritten, Nutzer-Menü. Farben neutral (Grautöne, Weiß als Akzent).

| Seite | Adresse | Was dort ist |
|---|---|---|
| 👋 **Willkommen** | `#/willkommen` | Onboarding beim ersten Start (später über das Nutzer-Menü erneut) |
| **Übersicht** | `#/`, `#/uebersicht/<id>` | Spielanalyse des letzten oder gewählten Spiels in Reitern (Überblick · Würfe · Verlauf · Fünfer): Viertel/Ansicht wählen, Spielerliste, Taktikboard (Würfe/Heatmap, Spielerkarte), Spielübersicht (FG, Dreier, Rebounds, Ballverluste, eFG, Freiwürfe), Wurfverteilung, Punkte im Spielverlauf, Punkte pro Viertel, beste Aufstellungen, letzte Aktionen, DBB-Abgleich, Wurforte eintragen |
| **Spiele** | `#/team` | Neues Spiel (3 Wege), Mannschaften, alle Spiele nach Mannschaft mit Suche und Filter |
| **Spieler** | `#/spieler`, `#/spieler/<name>` | Kader mit fester Nummer; Spieler-Dashboard (Saison/letztes Spiel, Kennzahlen, Wurfkarte, Zonen vs. Team, Punkte pro Spiel, Woher die Punkte, Spielerkarte als PNG im Fenster) und Link zu seinem Wurftraining |
| **Würfe** | `#/wuerfe` | Wurfkarte/Heatmap aus allen Spielen mit Filtern, Zonen, offene Wurforte |
| 🏀 **Einzelspieler** | `#/einzel`, `#/einzel/<name>` | Eigener Bereich: Training starten (Name), Spieler mit letzten Trainings; je Spieler Entwicklung (Quote je Training, beste Serie, Entfernung, Swish, Wurfform, Positionen, wie die Würfe enden, alle Trainings) |
| **Fünfer** | `#/fuenfer` | Beste Aufstellungen der Saison oder je Spiel, Spieler-Einfluss (+/– auf 40 Min) |
| **Video** | `#/video` | Alle Spiele mit Videodatei und Anzahl Szenen |
| **Export** | `#/export` | Saison-Statistik, Spiele, alle Würfe (CSV), Sicherung (JSON) |
| 🛡️ **Verein** | `#/verein` | Verein, Mannschaften mit Kader-Tabelle (Verknüpft: Bericht/Video), Hallen, Gegner. `#/teams` leitet hierher |
| ❓ **Hilfe** | `#/hilfe` | Alle Bereiche, Wege mit „Du brauchst / Ergebnis“, Wurftraining-Anleitung, Daten, häufige Fragen |

**Ordnung der gespeicherten Daten:** Team-Spiele stehen unter Team, gruppiert nach der eigenen Mannschaft (die Seite, die unter „Mannschaften“ angelegt ist, sonst Heim). Trainings stehen im Bereich Einzelspieler, gruppiert nach Spieler (Name ohne Unterschied bei Groß-/Kleinschreibung). Technisch liegt beides in derselben Tabelle `games`; der Bereich ergibt sich aus dem Modus (`store.areaOf`).

Aus einem Spiel geht „Zurück“ in den Team-Bereich, aus einem Wurftraining auf die Entwicklungsseite des Spielers (`#/einzel/<name>`).

### 2.1 🤖 Video automatisch auswerten (`#/spiel/<id>`, am besten am PC) – Bereich Team

Für ein fertiges Spielvideo, in dem die Anzeigetafel zu sehen ist. Vier Schritte und ein Prüfbericht, rechts als Reiter:

1. **Anzeigetafel** – das **Tafel-Menü** mit drei Wegen:
   - **Automatisch erkennen:** Die App sucht die Tafel im ganzen Bild (24 Stellen quer durchs Video, je 3 Bilder gegen das Flackern), findet die Zahlen und ordnet Heim, Gast, Uhr, Viertel und Teamfouls zu. Das Ergebnis erscheint in der Zoom-Ansicht – „Stimmt – übernehmen“.
   - **Von Hand einrichten:** Im Video grob eine Box um die Tafel ziehen. Dann in der Zoom-Ansicht rechts ein Feld wählen und im Bild auf die Zahl tippen (gestrichelt = erkannte Zahl) oder einen Rahmen eng um die Ziffern ziehen.
   - **Ansehen / korrigieren:** dieselbe Zoom-Ansicht für eine vorhandene Einrichtung (auch aus einer Halle geladen).
   - **Zoom-Ansicht** (bildschirmfüllend): Mausrad oder zwei Finger zoomen, leere Stelle ziehen = verschieben, Doppelklick = auf das Feld zoomen. Dünne Rahmen mit Griffen; feine Linien zeigen die Ziffernplätze. Pfeiltasten verschieben das gewählte Feld um 1 Bildpunkt (Umschalt = 5, Alt = Größe), dazu Knöpfe ← ↑ ↓ → schmaler/breiter/flacher/höher. Je Feld: Stellen − / +, „Neu einzeichnen“, „Entfernen“, und „Liest falsch? – Merken“ (echten Wert eintragen, die App lernt die Ziffern dieser Tafel). Rechts steht je Feld, was die App liest – mit ◀ ▶ an bis zu 24 Stellen im Video – und ob es zu den Regeln passt („⚠ Punkte fallen an 2 Stellen“, „Uhr über 10:00“, „Fouls über 5“).
   - **Regeln, die die App fest kennt** (`src/core/regeln.js`): 4 Viertel à 10 Minuten, Uhr läuft von 10:00 auf 0, Punkte steigen nur, Teamfouls 0–5 (jedes Viertel neu), Viertel 1–4. Sie helfen beim Zuordnen, beim Lesen (Viertel nur 1–4, Fouls nur 0–5), bei der Spielbeginn-Suche (nur 10:00) und im Verlauf.
   - Darunter **„Vor dem Scan“** (läuft nach dem Übernehmen von selbst): **Spielbeginn** – erstes Bild, in dem die Uhr von 10:00 herunterläuft und der Stand 0:0 ist; „Scan ab“ steht 5 s davor, änderbar. **Kamera** – alle 2 Minuten ein Bild; Bewegung, die der Ausgleich nicht schafft, wird gemeldet, mit „Neue Lage übernehmen“ oder „Dort neu einrichten“. Ab dort gilt eine eigene Tafel (**Abschnitte**, Chips oben im Reiter). Der Scan startet erst, wenn Heim, Gast und Uhr eingerichtet und in der Zoom-Ansicht übernommen sind – je Abschnitt.
   - Eingeklappt: **Für diese Halle speichern · Vorlagen** – dann ist die Tafel beim nächsten Spiel in derselben Halle schon da (einmal „Ansehen / korrigieren“ und übernehmen).
2. **Scan** – oben der **KI-Scan** (empfohlen), darunter eingeklappt „Ohne KI scannen“:
   - **KI-Scan:** eigenen Claude-API-Schlüssel eintragen (console.anthropic.com, bleibt nur in diesem Browser). **„An 20 Stellen testen“** zeigt 20 Tafel-Bilder mit dem, was die KI liest (< 1 Cent). **„Ganzes Spiel scannen“** schickt je Ablesung einen Tafel-Ausschnitt (220 px hoch, 3 Bilder zusammengefasst) an Claude Haiku 5.5 – 10 Bilder je Anfrage, 3 Anfragen gleichzeitig, das Video in Stücken à 30 s (das nächste wird schon geholt, während die KI liest). 1–4 Ablesungen pro Sekunde (Standard 2). Die Antworten („Heim|Gast|Uhr|Viertel|Fouls|Fouls“ oder „–“) werden Scan-Zeilen mit Wahrscheinlichkeiten; der Verlauf entscheidet mit den Spielregeln über alle Ablesungen (Mehrheit). Kosten vorher geschätzt, beim Scan live; bei „zu viele Anfragen“ wartet die App; Pause/Fortsetzen.
   - **Lern-Protokoll** (unter dem Verlauf): ZIP mit bis zu 60 kniffligen Stellen (Tafel-Bild, Ablesung, Ergebnis, Grund), Trefferquote je Feld, Kosten, Version – im Chat hochladen.
   - **Ohne KI scannen** – zwei Wege, über dem Start steht, welcher läuft:
   - **Schneller Scan** (Standard, Chrome/Edge, MP4/MOV mit H.264 oder HEVC): Das Video wird direkt dekodiert (Hardware), je Bild wird nur die Tafel ausgeschnitten und in mehreren Rechenkernen gleichzeitig gelesen. **Grobdurchgang:** nur die Schlüsselbilder (wenn höchstens 2 s auseinander), sonst 1 Bild pro Sekunde. **Feindurchgang:** ±3 s um jede Änderung von Punkten, Uhr-Start/-Stopp und Viertel wird im eingestellten Abstand (1 oder 2 Ablesungen pro Sekunde) nachgelesen. **PaddleOCR** fragt die App erst danach und nur an unsicheren Änderungen (höchstens 150 Ausschnitte). Auch gedreht gespeicherte Videos (90°/180°/270°).
   - **Alter Weg** (wenn der schnelle nicht geht – z. B. HEVC ohne Unterstützung, WebM, anderer Browser): Video läuft mit bis zu 16-facher Geschwindigkeit, auf Wunsch in bis zu 4 Spuren (64×), ausgefallene Bilder werden danach einzeln nachgelesen, unsichere Stellen fragt PaddleOCR. Tipp fürs iPhone: Einstellungen > Kamera > Formate „Maximale Kompatibilität“ (H.264).
   - **60-Sekunden-Probe** vor jedem neuen Scan (auch einzeln, Knopf „60-s-Probe“): liest die erste Minute ab Spielbeginn über den schnellen Scan (Sekunden). Unter 90 % lesbar: Hinweise, was einzurichten ist, oder „Trotzdem scannen“.
   - **Lücken** stehen im Ergebnis statt still zu fehlen: „Viertel 1: Tafel nicht lesbar von 0:00 bis 12:40“ bzw. „nicht gescannt“, mit „Hin“; auch in der Verlaufs-Liste und im Prüfbericht. Der Verlauf lässt einzelne falsche hohe Ablesungen am Anfang nicht mehr den Start blockieren („Punkte sinken nie“ gilt erst ab dem ersten bestätigten Stand).
   - Fortschritt mit **x-fach Echtzeit** und Restzeit, Pausieren und Fortsetzen. Nach dem Scan zeigt der Kasten **„Messung“** jede Phase (Laden, Grob/Lesen, Fein/Nachlesen, PaddleOCR, Verlauf) mit Sekunden und Anteil, dazu Zähler und Video-Daten (Codec, Auflösung, Bildrate, Schlüsselbild-Abstand). Kamera-Ausgleich, falls das Stativ verrutscht. Der **Verlauf** (Viterbi-Suche) glaubt nie einem Einzelbild: Punkte steigen nur in Schritten von 1–3 (zurück nur als einzelne Korrektur des Kampfgerichts), die Uhr läuft runter oder steht; zeigt die Tafel bei Auszeit/Pause einen Zähler (hoch, runter oder dunkel), merkt sich die Suche die Spielzeit und erwartet die Rückkehr genau dorthin. Unlesbare Stellen (Kamera verschoben) zählen nicht und werden als „unlesbar“ markiert. Letzte Minute als „55.2“. Mit Play-by-Play misst der Scan seine **Genauigkeit**. **Verlauf als CSV/JSON**: eine Zeile je Ereignis mit Videozeit, Viertel, Spieluhr, gespielter Zeit und Stand – zum Synchronisieren mit Play-by-Play, Statistik und Video.
3. **Spielbericht** – TeamSL-PDF hochladen *oder* eine Bildschirmaufnahme der Play-by-Play-Liste aus der Spiel-App (wird im Browser mit Tesseract gelesen). Optional – ohne Bericht fehlen nur die Namen.
4. **Körbe & Highlights** – Abgleich mit dem Bericht wählen: **Automatisch** (über den Stand, fehlende Körbe über ihre Minute), **Auf den Punkt** (nur Stand), **Auf die Minute** (Spielminute laut Bericht über die gelesene Uhr, dort die passende Tafel-Änderung). **Highlight-Tape als Video** unten: alle Körbe der Liste (Filter gelten) mit Einblendung, Aufnahme in Echtzeit. „Abgleichen“: Jeder Korb bekommt Videozeit (ein Klick spielt die Szene) und Spieler. Gelbe Einträge prüfen. **Boxscore**, **Highlights** (Filter, Clip-Folge), Export JSON/CSV. „Hier stimmt der Stand nicht“ nagelt den Verlauf fest, bringt der Erkennung die Ziffern bei und sammelt das Bild als Trainingsbeispiel (exportierbar).
5. **Prüfbericht** – misst, ob die ganze Kette an diesem Spiel trägt: Videolänge, Scan-Dauer (gemessen von Start bis Ende, alle Läufe), Anteil lesbarer Tafel-Sekunden, Körbe laut Tafel vs. laut Bericht/Play-by-Play, automatisch zugeordnete Körbe, nicht zugeordnete mit Grund (im Bericht, Tafel unlesbar · im Bericht, auf der Tafel nicht erkannt · auf der Tafel, nicht im Bericht · über dem Endstand · Korrektur · kein Bericht), mittlere und größte Zeitabweichung (Play-by-Play: gegen die Spieluhr; TeamSL: gegen die Spielminute), Endstand Tafel vs. Bericht. **Schnellprüfung:** unsichere Körbe zuerst (geringe Sicherheit, Abweichung > 5 s, Lücke in der Tafel, Zeit nur geschätzt), dann alle übrigen; je Korb läuft der Clip −8 s bis +2 s. Knöpfe **Stimmt** (J), **Falsch** (K, mit Fehlerart 1–4) und **Anderer Spieler** (N, Nummer antippen oder eintippen + Enter); ←/→ zurück/weiter, Leertaste = Clip nochmal. Die Prüfzeit wird gemessen (Pausen über 60 s zählen nicht). Danach: **automatisch richtig = bestätigt / geprüft**, getrennt nach Heim und Gast. **Export `pruefbericht.json`** (siehe 6.5) zum Auswerten in einem zweiten Claude-Account.

### 2.2 🎥 Live filmen & mitzählen (`#/live/<id>`, Handy) – Bereich Team

Nachbau einer Mitzähl-App im Stil von ScoreCastPro. Vollbild-Kamera, Spielstand-Tafel oben links, rechts Heim/Gast ↶ +1 +2 +3, links die Spieluhr, unten die Aufnahme. Querformat: Heim links, Gast rechts.

- **Einblendung** in 3 Vorlagen, wird auf Wunsch direkt ins Video eingebrannt (MP4/WebM, danach in Fotos/Dateien sichern).
- **Einstellungen:** Spielregeln (Viertellänge, Fouls), Mannschaften + Farben, Kader je Spiel, „Nach Punkten Spieler fragen“ (10 s Zeit zum Antippen), Fernbedienung, Protokoll als CSV.
- **📊 Statistik:** 2er/3er/Freiwurf getroffen/daneben, Rebounds offensiv/defensiv, Assist, Steal, Ballverlust, Block, Foul; **Wechsel** → Minuten und Plus/Minus; Boxscore live.
- Alles mit Videozeit protokolliert → Körbe, Highlights und Auswertung in der Spielansicht.

### 2.3 ✋ Video anschauen & selbst eintragen (`#/zaehlen/<id>`) – Bereich Team

Wie 2.2, nur mit einem fertigen Video vom Gerät statt der Kamera. Spulen, Tempo, jede Aktion bekommt die Videozeit.

### 2.4 🏀 Wurftraining mit KI (`#/wurf/<id>`, Handy) – Bereich Einzelspieler

Handy auf ca. 1–1,5 m Höhe aufs Stativ (Korb und Werfer von Kopf bis Fuß im Bild, über dem Ring etwas Platz), Ring setzen, werfen. Kamera oder Video vom Gerät.

- **Korb automatisch:** Sobald das Bild da ist, sucht die App **Brett, Ring und Netz** selbst (`findHoop` in `rimfind.js`: helle gerade Linien → Brett und inneres Rechteck → Ring darunter; sonst Ring über Form/Farbe + Netz-Maschen) und beschriftet sie. Bis zu 3 Versuche, nur sichere Funde. Das Brett wandert mit, wenn der Ring der Kamera folgt.
- **Ring setzen von Hand:** linken, dann rechten Ringrand antippen – Halten zeigt eine **Lupe** (3-fach). Die App schärft über das Bild nach (`rimfind.js`: Ellipse mit Ring-Farbe rundherum, Umgebung nicht, Netz-Maschen darunter). Ellipsenhöhe per Regler (Ring von unten/oben gesehen). **„Automatisch suchen“** übernimmt nur sichere Funde. Der **Netz-Rahmen** (gestrichelt) zeigt, wo die App das Netz beobachtet. **Ring folgt der Kamera** über das Bildmuster rund um den Ring.
- **Wurf erkennen** (`shotlogic.js`): Abwurf über das Skelett (Ball war in der Hand, fliegt jetzt über Schulterhöhe nach oben) oder Ball fliegt hoch über den Ring; Ball darf **oben aus dem Bild** fliegen; Dribbeln zählt nicht.
- **Treffer erkennen:** Kreuzung der Ringebene im Ring, **Ball im Netz** kurz nach „über dem Ring“ (auch bei wenigen Bildern/s) oder **Netz bewegt sich** (Helligkeitsänderung im Netz-Rahmen, gegen das eigene Grundrauschen), während der Ball verdeckt ist. Fehlwurf, Ring raus, links/rechts vorbei, **Airball** (Abwurf, aber nie am Ring).
- **Je Wurf:** Art (Swish, Ring rein, Ring raus, vorbei, Airball), Eintrittswinkel, Scheitelhöhe über dem Ring, **Entfernung** (`shotgeo.js`: Ring 0,46 m und Körpergröße → Abstand zur Kamera, Richtung aus dem Bild, Ring 3,05 m hoch → Abstand am Boden; Neigung des Handys aus der Ellipsenform). Position „Auto“ ordnet nach der Entfernung.

- **Ball-Erkennung doppelt:** MediaPipe EfficientDet (KI, Klasse „sports ball“) *und* klassisch über Bewegung + Ballfarbe im Ausschnitt um den Korb, mit Ausgleich für ein leicht wackelndes Stativ. Das KI-Modell allein fand im Test den Ball kaum – die zweite Erkennung trägt.
- **Treffer oder Fehlwurf** entscheidet die Stelle, an der der Ball die Ringebene fallend kreuzt. Abpraller von Ring/Brett werden abgewartet; bei kurzen Lücken wird die Flugkurve weitergerechnet (dann als „unsicher“ markiert).
- **Skelett** (33 Körperpunkte, MediaPipe Pose lite, optional „genauer“ = full) für **bis zu 3 Personen**. Werfer = wer den Ball in der Hand hat (sonst wer es zuletzt war, sonst der Größte); er wird geglättet und hell gezeichnet, die anderen blass. Je Wurf: Ellbogen beim Abwurf, tiefste Kniebeuge, Abwurfwinkel, Standort der Füße. Die Auswertung stellt **Treffer und Fehlwürfe gegenüber** – der Unterschied zeigt den Fehler.
- **Ball-Tempo** live in km/h neben dem Ball (Maßstab: Ring 0,46 m am Korb, sonst Körpergröße des Werfers) und **Abwurf-Tempo** je Wurf (erste 0,3 s nach dem Abwurf). Nur die Bewegung quer zur Kamera ist sichtbar → Schätzung.
- Quote, beste Serie, letzte 10 Würfe, **Positionen** (Frei, Korbleger, Freiwurf, Mitteldistanz, Ecken, Dreier) mit Quote je Position, Ton/Vibration.
- **Die KI schlägt vor, du bestätigst:** ✓/✗ von Hand, Rückgängig, jeden Wurf umdrehen oder löschen, ▶ springt im Video zum Wurf.
- Aufnahme mit eingebranntem Skelett, Ballbahn und Zähler. CSV-Export.

### 2.5 🛡️ Verein (`#/verein`) und 📱 Fernbedienung (`#/fern/<id>/<code>`)

- **Einmal anlegen, bei jedem Spiel dabei:** Verein (Name, Kürzel, Farbe, Saison) → Mannschaften (Bezeichnung, Jahrgang, Liga, Saison, Trainer) → Kader mit **fester Nummer**, Position, Jahrgang. Hallen mit Anzeigetafel-Vorlage, Spielfeldmaßen und Kamera-Standort. Gegner „frei“ oder „Kader merken“.
- **Neues Spiel:** Mannschaft, Heim/Auswärts, Gegner und Halle wählen → Kader, Farben und die Tafel der Halle sind schon da.
- **Anzeigetafel:** im Reiter „Anzeigetafel“ „In Halle speichern“ – beim nächsten Spiel in der Halle ist sie eingerichtet.
- **Spielbericht:** Kader-Abgleich über die Nummer (passt / neu / anderer Name / nicht gespielt), „Kader aktualisieren“ zählt das Spiel bei jedem Spieler, Gegner-Kader merken.
- Fernbedienung: Im Mitzähl-Modus einen QR-Code zeigen, zweites Handy scannt, steuert den Spielstand. Läuft über einen geheimen 16-stelligen Code (Supabase Realtime), ohne Login auf dem zweiten Handy.

---

## 3. Eingangsmaterial: Was in die Entwicklung eingeflossen ist

Was als Vorlage, Testmaterial oder Idee kam – und wo es gelandet ist. Videos und Originaldateien liegen **nicht** im Repo.

| Datum | Material | Wofür | Umgesetzt in |
|---|---|---|---|
| 25.11. | Spielvideo aus der Halle mit Anzeigetafel + **TeamSL-Spielbericht (PDF)** | Grundidee: Tafel auslesen und mit dem DBB-Bericht verknüpfen, „wann“ + „wer“ für jeden Korb | Version 1: Scan, Bericht, Körbe |
| 25.11. | Skript `spielbericht.py` (eigener Skill „spielbericht-teamsl“) | Bericht-Parser | `src/core/report-parse.js` (Port, gleiches Ergebnis) |
| 26.11. | Bildschirmaufnahme eines Spielvideos (1. Viertel, 175 s, Tafel gezoomt) | Echte Trainingsbilder für das Ziffern-Netz | `training/echt/`, `src/core/model.js` |
| 26.11. | Bildschirmaufnahme der **Play-by-Play-Liste** aus der Spiel-App | „Wer“ ohne PDF | `src/core/pbp.js`, `src/views/pbp-reader.js` |
| 26.11. | Rückmeldung zur Erkennung: Punkte dürfen nie zurückgehen (nur +1/+2/+3), 24-s-Uhr weg, Teamfouls zeigen, fertige Modelle nutzen statt alles selbst zu erfinden; Minuten, Plus/Minus, volle Statistik; Highlights aus Play-by-Play + Tafel + Video | Genauigkeit und Auswertung | Verlauf mit Regeln, PaddleOCR, Boxscore, Highlights |
| 26.11. | **Bildschirmaufnahme der App ScoreCastPro** + zweites Video, Wunsch nach 1:1-Nachbau, besseres Menü, Mannschaften, Löschen, Statistiken | Selbst mitzählen | Startseite mit Wegen, `src/views/live.js`, `src/core/livestate.js`, `board-draw.js` |
| 26.11. | Instagram-Reel zu NVIDIAs Tracking-Modell (LocateAnything) | Spieler/Objekte im Video verfolgen | Geprüft, Entscheidung offen (siehe [5.](#5-offene-entscheidungen)) |
| 27.11. | Wunschliste: Mannschaften mit Kader + Spieler antippen + erweiterte Statistik, Fernbedienung per zweitem Handy, neu scannen und echte Genauigkeit messen, Netz mit Original-Clip + Korrekturen nachtrainieren, Kamera-Ausgleich | Ausbau | Alles umgesetzt **außer** Nachtrainieren mit eigenem Clip (wartet auf Material) |
| 30.11. | „Repo ist jetzt öffentlich – mach es sicher“ | Sicherheit | CSP, Prüfsummen, GitHub-Schutz, anonymisierte Testdaten, `SECURITY.md` |
| 30.11. | Älterer Chatverlauf zur Idee **„CourtVision“** (KI-Basketball-Analyse, Marktbewertung, MVP 0.1 vom Juli in Next.js) | Einordnung und Strategie | Ergebnis: ProStats V2 deckt die damalige Roadmap (Upload, Marker, Clips, Score-Verlauf, Tafel-OCR, Spielerbezug, gehostet) ab; offen sind Wurferkennung im Spiel und Tracking. Ideen in [4.](#4-ziele-und-roadmap) übernommen |
| 01.12. | Instagram-Reel „Premier-League-Projekte mit KI“ (Ergebnis-Vorhersage, Spielerwert, KI-Scout) | Ideen | Übertragen: „Spieler-Einfluss & beste Fünfer“ (Roadmap) |
| 01.12. | Instagram-Reel zu Hand-Tracking mit MediaPipe | „So etwas als Wurftracker“ | Wurftraining mit KI |
| 06.12. | Ausrichtung: V2 = **KI trägt ein** (Unterschied zu V1, alles manuell); Verein → Mannschaft (Jahrgang) → Spieler mit fester Nummer, Halle, Gegner; Onboarding Team/Einzelspieler; Kader aus Verbandsliste oder Spielberichtsbögen | Erste Funktionen für alle Geräte | Verein & Voreinstellungen, Onboarding, Kader automatisch |
| – | Design-Entwurf **„ProStats Dashboard“** (Übersicht + Spielerseite + Verein, dunkles Design) | Funktionen und Aufbau der Auswertung | 08.12. eingebaut: Übersicht, Spieler, Würfe, Fünfer, Video, Export, Verein-Kader – ohne Grün, neutral |
| 07.12. | 3 Screenshots vom Wurftraining in der Halle (Handy am Boden, 0/16 Treffer) + Rückmeldung „Ring mit Netz erkennen, ob geworfen und ob drin, Entfernung; Skelett geht besser“ | Wurf-Tracking verbessern | Ring mit Lupe + automatisch, Netz-Bewegung, Abwurf über Skelett, Ball oben raus, Airball, Wurfart, Entfernung, genaueres Skelett |

Verwandte eigene Apps: **ProStats V1** (Base44, rein händisches Tracking mit Wurfkarte, PDF/Excel-Export) und der **SoloHoops Tracker** (Einzelspieler). V2 ist eine eigene App; zu V1 gibt es eine Export-Schnittstelle (siehe [6.5](#65-export-formate-schnittstelle-zu-v1)).

---

## 4. Ziele und Roadmap

### Vision

ProStats wird zur Basketball-Analyse-App für Amateurvereine: Video rein, Statistik und die richtigen Clips raus. Zuerst für die eigene Mannschaft, später eventuell auch für andere Vereine. Stärken gegenüber den großen US-Anbietern (z. B. SportsVisio, Hudl): **kostenlos bzw. sehr günstig** (Ziel war unter 1 € pro Spiel – erreicht sind 0 €), **Datenschutz** (Videos bleiben lokal), **deutsch und DBB-nah**, und **halbautomatisch als Prinzip** statt perfekter Vollautomatik.

### Als Nächstes (kurzfristig)

**Laufende Runde: Tafel-Erkennung an echten Spielen** – Ziel: Video + Spielbericht laden, Start drücken, jeder Korb hat die richtige Videozeit und den richtigen Spieler; was unsicher ist, fragt die App gezielt (höchstens 10 Fragen pro Spiel). Abnahme an mindestens 2 echten Spielen (eines auswärts): Körbe ≥ 98 % richtig, ≤ 10 Fragen, 1 h Video in ≤ 2 min am M5 Pro inkl. Abgleich.
- Phase 0 – Tafel-Testpaket + Messlatte an echten Daten ✅ (Export, Messskript; Messlatte am Clip, ganzes Spiel wartet auf das Paket)
- Zwischenschritt 15.12. – **Tafel-Menü** (automatisch erkennen, von Hand mit Zoom-Ansicht, korrigieren), **Mehrbild-Lesen** gegen Flackern, **Regeln fest eingebaut** (Teil von Phase 2, 3 und 5) – Abnahme am ganzen echten Spiel steht aus. Niclas ist offen für eine KI-Schnittstelle (wenige Cent pro Spiel), vorerst aber ohne API
- Phase 1 – Abgleich mit dem Spielbericht über die Korb-Folge (gemeinsamer Viterbi über Index k statt Heim/Gast getrennt) · Abnahme ≥ 98 % Körbe auf ±3 s
- Phase 2 – Neuer Ziffern-Leser für ganze Felder (kleines CNN/CRNN, ONNX im Lese-Worker), Mehrbild-Lesen · Abnahme Heim/Gast ≥ 97 %, Uhr ≥ 95 % je Bild
- Phase 3 – Fragen statt raten (≤ 10 Fragen, Antworten als Anker + Trainingsbeispiel je Halle)
- Phase 4 – KI-Hilfe: **KI-Scan mit Claude Haiku seit 15.12. (2)** – Schlüssel nur im Browser (statt Edge Function), nur Tafel-Ausschnitte, Kosten sichtbar. Offen: erster echter Lauf, Prompt mit dem Lern-Protokoll nachschärfen, evtl. Batch-API (−50 %)
- Phase 5 – Ein Ablauf statt fünf Reiter

Danach / daneben:

1. **Wurftraining in der Halle testen** – am besten ein 20-sekündiges Wurfvideo vom Stativ als Testdatei. Danach Toleranzen und Ballfarbe für echtes Hallenlicht einstellen.
2. **Schnellen Scan am echten 1-h-Video messen** (M5 Pro, Chrome) und die Zeile in [6.6](#66-scan-tempo-messung-alt-vs-neu) ausfüllen. Für Mehrbild-Lesen (Prompt 07) liest der Feindurchgang mit `FEIN_ALLE_LESEN` (`src/core/scanplan.js`) jedes Bild.
3. **Ein echtes Spiel komplett auswerten** (Scan + Bericht + Körbe) mit dem **Prüfbericht** messen und `pruefbericht.json` auswerten. Die eigentliche Frage danach: Werden die Clips im Training wirklich benutzt?
4. **Neu scannen mit der aktuellen Version** und die Genauigkeit gegen Play-by-Play ablesen.
5. **Ziffern-Netz nachtrainieren** mit einem Ausschnitt aus dem Original-Spielvideo und den gesammelten Korrekturen (Export „Trainingsdaten“).
6. Optional: Tabelle `teams` anlegen (`supabase/teams.sql`), bisher liegen Mannschaften als Ersatz in `hall_presets`.

### Danach (mittelfristig)

- **Wurfkarte im Wurftraining:** Entfernung gibt es schon; Richtung aus dem Skelett ergänzen → Punkt auf dem Halbfeld.
- **Trainer-Zusammenfassung:** „3 Stärken, 3 Baustellen, die passenden Clips für Dienstag“ – zunächst mit festen Regeln aus der Statistik, ohne KI-Schlüssel.
- **Saison-Statistik** über alle Spiele, Export als PDF/Excel.
- **Video-Werkzeug für Trainer:** in Szenen zeichnen (Laufwege, Positionen).
- **Test mit fünf Trainern** aus der Region: Zeit pro Spiel, Clips im Training genutzt, Zahlungsbereitschaft.

### Später (langfristig)

- **Spieler-/Objekt-Tracking** (wer steht wo, wer hat den Ball) – siehe Entscheidung unten.
- **Wurferkennung im Spielvideo:** Ball/Korb im Spiel erkennen, Treffer/Fehlwurf und Wurfposition automatisch (heute nur im Wurftraining).
- Mehrere Nutzer pro Verein (Trainerteam teilt Spiele), als Handy-App installierbar.
- Spielereien: Siegchance aus Liga-Ergebnissen.

---

## 5. Offene Entscheidungen

| Frage | Optionen | Stand |
|---|---|---|
| Spieler-Tracking | (a) kleines Erkennungsmodell im Browser + eigener Tracker (kostenlos, ungenauer) · (b) Cloud-GPU mit großem Modell (genauer, kostet pro Spiel) | NVIDIA LocateAnything ist nur nicht-kommerziell nutzbar, braucht ~12 GB Grafikspeicher und arbeitet auf Einzelbildern. Empfehlung: (a) zuerst |
| Alte Commits mit echten Spielernamen (Testdaten) | Repo neu anlegen (sauberer Verlauf) · wieder privat · so lassen | Offen |
| Registrierung | offen lassen (für Trainer-Tests nötig) · schließen | Offen |
| Name | „ProStats“ behalten · „CourtVision“ ist schon belegt (LA Clippers) · Marke Courtex | ProStats |

---

## 6. Technik und Aufbau

### 6.1 Grundprinzip

Statische Web-App aus ES-Modulen, **ohne Build-Schritt und ohne `npm install`**. Externe Bibliotheken kommen zur Laufzeit von jsDelivr – mit fester Version und Prüfsumme. Hosting: Cloudflare Pages (jeder Push auf `main` geht automatisch online). Login und Speichern: Supabase (oder lokal im Browser, wenn nichts eingetragen ist).

### 6.2 Dateien

```
index.html, styles.css        Oberfläche (eine Seite, Router über #/…)
_headers                      Sicherheits-Header und CSP für Cloudflare Pages
src/main.js                   Router: #/ Übersicht · #/uebersicht/<id> · #/team · #/spieler(/<name>) · #/wuerfe · #/fuenfer · #/video · #/export · #/verein · #/gegner/<id> · #/willkommen · #/hilfe
                              #/spiel/<id> Auswertung · #/live|zaehlen/<id> Mitzählen · #/wurf/<id> Wurftraining
                              #/fern/<id>/<code> Fernbedienung (ohne Login)
src/config.js                 Supabase-URL + Publishable Key (dürfen öffentlich sein)
src/version.js                App-Version (steht im Prüfbericht-Export, bei jeder Version hochzählen)
src/store.js                  Speichern (Supabase oder lokal), Mannschaften, Fernbedienungs-Kanal, Fortschritt je Spiel
src/ui/dom.js                 kleine Helfer: h(), toast(), download(), csvCell() (Schutz vor Formel-Injection)

src/core/   (Logik ohne Oberfläche, mit node testbar)
  digits.js, net.js, model.js Ziffern lesen: klassisch + eigenes neuronales Netz (model.js wird erzeugt)
  board.js                    „Ganze Tafel markieren“: Felder selbst finden; gleiche Tafel? (Bilder nach Kamerasprung aussortieren)
  tafel.js                    Tafel-Prüfung: Spielbeginn finden, Feld-Abschnitte, Bestätigungen, Lage der Tafel, 60-s-Probe, Gegenprobe Ziffernplätze
  timeline.js                 Verlauf aus rohen Ablesungen (Viterbi, Spielregeln)
  stabilize.js                Kamera-Ausgleich für die Tafel (auch für die Worker des schnellen Scans)
  fieldread.js                Ein Tafel-Feld lesen (Ausschnitt, Ziffern, gelernte Ziffern) – gemeinsam für alten und schnellen Scan; Ausschnitte aus gedrehten Videos
  mp4.js                      MP4/MOV zerlegen: Inhaltsangabe (moov) lesen → Codec, Bildliste mit Position, Größe, Zeit, Schlüsselbild, Drehung
  scanplan.js                 Schneller Scan planen: Grob-/Feindurchgang, Fenster um Änderungen, Auswahl für PaddleOCR, Zeitmessung je Phase
  wcscan.js                   Schneller Scan: Video prüfen (WebCodecs, Hardware), Decoder füttern, Worker-Pool
  scanworker.js               Web Worker: Felder aus dem dekodierten Bild ausschneiden und lesen
  paddle.js                   PaddleOCR-Zweitmeinung (Modell mit Prüfsumme)
  report-parse.js, pdf-words.js  TeamSL-Bericht aus dem PDF
  pbp.js                      Play-by-Play aus Bildschirmaufnahme
  match.js, scenes.js         Video-Körbe ↔ Bericht (automatisch / auf den Punkt / auf die Minute), Spielzeit → Videozeit
  kiscan.js                   KI-Scan ohne Bildschirm: Prompt, Antwort lesen, Ablesung → Scan-Zeile, Kosten, knifflige Stellen
  boxscore.js                 Minuten, Plus/Minus, Würfe, Fouls
  gameopts.js                 Heim/Gast-Zuordnung zwischen Tafel und Bericht
  livestate.js                Mitzählen: Stand, Fouls, Viertel, Uhr, Kader, Statistik, Wechsel, Protokoll, Rückgängig
  scout.js                    Gegneranalyse: Daten lesen und mit Regeln auswerten
  ocrprep.js                  Bilder für die Texterkennung aufbereiten (Linien weg, schwarz/weiß)
  club.js                     Verein: Namen, Kader-Abgleich über die Nummer, Tafel aus der Halle, Spiel-Vorbelegung
  board-draw.js               Spielstand-Einblendung (Vorschau und Aufnahme, 3 Vorlagen)
  vision.js                   MediaPipe: Ball-Erkennung + Skelett (Modelle mit Prüfsumme)
  shotlogic.js                Wurf-Erkennung (Abwurf, Ringebene, Ball im Netz, Netz-Bewegung, Airball), Wurfart, Wurfform, Zusammenfassung
  rimfind.js                  Brett, Ring + Netz im Bild finden (findHoop), Netz-Bewegung messen, Ring über Bildmuster verfolgen
  shotgeo.js                  Entfernung Werfer–Korb aus Ring- und Körpergröße
  gamestats.js                Eine Spiel-Statistik für alle Quellen: Zonen, Würfe, Fünfer, Saison je Spieler
  pruefung.js                 Prüfbericht je Spiel: Kennzahlen der Kette, Reihenfolge der Schnellprüfung, Quote, Export ohne Namen
  regeln.js                   Spielregeln, die die Erkennung fest kennt (4 × 10 min, Fouls 0–5, Viertel 1–4, Punkte steigen) + Prüfung einer Ablesungs-Folge
  led.js                      LED-Tafel: Leuchtstärke, Tafel im Bild finden (findBoard), Zahlen finden und zuordnen (analyzeBoard, autoAssign), bester Leser je Feld (tuneField), 7-Segment-Leser (readLed), Flackern ausgleichen (mergeMax)
  testpaket.js                Tafel-Testpaket: Zeitraster, Flimmer-Serien, Kachel-Blätter, paket.json, Bericht ohne Namen
  zip.js                      ZIP schreiben/lesen ohne Bibliothek (für das Tafel-Testpaket)
  motionball.js               Ball über Bewegung + Farbe, Wackel-Ausgleich
  cdn.js                      Externe Skripte mit fester Version + SRI
  files.js                    Videodateien der Sitzung im Speicher (nie hochgeladen)

src/views/  (Bildschirme)
  topbar.js                   Kopfzeile (Suche, Mannschaft, Saison, Hinweise, Nutzer) + Icon-Leiste links / unten am Handy, shell()
  dash.js                     Übersicht: Spielanalyse wie im Design-Template
  players.js                  Spieler-Liste, Spieler-Dashboard, Spielerkarte als PNG
  sections.js                 Würfe, Fünfer, Video, Export
  court.js                    Halbfeld: Würfe, Heatmap nach Zonen, Ort-Wähler
  teamdata.js                 Daten einer Mannschaft laden und rechnen
  games.js                    Gemeinsam: alle Wege (MODES mit area/need/result), Formulare, Karten; Team-Bereich
  einzel.js                   Bereich Einzelspieler: Training starten, Spielerliste, Entwicklungsseite je Spieler
  help.js                     Hilfe
  game.js                     Spielansicht: Video links, Reiter rechts
  calibrate.js, scan.js, report.js, pbp-reader.js, events.js, correct.js, frame.js   die vier Auswerte-Schritte (calibrate.js = Reiter Anzeigetafel: Tafel-Menü, „Vor dem Scan“, Halle/Vorlagen)
  scanfast.js                 Schneller Scan (WebCodecs): Grobdurchgang, Feindurchgang, PaddleOCR, Verlauf – aufgerufen aus scan.js; 60-s-Probe (fastProbe)
  testpaket.js                Export „Tafel-Testpaket“ (schneller Weg über die Lese-Worker, sonst Springen im Video)
  tafelmenu.js                Tafel-Menü: automatisch erkennen, von Hand einrichten, ansehen/korrigieren; Zoom-Ansicht (Editor) mit Feldliste, Regel-Prüfung, Beibringen
  kiscan.js                   Karte „KI-Scan“ im Reiter Scan: Schlüssel, Test an 20 Stellen, ganzes Spiel in Stücken, Anfragen an Claude Haiku
  protokoll.js                Lern-Protokoll (ZIP mit kniffligen Stellen + Tafel-Bildern)
  tape.js                     Highlight-Tape als Video (Canvas + MediaRecorder, Einblendung, Ton über Web Audio)
  burst.js                    Bilder je Stelle holen und zusammenfassen (3 Bilder gegen LED-Flackern; WebCodecs, sonst Springen)
  tafelcheck.js               Karte „Vor dem Scan“ (Spielbeginn, Lage der Tafel) im Reiter Anzeigetafel
  pruefung.js                 Prüfbericht + Schnellprüfung (Reiter 5 der Spielansicht)
  live.js                     Mitzählen (Kamera und Video)
  shots.js                    Wurftraining
  verein.js                   Verein & Voreinstellungen (Mannschaften, Hallen, Gegner)
  onboarding.js               Einrichtung beim ersten Start
  kaderimport.js              Kader automatisch: Spielbericht-PDF, Foto/Screenshot (Tesseract), Liste
  remote.js, login.js

supabase/schema.sql           Tabellen games, hall_presets mit Zugriffsregeln (RLS)
supabase/teams.sql            optionale Tabelle teams
training/                     Ziffern-Netz trainieren (Python: numpy, OpenCV, scikit-learn)
tests/                        node-Tests, siehe Abschnitt 8
CLAUDE.md, HANDOFF.md, CHANGELOG.md   Arbeitsregeln, aktueller Stand, Änderungen
```

### 6.3 Datenmodell

Tabelle `games` (eine Zeile je Spiel oder Training, nur eigene Zeilen sichtbar):

| Spalte | Inhalt |
|---|---|
| `heim`, `gast`, `datum`, `halle` | Kopfdaten (Wurftraining: `heim` = Spieler, `gast` = „Wurftraining“) |
| `video_name`, `video_size`, `video_duration` | nur Name und Größe der Videodatei, nie das Video |
| `calibration` | Tafel-Rahmen, gelernte Ziffern, Referenzbild für den Kamera-Ausgleich (`refT`), Trainingsbeispiele; je Feld in `fields` vom Tafel-Menü zusätzlich **`led`** = { cells [[u0, u1, v0, v1]] (Ziffernplätze relativ zur Box), slant, on, leser: `netz`/`led`/`beide` } und `layout` (Netz-Plätze); **`tafel`** = { quelle: `auto`/`markiert`/`bearbeitet`, box (Tafel, relativ), am } (auch je Abschnitt); **`preset`** = { name, quelle: `vorlage`/`halle` } der geladenen Tafel; **`pruefung`** = { dauer_s, zuletzt } (gemessene Prüfzeit); **`spielbeginn`** = { t, von, len, auto, sicher, gesucht, manuell }; **`bestaetigt`** = { home/away/clock: { sig, t, wert } } (gesetzt durch „Stimmt – übernehmen“ in der Zoom-Ansicht; sig = Lage der Box, andere Box → neu ansehen); **`abschnitte`** = [{ ab, fields, refT, bestaetigt }] (eigene Felder ab Sekunde `ab`, nach Kamerabewegung); **`positionen`** = { geprueft, moves [{ t, art, vorschlag {dx, dy}, erledigt }], am }; **`probe`** = letzte 60-s-Probe { von, bis, gesamt, felder, ok, hinweise }; **`abgleich`** = `auto`/`punkt`/`minute` (Abgleich-Art im Reiter Körbe); **`live`** = Mitzählen { source, settings, state, log, rosters }; **`wurf`** = Wurftraining { settings (inkl. `rim` {cx, cy, w, h} relativ, `board` {x0, y0, x1, y1} relativ, `groesse`, `linse`), shots (inkl. `kind`, `dist`, `speed` km/h, `apex`, `form.entry`) }; **`wurforte`** = Wurforte im Spiel { Schlüssel des Wurfs: {x, y} auf dem Halbfeld 150 × 140 dm } |
| `scan` | rohe Ablesungen der Tafel (`samples`; beim KI-Scan enthält `samples[i][5].k` die Rohzeile der KI), `step`, `from`/`to`, `finished`; **`weg`** = `ki` (KI-Scan, dann **`ki`** = { modell, jeSek, tokIn, tokOut, usd, anfragen, fehler, ohneBild, ms, am } und `doneUntil` zum Fortsetzen), `webcodecs` (schneller Scan) oder `video` (alter Weg); beim schnellen Scan **`phase`** (`grob`/`fein`/`zweit`/`fertig`, zum Fortsetzen), `todo`, `fein` { windows, todo, anlass }; **`stats`** = Messung des letzten Laufs { phasen_ms (laden, grob/lesen, fein/nachlesen, zweit, verlauf), gesamt_ms, tempo, ablesungen, grob_/fein_ gelesen/dekodiert, ausgefallen/lesefehler, zweit_aufrufe, worker, decoder, video { codec, breite, hoehe, fps, schluesselbild_abstand_s … } }; **`runs`** = gemessene Scan-Läufe [{ ab, ms, weg, phasen, video_s, spuren, ausgleich, zweitmeinung, aufloesung, schritt_s }] |
| `report`, `report_swap` | gelesener Spielbericht / Play-by-Play; ob Team A der Gast ist |
| `events` | Körbe mit Videozeit, Spieler, Stand; nach der Schnellprüfung je Korb **`pruefung`** = { v: `ok`/`falsch`/`spieler`, grund, nr, nrAuto, t, am } |
| `progress` | Fortschritt für die Liste (Modus `auto`/`kamera`/`video`/`wurf`, Schritte, Treffer) |

Tabelle `hall_presets`: Tafel-Vorlagen und – ohne eigene Tabellen – der Verein: Mannschaften (`§team:`, bis `teams` angelegt ist), Verein (`§club:`), Hallen (`§hall:`, mit Tafel in `board`), Gegner (`§opp:`). Daten jeweils in `calibration`. In `games.calibration.setup` steht, welche Mannschaft, welcher Gegner, welche Halle und ob Heim/Auswärts.

**Regel:** Neue Funktionen speichern ihre Daten möglichst als neues Feld in `calibration` (JSON). Dann braucht es keine Datenbank-Änderung.

### 6.4 Externe Bibliotheken und Modelle

| Was | Version | Größe | Wofür |
|---|---|---|---|
| supabase-js | 2.119.2 (UMD, SRI) | – | Login, Speichern, Realtime |
| pdf.js | 4.10.38 | – | PDF → Wörter |
| tesseract.js | 5.1.1 (SRI) | – | Play-by-Play-Texterkennung |
| onnxruntime-web | 1.20.1 (SRI) | – | PaddleOCR ausführen |
| qrcode-generator | 1.4.4 (SRI) | – | QR-Code Fernbedienung |
| @mediapipe/tasks-vision | 1.2.3 | – | Ball-Erkennung + Skelett |
| PaddleOCR PP-OCRv5 mobile | fester Commit, SHA-384 | ~8 MB | Zweitmeinung Tafel |
| EfficientDet-Lite0 / Lite2 | float16 v1, SHA-384 | 7,3 / 12,1 MB | Ball (Lite2 = „genauer“) |
| Pose Landmarker lite / full | float16 v1, SHA-384 | 5,8 / 9,4 MB | Skelett (full = „genaueres Skelett“) |
| eigenes Ziffern-Netz | `src/core/model.js` | klein | LED-Ziffern (896 → 192 → 96 → Klassen) |

Modelle werden beim ersten Mal geladen und im Browser-Cache gehalten. MP4/MOV-Dateien zerlegt die App mit eigenem Code (`src/core/mp4.js`), nicht mit mp4box.js – so braucht der schnelle Scan keine externe Bibliothek.

### 6.5 Export-Formate (Schnittstelle zu V1)

- **Körbe:** `prostats-v2/koerbe`, Version 1, Liste `koerbe`. Jeder Eintrag: `team`, `videozeit_s`, `viertel`, `spieluhr`, `trikot`, `name`, `punkte`, `freiwurf_daneben`, `stand`, `status`.
- **Verlauf (Anzeigetafel):** `prostats-v2/verlauf`, Version 1, Liste `zeilen`. Jede Zeile: `videozeit_s`, `videozeit`, `viertel`, `spieluhr` (Restzeit, auch während Auszeit-Zähler), `spielzeit_s`/`spielzeit` (gespielt seit Spielbeginn), `heim`, `gast`, `fouls_heim`, `fouls_gast`, `ereignis` (`start|korb|korrektur|auszeit|auszeit-ende|pause|pause-ende|viertel|uhr-korrektur|unlesbar|lesbar|minute|ende`), `team`, `punkte`, `info`. CSV mit `;`.
- **Mitzählen:** Protokoll als CSV.
- **Wurftraining:** CSV mit Nr, Treffer, Position, Art, Entfernung, Abwurf-Tempo, Erkannt (KI/Hand), Unsicher, Videozeit, Uhrzeit, Ellbogen, Knie, Abwurfwinkel, Eintrittswinkel, Scheitel.
- **Saison (Export-Seite):** Saison-Statistik je Spieler, Spiele, alle Würfe (mit Zone, Ort in dm, Entfernung, Videozeit) als CSV; Sicherung `prostats-v2/sicherung` (JSON).
- **Trainingsdaten:** gesammelte Korrekturen als JSON zum Nachtrainieren des Ziffern-Netzes.
- **Tafel-Testpaket:** ZIP, Format `prostats-v2/tafel-testpaket`, Version 1. `paket.json` (App-Version, Video-Daten, Bereich, Schritt 0,5 s, Feld-Boxen und Abschnitte **ohne** gelernte Ziffernbilder, Spielbeginn, Bestätigungen, `zeiten` (Raster), je Feld `blaetter` + `breiten`, `zeilen` = Ablesung der App je Zeit `[Bildzeit, heim, gast, uhr, viertel, P?]`, `flimmern` (10 Stellen × 8 Bilder mit Ablesung), `scan` (letzter gespeicherter Scan), `bericht` ohne Namen (Nummern, Stände, Minute/Spieluhr)), `felder/<feld>/NNN.jpg` (bis 120 Ausschnitte à 64 px Höhe untereinander), `flimmern/<feld>/NN.jpg`, `LIESMICH.txt`. Nur Tafel-Ausschnitte, keine Personen.
- **Prüfbericht:** `pruefbericht.json`, Format `prostats-v2/pruefbericht`, Version 1. Nur Zahlen, Zeiten, Spielstände, Trikotnummern und Fehlerarten – **keine Namen** (weder Spieler noch Mannschaften), keine Bilder, keine Videodaten, kein Dateiname. Inhalt: `app.version`, `geraet` (Browser, System, Art PC/Tablet/Handy, Touch, Bildschirm, User-Agent), `halle` (Name der Tafel-Vorlage bzw. Halle, Kamera: Standort, Ausgleich, Auflösung, Schritt, Spuren, Zweitmeinung), `video.laenge_s`, `scan` (Dauer, Läufe, Tempo, Weg `webcodecs`/`video`, Phasen in ms, Video-Daten, Zähler), `tafel` (gescannt/lesbar in s, Anteil, Einzelbilder passend, `luecken` [{ von, bis, art, viertel }], `luecken_s`), `einrichtung` (spielbeginn_s, spielbeginn_quelle, bestaetigt, abschnitte, kamera_bewegt, probe), `bericht.quelle`, `koerbe` (Tafel, Bericht, zugeordnet, sicher, nicht zugeordnet mit Gründen), `zeitabweichung` (Quelle, n, Ø, max, Ø mit Vorzeichen), `endstand`, `pruefung` (Dauer, geprüft, bestätigt, Quote gesamt/Heim/Gast, Fehlerarten), `koerbe_liste` (je Korb: Reihenfolge, Team heim/gast, Videozeit, Viertel, Spieluhr, Stand, Punkte, Trikot automatisch/geprüft, Quelle, Status, Grund, Sicherheit, Abweichung, Lücke, unsicher-Gründe, Ergebnis, Fehlerart).

### 6.6 Scan-Tempo: Messung alt vs. neu

#### Messlatte an echten Daten (Tafel-Testpaket)

Ab Dezember gilt: Eine Verbesserung der Tafel-Erkennung zählt nur, wenn sie an **echten** Daten besser ist. Künstliche Videos ergänzen, entscheiden aber nicht allein. Gemessen wird mit dem Tafel-Testpaket (Export im Reiter Scan) gegen eine Wahrheit, die aus Spielbericht/Play-by-Play abgeleitet und an Zweifelsstellen von Hand geprüft ist. Die Wahrheit liegt **nicht** im Repo.

| Echte Daten | Version | Heim / Gast je Bild | Uhr je Bild | Viertel | Körbe auf ±3 s | Spieler richtig | Endstand | Lücken |
|---|---|---|---|---|---|---|---|---|
| Clip 26.11.: 1. Viertel, 175 s, Bildschirmaufnahme (Tafel gezoomt, 2-fach, mit Sprüngen) – Paket 2 Bilder/s | 2026-12-14.1 | 100 % / 100 % | 99,4 % | 100 % | 11/12 (Rest: Sprünge der Aufnahme) | – (kein Bericht) | 16:16 ✓ | 0 |
| derselbe Clip, gespeicherter Scan (schnell) | 2026-12-14.1 | 100 % / 100 % | 99,4 % | 100 % | 11/12 | – | 16:16 ✓ | 0 |
| Clip 26.11., **Tafel-Assistent (Vorstufe, nie live) vollautomatisch** im Browser (Tafel gefunden, Felder zugeordnet, Leser je Feld gewählt, Prüfkarte, schneller Scan mit 3 Bildern je Stelle) – Paket 2 Bilder/s | 2026-12-14.3 | 99,7 % / 95,3 % | 97,5 % | 91,3 % (Viertel weiß, flackert) | 11/12 | – | 16:16 ✓ | 0 |
| derselbe Lauf, gespeicherter Scan | 2026-12-14.3 | 100 % / 97,3 % | 96,1 % | 75,7 % | 11/12 | – | 16:16 ✓ | 0 |
| Clip 26.11., **Tafel-Menü „Automatisch erkennen“** + Regeln beim Lesen, sonst wie oben – Paket 2 Bilder/s (ab Spielbeginn 0:10) | 2026-12-15.1 | 100 % / 98,8 % | 97,4 % | 93,1 % | 11/12 | – | 16:16 ✓ | 0 |
| derselbe Lauf, gespeicherter Scan | 2026-12-15.1 | 100 % / 99,3 % | 96,0 % | 83,2 % | 11/12 | – | 16:16 ✓ | 0 |
| **Ganzes Spiel 08.12. (1 h)** | 2026-12-14.1 | *steht aus – Paket von Niclas* | | | | | | |

Der Clip ist der leichte Fall (Tafel füllt das Bild). Mit dem Tafel-Menü ist die Einrichtung dort jetzt vollautomatisch (vorher: Box von Hand + 20-Stellen-Check); Körbe und Endstand gleich, je Bild Gast/Uhr etwas schlechter (Fehler bei stark verwischten Bildern am Anfang der Aufnahme und bei 55.2/53.2 in der letzten Minute). Das ganze Spiel vom 08.12. ist der Fall, an dem die Kette gescheitert ist – erst dessen Paket ist die eigentliche Messlatte.

Messen: Paket exportieren → `node tests/tools/echtmessung.mjs paket.zip wahrheit.json` (entpackt selbst mit `tests/tools/paket_roh.py`, braucht Python + Pillow). `--scan` misst den im Spiel gespeicherten Scan (genau den Lauf des Nutzers), `--neu` liest die Ausschnitte mit dem Leser aus `src/` neu (für neue Leser), `--json out.json` speichert das Ergebnis.

#### Tafel-Menü und Flackern (künstliches 4K-Hallenvideo)

`tests/tools/hallenvideo.py`: 3840 × 2160, Tafel 340 × 215 px (wie bei Niclas), starkes Flackern (dunkle Streifen in 60 % der Bilder, einzelne Ziffern aus), rote/blaue Trikots, Ball, Werbung, Notausgang. Messung `tests/tools/ledcheck.mjs`, 150 s:

| | Ergebnis |
|---|---|
| Tafel im ganzen Bild | gefunden, sicher (einziger Kandidat), IoU 0,87 |
| Felder zugeordnet | 6/6 richtig (Heim, Gast, Uhr 4 Plätze, Viertel, Fouls Heim/Gast) |
| Lesen je Stelle, 3 Bilder zusammengefasst (Netz auf den Plätzen) | Heim 100 %, Gast 100 %, Uhr 93 %, Viertel 100 %, Fouls 100 % |
| Lesen je Stelle, nur 1 Bild | 73–98 % |
| „Automatisch erkennen“ im Browser (2 Kerne, Software-Dekodierung) | 4K: 32 s bis zur Zoom-Ansicht, 1080p: 17 s; automatisch 6/6 Felder, „Von Hand“ (Tafel markieren, Zahlen antippen, Uhr per Rahmen) 6/6, Korrigieren (Pfeiltasten, Griffe, Stellen ±, Beibringen) geprüft |

#### Tempo (künstliche Videos)

Ziel: 1 h Video in höchstens 3 Minuten (Ziel 1 Minute) auf einem MacBook Pro M5 Pro in Chrome, ohne schlechtere Genauigkeit. Erster echter Test (alter Weg, 1 h Spiel, Tafel per „Ganze Tafel markieren“): **rund 2 Stunden**.

Messung mit künstlichen Tafel-Videos (bekannte Wahrheit je Sekunde) in der Arbeitsumgebung von Claude: Chrome, **2 Rechenkerne, ohne Grafikchip (Software-Dekodierung)**, 1280 × 720, 30 Bilder/s. Ein M5 Pro hat deutlich mehr Kerne und dekodiert in Hardware – dort sollte es schneller sein, gemessen ist das noch nicht.

| Video | Alter Weg | Schneller Scan | Genauigkeit alt → neu (Stand · Uhr · Körbe) |
|---|---|---|---|
| 10 min, Schlüsselbild jede 1 s, 1 Ablesung/s | 63 s (9,7× Echtzeit; Lesen 51 s, Lücken nachlesen 11 s) | **22–24 s** (25–29×; Grob 20–22 s, Fein 0,3 s) | 99,8 % · 98,5 % · 22/22 → **100 % · 100 % · 22/22**, Zeitfehler Ø 0,25 s → 0 s |
| 10 min, 2 Ablesungen/s | 117 s (5,2×; Lesen 68 s, Lücken 48 s) | **36 s** (17×; Grob 20 s, Fein 15 s) | 99,9 % · 96,5 % → **100 % · 100 %** |
| 4 min, Schlüsselbild alle 4 s (→ 1 Bild/s, alles dekodiert) | 46 s (5,4×; Lesen 23 s, Lücken 21 s) | **28 s** (9×) | 99,6 % · 94,1 % → **100 % · 100 %** |
| 2 min, gedreht gespeichert 90° / 180° / 270° | – | 10–12 s | **100 % · 100 % · 5/5** |
| **1 h echtes Spiel, M5 Pro, Chrome** | ~2 h | *steht aus (Video von Niclas)* | *steht aus* |

Hochgerechnet aus der Testumgebung (~30× Echtzeit bei Schlüsselbildern) wären 60 min dort etwa 2 Minuten. Was die Zeit kostet: Lesen einer Tafel ~8 ms je Bild und Kern, Dekodieren unter 2 ms; der alte Weg verliert viel durch ausgefallene Bilder beim schnellen Abspielen, die danach einzeln angesprungen werden.

Selbst messen: `python3 tests/tools/tafelvideo.py 600 /tmp/tv 1` (Video + Wahrheit; mit `--aufwaermen=180 --aufwaermen-stand=12:10` Aufwärmen davor, mit `--sprung=600:0:230` Kamerasprung), App ohne Konto starten (siehe 9.), `python3 tests/tools/scanbench.py fast /tmp/tv/spiel.mp4 /tmp/tv/fast.json` (bzw. `old`), `node tests/tools/score.mjs /tmp/tv/fast.json /tmp/tv/truth.json`. Braucht Pillow, ffmpeg und Playwright.

---

## 7. Erweitern: So fügt man etwas hinzu

### Neuer Bereich (z. B. „Spieler-Einfluss“)

1. **Logik** in `src/core/<name>.js` – ohne DOM, nur Rechnen. Dazu `tests/<name>.test.mjs` (läuft mit `node`).
2. **Ansicht** in `src/views/<name>.js`: `export async function render<Name>(root, id)` baut die Seite und gibt `{ destroy() }` zurück (Kamera, Schleifen, Listener aufräumen).
3. **Route** in `src/main.js` eintragen (`#/<route>/<id>`).
4. **Bereich wählen:** Gehört es zum Team oder zum Einzelspieler? In `src/views/games.js` einen Eintrag in `MODES` (mit `area: 'team' | 'einzel'`, Symbol, Titel, Text, `need`, `result`, Route) und `MODE_BADGE`. Die Kachel dann im passenden Bereich einhängen (`renderTeamArea` in `games.js` bzw. `renderEinzel` in `einzel.js`), ggf. eigenes Formular wie `newTrainingForm`. Gehört der Modus nicht zu „Wurftraining“, `store.areaOf` anpassen. Die Hilfe (`help.js`) zeigt jeden Weg aus `MODES` – dort aufnehmen.
   Für eine ganz neue Seite in der Navigation: Eintrag in `NAV_TEAM` oder `NAV_EINZEL` (`topbar.js`, `areaOfKey` entscheidet den Bereich) und `shell(root, session, '<key>')` benutzen.
5. **Speichern** über `store.db.update(id, { calibration: { ...game.calibration, <name>: {...} } }, game)`. In `progressOf` (`src/store.js`) den Modus und eine Kurzinfo für die Liste ergänzen.
6. **Aussehen** am Ende von `styles.css` (eigener Abschnitt). Handy zuerst, Querformat prüfen, sichere Ränder (`env(safe-area-inset-*)`).
7. **Doku:** Eintrag oben in `CHANGELOG.md`, Stand in `HANDOFF.md`, diese README (Tabelle in 1. und Abschnitt 2).

### Neue externe Bibliothek

In `src/core/cdn.js` mit fester Version und SRI-Prüfsumme eintragen und über `loadLib(name)` laden. Die Adresse muss in die CSP in `_headers` (`script-src`, ggf. `connect-src`), sonst blockiert der Browser sie.

### Neues KI-Modell

Wie in `src/core/vision.js`: feste URL mit Version, SHA-384 berechnen (`curl -s URL | openssl dgst -sha384 -binary | openssl base64 -A`), beim Laden prüfen, im Cache halten. Den Pfad in `connect-src` der CSP freigeben.

### Datenbank ändern

Wenn es wirklich eine neue Tabelle braucht: SQL-Datei in `supabase/`, immer mit Row Level Security (`user_id = auth.uid()`), und im Code einen Ersatz vorsehen, solange die Tabelle fehlt (Beispiel: Mannschaften).

### Ziffern-Netz neu trainieren

```bash
cd training
python3 gen.py 60000 1 /tmp/d1.npz            # künstliche Tafel-Ziffern, mehrfach mit anderem Seed
python3 train.py /tmp/d1.npz /tmp/d2.npz ../src/core/model.js
```

Mit echten Bildern: siehe `training/echt/README.md` (Ausschnitte aus einer Aufnahme ziehen, Werte beschriften, mischen, trainieren, mit `evalclip.mjs` die ganze Kette messen).

### Regeln für jede Änderung

- Oberfläche deutsch, einfach, fürs Handy.
- Videos nie hochladen, keine API-Schlüssel.
- Keine echten Spielernamen in Testdaten (Repo ist öffentlich).
- Logik testbar halten (in `src/core/`), vor dem Hochladen alle Tests laufen lassen.
- Nach dem Hochladen prüfen, ob die Live-Seite die neuen Dateien ausliefert.

---

## 8. Tests

Alle Tests laufen mit `node`, ohne Browser:

| Befehl | Prüft | Stand |
|---|---|---|
| `node tests/real.test.mjs` | Klassische Ziffern-Erkennung an echten Hallen-Ausschnitten | 3/4 richtig (Netz + Verlauf gleichen das aus) |
| `node tests/synth.test.mjs` | Ziffern-Erkennung an künstlichen Tafeln | 297/300 |
| `node tests/net.test.mjs` | Netz an echten Ausschnitten (20-Stellen-Check), Einzelbild | 27/40 je Einzelbild; im Verlauf 99–100 % |
| `node tests/timeline.test.mjs` | Verlauf aus fehlerhaften Ablesungen | 66/66 Körbe, Uhr 99 % |
| `node tests/tafel.test.mjs` | Kein Abschnitt geht still verloren (künstliche Verläufe aus `tests/synthgame.mjs`): Ausreißer am Anfang, Aufwärmen mit Vorspiel-Stand/Aufwärm-Uhr, unlesbares erstes Viertel → Lücke im Ergebnis, Kamerasprung, Loch im Scan, Spielbeginn, Abschnitte, Bestätigung, Lage, 60-s-Probe, Bilder nach Kamerasprung, Gegenprobe Ziffernplätze | 19/19; Aufwärmen-Fälle 99,5–99,7 % (vorher 0–61 %) |
| `node tests/game.test.mjs` | Ganzes simuliertes Spiel inkl. Auszeiten, Pausen, verschobener Kamera | Punkte 99,8 % / 97 %, Uhr 93 %, Auszeiten 8/8 |
| `node tests/halle.test.mjs [seed] [rauschen]` | Hartes simuliertes Spiel: Auszeit-Zähler hoch/runter/dunkel, 2:00-Pausen-Zähler, Punkte- und Uhr-Korrekturen, verschobene Kamera, Verlaufs-Liste | Punkte 98–100 %, Spielzeit 97–99 % ±1 s, Korrekturen alle, 0 falsche Rücksprünge |
| `node tests/stabilize.test.mjs` | Kamera-Ausgleich | OK |
| `node tests/report.test.mjs tests/fixtures/words.json tests/fixtures/ref.json tests/fixtures/bericht.pdf.truth.json` | Bericht-Parser = Python-Original | OK |
| `node tests/match.test.mjs tests/fixtures/words.json` | Abgleich Video ↔ Bericht | 51/51 |
| `node tests/pbp.test.mjs` | Play-by-Play-Auswertung | 231 Aktionen, Endstand stimmt |
| `node tests/boxscore.test.mjs` | Minuten, Plus/Minus, Würfe | OK |
| `node tests/live.test.mjs` | Mitzählen, Kader, Statistik | OK |
| `node tests/scout.test.mjs` | Gegneranalyse: Ergebnisliste, Tabelle, Spielerstatistik, Spielbericht, Auswertung | alle bestanden |
| `node tests/club.test.mjs` | Verein: Namen, Kader-Abgleich über die Nummer, Zusammenführen, Tafel aus der Halle, Spiel-Vorbelegung | alle bestanden |
| `node tests/shots.test.mjs` | Wurf-Erkennung (Treffer, kurz, lang, Ring raus, Brett rein, Airball, Aussetzer, Wurfform, Bewegung/Farbe, Wackeln) | alle bestanden |
| `node tests/shots2.test.mjs` | Ball oben aus dem Bild, Ball im Netz bei 10 Bildern/s, Netz-Bewegung bei verdecktem Ball, Airball nach Abwurf, Swish + Eintrittswinkel, Seite, Dribbeln | 9/9 |
| `node tests/rimfind.test.mjs` | Korb über das Brett finden, Ring + Netz finden (auch nach Antippen), rote Linie ohne Netz übergehen, Netz-Bewegung, Ring folgt verschobener Kamera | alle bestanden |
| `node tests/shotgeo.test.mjs` | Entfernung bei verschiedenen Abständen, Neigungen und seitlich | ±0,1 m |
| `node tests/gamestats.test.mjs` | Zonen, selbst gezählt (Würfe, Fünfer, +/–), TeamSL-Bericht ohne Fehlwürfe, Saison je Spieler | alle bestanden |
| `node tests/mp4.test.mjs` | MP4/MOV-Leser an 6 Testvideos (H.264 mit B-Bildern, Inhaltsangabe am Ende, MOV 29,97 Bilder/s, HEVC hvc1/hev1, gedreht): Position, Größe, Zeit, Schlüsselbild, Codec-Kennung gleich ffprobe; WebM abgelehnt | alle bestanden |
| `node tests/scanplan.test.mjs` | Schneller Scan: Grobdurchgang (Schlüsselbilder / 1 Bild pro Sekunde, Fortsetzen), Aufteilen auf Decoder, Feindurchgang (Fenster um Punkte/Uhr/Viertel, nur fehlende Bilder, Abstand bleibt), PaddleOCR-Auswahl (max. 150), Zeitmessung je Phase, Tempo/Restzeit – mit künstlichen Daten | alle bestanden |
| `node tests/rotate.test.mjs` | Ausschnitte aus gedreht gespeicherten Videos (90°/180°/270°) landen an der richtigen Stelle | alle bestanden |
| `node tests/led.test.mjs` | Tafel-Erkennung: echtes 4K-Foto (Zahlen finden, Heim 10 / Gast 3 zuordnen und lesen), künstliche Tafel über ein Spiel (6 Felder, Lesen ≥ 97 %), Flackern (Ziffern fehlen in Einzelbildern), Tafel im ganzen Bild finden (mit Trikots, Schild), Uhrzeit lesen, Mehrbild-Planung | alle bestanden |
| `node tests/regeln.test.mjs` | Spielregeln: Punkte fallen nie (Ausreißer zählt einmal), Uhr ≤ 10:00, Viertel 1–4 und nie rückwärts, Fouls 0–5; Lesen nach Regeln (Viertel „8“ → erlaubte Ziffer); Ziffernplätze von Hand, Stellen ±; Spielbeginn nur bei 10:00 | alle bestanden |
| `node tests/kiscan.test.mjs` | KI-Scan: Uhr lesen (7:15, 10:00, 55.2), Antwort lesen (Nummern, „–“, Regeln), Prompt mit Lage der Felder, Kosten (2 h < 50 Cent), Ablesung → Scan-Zeile; ganzes künstliches Spiel mit 15 % falschen + 10 % fehlenden KI-Antworten → alle Körbe ±2 s, Fouls/Viertel am Ende, knifflige Stellen | alle bestanden |
| `node tests/abgleich.test.mjs` | Abgleich auf den Punkt / auf die Minute / automatisch (Minuten-Fenster über die Uhr, fehlender Korb, Korb in einem Sprung) | alle bestanden |
| `node tests/testpaket.test.mjs` | Tafel-Testpaket: ZIP schreiben/lesen (auch mit Python geprüft), CRC32, Zeitraster 2 Bilder/s, Flimmer-Serien, Bericht ohne Namen, Kachel-Blätter, paket.json ohne gelernte Ziffernbilder | alle bestanden |
| `node tests/pruefung.test.mjs` | Prüfbericht: Scan-Dauer, lesbare Sekunden, Körbe Tafel/Bericht, zugeordnet, Gründe, Zeitabweichung (Spieluhr und Spielminute), Endstand, Reihenfolge unsicher zuerst, Quote Heim/Gast, Export ohne Namen, Geräte-Erkennung; ganze Kette mit künstlichem Spiel (Tafel-Wahrscheinlichkeiten → Abgleich → Prüfbericht) | alle bestanden |

Messung an echten Daten: `tests/tools/echtmessung.mjs` + `tests/tools/paket_roh.py` (Tafel-Testpaket, siehe 6.6). Tafel-Erkennung an einem Video mit Wahrheit: `python3 tests/tools/hallenvideo.py 150 /tmp/hv --viertel=70` (künstliche Halle, 4K, kleine flackernde Tafel) und `node tests/tools/ledcheck.mjs /tmp/hv/halle.mp4 /tmp/hv/truth.json` (Tafel gefunden?, Felder richtig?, Lesen je Leser mit 3 Bildern bzw. 1 Bild). Scan-Tempo im Browser messen: `tests/tools/` (künstliches Tafel-Video, Messung alt/neu, Genauigkeit), siehe [6.6](#66-scan-tempo-messung-alt-vs-neu).

Für das Wurftraining gibt es zusätzlich eine Simulation der ganzen Kette: Videobilder mit ffmpeg als RGBA einlesen, Ausschnitt 192×192, dann `estimateShift` → `findBallBlobs` → `pickBall` → `ShotTracker` (Beschreibung in `HANDOFF.md`).

---

## 9. Starten, verbinden, online stellen

### Lokal ohne Login

Solange in `src/config.js` nichts eingetragen ist, läuft die App lokal und speichert im Browser:

```bash
python3 -m http.server 8080      # im Projektordner, dann http://localhost:8080 öffnen (Chrome/Edge)
```

`index.html` per Doppelklick geht nicht – die App braucht einen kleinen Webserver.

### Supabase verbinden

1. Projekt auf supabase.com anlegen, im **SQL Editor** `supabase/schema.sql` ausführen (optional `supabase/teams.sql`).
2. Unter **Project Settings → API** die **Project URL** und den **Publishable key** (`sb_publishable_…`) in `src/config.js` eintragen. Der Schlüssel darf öffentlich sein; die Daten schützt RLS.
3. Unter **Authentication → URL Configuration** die Seitenadresse als **Site URL** eintragen.

### Online stellen

Reine statische Seite. **Cloudflare Pages:** Repo verbinden, Framework *None*, Build command leer, Output `/`. (Vercel: Framework *Other*, Output `.`.) Jeder Push auf `main` geht automatisch online. Die Sicherheits-Header kommen aus `_headers`.

### Tipps fürs Filmen

- **Spiel:** Anzeigetafel das ganze Spiel im Bild, Kamera fest (Stativ), nicht zoomen, kein Gegenlicht auf der Tafel, mindestens 1080p.
- **Wurftraining:** Handy auf ca. 1–1,5 m Höhe, seitlich oder schräg hinter dem Werfer, Ring im oberen Drittel mit etwas Platz darüber, Werfer von Kopf bis Fuß im Bild, Stativ, gutes Licht. Nicht vom Boden aus nach oben filmen.

---

## 10. Grenzen und bekannte Probleme

- **Wurftraining:** Die neue Erkennung ist mit künstlichen Bahnen geprüft, der erste echte Hallentest (alte Version) scheiterte am falsch gesetzten Ring. Gegenlicht und rote Wände hinter dem Ring erschweren die automatische Ring-Suche → Ring mit Lupe setzen. Die Entfernung ist eine Schätzung (Körpergröße eintragen). Trikotfarben (orange!) und weit entfernte Körbe können stören – dann ✓/✗ von Hand.
- **Hintergrund-Tabs:** Chrome bremst Tabs, die nicht sichtbar sind (Bildschleife ~1×/s). Dann erkennt die Wurf-KI nichts. Am Handy mit offenem Bildschirm kein Problem.
- **Tafel-Scan:** Einzelne Fehllesungen genau an typischen Zähler-Startwerten (1:00, 2:00) können selten eine Auszeit vortäuschen; Körbe während unlesbarer Tafel haben keine genaue Zeit. Geprüft bisher nur an Simulation + 175-s-Clip – ein ganzes echtes Spiel steht noch aus.
- **Schneller Scan:** braucht Chrome oder Edge (WebCodecs) und MP4/MOV. HEVC nur, wenn der Rechner es dekodieren kann (Mac meist ja), sonst alter Weg. Liegen die Schlüsselbilder weiter als 2 s auseinander (z. B. nachträglich neu kodierte Videos), muss jedes Bild dekodiert werden – deutlich langsamer. Fragmentierte MP4 (manche Kameras/Streams) und WebM → alter Weg. Gemessen bisher nur in einer langsamen Testumgebung mit künstlichen Videos.
- **Kamera muss fest stehen**, sonst verrutschen Rahmen (der Kamera-Ausgleich hilft bei kleinen Verschiebungen).
- **Aufnahme-Format** hängt vom Browser ab (MP4 auf iPhone/Safari, sonst oft WebM).
- Aufnahmen liegen nur auf dem Gerät und gehen beim Schließen der Seite verloren, wenn sie nicht gesichert wurden.

---

## 11. Sicherheit

Das Repo ist öffentlich und enthält keine Geheimnisse. Der Supabase-*publishable*-Schlüssel in `src/config.js` darf öffentlich sein; die Daten schützt Row Level Security (ohne Login kein Zugriff, jeder sieht nur seine eigenen Spiele). Dazu: Content-Security-Policy und weitere Header (`_headers`; `api.anthropic.com` nur für den KI-Scan mit dem eigenen Schlüssel des Nutzers, der nur im Browser liegt), feste Versionen und Prüfsummen für alle Bibliotheken und Modelle, geheimer 16-stelliger Fernbedienungs-Code mit Befehlsprüfung, Schutz vor Formel-Injection in CSV-Exporten, GitHub-Schutz gegen versehentlich hochgeladene Schlüssel.

Details und Meldung von Lücken: [SECURITY.md](SECURITY.md).
