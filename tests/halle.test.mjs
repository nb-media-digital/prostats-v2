// Haerteres simuliertes Spiel, so wie es in der Halle wirklich laeuft:
// - Auszeit-Zaehler in drei Varianten: von 0:00 hoch, von 1:00 runter, Tafel zeigt waehrenddessen nichts
// - Pausen-Zaehler von 2:00 runter (statt hoch)
// - Kampfgericht korrigiert Punkte (2 Punkte zurueck) und die Uhr (bei stehender Uhr ein paar Sekunden hoch)
// - Kamera kurz verschoben, Lesefehler auf allen Ziffern
// Prueft: Punkte, echte Spielzeit (auch waehrend Auszeit), Auszeiten, Korrekturen, Verlaufs-Liste.
// Aufruf: node tests/halle.test.mjs [seed] [rauschen]
import { analyse, verlauf } from '../src/core/timeline.js';

let seed = Number(process.argv[2] || 7);
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const CH = '0123456789x';
const enc = (chars, conf) => chars.map((c) => [...CH].map((d) => Math.min(35, Math.round(-Math.log(d === c ? conf : (1 - conf) / 10) / 0.35)).toString(36)).join('')).join('');
const noisy = (txt, p) => txt.split('').map((c) => (rnd() < p ? CH[Math.floor(rnd() * 11)] : c));
const clockTxt = (c) => `${Math.floor(c / 60)}${String(c % 60).padStart(2, '0')}`.padStart(4, 'x');
const NOISE = Number(process.argv[3] || 0.12);

const samples = [], truth = [], timeouts = [], scoreKorr = [], clockKorr = [];
let t = 0, hs = 0, as = 0;
for (let q = 1; q <= 4; q++) {
  let c = 600, fh = 0, fa = 0;
  const toAt = [430 + Math.floor(rnd() * 80), 140 + Math.floor(rnd() * 80)];
  // shown: was die Tafel als Uhr zeigt (Sekunden) oder null (dunkel); game: echte Restzeit
  const push = (shown, extra = {}) => {
    const garbage = t >= 2000 && t < 2090;
    const P = garbage
      ? { h: enc(['x', '8'], 0.9), a: enc(['x', '8'], 0.9), c: enc(['x', '8', '8', '8'], 0.9), p: enc(['8'], 0.9), fh: enc(['8'], 0.9), fa: enc(['8'], 0.9) }
      : {
        h: enc(noisy(String(hs).padStart(2, 'x'), NOISE), 0.85), a: enc(noisy(String(as).padStart(2, 'x'), NOISE), 0.85),
        c: enc(shown === null ? ['x', 'x', 'x', 'x'] : shown === 600 && rnd() < 0.7 ? ['x', '0', '0', '0'] : noisy(clockTxt(shown), 0.12), shown === null ? 0.6 : 0.85),
        p: enc(noisy(String(q), 0.1), 0.85), fh: enc(noisy(String(Math.min(9, fh)), 0.1), 0.85), fa: enc(noisy(String(Math.min(9, fa)), 0.1), 0.85),
      };
    samples.push([t, null, null, null, null, P]);
    truth.push({ t, hs, as, game: extra.game ?? c, q, garbage, ...extra });
    t++;
  };
  for (let i = 0; i < 30; i++) push(600);
  let toN = 0;
  while (c > 0) {
    if (toAt.includes(c)) {
      for (let i = 0; i < 3 + Math.floor(rnd() * 6); i++) push(c);                             // Pfiff: Uhr steht
      const s = t, kind = (q + toN++) % 3;
      if (kind === 0) for (let i = 0; i < 70; i++) push(i, { to: true });                       // hoch
      else if (kind === 1) for (let i = 60; i >= 0; i--) push(i, { to: true });                // runter von 1:00
      else for (let i = 0; i < 65; i++) push(null, { to: true });                             // Tafel dunkel
      for (let i = 0; i < 5; i++) push(c);
      timeouts.push([s, t, kind]);
    }
    if (rnd() < 0.05) {                                                                         // Uhr steht (Foul, Aus)
      const n = 6 + Math.floor(rnd() * 15);
      for (let i = 0; i < n; i++) push(c);
      if (rnd() < 0.15 && c < 590) {                                                            // Uhr-Korrektur: +2..4 s
        const d = 2 + Math.floor(rnd() * 3);
        c += d; clockKorr.push(t);
        for (let i = 0; i < 6; i++) push(c);
      }
    }
    c--;
    if (rnd() < 0.03) { if (rnd() < 0.5) hs += [1, 2, 2, 3][Math.floor(rnd() * 4)]; else as += [1, 2, 2, 3][Math.floor(rnd() * 4)]; }
    // Punkte-Korrektur: Kampfgericht hatte 2 zu viel eingetragen, nimmt sie 20 s spaeter zurueck
    if (rnd() < 0.0025 && hs > 5 && t - (scoreKorr.at(-1) ?? -999) > 90 && (t < 1960 || t > 2100)) {
      hs += 2; for (let i = 0; i < 20; i++) push(c); hs -= 2; scoreKorr.push(t);
      for (let i = 0; i < 10; i++) push(c);                                                    // Stand bleibt kurz so
    }
    if (rnd() < 0.012) { if (rnd() < 0.5) fh++; else fa++; }
    push(c);
  }
  if (q < 4) for (let i = 120; i >= 0; i--) push(i, { game: 0, pause: true });                   // Pause: 2:00 runter
  else for (let i = 0; i < 60; i++) push(0, { game: 0 });                                           // nach dem Schlusspfiff
}

