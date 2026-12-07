// node tests/gamestats.test.mjs – Spiel-Statistik für das Dashboard (selbst gezählt, Spielbericht, Zonen, Fünfer)
import assert from 'node:assert/strict';
import { LiveGame } from '../src/core/livestate.js';
import { gameStats, zoneOf, isThree, lineups, playerSeason, seasonLineups, distribution, efg, distToRim } from '../src/core/gamestats.js';

let ok = 0;
const t = (name, fn) => { fn(); ok++; console.log('ok', name); };

t('Zonen', () => {
  assert.equal(zoneOf(75, 20), 'paint');
  assert.equal(zoneOf(3, 10), 'cL');
  assert.equal(zoneOf(147, 10), 'cR');
  assert.equal(zoneOf(75, 100), 't3');
  assert.equal(zoneOf(20, 90), 'wL');
  assert.equal(zoneOf(30, 30), 'midL');
  assert.equal(zoneOf(75, 70), 'midT');
  assert.ok(isThree(75, 15.75 + 68));
  assert.ok(!isThree(75, 15.75 + 66));
  assert.equal(distToRim(75, 15.75 + 67.5), 6.75);
});

t('Selbst gezählt: Würfe, Fünfer, Plus-Minus', () => {
  const lg = new LiveGame({ settings: { homeName: 'TSV', awayName: 'Gast' }, rosters: { home: [4, 5, 7, 9, 10, 11].map((nr) => ({ nr, name: `Spieler ${nr}` })), away: [] } });
  for (const nr of [4, 5, 7, 9, 10]) lg.sub('home', nr, true);
  lg.setClock(560); const e1 = lg.score('home', 2, 12.5, 10);
  lg.setClock(540); lg.miss('home', 3, 7);
  lg.setClock(500); lg.score('away', 3);
  lg.setClock(300); lg.sub('home', 4, false); lg.sub('home', 11, true);
  lg.setClock(200); lg.score('home', 3, null, 11); lg.stat('home', 'oreb', 9); lg.stat('home', 'ast', 10);
  lg.setClock(100); lg.score('home', 1, null, 11); lg.miss('home', 1, 11);
  const game = { id: 'g1', heim: 'TSV', gast: 'Gast', calibration: { live: lg.toJSON(), setup: { side: 'home' }, wurforte: { [e1.id]: { x: 75, y: 20 } } } };
  const st = gameStats(game);
  assert.equal(st.source, 'selbst');
  assert.equal(st.score.us, 6); assert.equal(st.score.them, 3);
  assert.equal(st.shots.length, 3);
  assert.ok(st.hasMisses);
  assert.equal(st.shots.find((s) => s.nr === 10).zone, 'paint');
  assert.deepEqual(st.ft, { m: 1, a: 2 });
  assert.equal(st.lineups.length, 2);
  const L1 = st.lineups.find((L) => L.nrs.includes(4));
  assert.equal(L1.pm, -1);            // +2 −3
  assert.equal(L1.sec, 300);
  const L2 = st.lineups.find((L) => L.nrs.includes(11));
  assert.equal(L2.pm, 4);             // +3 +1
  assert.equal(st.team.reb, 1); assert.equal(st.team.ast, 1);
  assert.ok(st.hasExtended && st.hasSubs);
  const p11 = st.players.find((p) => p.nr === 11);
  assert.equal(p11.pts, 4); assert.equal(p11.fga, 1);
  assert.equal(st.timeline.length, 20);
  const d = distribution(st.shots);
  assert.equal(d.in.length, 1); assert.equal(d.three.length, 2);
  assert.ok(Math.abs(efg(st.shots) - (2 + 0.5) / 3) < 1e-9);
  // Auswärtsspiel aus Sicht des Gasts
  const st2 = gameStats({ ...game, calibration: { ...game.calibration, setup: { side: 'away' } } });
  assert.equal(st2.score.us, 3); assert.equal(st2.score.them, 6);
});

t('TeamSL-Spielbericht ohne Fehlwürfe', () => {
  const report = { kopf: { team_a: 'TSV', team_b: 'Gast' }, teams: {
    A: { spieler: [{ nr: '10', name: 'Huber, Jan', pkt: 7, zweier: 2, dreier: 1, fw_t: 0, fw_v: 0, fouls: 2 }, { nr: '5', name: 'Wagner, Tim', pkt: 4, zweier: 1, dreier: 0, fw_t: 2, fw_v: 2, fouls: 0 }], viertel: { 1: 5, 2: 6 }, endstand: 11,
      events: [{ pts: 2, nr: '10', viertel: 1, minute: 2 }, { pts: 3, nr: '10', viertel: 1, minute: 8 }, { pts: 2, nr: '5', viertel: 2, minute: 13 }, { pts: 2, nr: '10', viertel: 2, minute: 19 }] },
    B: { spieler: [{ nr: '4', name: 'X', pkt: 9 }], viertel: { 1: 4, 2: 5 }, endstand: 9 } } };
  const st = gameStats({ id: 'g2', heim: 'TSV', gast: 'Gast', report });
  assert.equal(st.source, 'bericht');
  assert.equal(st.score.us, 11); assert.equal(st.score.them, 9);
  assert.equal(st.shots.length, 4); assert.ok(!st.hasMisses);
  assert.equal(st.players.find((p) => p.nr === 10).fga, null);
  assert.equal(st.players.find((p) => p.nr === 10).name, 'Jan Huber');
  assert.deepEqual(st.quarters, [{ us: 5, them: 4 }, { us: 6, them: 5 }]);
  assert.equal(st.timeline[1], 2);   // Minute 2–4
  // Saison über die feste Nummer
  const s = playerSeason([st, { ...st, id: 'g3' }], 10);
  assert.equal(s.tot.n, 2); assert.equal(s.tot.pts, 14); assert.equal(s.tot.fga, null);
  // Bericht mit vertauschten Teams (wir sind B)
  const sw = gameStats({ id: 'g4', heim: 'TSV', gast: 'Gast', report, report_swap: true });
  assert.equal(sw.score.us, 9);
});

t('Fünfer über die Saison', () => {
  const acts = [
    ...[1, 2, 3, 4, 5].map((nr) => ({ period: 1, sec: 600, side: 'A', nr, action: 'Eingewechselt', pts: 0 })),
    { period: 1, sec: 500, side: 'A', nr: 1, action: '2Pkt getroffen', pts: 2 },
    { period: 1, sec: 400, side: 'B', nr: 9, action: '2Pkt getroffen', pts: 2 },
    { period: 1, sec: 300, side: 'A', nr: 5, action: 'Ausgewechselt', pts: 0 },
    { period: 1, sec: 300, side: 'A', nr: 6, action: 'Eingewechselt', pts: 0 },
    { period: 1, sec: 100, side: 'A', nr: 6, action: '3Pkt getroffen', pts: 3 },
  ];
  const L = lineups(acts, { periodSec: 600, otSec: 300, periods: 1 }, 'A');
  assert.equal(L.length, 2);
  assert.equal(L[0].pm, 3); assert.equal(L[0].sec, 300);
  assert.equal(L[1].pm, 0); assert.equal(L[1].sec, 300);
  const S = seasonLineups([{ lineups: L }, { lineups: L }]);
  assert.equal(S[0].pm, 6); assert.equal(S[0].games, 2);
});

console.log(`${ok} Tests bestanden`);
