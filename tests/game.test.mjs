// Ganzes simuliertes Spiel (4 Viertel) mit den Wahrscheinlichkeiten, wie sie das Netz liefert:
// Auszeiten, Viertelpausen (Uhr bei 0:00, zaehlt hoch), 10:00 ohne sichtbare 1, ein Stueck mit verschobener
// Kamera (Tafel zeigt Unsinn) und Teamfouls. Prueft: keine falschen Rueckspruenge, Viertel, Auszeiten, Uhr.
import { analyse } from '../src/core/timeline.js';

let seed = Number(process.argv[2] || 11);
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const CH = '0123456789x';
const enc = (chars, conf) => chars.map((c) => [...CH].map((d) => Math.min(35, Math.round(-Math.log(d === c ? conf : (1 - conf) / 10) / 0.35)).toString(36)).join('')).join('');
const noisy = (txt, p) => txt.split('').map((c) => (rnd() < p ? CH[Math.floor(rnd() * 11)] : c));
const clockTxt = (c) => `${Math.floor(c / 60)}${String(c % 60).padStart(2, '0')}`.padStart(4, 'x');

const samples = [], truth = [];
let t = 0, hs = 0, as = 0;
const timeouts = [];
for (let q = 1; q <= 4; q++) {
  let c = 600, fh = 0, fa = 0;
  const toAt = new Set([400 + Math.floor(rnd() * 100), 150 + Math.floor(rnd() * 100)]);
  // vor dem Viertel: 10:00 steht 40 s (die 1 vorne wird oft nicht erkannt)
  const push = (cl, extra = {}) => {
    const garbage = t >= 1500 && t < 1680;                                   // 3 Minuten verschobene Kamera
    const hTxt = String(hs).padStart(2, 'x'), aTxt = String(as).padStart(2, 'x');
    const cTxt = clockTxt(cl);
    const P = garbage
      ? { h: enc(noisy('x3', 0), 0.9), a: enc(noisy('x1', 0), 0.9), c: enc(noisy('x812', 0), 0.9), p: enc(['7'], 0.9), fh: enc(['9'], 0.9), fa: enc(['9'], 0.9) }
      : {
        h: enc(noisy(hTxt, 0.15), 0.85), a: enc(noisy(aTxt, 0.15), 0.85),
        c: enc(cl === 600 && rnd() < 0.7 ? ['x', '0', '0', '0'] : noisy(cTxt, 0.12), 0.85),
        p: enc(noisy(String(q), 0.1), 0.85), fh: enc(noisy(String(Math.min(9, fh)), 0.1), 0.85), fa: enc(noisy(String(Math.min(9, fa)), 0.1), 0.85),
      };
    samples.push([t, null, null, null, null, P]);
    truth.push({ t, hs, as, c: cl, q, fh, fa, ...extra });
    t++;
  };
  for (let i = 0; i < 40; i++) push(600);
  while (c > 0) {
    if (toAt.has(c)) { const s = t; for (let i = 0; i < 75; i++) push(c, { to: true }); timeouts.push([s, t]); toAt.delete(c); }
    if (rnd() < 0.06) { for (let i = 0; i < 5 + Math.floor(rnd() * 20); i++) push(c); }   // kurze Unterbrechung
    c--;
    if (rnd() < 0.03) { if (rnd() < 0.5) hs += [1, 2, 2, 3][Math.floor(rnd() * 4)]; else as += [1, 2, 2, 3][Math.floor(rnd() * 4)]; }
    if (rnd() < 0.012) { if (rnd() < 0.5) fh++; else fa++; }
    push(c);
  }
  if (q < 4) for (let i = 0; i < 120; i++) push(Math.min(i, 599));              // Pause: Uhr zaehlt hoch
}

const a = analyse(samples);
const T = samples.length;
let hOk = 0, aOk = 0, cOk = 0, qOk = 0, fOk = 0, drops = 0;
for (let i = 0; i < T; i++) {
  if (a.score.home.path[i] === truth[i].hs) hOk++;
  if (a.score.away.path[i] === truth[i].as) aOk++;
  if (a.clock.text[i] === clockTxt(truth[i].c).replace(/x/g, '')) cOk++;
  if (a.period[i] === truth[i].q) qOk++;
  if (a.foulsHome[i] === truth[i].fh && a.foulsAway[i] === truth[i].fa) fOk++;
}
for (const side of ['home', 'away']) drops += a.score[side].changes.filter((c) => c.to < c.from).length;
const toFound = timeouts.filter(([s, e]) => a.breaks.some((b) => b.kind === 'auszeit' && b.from <= s + 10 && b.to >= e - 10)).length;
const pauses = a.breaks.filter((b) => b.kind === 'pause').length;
const pct = (n) => `${(100 * n / T).toFixed(1)} %`;
console.log(`Punkte Heim ${pct(hOk)}, Gast ${pct(aOk)} richtig; falsche Rueckspruenge: ${drops}`);
console.log(`Uhr ${pct(cOk)} sekundengenau; Viertel ${pct(qOk)}; Teamfouls ${pct(fOk)}`);
console.log(`Auszeiten gefunden: ${toFound}/${timeouts.length}; Pausen markiert: ${pauses}; Viertelanfaenge: ${a.starts.length}`);
if (drops || hOk < 0.95 * T || aOk < 0.95 * T || cOk < 0.9 * T || qOk < 0.95 * T || toFound < timeouts.length - 1) process.exitCode = 1;
if (process.argv.includes('--debug')) {
  for (const [s, e] of timeouts) console.log('TO', s, e, 'wahr', truth[s].c, 'dekodiert', [...new Set(a.clock.text.slice(s, e))].join(','), a.clock.mode.slice(s, e).filter((m) => m !== 'stop').length, 'nicht-stop');
  console.log(a.breaks.map((b) => `${b.kind}:${b.from}-${b.to}`).join(' '));
}
