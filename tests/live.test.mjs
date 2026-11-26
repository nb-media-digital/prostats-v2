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
