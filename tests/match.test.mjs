// Simuliert Tafel-Ablesungen (mit Lesefehlern) und prueft den Abgleich mit dem Bericht.
import { readFileSync } from 'node:fs';
import { parseReport } from '../src/core/report-parse.js';
import { scoreChanges } from '../src/core/timeline.js';
import { matchEvents, pointsByPlayer } from '../src/core/match.js';

const words = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const report = parseReport(words);
let s = 42; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);

// Echte Zeitpunkte je Korb erzeugen (Videozeit = Spielminute * 60 + Pausen)
const truth = [];
for (const [tk, side] of [['A', 'home'], ['B', 'away']]) {
  let last = 0;
  for (const e of report.teams[tk].events) {
    if (e.missed) continue;
    const base = (e.viertel - 1) * 900 + ((e.minute ?? 1) - 1) * 70 + 30;
    const t = Math.max(last + 4, base + rnd() * 40);
    last = t;
    truth.push({ side, t, stand: e.stand, nr: e.nr, pts: e.pts });
  }
}
const end = Math.max(...truth.map((x) => x.t)) + 60;
const samples = [];
for (let t = 0; t <= end; t += 1) {
  const sc = (side) => truth.filter((x) => x.side === side && x.t <= t).reduce((m, x) => Math.max(m, x.stand), 0);
  let h = sc('home'), a = sc('away');
  if (rnd() < 0.08) h = null;                 // nicht lesbar
  if (rnd() < 0.08) a = null;
  if (rnd() < 0.02 && h !== null) h += 8;     // einzelner Lesefehler
  if (rnd() < 0.02 && a !== null) a = 88;
  samples.push([t, h, a, null, null]);
}

// wie in der App: mit Spielbericht sind nur Staende moeglich, die es laut Bericht gab
const stands = (tk) => report.teams[tk].events.filter((e) => !e.missed).map((e) => e.stand);
const changes = process.argv.includes('--ohne-bericht') ? scoreChanges(samples) : scoreChanges(samples, { allowedHome: stands('A'), allowedAway: stands('B') });
const rows = matchEvents({ changes, report, samples });
let ok = 0, bad = 0, maxDt = 0;
for (const x of truth) {
  const r = rows.find((r) => r.side === x.side && r.stand === x.stand && r.pts > 0);
  if (r && r.nr === x.nr && r.t !== null) { ok++; maxDt = Math.max(maxDt, Math.abs(r.t - x.t)); } else bad++;
}
const pruefen = rows.filter((r) => r.status === 'pruefen').length;
const pts = pointsByPlayer(rows);
const sumHome = Object.entries(pts).filter(([k]) => k.startsWith('home')).reduce((a, [, v]) => a + v, 0);
console.log(`Koerbe richtig zugeordnet: ${ok}/${truth.length}, groesste Zeitabweichung ${maxDt.toFixed(1)} s, zu pruefen: ${pruefen}, Heim-Summe ${sumHome}/${report.teams.A.endstand}`);
process.exit(bad || maxDt > 6 || sumHome !== report.teams.A.endstand ? 1 : 0);
