// Test des neuronalen Netzes an echten Ausschnitten einer Hallentafel (20-Stellen-Check, Peiting).
// Die festen Ziffernplaetze werden wie in der App aus allen 20 Ausschnitten je Feld bestimmt.
import { readFileSync } from 'node:fs';
import { ledMask } from '../src/core/digits.js';
import { prepare, readSlots, glowMap, findSlots, refineLayout } from '../src/core/net.js';
const crops = JSON.parse(readFileSync(new URL('./real/board2.json', import.meta.url)));
const toImg = (c) => ({ data: new Uint8ClampedArray(Buffer.from(c.rgba, 'base64')), width: c.w, height: c.h });
let ok = 0, n = 0;
for (const side of ['heim', 'gast']) {
  const set = crops.filter((c) => c.name.endsWith(side));
  const w = set[0].w, h = set[0].h;
  const imgs = set.filter((c) => c.w === w).map(toImg);
  let layout = findSlots(imgs.map((i) => glowMap(i, ledMask)), w, h, { maxDigits: 2 });
  if (!process.argv.includes('--ohne-nachjustieren')) layout = refineLayout(imgs.map((i) => prepare(i)), layout);
  console.log(side, 'Plaetze:', JSON.stringify(layout));
  const bad = [];
  for (const c of set) {
    const img = toImg(c);
    // Ausschnitte haben je nach Kachel 1-2 px andere Breite: Plaetze relativ zur Breite
    const r = readSlots(prepare(img), layout);
    n++;
    if (r.text === c.truth) ok++; else bad.push(`${c.name}: ${c.truth}->${r.text} (${r.digits.map((d) => d.ch + ':' + d.p.toFixed(2)).join(' ')})`);
  }
  console.log(bad.join('\n'));
}
console.log(`${ok}/${n} richtig`);
