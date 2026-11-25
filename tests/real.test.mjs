// Test mit echten Ausschnitten aus Hallenvideos (Screenshots aus der App).
import { readFileSync } from 'node:fs';
import { recognize, VARIANTS } from '../src/core/digits.js';
const crops = JSON.parse(readFileSync(new URL('./real/crops.json', import.meta.url)));
let ok = 0;
for (const c of crops) {
  const img = { data: new Uint8ClampedArray(Buffer.from(c.rgba, 'base64')), width: c.w, height: c.h };
  const t0 = performance.now();
  const r = recognize(img, { maxDigits: c.digits, clock: c.colon });
  const ms = (performance.now() - t0).toFixed(1);
  const hit = r.text === c.truth;
  if (hit) ok++;
  const v = VARIANTS[r.variant] || {};
  console.log(`${hit ? 'OK ' : 'FALSCH'} ${c.name}: erwartet ${c.truth}, gelesen "${r.text}" conf ${r.conf.toFixed(2)} | ${r.tried} Varianten, beste ${v.ch}/${v.inv ? 'dunkel' : 'hell'}/${v.th} | ${ms} ms | ` + r.digits.map((d) => `${d.ch}(${d.score.toFixed(2)},${(d.box.x1 - d.box.x0)}x${d.box.y1 - d.box.y0})`).join(' '));
}
console.log(`${ok}/${crops.length} echte Ausschnitte richtig`);
if (ok < crops.length) process.exitCode = 1;
