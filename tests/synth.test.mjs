// Breiter Test: zufaellige Anzeigetafeln (Farbe, Unschaerfe, niedrige Aufloesung, Neigung,
// Strichstaerke, 1 oder 2 Stellen, Position in der Box, Stoerungen am Rand).
import { recognize } from '../src/core/digits.js';

const BITS = { 0: '1111110', 1: '0110000', 2: '1101101', 3: '1111001', 4: '0110011', 5: '1011011', 6: '1011111', 7: '1110000', 8: '1111111', 9: '1111011' };
let seed = Number(process.argv[2] || 7);
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = (a) => a[Math.floor(rnd() * a.length)];

function render({ text, W, H, color, bg, glow, skew, thick, blur, lowres, digitH, x0, clutter, gap }) {
  const img = new Float32Array(W * H * 3);
  for (let i = 0; i < W * H; i++) { img[i * 3] = bg[0] + rnd() * 12; img[i * 3 + 1] = bg[1] + rnd() * 12; img[i * 3 + 2] = bg[2] + rnd() * 12; }
  const dh = digitH, dw = dh * 0.55, top = (H - dh) / 2 + (rnd() - 0.5) * H * 0.08;
  const t = thick;
  const segs = [[0.12, 0.88, 0, t], [1 - t * 1.6, 1, 0.04, 0.5 - gap], [1 - t * 1.6, 1, 0.5 + gap, 0.96], [0.12, 0.88, 1 - t, 1], [0, t * 1.6, 0.5 + gap, 0.96], [0, t * 1.6, 0.04, 0.5 - gap], [0.12, 0.88, 0.5 - t / 2, 0.5 + t / 2]];
  const paint = (x, y, c, a) => { if (x < 0 || y < 0 || x >= W || y >= H) return; const j = (y * W + x) * 3; for (let k = 0; k < 3; k++) img[j + k] = img[j + k] * (1 - a) + c[k] * a; };
  [...text].forEach((ch, i) => {
    const cx = x0 + i * dw * 1.3;
    segs.forEach((r, k) => {
      if (BITS[ch][k] !== '1') return;
      for (let y = Math.floor(top + r[2] * dh); y < Math.ceil(top + r[3] * dh); y++) {
        const yn = (y - top) / dh, sh = skew * (1 - yn) * dh;
        for (let x = Math.floor(cx + r[0] * dw + sh); x < Math.ceil(cx + r[1] * dw + sh); x++) {
          // Glow: farbiger Rand, Kern heller
          for (let gy = -2; gy <= 2; gy++) for (let gx = -2; gx <= 2; gx++) paint(x + gx, y + gy, glow, 0.08);
          paint(x, y, color, 0.95);
        }
      }
    });
  });
  if (clutter) { // Stoerung am rechten Rand oder unten
    const side = rnd() < 0.5;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (side ? x > W - W * 0.06 && y > H * 0.2 && y < H * 0.8 : y > H * 0.9 && (x % 13) < 7) paint(x, y, [200, 190, 170], 0.85);
    }
  }
  // niedrige Aufloesung: verkleinern und wieder vergroessern
  let out = img, w = W, h = H;
  if (lowres > 1) {
    const sw = Math.max(4, Math.round(W / lowres)), shh = Math.max(4, Math.round(H / lowres)), small = new Float32Array(sw * shh * 3);
    for (let y = 0; y < shh; y++) for (let x = 0; x < sw; x++) for (let k = 0; k < 3; k++) {
      let s = 0, n = 0;
      for (let yy = Math.floor(y * H / shh); yy < Math.floor((y + 1) * H / shh); yy++) for (let xx = Math.floor(x * W / sw); xx < Math.floor((x + 1) * W / sw); xx++) { s += img[(yy * W + xx) * 3 + k]; n++; }
      small[(y * sw + x) * 3 + k] = s / n;
    }
    out = new Float32Array(W * H * 3);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const fx = Math.min(sw - 1.001, Math.max(0, (x + 0.5) * sw / W - 0.5)), fy = Math.min(shh - 1.001, Math.max(0, (y + 0.5) * shh / H - 0.5));
      const ix = Math.floor(fx), iy = Math.floor(fy), ax = fx - ix, ay = fy - iy;
      for (let k = 0; k < 3; k++) {
        const v = (a, b) => small[((iy + b) * sw + ix + a) * 3 + k];
        out[(y * W + x) * 3 + k] = v(0, 0) * (1 - ax) * (1 - ay) + v(1, 0) * ax * (1 - ay) + v(0, 1) * (1 - ax) * ay + v(1, 1) * ax * ay;
      }
    }
  }
  for (let b = 0; b < blur; b++) { // Box-Unschaerfe
    const nb = new Float32Array(out.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 3; k++) {
      let s = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; s += out[(yy * w + xx) * 3 + k]; n++; }
      nb[(y * w + x) * 3 + k] = s / n;
    }
    out = nb;
  }
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) { data[i * 4] = out[i * 3]; data[i * 4 + 1] = out[i * 3 + 1]; data[i * 4 + 2] = out[i * 3 + 2]; data[i * 4 + 3] = 255; }
  return { data, width: W, height: H };
}

