// Genauigkeit eines Scans gegen die Wahrheit des künstlichen Videos (tafelvideo.py).
// Aufruf: node tests/tools/score.mjs <scan.json aus scanbench.py> <truth.json>
import fs from 'fs';
import { analyse } from '../../src/core/timeline.js';
const [scanPath, truthPath] = process.argv.slice(2);
const { scan, wall_s } = JSON.parse(fs.readFileSync(scanPath));
const S = scan.samples;
const truth = JSON.parse(fs.readFileSync(truthPath)).state.slice(0, Math.floor(S.at(-1)[0]) + 1);
const a = analyse(S, {});
let sc = 0, ck = 0, ckN = 0, pe = 0;
const st = (t) => truth[Math.min(truth.length - 1, Math.max(0, Math.floor(t + 1e-6)))];
S.forEach((s, i) => {
  const tr = st(s[0]);
  if (a.score.home.path[i] === tr[0] && a.score.away.path[i] === tr[1]) sc++;
  const txt = a.clock.text[i];
  const want = `${Math.floor(tr[2] / 60)}${String(tr[2] % 60).padStart(2, '0')}`;
  if (txt !== null && txt !== undefined) { ckN++; if (txt === want) ck++; }
  if (a.period[i] === tr[3]) pe++;
});
// Korb-Änderungen: Wahrheit vs. erkannt
const tchg = [];
for (let t = 1; t < truth.length; t++) for (const [k, side] of [[0, 'home'], [1, 'away']]) if (truth[t][k] !== truth[t - 1][k]) tchg.push({ t, side, to: truth[t][k] });
const found = [...a.score.home.changes.map((c) => ({ ...c, side: 'home' })), ...a.score.away.changes.map((c) => ({ ...c, side: 'away' }))];
let hit = 0, err = [];
const used = new Set();
for (const c of tchg) {
  const m = found.find((f, i) => !used.has(i) && f.side === c.side && f.to === c.to && Math.abs(f.t - c.t) <= 4);
  if (m) { used.add(found.indexOf(m)); hit++; err.push(Math.abs(m.t - c.t)); }
}
const end = (side) => { const c = a.score[side]; return c.changes.length ? c.changes.at(-1).to : c.start; };
const last = truth.at(-1);
const r = {
  wand_s: Math.round(wall_s), ablesungen: S.length, stand_richtig: +(sc / S.length).toFixed(4), uhr_richtig: ckN ? +(ck / ckN).toFixed(4) : null, viertel_richtig: +(pe / S.length).toFixed(4),
  koerbe_wahr: tchg.length, koerbe_gefunden: hit, koerbe_falsch: found.length - hit, zeitfehler_mittel_s: err.length ? +(err.reduce((x, y) => x + y, 0) / err.length).toFixed(2) : null,
  endstand: `${end('home')}:${end('away')}`, endstand_wahr: `${last[0]}:${last[1]}`, phasen_ms: scan.stats?.phasen_ms, tempo: scan.stats?.tempo,
};
console.log(JSON.stringify(r));
