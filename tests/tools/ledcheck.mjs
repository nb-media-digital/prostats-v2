// Prüft Tafel-Suche, Feld-Erkennung und LED-Lesen (src/core/led.js) an einem Video mit Wahrheit
// (tests/tools/hallenvideo.py). Ohne Browser: Bilder holt ffmpeg.
// Aufruf: node tests/tools/ledcheck.mjs <halle.mp4> <truth.json> [--bilder=3] [--stellen=24] [--lesen=1]
//   --bilder: Bilder je Stelle für den Flacker-Ausgleich (1 = ohne)
//   --lesen: Abstand der Lese-Prüfung in Sekunden
import { spawnSync } from 'child_process';
import fs from 'fs';
import { findBoard, autoAssign, mergeMax, readLed, fuseReads } from '../../src/core/led.js';
import { prepare, readSlots } from '../../src/core/net.js';

const args = process.argv.slice(2);
const pos = args.filter((a) => !a.startsWith('--'));
const opt = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => { const [k, v] = a.slice(2).split('='); return [k, v ?? '1']; }));
const [video, truthPath] = pos;
const truth = JSON.parse(fs.readFileSync(truthPath, 'utf8'));
const BURST = Number(opt.bilder || 3), SPOTS = Number(opt.stellen || 24), READ_STEP = Number(opt.lesen || 1);
const [VW, VH] = truth.size, FPS = truth.fps || 30;
const dur = truth.state.length - 1;

/** n Bilder ab Zeit t (Sekunden), optional ausgeschnitten (crop=[x,y,w,h] Pixel) und skaliert (breite). */
function frames(t, n, { crop = null, breite = null } = {}) {
  const vf = [];
  if (crop) vf.push(`crop=${crop[2]}:${crop[3]}:${crop[0]}:${crop[1]}`);
  if (breite) vf.push(`scale=${breite}:-2`);
  const r = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', video, '-frames:v', String(n), ...(vf.length ? ['-vf', vf.join(',')] : []), '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1 << 30 });
  const buf = r.stdout;
  const w = crop ? (breite || crop[2]) : (breite || VW);
  const h = crop ? (breite ? Math.round((crop[3] * breite) / crop[2] / 2) * 2 : crop[3]) : (breite ? Math.round((VH * breite) / VW / 2) * 2 : VH);
  const size = w * h * 4, out = [];
  for (let k = 0; k * size + size <= buf.length; k++) out.push({ data: new Uint8ClampedArray(buf.buffer, buf.byteOffset + k * size, size), width: w, height: h });
  return out;
}
const iou = (a, b) => {
  const x0 = Math.max(a[0], b[0]), y0 = Math.max(a[1], b[1]), x1 = Math.min(a[0] + a[2], b[0] + b[2]), y1 = Math.min(a[1] + a[3], b[1] + b[3]);
  const i = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  return i / (a[2] * a[3] + b[2] * b[3] - i);
};
const inside = (p, b) => p[0] >= b[0] && p[0] <= b[0] + b[2] && p[1] >= b[1] && p[1] <= b[1] + b[3];

// ---------------------------------------------------------------- 1. Tafel im ganzen Bild
const t0 = Date.now();
const times = Array.from({ length: SPOTS }, (_, i) => Math.min(dur - 1, ((i + 0.5) / SPOTS) * dur));
const wide = times.map((t) => mergeMax(frames(t, BURST, { breite: 1920 })));
const fb = findBoard(wide);
const tb = truth.board;
const box = fb ? [fb.box.x * VW, fb.box.y * VH, fb.box.w * VW, fb.box.h * VH].map(Math.round) : null;
const contains = box && box[0] <= tb[0] + 0.1 * tb[2] && box[1] <= tb[1] + 0.1 * tb[3] && box[0] + box[2] >= tb[0] + 0.9 * tb[2] && box[1] + box[3] >= tb[1] + 0.9 * tb[3];
console.log(`Tafel gefunden: ${box ? box.join(',') : 'nein'} · Wahrheit ${tb.join(',')} · IoU ${box ? iou(box, tb).toFixed(2) : 0} · umfasst alle Zahlen ${contains ? 'ja' : 'NEIN'} · sicher ${fb?.sicher} · ${Date.now() - t0} ms`);
if (fb) console.log('  Kandidaten:', fb.kandidaten.map((c) => `${Math.round(c.x * VW)},${Math.round(c.y * VH)} s=${c.score} n=${c.n}/${c.changing} bg=${c.bg}`).join(' | '));
if (!box) process.exit(1);

