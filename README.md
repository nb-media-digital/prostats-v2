# ProStats V2 – Version 1

Spielvideo rein, Anzeigetafel auslesen, mit dem TeamSL-Spielbericht abgleichen. Am Ende steht für jeden Korb **wann** (Videozeit, ein Klick spielt die Szene ab) und **wer** (aus dem Bericht).

- **Videos bleiben auf deinem Rechner.** Auch 4K-Dateien mit mehreren GB werden direkt im Browser abgespielt und ausgelesen. Es wird nichts hochgeladen.
- **Keine KI-Kosten.** Die Tafel wird mit klassischer Bildverarbeitung gelesen (7-Segment-Ziffern), der Bericht mit einem eigenen PDF-Parser. Du brauchst keinen API-Key.
- **Login und Speichern über Supabase.** Gespeichert werden nur Spieldaten (ein paar KB pro Spiel).

## So funktioniert ein Spiel

1. **Neues Spiel** anlegen (Heim, Gast, Datum, Halle).
2. **Video** reinziehen.
3. **Tafel**: Spule zu einer Stelle, an der die Anzeigetafel gut zu sehen ist. Ziehe je einen Rahmen um die Punkte Heim, die Punkte Gast und optional um Spieluhr und Viertel (gern mit etwas Rand). Wie viele Ziffern leuchten, Helligkeit, Farbe und Neigung erkennt die App selbst: Sie probiert 64 Einstellungen durch und nimmt die sicherste. Dann **20 Stellen prüfen** drücken: Die App liest die Tafel quer durchs Video und übernimmt die zuverlässigste Einstellung. Liest sie irgendwo falsch, dorthin springen, bei „Richtig ist“ den echten Wert eintragen und **Merken**. So lernt sie die Ziffern dieser Tafel. Speichere alles als **Hallen-Vorlage**, dann ist es beim nächsten Spiel in derselben Halle schon da.
4. **Scan**: auf „Start“ drücken. Die App liest die Tafel ein- bis zweimal pro Sekunde. Ein 2-Stunden-Video dauert je nach Rechner etwa 10–30 Minuten. Du kannst pausieren und später weitermachen.
5. **Spielbericht**: das TeamSL-PDF hochladen. Das ist optional, ohne Bericht fehlen nur die Namen.
6. **Körbe**: auf „Abgleichen“ drücken. Gelb markierte Einträge kurz prüfen und als JSON oder CSV exportieren.

## Starten ohne Installation (lokaler Modus)

Solange in `src/config.js` nichts eingetragen ist, läuft die App **lokal** ohne Login und speichert im Browser.

```bash
cd prostats-v2
python3 -m http.server 8080
```

Danach http://localhost:8080 öffnen, am besten in Chrome oder Edge.

> Einfach `index.html` doppelklicken funktioniert nicht. Die App braucht einen kleinen Webserver wie oben.

## Supabase verbinden (Login und Cloud-Speicher)

1. Auf supabase.com ein Projekt anlegen.
2. Im Projekt **SQL Editor** öffnen, den Inhalt von `supabase/schema.sql` einfügen und auf **Run** klicken.
3. Unter **Project Settings → API** zwei Werte kopieren: die **Project URL** und den **Publishable key** (beginnt mit `sb_publishable_`).
4. Beide in `src/config.js` eintragen:
   ```js
   export const SUPABASE_URL = 'https://xxxx.supabase.co';
   export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_...';
   ```
   Der Publishable key darf öffentlich im Code stehen. Die Datenbank-Regeln (RLS) sorgen dafür, dass jeder nur seine eigenen Spiele sieht.
5. Unter **Authentication → URL Configuration** die Adresse deiner Seite als **Site URL** eintragen, zum Beispiel `https://prostats-v2.pages.dev`.

## Online stellen

Die App ist eine reine statische Seite ohne Build-Schritt.

**Cloudflare Pages**: Workers & Pages → Create → Pages → Connect to Git → Repo auswählen
- Framework preset: *None*
- Build command: *leer lassen*
- Build output directory: `/`

**Vercel**: Add New → Project → Repo importieren
- Framework: *Other*
- Build command: *leer*
- Output directory: `.` (Punkt)

Bei jedem Push auf `main` geht die neue Version automatisch online.

## Tipps fürs Filmen

- Die Anzeigetafel sollte **das ganze Spiel im Bild** sein, auch wenn sie nur klein in der Ecke steht.
- **Kamera fest** aufstellen (Stativ) und nicht zoomen. Sonst verrutschen die Rahmen.
- Kein Gegenlicht auf der Tafel. LED-Tafeln funktionieren am besten.
- Mindestens 1080p, 4K ist ideal.

## Für Entwickler

```
index.html, styles.css     Oberfläche
src/core/                  Logik ohne Oberfläche (testbar mit Node)
  net.js, model.js         Neuronales Netz für LED-Ziffern (im Browser, ohne Server/Schlüssel), trainiert mit echten
                           Hallenbildern + künstlichen Ziffern; Ziffernplätze sucht die App im 20-Stellen-Check selbst
                           (Klasse "Platz verrutscht" hilft beim Einpassen), lernt Korrekturen der eigenen Tafel
  board.js                 "Ganze Tafel markieren": findet Heim, Gast, Uhr, Viertel selbst (was sich ändert, ist Anzeige)
  digits.js                Ersatz-Erkennung ohne bekannte Ziffernplätze (blendet Beschriftungen per LED-Farbe aus)
  timeline.js              Verlauf prüfen (Viterbi, mit den Wahrscheinlichkeiten des Netzes): Punkte steigen nur,
                           Uhr läuft runter, steht oder zählt hoch (Pause/Auszeit), letzte Minute "55.2", Viertel steigt
  report-parse.js          TeamSL-Spielbericht auslesen (Port von spielbericht.py)
  pdf-words.js             PDF → Wörter mit Position (pdf.js)
  match.js                 Video-Körbe mit Bericht-Körben verknüpfen
src/views/                 Bildschirme und Panels
src/store.js               Speichern: lokal oder Supabase
supabase/schema.sql        Tabellen und Zugriffsregeln
tests/                     node tests/real.test.mjs (echte Hallen-Ausschnitte), node tests/synth.test.mjs, node tests/timeline.test.mjs,
                           node tests/match.test.mjs tests/fixtures/words.json
```

Bibliotheken (supabase-js, pdf.js) werden zur Laufzeit von einem CDN geladen. Deshalb gibt es kein `npm install`.

**Netz neu trainieren:** `cd training && python3 gen.py 60000 1 /tmp/d1.npz` (künstliche Tafel-Ziffern; mehrfach mit anderem Seed), dann `python3 train.py /tmp/d1.npz /tmp/d2.npz ../src/core/model.js`. Braucht nur numpy, OpenCV und scikit-learn.

**Export-Format (Schnittstelle zu V1):** `prostats-v2/koerbe`, Version 1, mit einer Liste `koerbe`. Jeder Eintrag hat `team`, `videozeit_s`, `viertel`, `spieluhr`, `trikot`, `name`, `punkte`, `freiwurf_daneben`, `stand` und `status`.

## Sicherheit

Das Repo ist öffentlich. Es enthält keine Geheimnisse: Der Supabase-*publishable*-Schlüssel in `src/config.js`
darf öffentlich sein, die Daten schützt Row Level Security (ohne Login kein Zugriff, jeder sieht nur seine
eigenen Spiele). Details und Meldung von Lücken: [SECURITY.md](SECURITY.md).
