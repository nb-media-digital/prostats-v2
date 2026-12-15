// Abgleich Tafel ↔ Spielbericht in drei Arten: automatisch, auf den Punkt (Stand), auf die Minute.
import assert from 'node:assert/strict';
import { matchEvents, minuteWindow } from '../src/core/match.js';

let failed = 0;
const test = (name, fn) => { try { fn(); console.log('OK  ', name); } catch (e) { failed++; console.log('FEHLER', name, '\n   ', e.stack.split('\n').slice(0, 3).join('\n   ')); } };

// Geglättete Ablesungen (wie smoothSamples): [t, heim, gast, uhrText, viertel, modus, fh, fa, null]
// Ein Viertel: Video 0–700 s, Uhr läuft ab Video 50 s von 10:00 runter (1 s Video = 1 s Uhr).
const txt = (c) => `${Math.floor(c / 60)}${String(c % 60).padStart(2, '0')}`;
const koerbe = [{ t: 130, side: 'home', to: 2 }, { t: 200, side: 'away', to: 3 }, { t: 290, side: 'home', to: 4 }, { t: 400, side: 'home', to: 7 }];
const samples = [];
for (let t = 0; t <= 700; t++) {
  const c = Math.max(0, Math.min(600, 650 - t));
  const st = (side) => koerbe.filter((k) => k.side === side && k.t <= t).reduce((m, k) => Math.max(m, k.to), 0);
  samples.push([t, st('home'), st('away'), txt(c), 1, 'run', 0, 0, null]);
}
const changes = { home: { start: 0, changes: [] }, away: { start: 0, changes: [] } };
let last = { home: 0, away: 0 };
for (const k of koerbe) { changes[k.side].changes.push({ t: k.t, from: last[k.side], to: k.to, flag: null }); last[k.side] = k.to; }
// Bericht: Minute = Spielminute (1–10 im 1. Viertel). Korb bei Video 130 s → Uhr 8:40 → Minute 2.
const report = {
  teams: {
    A: { events: [{ nr: '7', name: 'A', viertel: 1, minute: 2, pts: 2, stand: 2 }, { nr: '9', name: 'B', viertel: 1, minute: 5, pts: 2, stand: 4 }, { nr: '7', name: 'A', viertel: 1, minute: 6, pts: 3, stand: 7 }] },
    B: { events: [{ nr: '4', name: 'C', viertel: 1, minute: 3, pts: 3, stand: 3 }] },
  },
};

test('Minuten-Fenster: Minute 2 im 1. Viertel = Uhr 9:00 bis 8:00', () => {
  const w = minuteWindow({ viertel: 1, minute: 2 }, samples);
  assert.ok(w[0] <= 110 && w[0] >= 100 && w[1] >= 170 && w[1] <= 175, w.join('–'));
});
test('Auf den Punkt: Körbe über den Stand, alle ok', () => {
  const rows = matchEvents({ changes, report, samples, modus: 'punkt' });
  assert.equal(rows.length, 4); assert.ok(rows.every((r) => r.status === 'ok'));
  assert.equal(rows.find((r) => r.stand === 7).nr, '7');
});
test('Auf die Minute: jeder Korb in seiner Minute, an der Tafel-Änderung', () => {
  const rows = matchEvents({ changes, report, samples, modus: 'minute' });
  assert.equal(rows.length, 4);
  for (const k of koerbe) { const r = rows.find((x) => x.side === k.side && x.stand === k.to); assert.equal(r.t, k.t); assert.equal(r.status, 'ok'); }
  assert.equal(rows.find((r) => r.side === 'home' && r.stand === 4).score, '4:3');
});
test('Auf die Minute: Korb fehlt auf der Tafel → Mitte der Minute, „geschätzt“', () => {
  const ch2 = { home: { start: 0, changes: changes.home.changes.filter((c) => c.to !== 4) }, away: changes.away };
  const rows = matchEvents({ changes: ch2, report, samples, modus: 'minute' });
  const r = rows.find((x) => x.side === 'home' && x.stand === 4);
  assert.equal(r.status, 'geschaetzt'); assert.ok(r.t > 270 && r.t < 340, String(r.t));
});
test('Automatisch: fehlender Korb über die Minute statt nur geschätzt zwischen zwei Körben', () => {
  const ch2 = { home: { start: 0, changes: [{ t: 130, from: 0, to: 2 }, { t: 400, from: 2, to: 7, flag: 'sprung' }] }, away: changes.away };
  const rows = matchEvents({ changes: ch2, report, samples, modus: 'auto' });
  const r = rows.find((x) => x.side === 'home' && x.stand === 4);
  assert.ok(r, 'Korb zum 4 fehlt'); assert.ok(r.t >= 260 && r.t <= 345, String(r.t));
});

if (failed) { console.log(`\n${failed} Test(s) fehlgeschlagen`); process.exit(1); }
console.log('\nAlle Abgleich-Tests bestanden.');
