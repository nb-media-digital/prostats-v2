# Sicherheit

## Lücke gefunden?

Bitte **nicht** als öffentliches Issue melden, sondern über GitHub „Security → Report a vulnerability“
(private Meldung) oder per E-Mail an die Repo-Inhaber. Wir melden uns so schnell wie möglich.

## Wie die App geschützt ist

- **Keine Geheimnisse im Code.** In `src/config.js` stehen nur die Supabase-URL und der *publishable*
  Schlüssel – der ist dafür gedacht, öffentlich im Browser zu stehen. Der `service_role`/Secret-Key
  gehört nie ins Repo (steht auch in `.gitignore`).
- **Datenbank mit Row Level Security:** Ohne Login kein Zugriff (Rolle `anon` hat keine Rechte auf
  `games`/`hall_presets`). Eingeloggte sehen und ändern nur ihre eigenen Zeilen (`auth.uid() = user_id`),
  siehe `supabase/schema.sql`. Konten brauchen eine bestätigte E-Mail.
- **Videos werden nie hochgeladen.** Sie bleiben auf dem Gerät.
- **Fremder Code nur mit Prüfsumme:** Bibliotheken kommen mit fester Version und Subresource-Integrity
  vom CDN (`src/core/cdn.js`), das Texterkennungs-Modell mit fester Version und SHA-384-Prüfung (`src/core/paddle.js`).
- **Sicherheits-Header** (`_headers`): Content-Security-Policy (nur eigene Skripte + jsDelivr, Verbindungen nur
  zu Supabase und den Modell-Quellen), kein Einbetten in fremde Seiten, HSTS, eingeschränkte Geräte-Rechte.
- **Fernbedienung:** Steuerung nur mit einem zufälligen 16-stelligen Code (Supabase Realtime); alle
  Befehle werden geprüft, bevor sie den Spielstand ändern.
- **CSV-Exporte** sind gegen Formel-Injection in Excel geschützt.
- **Keine echten Personendaten in Test-Daten** (Namen in `tests/fixtures` sind erfunden).
