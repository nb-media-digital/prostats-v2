# ProStats V2 – Hinweise für Claude

Basketball-Analyse als Web-App ohne Build-Schritt (ES-Module, kein npm nötig). Live: https://prostats-v2.pages.dev
Repo: github.com/nb-media-digital/prostats-v2 (öffentlich). Jeder Push auf `main` geht über Cloudflare Pages automatisch online.

## Vor dem Arbeiten
1. `HANDOFF.md` lesen (aktueller Stand, offene Punkte) und `CHANGELOG.md` (was zuletzt geändert wurde).
2. Niclas arbeitet abwechselnd mit zwei Claude-Accounts. Nach jeder Version **beide Dateien aktualisieren**: neuer Eintrag oben in `CHANGELOG.md`, Stand in `HANDOFF.md`.
3. Bei jeder Version `APP_VERSION` in `src/version.js` hochzählen (steht im Prüfbericht-Export, damit Auswertungen einer Version zugeordnet werden können).
4. Am Ende jeder Runde IDEEN.md aktualisieren (Stand je Idee).

## Regeln
- Videos werden nie hochgeladen. Alles läuft im Browser.
- Vor jedem Teilen/Export eines Videos `videoHinweis()` (`src/ui/dom.js`) zeigen – Videos können Minderjährige zeigen.
- Nur Bibliotheken/Modelle mit kommerziell nutzbarer Lizenz (keine AGPL, z. B. kein Ultralytics-YOLO).
- KI-Schlüssel (KI-Scan mit Claude Haiku, `src/views/kiscan.js`): nur der eigene Schlüssel des Nutzers, gespeichert **nur im Browser** (`localStorage ps2:ki-key`) – nie im Code, nie im Repo, nie in Supabase. An die KI gehen nur Tafel-Ausschnitte, nie das Video. Preise in `src/core/kiscan.js` (`MODELLE`) bei Preisänderungen anpassen.
- Externe Bibliotheken nur mit fester Version, Skripte mit SRI (`src/core/cdn.js`), Modelle mit SHA-384-Prüfsumme (`src/core/paddle.js`, `src/core/vision.js`).
- Neue externe Adressen müssen in die CSP in `_headers` (sonst blockiert der Browser sie).
- Keine echten Spielernamen in Testdaten (Repo ist öffentlich).
- Andere Projekte von Niclas nicht anfassen (nb-orga, LifeOS, Musterdepot, coach-app, winterzauber-mod …).
- Supabase-Projekt `prostats-v2` (Konto nb.media.digital@gmail.com): Tabellen `games`, `hall_presets` mit RLS. Neue Daten möglichst in vorhandene JSON-Spalten (`calibration`, `progress`), damit keine Datenbank-Änderung nötig ist.
- Sprache in der Oberfläche: Deutsch, einfach, fürs Handy.

## Tests
`node tests/<name>.test.mjs` – laufen ohne Browser. `match`, `real`, `report` brauchen lokale Daten und schlagen ohne sie fehl.
Scan-Tempo im Browser messen (alter Weg vs. schneller Scan, künstliches Tafel-Video mit Wahrheit): `tests/tools/`, Anleitung README 6.6. Beide Scan-Wege müssen funktionieren – der alte ist der Rückfall.

## Hochladen ohne Git-Zugang
GitHub-Weboberfläche „Upload files“ je Ordner (`/upload/main/<ordner>`), angemeldet als **nb-media-digital** (in Niclas' Chrome „Browser 1“). Danach mit Prüfsummen gegen die Live-Seite vergleichen.
