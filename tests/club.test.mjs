// Verein, Mannschaften, Hallen, Gegner: Namen, Kader-Abgleich über die Nummer, Spiel-Vorbelegung.
// Aufruf: node tests/club.test.mjs
import * as C from '../src/core/club.js';

let fails = 0;
const eq = (a, b, msg) => {
  const ok = JSON.stringify(a) === JSON.stringify(b);
  if (!ok) { fails++; console.log('FEHLER', msg, '\n  ist:  ', JSON.stringify(a), '\n  soll: ', JSON.stringify(b)); }
};

const club = { name: 'TSV Muster', short: 'TSV' };
eq(C.teamFullName(club, 'U16'), 'TSV Muster U16', 'Vereinsname + Bezeichnung');
eq(C.teamFullName(club, 'TSV Muster U16'), 'TSV Muster U16', 'Verein schon im Namen');
eq(C.teamFullName(club, 'TSV U16'), 'TSV U16', 'Kürzel schon im Namen');
eq(C.teamFullName(null, 'U16'), 'U16', 'ohne Verein');
eq(C.teamShort({ name: 'TSV Muster U16' }, club), 'U16', 'Kurzname aus vollem Namen');
eq(C.initials('SC Beispiel'), 'SCB', 'Kürzel');
eq(C.normNr('#07'), 7, 'Nummer #07');
eq(C.normNr('100'), null, 'Nummer zu groß');

eq(C.cleanRoster([{ nr: '10', name: ' J. Huber ' }, { nr: 7, name: 'L. Brandt', pos: 'Flügel' }, { nr: 10, name: 'doppelt' }, { nr: '', name: 'ohne' }]),
  [{ nr: 7, name: 'L. Brandt', pos: 'Flügel' }, { nr: 10, name: 'J. Huber' }], 'Kader aufräumen');
eq(C.parseRosterText('7 Max Muster\n#13 Tom Beispiel, 2010\nquatsch'), [{ nr: 7, name: 'Max Muster' }, { nr: 13, name: 'Tom Beispiel', jahrgang: '2010' }], 'Schnell-Eingabe');

eq(C.sameName('Huber, Jonas', 'J. Huber'), true, 'gleicher Nachname');
eq(C.niceName('Berger, Nils'), 'Nils Berger', 'Name aus Bericht umdrehen');
eq(C.sameName('Huber, Jonas', 'Max Brandt'), false, 'anderer Name');
eq(C.sameName('', 'Max Brandt'), true, 'leer passt');
eq(C.sameName('Müller', 'Mueller'.replace('ue', 'ü')), true, 'Umlaute');

eq(C.ourReportKey('home', false), 'A', 'wir Heim, A = Heim');
eq(C.ourReportKey('home', true), 'B', 'wir Heim, A = Gast');
eq(C.ourReportKey('away', false), 'B', 'wir Gast, A = Heim');
eq(C.ourReportKey('away', true), 'A', 'wir Gast, A = Gast');

const roster = [{ nr: 10, name: 'J. Huber' }, { nr: 7, name: 'L. Brandt' }, { nr: 4, name: 'S. Lindner' }];
const rep = C.reportPlayers({ spieler: [{ nr: '10', name: 'Huber, Jonas' }, { nr: '7', name: 'Wagner, Tim' }, { nr: '23', name: 'Berger, Nils' }, { nr: '9', name: '?' }] });
eq(rep, [{ nr: 10, name: 'Huber, Jonas' }, { nr: 7, name: 'Wagner, Tim' }, { nr: 23, name: 'Berger, Nils' }, { nr: 9, name: '' }], 'Spieler aus Bericht');
eq(C.rosterSync(roster, rep).map((r) => `${r.nr}:${r.status}`), ['4:fehlt', '7:anders', '9:neu', '10:gleich', '23:neu'], 'Abgleich');

