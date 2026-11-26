// Boxscore aus dem echten Play-by-Play (Fixture): Minuten, +/-, Punkte muessen zusammenpassen.
import fs from 'fs';
import { parseCard, buildPbp } from '../src/core/pbp.js';
import { boxScore, fmtMin } from '../src/core/boxscore.js';

const C = JSON.parse(fs.readFileSync(new URL('./fixtures/pbp_cards.json', import.meta.url)));
const entries = C.map((c) => (c.kind === 'sep' ? { kind: 'sep', text: c.text.join(' ') } : { kind: 'card', team: c.team, card: parseCard(c.left, c.right) }));
const r = buildPbp(entries);
const b = boxScore(r.actions);
let ok = true;
for (const side of ['A', 'B']) {
  const t = b[side];
  const mins = t.total.sec / 60, pm = t.players.reduce((s, p) => s + p.pm, 0);
  const diff = side === 'A' ? 83 - 55 : 55 - 83;
  console.log(`${side}: ${t.total.pts} Pkt, Minuten gesamt ${mins.toFixed(1)} (soll 200), +/- Summe ${pm} (soll ${5 * diff}), Start ${t.players.filter((p) => p.start).map((p) => p.nr).join(',')}`);
  for (const p of t.players) console.log(`  #${p.nr} ${p.name.padEnd(22)} ${fmtMin(p.sec).padStart(6)}  ${String(p.pts).padStart(3)} Pkt  +/- ${p.pm}  2P ${p.p2m}/${p.p2a} 3P ${p.p3m}/${p.p3a} FW ${p.ftm}/${p.fta} F ${p.pf}`);
  if (Math.abs(mins - 200) > 1 || pm !== 5 * diff || t.total.pts !== (side === 'A' ? 83 : 55) || t.players.filter((p) => p.start).length !== 5) ok = false;
}
if (!ok) { console.log('FEHLER'); process.exitCode = 1; } else console.log('Boxscore OK');