const COLORS = [ // [Kern, Glow, Hintergrund]
  [[255, 190, 200], [230, 20, 50], [40, 10, 15]],    // rot
  [[255, 120, 110], [200, 10, 20], [20, 15, 15]],    // rot satt
  [[200, 255, 255], [40, 170, 255], [10, 20, 40]],   // blau/cyan
  [[255, 240, 160], [255, 170, 0], [25, 20, 10]],    // gelb/orange
  [[250, 250, 250], [180, 180, 180], [20, 20, 20]],  // weiss
  [[190, 255, 190], [30, 220, 60], [10, 25, 10]],    // gruen
];

const N = Number(process.argv[3] || 300);
let ok = 0, single = 0, singleOk = 0, ms = 0, tightN = 0, tightOk = 0;
const fails = [];
for (let n = 0; n < N; n++) {
  const value = rnd() < 0.3 ? Math.floor(rnd() * 10) : Math.floor(rnd() * 100);
  const text = String(value);
  const [color, glow, bg] = pick(COLORS);
  const H = 64, digitH = H * (0.6 + rnd() * 0.3), dw = digitH * 0.55;
  const W = Math.round(2 * dw * 1.3 + H * (0.2 + rnd() * 0.4));
  // eine Stelle: rechtsbuendig an der Zehnerstelle frei, wie bei echten Tafeln
  // manchmal eng gezogene Box: die erste Ziffer klebt am linken Rand
  const tight = text.length === 2 && rnd() < 0.2;
  const x0 = text.length === 1 ? W - dw * 1.15 - H * 0.12 : tight ? 0 : (W - (dw * 2.3)) / 2;
  const opts = { text, W, H, color, bg, glow, skew: pick([0, 0.06, 0.1, 0.15]), thick: 0.12 + rnd() * 0.12, blur: pick([0, 1, 2, 3]), lowres: pick([1, 1.5, 2.5, 3.5, 4.5]), digitH, x0, clutter: !tight && rnd() < 0.3, gap: pick([0, 0.02, 0.04]) };
  const img = render(opts);
  const t0 = performance.now();
  const debug = process.env.DBG ? [] : undefined;
  const r = recognize(img, { maxDigits: 2, debug });
  ms += performance.now() - t0;
  const hit = r.text === text;
  if (hit) ok++;
  if (text.length === 1) { single++; if (hit) singleOk++; }
  if (!hit && debug && fails.length < +process.env.DBG) {
    console.log('---', text, '->', r.text, JSON.stringify({ ...opts, color: 0, bg: 0, glow: 0 }));
    for (const d of debug.sort((a, b) => b.total - a.total).slice(0, 4)) console.log('  ', d.v, d.text, d.total, d.boxes);
    for (let y = 0; y < img.height; y += 3) { let row = ''; for (let x = 0; x < img.width; x++) { const v = img.data[(y * img.width + x) * 4 + 1]; row += v > 170 ? '#' : v > 90 ? '+' : v > 45 ? '.' : ' '; } console.log(row); }
  }
  if (tight) { tightN++; if (hit) tightOk++; }
  if (!hit && fails.length < 12) fails.push(`${text} -> "${r.text}" (${tight ? 'eng, ' : ''}blur ${opts.blur}, lowres ${opts.lowres}, skew ${opts.skew}, clutter ${opts.clutter})`);
}
console.log(`Synthetisch: ${ok}/${N} richtig (${(100 * ok / N).toFixed(1)} %), davon einstellig ${singleOk}/${single}, eng gezogen ${tightOk}/${tightN}, im Schnitt ${(ms / N).toFixed(0)} ms je Lesung`);
console.log(fails.join('\n'));
if (ok / N < 0.9) process.exitCode = 1;