// ---------------------------------------------------------------- 2. Felder auf der Tafel
const t1 = Date.now();
const crops = times.map((t) => mergeMax(frames(t, BURST, { crop: box })));
const as = autoAssign(crops, times);
const roles = ['home', 'away', 'clock', 'period', 'foulsHome', 'foulsAway'];
let rolesOk = 0;
for (const k of roles) {
  const f = as.fields[k], tn = truth.numbers[k];
  if (!f) { console.log(`  ${k}: FEHLT`); continue; }
  const c = [box[0] + (f.box.x0 + f.box.x1) / 2, box[1] + (f.box.y0 + f.box.y1) / 2];
  const ok = inside(c, [tn[0] - 4, tn[1] - 4, tn[2] + 8, tn[3] + 8]);
  if (ok) rolesOk++;
  console.log(`  ${k.padEnd(9)} ${ok ? 'richtig' : 'FALSCH '} · ${f.n} Plätze · ${f.farbe} · Box ${[f.box.x0, f.box.y0, f.box.x1 - f.box.x0, f.box.y1 - f.box.y0].map(Math.round).join(',')}`);
}
console.log(`Felder richtig: ${rolesOk}/${roles.length} · ${Date.now() - t1} ms${as.gruende.length ? ' · ' + as.gruende.join(' ') : ''}`);

// ---------------------------------------------------------------- 3. Lesen (wie im Scan: Feld ausschneiden, auf 64 px Höhe)
function resize(img, x0, y0, x1, y1, H = 64) {
  const sw = x1 - x0, sh = y1 - y0, W = Math.max(8, Math.round((sw / sh) * H));
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const sx = x0 + ((x + 0.5) / W) * sw - 0.5, sy = y0 + ((y + 0.5) / H) * sh - 0.5;
    const xi = Math.max(0, Math.min(img.width - 2, Math.floor(sx))), yi = Math.max(0, Math.min(img.height - 2, Math.floor(sy)));
    const ax = Math.max(0, Math.min(1, sx - xi)), ay = Math.max(0, Math.min(1, sy - yi));
    for (let c = 0; c < 4; c++) {
      const p = (yy, xx) => img.data[(yy * img.width + xx) * 4 + c];
      out[(y * W + x) * 4 + c] = p(yi, xi) * (1 - ax) * (1 - ay) + p(yi, xi + 1) * ax * (1 - ay) + p(yi + 1, xi) * (1 - ax) * ay + p(yi + 1, xi + 1) * ax * ay;
    }
  }
  return { data: out, width: W, height: H };
}
const want = (st, k) => {
  const [h, a, c, p, , fh, fa] = st;
  if (k === 'clock') { const mm = Math.floor(c / 60), ss = c % 60; return `${mm}${String(ss).padStart(2, '0')}`; }
  return String({ home: h, away: a, period: p, foulsHome: fh, foulsAway: fa }[k]);
};
const MODES = ['led', 'netz', 'beide', 'beide_1bild'];
const stat = Object.fromEntries(MODES.map((m) => [m, Object.fromEntries(roles.map((k) => [k, [0, 0]]))]));
const layoutOf = (geo) => ({ band: [Math.min(...geo.cells.map((x) => x[2])), Math.max(...geo.cells.map((x) => x[3]))], slots: geo.cells.map((x) => [x[0], x[1]]) });
const bad = [];
const t2 = Date.now();
for (let t = 1; t < dur - 1; t += READ_STEP) {
  // Wahrheit gilt für die ganze Sekunde; Bilder in der Mitte der Sekunde
  const st = truth.state[Math.floor(t + 0.4)];
  const fr = frames(t + 0.4, BURST, { crop: box });
  const merged = mergeMax(fr);
  for (const k of roles) {
    const f = as.fields[k];
    if (!f) continue;
    const L = layoutOf(f.geo);
    const read = (img) => {
      const c = resize(img, f.box.x0, f.box.y0, f.box.x1, f.box.y1);
      const l = readLed(c, f.geo), n = readSlots(prepare(c), L);
      return { led: l, netz: n, beide: fuseReads(n, l, Number(opt.gewicht || 0.5)) };
    };
    const m = read(merged), s1 = read(fr[0]);
    const w = want(st, k);
    for (const [mode, r] of [['led', m.led], ['netz', m.netz], ['beide', m.beide], ['beide_1bild', s1.beide]]) {
      const ok = r.text === w;
      stat[mode][k][0] += ok ? 1 : 0; stat[mode][k][1]++;
      if (!ok && mode === 'beide' && bad.length < 12) bad.push(`${t} ${k} soll ${w} · led ${m.led.raw} netz ${m.netz.raw} beide ${m.beide.raw}`);
    }
  }
}
const pc = ([a, b]) => (b ? `${((100 * a) / b).toFixed(1)}` : '–');
console.log(`Lesen je Stelle in % (${BURST} Bilder zusammengefasst; letzte Spalte 1 Bild) · ${Date.now() - t2} ms`);
console.log('  ' + 'Feld'.padEnd(10) + MODES.map((m) => m.padStart(12)).join(''));
for (const k of roles) console.log('  ' + k.padEnd(10) + MODES.map((m) => pc(stat[m][k]).padStart(12)).join(''));
if (bad.length) console.log('Beispiele falsch (beide):\n  ' + bad.join('\n  '));
