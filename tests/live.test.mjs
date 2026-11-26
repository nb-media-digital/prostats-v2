// Selbst mitzählen: Stand, Rückgängig, Fouls je Viertel, Uhr, Körbe-Export.
import { LiveGame, clockText, periodLabel } from '../src/core/livestate.js';
import assert from 'node:assert/strict';

const g = new LiveGame({ settings: { homeName: 'Peiting', awayName: 'Dachau' } });
assert.equal(g.state.clock, 600);
g.score('home', 2, 10); g.score('away', 3, 20); g.score('home', 1, 30);
assert.deepEqual([g.state.home, g.state.away], [3, 3]);
g.undo('home');
assert.deepEqual([g.state.home, g.state.away], [2, 3]);
g.score('home', 3, 40);
assert.equal(g.log.at(-1).home, 5);
g.undo('away');                                    // spätere Einträge ziehen nach
assert.equal(g.log.at(-1).away, 0);
g.foul('home', 1); g.foul('home', 1); g.foul('away', 1);
assert.deepEqual([g.state.foulsHome, g.state.foulsAway], [2, 1]);
g.start(); g.tick(12.4);
assert.equal(clockText(g.state.clock), '09:48');
g.setClock(59.95); assert.equal(clockText(g.state.clock), '59.9');
g.setClock(0.5); g.state.running = true; assert.equal(g.tick(1), true); assert.equal(g.state.running, false);
g.setPeriod(2); assert.deepEqual([g.state.foulsHome, g.state.period, g.state.clock], [0, 2, 600]);
g.setPeriod(4); g.foul('home', 1); g.setPeriod(5);  // Verlängerung: Fouls aus Q4 bleiben
assert.equal(g.state.foulsHome, 1); assert.equal(periodLabel(5, g.settings), 'OT'); assert.equal(g.state.clock, 300);
const ev = g.events();
assert.equal(ev.length, 2); assert.equal(ev[1].stand, 5); assert.equal(ev[1].t, 40); assert.equal(ev[0].side, 'home');
const back = new LiveGame(JSON.parse(JSON.stringify(g)));
assert.equal(back.state.home, 5); assert.equal(back.log.length, g.log.length);
console.log('Mitzählen OK');

// Kader, Spieler, erweiterte Statistik, Minuten/+/- im laufenden Spiel
import { boxScore } from '../src/core/boxscore.js';
{
  const k = new LiveGame({ rosters: { home: [{ nr: 4, name: 'A' }, { nr: 7, name: 'B' }, { nr: 9, name: 'C' }], away: [] } });
  k.sub('home', 4, true); k.sub('home', 7, true);
  k.start(); k.tick(60);
  const e = k.score('home', 2); k.assign(e.id, 7);
  k.score('away', 3);
  k.stat('home', 'dreb', 4); k.miss('home', 3, 4); k.playerFoul('home', 4);
  k.tick(60); k.sub('home', 7, false); k.sub('home', 9, true); k.tick(30);
  const b = boxScore(k.toActions(), k.timing()).A;
  const p = (nr) => b.players.find((x) => x.nr === nr);
  assert.equal(p(7).pts, 2); assert.equal(p(7).sec, 120); assert.equal(p(4).sec, 150); assert.equal(p(9).sec, 30);
  assert.equal(p(4).pm, -1); assert.equal(p(7).pm, -1); assert.equal(p(4).dreb, 1); assert.equal(p(4).p3a, 1); assert.equal(p(4).pf, 1);
  assert.equal(p(4).start, true); assert.equal(k.state.foulsHome, 1); assert.equal(b.extended, true);
  assert.equal(k.events()[0].name, 'B');
  k.remove(e.id); assert.equal(k.state.home, 0);
  console.log('Kader & Statistik OK');
}
