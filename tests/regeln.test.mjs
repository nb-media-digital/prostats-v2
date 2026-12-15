// Tests für die fest eingebauten Spielregeln (src/core/regeln.js), das Lesen nach Regeln (fieldread.nachRegeln)
// und die Ziffernplätze der Zoom-Ansicht (led.defaultGeo, led.setDigits).
import assert from 'node:assert/strict';
import { REGELN, pruefeFeld, regelTreue } from '../src/core/regeln.js';
import { nachRegeln } from '../src/core/fieldread.js';
import { resultFromProbs, defaultGeo, setDigits } from '../src/core/led.js';
import { LABELS } from '../src/core/net.js';
import { findGameStart } from '../src/core/tafel.js';

let failed = 0;
const test = (name, fn) => { try { fn(); console.log('OK  ', name); } catch (e) { failed++; console.log('FEHLER', name, '\n   ', e.message); } };
const probs = (obj) => { const p = LABELS.map((ch) => obj[ch] || 0); const s = p.reduce((a, b) => a + b, 0); return p.map((v) => v / s); };

test('Regeln: 4 × 10 Minuten, Fouls bis 5', () => {
  assert.equal(REGELN.viertel, 4); assert.equal(REGELN.viertelSek, 600); assert.equal(REGELN.foulsMax, 5);
});
test('Punkte fallen nie: ein Ausreißer zählt einmal, nicht für alle späteren Werte', () => {
  assert.equal(pruefeFeld('home', [0, 2, 4, 7, 9, 12]).verstoesse, 0);
  const p = pruefeFeld('home', [0, 2, 88, 4, 7, null, 9]);
  assert.equal(p.verstoesse, 1); assert.equal(p.gelesen, 6); assert.match(p.text, /Punkte fallen an 1 Stelle/);
  assert.equal(pruefeFeld('away', [10, 8, 6]).verstoesse, 2);
});
test('Uhr höchstens 10:00', () => {
  assert.equal(pruefeFeld('clock', [600, 541, 300, 55.2, 0]).verstoesse, 0);
  assert.equal(pruefeFeld('clock', [720, 600, 1200]).verstoesse, 2);
});
test('Viertel 1–4 und nie rückwärts, Fouls 0–5', () => {
  assert.equal(pruefeFeld('period', [1, 1, 2, 2, 3, 4, 4]).verstoesse, 0);
  assert.equal(pruefeFeld('period', [1, 4, 2, 2, 3, 4]).verstoesse, 1);
  assert.equal(pruefeFeld('period', [1, 7, 2, 0]).verstoesse, 2);
  assert.equal(pruefeFeld('foulsHome', [0, 1, 5, 0, 2]).verstoesse, 0);      // Rücksetzen je Viertel ist erlaubt
  assert.equal(pruefeFeld('foulsAway', [0, 6, 8]).verstoesse, 2);
  assert.ok(regelTreue('period', [1, 1, 2, null]) === 0.75);
});
test('Lesen nach Regeln: Viertel „8“ → wahrscheinlichste erlaubte Ziffer, Fouls „9“ → 5/3 …', () => {
  const r8 = resultFromProbs([probs({ 8: 0.6, 3: 0.25, 1: 0.1, 0: 0.05 })]);
  assert.equal(r8.text, '8');
  assert.equal(nachRegeln('period', r8).text, '3');
  assert.equal(nachRegeln('foulsHome', resultFromProbs([probs({ 9: 0.5, 5: 0.3, 3: 0.2 })])).text, '5');
  assert.equal(nachRegeln('foulsAway', resultFromProbs([probs({ 6: 0.5, 0: 0.4, 8: 0.1 })])).text, '0');
  // Punkte und Uhr bleiben, wie gelesen
  assert.equal(nachRegeln('home', resultFromProbs([probs({ 8: 0.9, 3: 0.1 }), probs({ 9: 1 })])).text, '89');
  // nichts Erlaubtes wahrscheinlich: bleibt wie gelesen
  assert.equal(nachRegeln('period', resultFromProbs([probs({ 8: 1 })])).text, '8');
});
test('Ziffernplätze von Hand: gleichmäßig, Uhr mit Lücke für den Doppelpunkt', () => {
  assert.equal(defaultGeo('home').cells.length, 2); assert.equal(defaultGeo('clock').cells.length, 4); assert.equal(defaultGeo('period').cells.length, 1);
  const c = defaultGeo('clock').cells;
  assert.ok(c[2][0] - c[1][1] > c[1][0] - c[0][1], 'Lücke in der Mitte größer');
  for (const g of [defaultGeo('home'), defaultGeo('clock'), defaultGeo('home', 3)]) for (const [u0, u1] of g.cells) assert.ok(u0 >= 0 && u1 <= 1 && u1 > u0);
});
test('Stellen ändern: links ein Platz dazu/weg, rechte Kante und vorhandene Plätze bleiben', () => {
  const f = { box: { x0: 100, y0: 10, x1: 160, y1: 50 }, geo: defaultGeo('home') };
  const abs = (g) => g.geo.cells.map(([u0, u1]) => [g.box.x0 + u0 * (g.box.x1 - g.box.x0), g.box.x0 + u1 * (g.box.x1 - g.box.x0)]);
  const f3 = setDigits(f, 3);
  assert.equal(f3.geo.cells.length, 3); assert.equal(f3.box.x1, 160); assert.ok(f3.box.x0 < 100);
  const a2 = abs(f), a3 = abs(f3);
  assert.ok(Math.abs(a3[1][0] - a2[0][0]) < 0.1 && Math.abs(a3[2][1] - a2[1][1]) < 0.1, 'alte Plätze unverändert');
  const back = setDigits(f3, 2);
  assert.ok(Math.abs(back.box.x0 - 100) < 0.1); assert.equal(back.geo.cells.length, 2);
  assert.equal(setDigits(f, 1).geo.cells.length, 1);
});
test('Spielbeginn: nur 10:00 zählt (eine Aufwärm-Uhr von 12:00 oder 8:00 ist kein Spielbeginn)', () => {
  const rows = [];
  for (let t = 0; t < 300; t += 5) rows.push({ t, h: 0, a: 0, c: Math.max(0, 480 - t), kann: [Math.max(0, 480 - t)] });   // läuft von 8:00
  assert.equal(findGameStart(rows), null);
  const game = [{ t: 0, h: 0, a: 0, c: 600, kann: [600] }, { t: 5, h: 0, a: 0, c: 600, kann: [600] }];
  for (let t = 10; t < 400; t += 5) game.push({ t, h: t > 100 ? 2 : 0, a: 0, c: 600 - (t - 8), kann: [600 - (t - 8)] });
  const g = findGameStart(game);
  assert.ok(g && g.len === 600 && Math.abs(g.t - 8) <= 6, JSON.stringify(g));
});

console.log(failed ? `${failed} Test(s) fehlgeschlagen` : 'Alle Regel-Tests bestanden');
if (failed) process.exitCode = 1;
