// Gegneranalyse: Einlesen (Ergebnisliste, Tabelle, Spielerstatistik, Spielbericht) und Auswertung.
// Aufruf: node tests/scout.test.mjs
import * as S from '../src/core/scout.js';
import { parseReport } from '../src/core/report-parse.js';
import fs from 'fs';

let fails = 0;
const eq = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fails++; console.log('FEHLER', msg, '\n  ist:  ', JSON.stringify(a), '\n  soll: ', JSON.stringify(b)); } };
const ok = (c, msg) => { if (!c) { fails++; console.log('FEHLER', msg); } };

eq(S.sameTeam('SC Beispiel', 'SC Beispiel 2'), true, 'gleiches Team');
eq(S.sameTeam('SC Beispiel', 'TV Test'), false, 'anderes Team');

const liste = `12.10.2026 18:00\tSC Beispiel\tTV Test\t78 : 65
19.10.2026 16:00 BC Demo - SC Beispiel 90:60
26.10.26  SC Beispiel – TSV Muster U16  71:70
02.11.2026 TV Test - BC Demo 55:80
09.11.2026 FC Nord - SC Beispiel 48 : 82
16.11.2026 SC Beispiel - SV Süd 66:59`;
const G = S.parseResults(liste, 'SC Beispiel');
eq(G.map((g) => `${g.datum} ${g.heim ? 'H' : 'A'} ${g.pf}:${g.pa} ${g.gegner}`),
  ['2026-10-12 H 78:65 TV Test', '2026-10-19 A 60:90 BC Demo', '2026-10-26 H 71:70 TSV Muster U16', '2026-11-09 A 82:48 FC Nord', '2026-11-16 H 66:59 SV Süd'], 'Ergebnisliste');

const tab = S.parseStandings(`1. BC Demo 6 6 0 12
2. SC Beispiel 6 4 2 8
3\tTSV Muster U16\t6\t3\t3\t6
4. SV Süd 6 3 3 6
5. TV Test 6 1 5 2
6. FC Nord 6 0 6 0`);
eq(tab.map((t) => `${t.rank} ${t.team} ${t.s}-${t.n}`), ['1 BC Demo 6-0', '2 SC Beispiel 4-2', '3 TSV Muster U16 3-3', '4 SV Süd 3-3', '5 TV Test 1-5', '6 FC Nord 0-6'], 'Tabelle');
eq(S.parseStandings('12.10. SC Beispiel - TV Test 78:65').length, 0, 'Ergebnis ist keine Tabelle');

const stat = S.parsePlayerTable(`Nr\tName\tVorname\tSpiele\tPunkte\t3er\tFW\tFouls
5\tGast\tEins\t5\t92\t11\t20/26\t9
8\tGast\tZwei\t5\t61\t2\t7/18\t19
11\tGast\tDrei\t4\t30\t0\t4/6\t8
Summe\t\t\t5\t183\t13\t31/50\t36`);
eq(stat, [{ nr: 5, name: 'Eins Gast', sp: 5, pkt: 92, dreier: 11, fouls: 9, fw_t: 20, fw_v: 26 }, { nr: 8, name: 'Zwei Gast', sp: 5, pkt: 61, dreier: 2, fouls: 19, fw_t: 7, fw_v: 18 }, { nr: 11, name: 'Drei Gast', sp: 4, pkt: 30, dreier: 0, fouls: 8, fw_t: 4, fw_v: 6 }], 'Spielerstatistik mit Spalten');
eq(S.parsePlayerTable('Name Spiele Punkte 3er\nMax Muster 4 60 8\nTom Beispiel 3 21 0').map((p) => [p.name, p.sp, p.pkt, p.dreier]), [['Max Muster', 4, 60, 8], ['Tom Beispiel', 3, 21, 0]], 'Spielerstatistik ohne Trenner');

// Spielbericht
const w = JSON.parse(fs.readFileSync(new URL('./fixtures/words.json', import.meta.url)));
const rep = parseReport(w.words || w);
eq(S.reportKeyFor(rep, 'TSV Gastverein'), 'B', 'Gegner im Bericht finden');
const g = S.gameFromReport(rep, 'B');
eq([g.heim, g.pf, g.pa, g.gegner, g.players.length, g.viertel.pf.length], [false, 56, 40, 'TSV Peiting', 6, 4], 'Spiel aus Bericht');

// Zusammenführen + Auswertung
let scout = S.mergeScout(null, { games: G, standings: tab, season: stat });
scout = S.mergeScout(scout, { games: S.parseResults('12.10.2026 SC Beispiel - TV Test 78:65', 'SC Beispiel') });
eq(scout.games.length, 5, 'kein doppeltes Spiel');
const A = S.analyseOpponent('SC Beispiel', scout, { own: 'TSV Muster U16' });
eq([A.bilanz.siege, A.bilanz.niederlagen, A.schnitt.pf, A.schnitt.pa], [4, 1, 71.4, 66.4], 'Bilanz und Schnitt');
eq([A.hoch.siege.length, A.hoch.niederlagen.length, A.hoch.siege[0].gegner], [1, 1, 'FC Nord'], 'hohe Siege/Niederlagen');
eq([A.tabelle.platz, A.tabelle.eigenerPlatz, A.tabelle.oben.spiele, A.tabelle.unten.siege, A.tabelle.aehnlich.spiele], [2, 3, 1, 2, 3], 'Tabellenregionen');
eq([A.spieler[0].name, A.spieler[0].ppg, A.spieler[1].fwq, A.wurf.dreierPs, A.wurf.fwq], ['Eins Gast', 18.4, 39, 2.6, 62], 'Spielerwerte');
const titles = A.insights.map((i) => i.titel);
for (const t of ['Bilanz', 'Hohe Siege', 'Hohe Niederlagen', 'Tabelle', 'Gegen Teams auf eurer Höhe', 'Bester Spieler', 'Foulgefährdet']) ok(titles.includes(t), `Erkenntnis fehlt: ${t}`);
ok(A.insights.find((i) => i.titel.includes('Freiw')).text.includes('#8 Zwei Gast 39 %'), 'schwacher Freiwerfer genannt');

// Aus Berichten: Form der Spieler
const mk = (datum, pts) => ({ id: datum, datum, gegner: 'X', heim: true, pf: 60, pa: 50, viertel: { pf: [10, 20, 15, 15], pa: [15, 10, 10, 15] }, players: [{ nr: 4, name: 'A', pkt: pts, zweier: 2, dreier: 1, fw_t: 1, fw_v: 2, fouls: 4 }, { nr: 9, name: 'B', pkt: 10, zweier: 5, dreier: 0, fw_t: 0, fw_v: 0, fouls: 1 }] });
const B = S.analyseOpponent('SC Beispiel', { games: [mk('2026-10-01', 4), mk('2026-10-08', 6), mk('2026-10-15', 18), mk('2026-10-22', 20)] });
ok(B.insights.some((i) => i.titel === 'Zuletzt stark' && i.text.includes('#4 A')), 'zuletzt stark');
eq([B.viertel.pf[1], B.viertel.diff[0]], [20, -5], 'Viertel');
ok(B.insights.some((i) => i.titel === 'Viertel' && i.text.includes('Sie starten langsam')), 'Viertel-Hinweis');
ok(S.analyseOpponent('X', null).insights[0].titel === 'Noch keine Daten', 'leer');

console.log(fails ? `${fails} Fehler` : 'Alle Gegneranalyse-Tests bestanden');
if (fails) process.exitCode = 1;