const merged = C.mergeRoster(roster, rep, 'g1');
eq(merged.map((p) => `${p.nr} ${p.name} ${p.spiele?.join('') || '-'}`), ['4 S. Lindner -', '7 L. Brandt -', '9  g1', '10 J. Huber g1', '23 Nils Berger g1'], 'Übernehmen: neu dazu, Tausch bleibt, Spiele gezählt');
const again = C.mergeRoster(merged, rep, 'g1');
eq(again.find((p) => p.nr === 10).spiele, ['g1'], 'Spiel nicht doppelt gezählt');
eq(C.mergeRoster(roster, rep, null, { addNew: false }).length, 3, 'ohne neue Spieler');

const names = C.namesForGame(roster, rep);
eq([names.get(10), names.get(7), names.get(23)], ['J. Huber', 'Wagner, Tim', 'Berger, Nils'], 'Namen fürs Spiel (Tausch gewinnt)');

const calib = { fields: { home: { x: 1 } }, refT: 3, setup: { teamId: 't' }, live: { log: [] } };
eq(C.boardOf(calib), { fields: { home: { x: 1 } }, refT: 3 }, 'Tafel ohne Spiel-Daten');
eq(C.withBoard({ setup: { teamId: 't' } }, { fields: { away: {} } }), { fields: { away: {} }, setup: { teamId: 't' } }, 'Tafel übernehmen, setup bleibt');
eq(C.cleanCourt({ laenge: '26', breite: '14,5', dreier: '' }), { laenge: 26, breite: 14.5, dreier: 6.75 }, 'Spielfeld');

const team = { id: 't1', name: 'TSV Muster U16', color: '#0f0', players: roster };
const opp = { id: 'o1', name: 'SC Beispiel', color: '#00f', mode: 'kader', players: [{ nr: 5, name: 'X' }] };
const hall = { id: 'h1', name: 'Musterhalle' };
let s = C.gameSetup({ club, team, opp, hall, side: 'home' });
eq([s.heim, s.gast, s.halle, s.setup.side, s.rosters.home.length, s.rosters.away.length, s.colors.home], ['TSV Muster U16', 'SC Beispiel', 'Musterhalle', 'home', 3, 1, '#0f0'], 'Spiel Heim');
s = C.gameSetup({ club, team, opp: { ...opp, mode: 'frei' }, side: 'away' });
eq([s.heim, s.gast, s.rosters.home.length, s.rosters.away.length, s.setup.hallId], ['SC Beispiel', 'TSV Muster U16', 0, 3, null], 'Spiel auswärts, freier Gegner');
s = C.gameSetup({ club, team, oppName: 'TV Test' });
eq([s.gast, s.setup.oppId], ['TV Test', null], 'Gegner nur als Name');

// Kader aus echtem (anonymisiertem) Spielbericht
const { parseReport } = await import('../src/core/report-parse.js');
const fs = await import('fs');
const w = JSON.parse(fs.readFileSync(new URL('./fixtures/words.json', import.meta.url)));
const r = parseReport(w.words || w);
const T = C.teamsFromReport(r);
eq([T[0].name, T[0].players.length, T[0].players[0].name, T[1].players.length], ['TSV Peiting', 8, 'Sam Lindner', 6], 'Teams aus Bericht');
eq(C.guessOwnKey(r, ['TSV Peiting']), 'A', 'eigenes Team erkannt (TSV zählt nicht)');
eq(C.guessOwnKey(r, ['TSV Gastverein']), null, 'Allerweltswörter allein reichen nicht');
eq(C.guessOwnKey(r, ['Musterstadt']), null, 'unklar');
eq(C.reportClass(r), 'U16', 'Altersklasse');

