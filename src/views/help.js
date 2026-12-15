// Hilfe für neue Nutzer: was es gibt, was man braucht, wo die Daten liegen, Tipps, häufige Fragen.
import { h } from '../ui/dom.js';
import { shell } from './topbar.js';
import { MODES } from './games.js';

export function renderHelp(root, session) {
  const page = shell(root, session, 'hilfe');
  const way = (key) => {
    const m = MODES[key];
    return h('div', { class: 'help-way' },
      h('div', { class: 'hw-head' }, h('span', { class: 'mi' }, m.icon), h('h3', {}, m.title)),
      h('p', { class: 'muted' }, m.text),
      h('dl', {}, h('dt', {}, 'Du brauchst'), h('dd', {}, m.need), h('dt', {}, 'Ergebnis'), h('dd', {}, m.result), h('dt', {}, 'Geeignet für'), h('dd', {}, m.tag)));
  };
  const details = (title, ...body) => h('details', { class: 'card faq' }, h('summary', {}, title), h('div', { class: 'faq-body' }, ...body));
  const resetIntro = h('a', { class: 'btn sm ghost', href: '#/willkommen' }, 'Einrichtung erneut starten');

  page.append(
    h('div', { class: 'area-head' }, h('div', { class: 'area-ico' }, '❓'), h('div', {}, h('h1', { class: 'home-h' }, 'Hilfe'), h('p', { class: 'muted' }, 'Alles Wichtige auf einen Blick.'))),

    h('section', { class: 'card stack' },
      h('h2', {}, 'Was ist ProStats?'),
      h('p', {}, 'ProStats macht aus deinen Basketball-Videos Statistiken. Du filmst mit dem Handy oder nimmst ein fertiges Video – die App hilft beim Zählen, liest die Anzeigetafel oder erkennt deine Würfe. ', h('b', {}, 'Die App schlägt vor, du bestätigst.')),
      h('p', {}, 'Oben links schaltest du zwischen zwei Bereichen um: ', h('b', {}, 'Team'), ' (Spiele, Mannschaft, Verein) und ', h('b', {}, 'Einzelspieler'), ' (Wurftraining mit KI und die Entwicklung je Spieler). Die App merkt sich, wo du zuletzt warst.'),
      h('h3', {}, 'Bereich Team'),
      h('div', { class: 'help-areas' },
        h('a', { class: 'help-area', href: '#/' }, h('b', {}, 'Übersicht'), h('span', { class: 'small muted' }, 'Spielanalyse des letzten (oder gewählten) Spiels: Spieler, Taktikboard mit Würfen/Heatmap, Kennzahlen, Spielverlauf, Viertel, Fünfer, letzte Aktionen, DBB-Abgleich.')),
        h('a', { class: 'help-area', href: '#/team' }, h('b', {}, 'Spiele'), h('span', { class: 'small muted' }, 'Spiele deiner Mannschaft: mit KI analysieren, live filmen und mitzählen oder Video eintragen.')),
        h('a', { class: 'help-area', href: '#/spieler' }, h('b', {}, 'Spieler'), h('span', { class: 'small muted' }, 'Kader mit fester Nummer. Je Spieler: Saison und letztes Spiel, Wurfkarte, Zonen im Vergleich zum Team, Punkte pro Spiel, Spielerkarte als Bild – und ein Link zu seinem Wurftraining.')),
        h('a', { class: 'help-area', href: '#/wuerfe' }, h('b', {}, 'Würfe'), h('span', { class: 'small muted' }, 'Wurfkarte und Zonen aus allen Spielen (filterbar).')),
        h('a', { class: 'help-area', href: '#/fuenfer' }, h('b', {}, 'Fünfer · Video · Export'), h('span', { class: 'small muted' }, 'Beste Aufstellungen und Spieler-Einfluss, alle Szenen je Spiel, Saison-Statistik und Sicherung als Datei.')),
        h('a', { class: 'help-area', href: '#/verein' }, h('b', {}, '🛡️ Verein'), h('span', { class: 'small muted' }, 'Voreinstellungen: Verein, Mannschaften mit Jahrgang und Kader (feste Nummern), Hallen mit Anzeigetafel und Spielfeld, Gegner.'))),
      h('h3', {}, 'Bereich Einzelspieler'),
      h('div', { class: 'help-areas' },
        h('a', { class: 'help-area', href: '#/einzel' }, h('b', {}, '🏀 Wurftraining'), h('span', { class: 'small muted' }, 'Name eintragen, Training starten, werfen. Die KI zählt Treffer und Fehlwürfe.')),
        h('a', { class: 'help-area', href: '#/einzel' }, h('b', {}, '📈 Entwicklung'), h('span', { class: 'small muted' }, 'Je Spieler: Quote je Training, beste Serie, Entfernung, Wurfform, Würfe nach Position und wie sie enden.')))),

    h('h2', {}, '👥 Team – drei Wege'),
    h('div', { class: 'help-ways' }, way('kamera'), way('video'), way('auto')),
    h('p', { class: 'hint' }, 'Unter „Verein“ legst du einmal Verein, Mannschaften (Jahrgang, Liga) mit Kader, Hallen und Gegner an. Beim neuen Spiel wählst du nur noch Mannschaft, Gegner und Halle: Kader, Farben und die Anzeigetafel der Halle sind schon da. Im Spielbericht werden die Nummern deinen Spielern zugeordnet (Kader-Abgleich).'),

    h('h2', {}, '🏀 Wurftraining mit KI'),
    h('section', { class: 'card stack' },
      h('h3', {}, 'So erkennt die KI deine Würfe'),
      h('ol', { class: 'intro-steps' },
        h('li', {}, 'Handy auf ca. 1–1,5 m Höhe aufs Stativ, seitlich oder schräg hinter dem Werfer. Ring im oberen Drittel, darüber etwas Platz, Werfer von Kopf bis Fuß im Bild. Nicht vom Boden aus nach oben filmen.'),
        h('li', {}, 'Korb: Die KI sucht Brett, Ring und Netz von selbst, sobald das Bild da ist, und beschriftet sie. Passt die weiße Ellipse, „Fertig“ tippen. Sonst von Hand: erst den linken, dann den rechten Rand des Rings antippen (halten zeigt eine Lupe).'),
        h('li', {}, 'Werfen. Die KI erkennt die Spieler mit Skelett (bis zu 3 im Bild). Der Werfer ist, wer den Ball in der Hand hat – er wird hell gezeichnet, die anderen blass. Sie erkennt den Abwurf (Ball verlässt die Hände), verfolgt den Ball – auch wenn er oben aus dem Bild fliegt – und zeigt sein Tempo in km/h. Durch den Ring, Ball im Netz oder Netz bewegt sich = Treffer. Abpraller, daneben und Airballs werden erkannt.'),
        h('li', {}, 'Je Wurf: Art (Swish, Ring rein, Ring raus, vorbei, Airball), geschätzte Entfernung und Abwurf-Tempo (aus Ring- und Körpergröße – Körpergröße in den Einstellungen eintragen) und die Wurfform. Position „Auto“ ordnet jeden Wurf nach der Entfernung ein.')),
      h('p', { class: 'small muted' }, 'Verrutscht das Handy etwas, folgt der Ring der Kamera. Unsichere Würfe sind markiert und lassen sich in der Liste umdrehen.')),
    h('div', { class: 'help-ways' }, way('wurf'),
      h('div', { class: 'help-way' }, h('div', { class: 'hw-head' }, h('span', { class: 'mi' }, '📊'), h('h3', {}, 'Spielerprofil')),
        h('p', { class: 'muted' }, 'Jeder Spieler hat ein Profil mit allen Trainings: Quote gesamt, Entwicklung je Training, Quote je Position und die Wurfform bei Treffern und Fehlwürfen.'))),

    h('section', { class: 'card stack' },
      h('h2', {}, 'Wo liegen meine Daten?'),
      h('table', { class: 'tbl help-tbl' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Was'), h('th', {}, 'Wo'), h('th', {}, 'Hinweis'))),
        h('tbody', {},
          h('tr', {}, h('td', {}, 'Spiele, Trainings, Statistik'), h('td', {}, '☁️ dein Konto'), h('td', {}, 'Auf jedem Gerät nach dem Anmelden da. Nur du siehst sie.')),
          h('tr', {}, h('td', {}, 'Verein, Mannschaften, Hallen, Gegner'), h('td', {}, '☁️ dein Konto'), h('td', {}, 'Verein: Mannschaften, Hallen (mit Tafel), Gegner.')),
          h('tr', {}, h('td', {}, 'Videos'), h('td', {}, '📱 nur dein Gerät'), h('td', {}, 'Werden nie hochgeladen. Beim nächsten Öffnen das Video einfach wieder wählen.')),
          h('tr', {}, h('td', {}, 'Aufnahmen (gefilmt in der App)'), h('td', {}, '📱 nur dein Gerät'), h('td', {}, 'Nach dem Filmen „In Fotos sichern“ – sonst sind sie beim Schließen weg.')),
          h('tr', {}, h('td', {}, 'Exporte (CSV, JSON)'), h('td', {}, '📥 Download'), h('td', {}, 'Für Excel oder andere Apps.')))),
      h('p', { class: 'small muted' }, 'Ordnung: Spiele stehen unter „Spiele“, gruppiert nach Mannschaft. Trainings stehen unter „Würfe“ und beim jeweiligen Spieler. Löschen geht auf jeder Karte; Videos auf dem Gerät bleiben dabei erhalten.')),

    h('h2', {}, 'Tipps'),
    details('🎥 Gut filmen (Spiele)',
      h('ul', {}, h('li', {}, 'Stativ, nicht zoomen, Kamera nicht bewegen.'), h('li', {}, 'Für die automatische Auswertung: Anzeigetafel das ganze Spiel im Bild, kein Gegenlicht.'), h('li', {}, 'Mindestens 1080p, Handy quer.'))),
    details('🏀 Gut filmen (Wurftraining)',
      h('ul', {}, h('li', {}, 'Handy seitlich oder schräg hinter dem Werfer, Korb und Werfer im Bild.'), h('li', {}, 'Die KI sucht den Korb selbst. Findet sie ihn nicht (z. B. schräg von unten gefilmt), linken und rechten Ringrand antippen.'), h('li', {}, 'Gutes Licht hilft. Orange Trikots können die Ball-Erkennung stören.'), h('li', {}, 'Falsch erkannt? Wurf in der Liste antippen und umdrehen – oder ✓/✗ von Hand.'))),
    details('📄 Spielbericht und Play-by-Play',
      h('p', {}, 'Für „wer hat gepunktet“: TeamSL-Spielbericht als PDF hochladen oder eine Bildschirmaufnahme der Play-by-Play-Liste aus der Spiel-App. Beides ist optional.')),
    details('📱 Zweites Handy als Fernbedienung',
      h('p', {}, 'Beim Live-Filmen in den Einstellungen „Fernbedienung“ wählen und den QR-Code mit dem zweiten Handy scannen. Kein Login nötig.')),

    h('h2', {}, 'Häufige Fragen'),
    details('Kostet das etwas?', h('p', {}, 'Nein. Alle Erkennung läuft auf deinem Gerät, es gibt keine KI-Kosten.')),
    details('Werden meine Videos hochgeladen?', h('p', {}, 'Nein, nie. Gespeichert werden nur Spieldaten (ein paar KB).')),
    details('Ich finde mein Spiel nicht mehr.', h('p', {}, 'Spiele stehen unter „Spiele“ (nach Mannschaft gruppiert, mit Suche), Trainings unter „Würfe“ und beim Spieler. Oben gibt es die Suche über Spieler, Spiele und Gegner. Bist du mit demselben Konto angemeldet?')),
    details('Der Scan eines Spielvideos dauert lange.', h('p', {}, 'Im Reiter „Scan“ steht über dem Start, welcher Weg läuft. „Schneller Scan möglich“ = das Video wird direkt dekodiert (Chrome, H.264 oder HEVC mit Hardware-Unterstützung) – ein ganzes Spiel dauert dann wenige Minuten. Steht dort „alter Weg“, wird das Video schnell abgespielt (deutlich langsamer). Am iPhone hilft dann: Einstellungen > Kamera > Formate „Maximale Kompatibilität“ (H.264). Nach dem Scan zeigt „Messung“, wie lange jeder Schritt gebraucht hat.')),
    details('Wie richte ich die Anzeigetafel ein?', h('p', {}, 'Im Spiel unter „Anzeigetafel“: „Automatisch erkennen“ – die App sucht die Tafel und ordnet Heim, Gast, Uhr, Viertel und Teamfouls zu. Du prüfst es in der Zoom-Ansicht und klickst „Stimmt – übernehmen“. Klappt das nicht: „Von Hand einrichten“ – Tafel grob markieren, dann rechts ein Feld wählen und im Bild auf die Zahl tippen oder einen Rahmen darum ziehen. Zoomen mit Mausrad oder zwei Fingern, Pfeiltasten verschieben um einen Bildpunkt.')),
    details('So geht ein Spiel in 4 Schritten', h('p', {}, '1 Anzeigetafel: einmal einrichten (automatisch oder von Hand) und „Stimmt – übernehmen“. 2 Scan: am besten mit dem KI-Scan – erst „An 20 Stellen testen“, dann „Ganzes Spiel scannen“. 3 Spielbericht: PDF oder Play-by-Play hochladen (wer hat getroffen). 4 Körbe & Highlights: „Abgleichen“, Körbe durchklicken, Highlight-Tape als Video erstellen.')),
    details('KI-Scan: Was brauche ich, was kostet das?', h('p', {}, 'Einen eigenen Claude-API-Schlüssel von console.anthropic.com (dort etwas Guthaben aufladen, 5 $ reichen für viele Spiele). Der Schlüssel bleibt nur in deinem Browser. Die App schickt nur kleine Ausschnitte der Anzeigetafel an Claude Haiku – nie das Video. Bei 2 Ablesungen pro Sekunde kostet ein Video von 2 Stunden etwa 30–40 Cent; die App zeigt die Kosten vorher und live. Jede Stelle wird mehrmals gelesen, am Ende entscheidet die Mehrheit mit den Spielregeln.')),
    details('Was ist das Lern-Protokoll?', h('p', {}, 'Im Reiter „Scan“: eine ZIP-Datei mit den kniffligen Stellen des Scans – Bild der Tafel, was gelesen wurde, was der Verlauf daraus gemacht hat und warum die Stelle schwierig war. Lade sie im Chat hoch, dann wird die Erkennung im nächsten Update besser. Nur die Tafel, keine Personen, keine Namen.')),
    details('Wie bekomme ich ein Highlight-Video?', h('p', {}, 'Im Reiter „Körbe & Highlights“ unten: „Tape als Video erstellen“. Alle Körbe aus der Liste (mit Filter: ein Team oder ein Spieler) laufen hintereinander, eingeblendet sind Schütze, Punkte, Stand danach, Viertel und Uhr. Die Aufnahme dauert so lange wie das Tape; das Video bleibt auf deinem Gerät.')),
    details('Abgleich mit dem Spielbericht: Automatisch, auf den Punkt oder auf die Minute?', h('p', {}, '„Auf den Punkt“ ordnet über den Stand zu (Tafel 12 → 14 = der Korb zum 14). „Auf die Minute“ legt jeden Korb in seine Spielminute aus dem Bericht und dort auf die passende Änderung der Tafel – gut, wenn die Tafel-Punkte unsicher sind. „Automatisch“ macht es über den Stand und nimmt für fehlende Körbe die Minute.')),
    details('Die Erkennung liegt falsch.', h('p', {}, 'Alles lässt sich korrigieren: Stand an der Stelle eintragen (Automatik), Aktion löschen (Mitzählen), Wurf umdrehen (Wurftraining). Die Tafel-Erkennung lernt aus Korrekturen.')),
    h('div', { class: 'row' }, resetIntro));
  return {};
}
