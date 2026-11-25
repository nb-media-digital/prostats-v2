// Test der Verlaufs-Logik: simuliertes Spiel mit typischen Lesefehlern
// (verlorene fuehrende Ziffer, verwechselte Ziffern, Muell, unlesbar) fuer Punkte und Uhr.
import { decodeScore, decodeClock } from '../src/core/timeline.js';

let seed = Number(process.argv[2] || 3);
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const SWAP = { 0: '86', 1: '7', 2: '87', 3: '98', 4: '9', 5: '96', 6: '58', 7: '1', 8: '093', 9: '853' };
function noisy(txt, p) {
  const r = rnd();
  if (r < p * 0.05) return null;                                         // unlesbar
  if (r < p * 0.17 && txt.length > 1) return txt.slice(1);                // fuehrende Ziffer verloren
  if (r < p * 0.27 && txt.length > 1) return txt.slice(0, -1);            // letzte Ziffer verloren
  if (r < p * 0.47) { const i = Math.floor(rnd() * txt.length), alt = SWAP[txt[i]]; return txt.slice(0, i) + alt[Math.floor(rnd() * alt.length)] + txt.slice(i + 1); }
  if (r < p * 0.52) return String(Math.floor(rnd() * 100));               // Muell
  return txt;
}

const P = Number(process.argv[3] || 1); // Fehler-Faktor (1 = ca. 50 % falsche Ablesungen!)
const DUR = 4 * 60 * 10 + 300, samples = [], truth = { home: [], away: [] };
let hs = 0, as = 0, clock = 600, running = false, period = 1, nextEvent = 20;
const trueClock = [];
for (let t = 0; t < DUR; t++) {
  // Uhr: laeuft meist, steht manchmal; nach 0:00 Pause und neues Viertel
  if (running && rnd() < 0.04) running = false; else if (!running && rnd() < 0.15) running = true;
  if (running) clock = Math.max(0, clock - 1);
  if (clock === 0 && rnd() < 0.05 && period < 4) { clock = 600; period++; running = false; }
  if (t >= nextEvent) {
    const side = rnd() < 0.5 ? 'home' : 'away', pts = [1, 2, 2, 2, 3][Math.floor(rnd() * 5)];
    if (side === 'home') hs += pts; else as += pts;
    truth[side].push({ t, to: side === 'home' ? hs : as });
    nextEvent = t + 15 + Math.floor(rnd() * 50);
  }
  trueClock.push(clock);
  const ct = `${Math.floor(clock / 60)}${String(clock % 60).padStart(2, '0')}`;
  const h = noisy(String(hs), 0.5 * P), a = noisy(String(as), 0.5 * P), c = noisy(ct, 0.5 * P);
  samples.push([t, h === null ? null : +h, a === null ? null : +a, c, null]);
}
const wrongRaw = samples.filter((s, i) => s[1] !== (truth.home.filter((e) => e.t <= i).at(-1)?.to ?? 0)).length;
let found = 0, total = 0, maxDt = 0, extra = 0;
for (const side of ['home', 'away']) {
  const dec = decodeScore(samples, side);
  total += truth[side].length;
  for (const e of truth[side]) { const c = dec.changes.find((x) => x.to === e.to); if (c) { found++; maxDt = Math.max(maxDt, Math.abs(c.t - e.t)); } }
  extra += dec.changes.filter((c) => !truth[side].some((e) => e.to === c.to)).length;
}
const clk = decodeClock(samples);
let clkOk = 0;
for (let i = 0; i < DUR; i++) { const s = trueClock[i], want = `${Math.floor(s / 60)}${String(s % 60).padStart(2, '0')}`; if (clk[i] === want) clkOk++; }
const rawClk = samples.filter((s, i) => s[3] === `${Math.floor(trueClock[i] / 60)}${String(trueClock[i] % 60).padStart(2, '0')}`).length;
console.log(`Rohdaten: ${Math.round(100 * wrongRaw / DUR)} % der Heim-Ablesungen falsch, Uhr roh ${Math.round(100 * rawClk / DUR)} % richtig`);
console.log(`Punkte: ${found}/${total} Körbe gefunden, max. ${maxDt} s daneben, ${extra} falsche Extra-Änderungen`);
console.log(`Uhr nach Glättung: ${Math.round(100 * clkOk / DUR)} % sekundengenau`);
if (found < total * 0.95 || extra > 1 || clkOk < DUR * 0.9) process.exitCode = 1;
