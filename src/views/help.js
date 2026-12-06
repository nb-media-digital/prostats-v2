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
      h('div', { class: 'help-areas' },
        h('a', { class: 'help-area', href: '#/team' }, h('b', {}, '👥 Team'), h('span', { class: 'small muted' }, 'Spiele deiner Mannschaft: filmen, eintragen oder automatisch auswerten. Gespeichert nach Mannschaft.')),
        h('a', { class: 'help-area', href: '#/einzel' }, h('b', {}, '👤 Einzelspieler'), h('span', { class: 'small muted' }, 'Eigenes Training: Wurftraining mit KI. Gespeichert beim Spieler, mit Profil und Entwicklung.')),
        h('a', { class: 'help-area', href: '#/verein' }, h('b', {}, '🛡️ Verein'), h('span', { class: 'small muted' }, 'Voreinstellungen: Verein, Mannschaften mit Jahrgang und Kader (feste Nummern), Hallen mit Anzeigetafel und Spielfeld, Gegner.')))),

    h('h2', {}, '👥 Team – drei Wege'),
    h('div', { class: 'help-ways' }, way('kamera'), way('video'), way('auto')),
    h('p', { class: 'hint' }, 'Unter „Verein“ legst du einmal Verein, Mannschaften (Jahrgang, Liga) mit Kader, Hallen und Gegner an. Beim neuen Spiel wählst du nur noch Mannschaft, Gegner und Halle: Kader, Farben und die Anzeigetafel der Halle sind schon da. Im Spielbericht werden die Nummern deinen Spielern zugeordnet (Kader-Abgleich).'),

    h('h2', {}, '👤 Einzelspieler'),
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
      h('p', { class: 'small muted' }, 'Ordnung: Team-Spiele stehen unter Team, gruppiert nach Mannschaft. Trainings stehen unter Einzelspieler, gruppiert nach Spieler. Löschen geht auf jeder Karte; Videos auf dem Gerät bleiben dabei erhalten.')),

    h('h2', {}, 'Tipps'),
    details('🎥 Gut filmen (Spiele)',
      h('ul', {}, h('li', {}, 'Stativ, nicht zoomen, Kamera nicht bewegen.'), h('li', {}, 'Für die automatische Auswertung: Anzeigetafel das ganze Spiel im Bild, kein Gegenlicht.'), h('li', {}, 'Mindestens 1080p, Handy quer.'))),
    details('🏀 Gut filmen (Wurftraining)',
      h('ul', {}, h('li', {}, 'Handy seitlich oder schräg hinter dem Werfer, Korb und Werfer im Bild.'), h('li', {}, 'Einmal genau auf die Ringmitte tippen, Breite mit dem Regler anpassen.'), h('li', {}, 'Gutes Licht hilft. Orange Trikots können die Ball-Erkennung stören.'), h('li', {}, 'Falsch erkannt? Wurf in der Liste antippen und umdrehen – oder ✓/✗ von Hand.'))),
    details('📄 Spielbericht und Play-by-Play',
      h('p', {}, 'Für „wer hat gepunktet“: TeamSL-Spielbericht als PDF hochladen oder eine Bildschirmaufnahme der Play-by-Play-Liste aus der Spiel-App. Beides ist optional.')),
    details('📱 Zweites Handy als Fernbedienung',
      h('p', {}, 'Beim Live-Filmen in den Einstellungen „Fernbedienung“ wählen und den QR-Code mit dem zweiten Handy scannen. Kein Login nötig.')),

    h('h2', {}, 'Häufige Fragen'),
    details('Kostet das etwas?', h('p', {}, 'Nein. Alle Erkennung läuft auf deinem Gerät, es gibt keine KI-Kosten.')),
    details('Werden meine Videos hochgeladen?', h('p', {}, 'Nein, nie. Gespeichert werden nur Spieldaten (ein paar KB).')),
    details('Ich finde mein Spiel nicht mehr.', h('p', {}, 'Spiele stehen unter Team (nach Mannschaft gruppiert, mit Suche), Trainings unter Einzelspieler beim jeweiligen Spieler. Bist du mit demselben Konto angemeldet?')),
    details('Die Erkennung liegt falsch.', h('p', {}, 'Alles lässt sich korrigieren: Stand an der Stelle eintragen (Automatik), Aktion löschen (Mitzählen), Wurf umdrehen (Wurftraining). Die Tafel-Erkennung lernt aus Korrekturen.')),
    h('div', { class: 'row' }, resetIntro));
  return {};
}
