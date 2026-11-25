// Test: synthetische LED-Ziffern rendern und wieder auslesen.
import { readDigits } from '../src/core/sevenseg.js';

const BITS = { 0: '1111110', 1: '0110000', 2: '1101101', 3: '1111001', 4: '0110011', 5: '1011011', 6: '1011111', 7: '1110000', 8: '1111111', 9: '1111011' };

// Eine etwas andere Segment-Geometrie als im Leser, wie bei einer echten Tafel.
function segRects(t) { // t = Segmentdicke (Anteil)
  return [
    [0.18, 0.82, 0.02, 0.02 + t], [0.82 - t * 0.6, 0.86, 0.06, 0.47], [0.82 - t * 0.6, 0.86, 0.53, 0.94],
    [0.18, 0.82, 0.98 - t, 0.98], [0.14, 0.18 + t * 0.6, 0.53, 0.94], [0.14, 0.18 + t * 0.6, 0.06, 0.47],
    [0.18, 0.82, 0.5 - t / 2, 0.5 + t / 2],
  ];
}

function render(text, { w = 120, h = 60, digits = text.length, skew = 0.12, color = [255, 40, 30], noise = 25, thick = 0.13, padY = 0.15, colon = false, seed = 1 } = {}) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const n = rnd() * noise;
    data[i * 4] = 20 + n; data[i * 4 + 1] = 18 + n; data[i * 4 + 2] = 22 + n; data[i * 4 + 3] = 255;
  }
  const chars = text.padStart(digits, ' ').split('');
  const cellsX = [];
  if (colon) {
    const left = Math.floor(digits / 2), right = digits - left, m0 = w * 0.44, m1 = w * 0.56;
    for (let i = 0; i < left; i++) cellsX.push([i * m0 / left, (i + 1) * m0 / left]);
    for (let i = 0; i < right; i++) cellsX.push([m1 + i * (w - m1) / right, m1 + (i + 1) * (w - m1) / right]);
  } else for (let i = 0; i < digits; i++) cellsX.push([i * w / digits, (i + 1) * w / digits]);
  const ty = h * padY, by = h * (1 - padY);
  chars.forEach((c, i) => {
    if (c === ' ') return;
    const bits = BITS[c];
    const [cx0, cx1] = cellsX[i];
    const pad = (cx1 - cx0) * 0.1, x0c = cx0 + pad, cw = cx1 - cx0 - 2 * pad, ch = by - ty;
    segRects(thick).forEach((r, k) => {
      if (bits[k] !== '1') return;
      for (let y = Math.floor(ty + r[2] * ch); y < Math.ceil(ty + r[3] * ch); y++) {
        const yn = (y - ty) / ch, shift = skew * (0.5 - yn) * cw;
        for (let x = Math.floor(x0c + r[0] * cw + shift); x < Math.ceil(x0c + r[1] * cw + shift); x++) {
          if (x < 0 || x >= w || y < 0 || y >= h) continue;
          const j = (y * w + x) * 4;
          data[j] = color[0] - rnd() * 30; data[j + 1] = color[1]; data[j + 2] = color[2];
        }
      }
    });
  });
  return { data, width: w, height: h };
}

let fails = 0, total = 0;
function check(label, got, want) {
  total++;
  if (got !== want) { fails++; console.log(`FEHLER ${label}: erwartet ${want}, gelesen ${got}`); }
}

// Alle Zahlen 0-130 als zwei- bzw. dreistellige Spielstaende
for (let v = 0; v <= 130; v++) {
  const digits = v >= 100 ? 3 : 2;
  const img = render(String(v), { w: digits * 40, h: 64, digits, seed: v + 3 });
  check(`Stand ${v}`, readDigits(img, { digits }).value, v);
}
// Andere Farbe, staerkere Neigung, duennere Segmente
for (const v of [8, 17, 46, 59, 72, 90, 101]) {
  const digits = v >= 100 ? 3 : 2;
  const img = render(String(v), { w: digits * 36, h: 56, digits, color: [255, 190, 40], skew: 0.18, thick: 0.1, seed: v });
  check(`Amber ${v}`, readDigits(img, { digits, skew: 0.18 }).value, v);
}
// Spieluhr mit Doppelpunkt
for (const t of ['0959', '0712', '0045', '1000', '0108']) {
  const img = render(t, { w: 160, h: 56, digits: 4, colon: true, seed: 7 });
  check(`Uhr ${t}`, readDigits(img, { digits: 4, colon: true }).text.padStart(4, '0'), t);
}
// Leere Tafel
check('leer', readDigits(render('', { digits: 2 }), { digits: 2 }).value, null);

console.log(`${total - fails}/${total} richtig`);
process.exit(fails ? 1 : 0);