// Listen vom Verband / Bogen / Texterkennung
const L = (x) => C.parseRosterLine(x);
eq(L('7 Max Muster'), { nr: 7, name: 'Max Muster' }, 'Liste: Nummer Name');
eq(L('#07 | Muster, Max | 2010'), { nr: 7, name: 'Max Muster', vor: 'Max', nach: 'Muster', jahrgang: '2010' }, 'Liste: Tabelle mit Strichen');
eq(L('Muster, Max   12.03.2010   1234567'), { nr: null, name: 'Max Muster', vor: 'Max', nach: 'Muster', jahrgang: '2010' }, 'Verbandsliste: Geburtsdatum, Passnummer');
eq(L('Max Muster (Jg. 2011)'), { nr: null, name: 'Max Muster', jahrgang: '2011' }, 'Jahrgang in Klammern');
eq(L('Muster\tMax\t2010'), { nr: null, name: 'Max Muster', vor: 'Max', nach: 'Muster', jahrgang: '2010' }, 'Spalten Nachname/Vorname');
eq(L('Tom Beispiel 13'), { nr: 13, name: 'Tom Beispiel' }, 'Nummer hinten');
eq(L('Nr. Name Jahrgang'), null, 'Kopfzeile');
eq(L('12 3 0'), null, 'nur Zahlen');
eq(C.parseRosterSmart('Name\tVorname\tJahrgang\nHuber\tJonas\t2010\nBrandt\tLeon\t2011\nHuber\tJonas\t2010').map((p) => p.name), ['Jonas Huber', 'Leon Brandt'], 'Liste ohne Doppelte');
eq(C.strictSameName('Huber, Jonas', 'Jonas Huber'), true, 'streng: gleich');
eq(C.strictSameName('J. Huber', 'Jonas Huber'), true, 'streng: Initiale');
eq(C.strictSameName('Jonas Huber', 'Jonas Brandt'), false, 'streng: anderer Nachname');
eq(C.strictSameName('Tim Huber', 'Jonas Huber'), false, 'streng: anderer Vorname');
const ab = C.absorbPending([{ nr: 10, name: 'Jonas Huber' }, { nr: 7, name: 'Leon Brandt' }], [{ name: 'Huber, Jonas', jahrgang: '2010' }, { name: 'Sam Lindner', jahrgang: '2011' }]);
eq([ab.roster.find((p) => p.nr === 10).jahrgang, ab.pending.map((p) => p.name)], ['2010', ['Sam Lindner']], 'Spieler ohne Nummer bekommen sie aus dem Bericht');

// Screenshot einer Kaderliste "Nachname | Vorname" (Texterkennung, Namen anonymisiert)
const ocrWords = JSON.parse(fs.readFileSync(new URL('./fixtures/ocr_kaderliste.json', import.meta.url)));
const ocr = C.parseRosterSmart(C.ocrToLines(ocrWords).join('\n'));
eq(ocr.length, 18, 'Screenshot: 18 Spieler');
eq([ocr[0].name, ocr[4].name, ocr[10].name, ocr[17].name], ['Noah Adler', 'Ben Karl Dorn', 'Mateo Felix Jung Lorenz', 'Erik Vogt'], 'Screenshot: Vor-/Nachname, Doppelnamen');
eq([ocr[10].vor, ocr[10].nach], ['Mateo Felix', 'Jung Lorenz'], 'Screenshot: Doppelname getrennt');
// Nur Text, Kopfzeile auf zwei Zeilen verteilt (so liefert die Texterkennung ohne Positionen)
eq(C.parseRosterSmart('4 Nachname\n\n* Vorname\n\nAdler Noah\nDorn Ben Karl').map((p) => p.name), ['Noah Adler', 'Ben Karl Dorn'], 'Text: Kopfzeile Nachname/Vorname');
eq(C.parseRosterSmart('Vorname Nachname\nMax Muster').map((p) => p.name), ['Max Muster'], 'Kopfzeile Vorname/Nachname');
eq(C.parseRosterSmart('Nr | Name | Vorname | Jahrgang\n7 | Muster | Max | 2010'), [{ nr: 7, name: 'Max Muster', vor: 'Max', nach: 'Muster', jahrgang: '2010' }], 'Kopfzeile Nr/Name/Vorname/Jahrgang');
eq(C.headerRoles('▲ Nachname ◆ Vorname'), ['nach', 'vor'], 'Kopfzeile mit Sortier-Pfeilen');
eq(C.headerRoles('Huber Jonas'), null, 'Datenzeile ist keine Kopfzeile');

console.log(fails ? `${fails} Fehler` : 'Alle Verein-Tests bestanden');
if (fails) process.exitCode = 1;