const t0 = performance.now();
const a = analyse(samples);
const ms = performance.now() - t0;
const T = samples.length;
const sec = (txt) => (txt ? parseInt(txt.slice(0, -2) || '0', 10) * 60 + parseInt(txt.slice(-2), 10) : null);
let hOk = 0, aOk = 0, gOk = 0, gN = 0, toG = 0, toGN = 0;
for (let i = 0; i < T; i++) {
  if (a.score.home.path[i] === truth[i].hs) hOk++;
  if (a.score.away.path[i] === truth[i].as) aOk++;
  if (truth[i].garbage) continue;
  gN++;
  const ok = Math.abs(sec(a.clock.game[i]) - truth[i].game) <= 1;
  if (ok) gOk++;
  if (truth[i].to) { toGN++; if (ok) toG++; }
}
const pct = (n, d = T) => `${(100 * n / d).toFixed(1)} %`;
const drops = a.score.home.changes.filter((c) => c.to < c.from).concat(a.score.away.changes.filter((c) => c.to < c.from));
const korrFound = scoreKorr.filter((tk) => drops.some((d) => Math.abs(d.t - tk) <= 8)).length;
const falseDrops = drops.filter((d) => !scoreKorr.some((tk) => Math.abs(d.t - tk) <= 8)).length;
const toFound = timeouts.filter(([s, e]) => a.breaks.some((b) => b.kind === 'auszeit' && b.from <= s + 10 && b.to >= e - 15));
const byKind = [0, 1, 2].map((k) => `${toFound.filter((x) => x[2] === k).length}/${timeouts.filter((x) => x[2] === k).length}`);
const unread = a.clock.mode.filter((m) => m === 'unlesbar').length;

console.log(`Punkte Heim ${pct(hOk)}, Gast ${pct(aOk)}; Korrekturen erkannt ${korrFound}/${scoreKorr.length}, falsche Rueckspruenge ${falseDrops}`);
console.log(`Echte Spielzeit +-1 s: ${pct(gOk, gN)} (waehrend Auszeiten ${pct(toG, toGN)}); Tafel unlesbar markiert: ${unread} Bilder`);
console.log(`Auszeiten gefunden ${toFound.length}/${timeouts.length} (hoch ${byKind[0]}, runter ${byKind[1]}, dunkel ${byKind[2]}); Pausen ${a.breaks.filter((b) => b.kind === 'pause').length}; Viertel ${a.starts.length + 1}`);

const rows = verlauf(samples);
const n = (e) => rows.filter((r) => r.ereignis === e).length;
console.log(`Verlauf: ${rows.length} Zeilen (Koerbe ${n('korb')}, Korrekturen ${n('korrektur')}, Auszeiten ${n('auszeit')}, Pausen ${n('pause')}, Minuten ${n('minute')}, Uhr-Korrekturen ${n('uhr-korrektur')}); ${Math.round(ms)} ms`);
// Jede Zeile muss eine Videozeit haben; Spielzeit darf ausser bei Korrekturen nie rueckwaerts laufen
let back = 0, prev = -1;
for (const r of rows) { if (r.spielzeit_s !== null) { if (r.spielzeit_s < prev - 5 && r.ereignis !== 'uhr-korrektur') { back++; if (process.env.DBG) console.log('rueckwaerts', prev, r); } prev = r.spielzeit_s; } }
if (process.env.DBG) console.log(rows.slice(0, 40).map((r) => `${r.videozeit} V${r.viertel} ${r.spieluhr} (${r.spielzeit}) ${r.heim}:${r.gast} ${r.ereignis} ${r.team ?? ''}${r.punkte ?? ''} ${r.info ?? ''}`).join('\n'));

if (hOk < 0.95 * T || aOk < 0.95 * T || falseDrops > 0 || (NOISE <= 0.12 && korrFound < 0.8 * scoreKorr.length) || gOk < 0.9 * gN || toG < 0.85 * toGN
  || toFound.length < timeouts.length - 1 || back > 0 || rows.some((r) => r.videozeit_s === null)) {
  console.log('FEHLER', { back });
  process.exitCode = 1;
}
