// Kamera-Bewegung: verschobene Tafel im Suchbild wiederfinden (auch wenn sich Ziffern aendern).
import { edgeMap, matchOffset } from '../src/core/stabilize.js';
import assert from 'node:assert/strict';

function scene(W, H, ox, oy, digits) {
  const d = new Uint8ClampedArray(W * H * 4);
  const rect = (x, y, w, h, v) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (i >= 0 && j >= 0 && i < W && j < H) { const k = (j * W + i) * 4; d[k] = d[k + 1] = d[k + 2] = v; } };
  rect(0, 0, W, H, 40);
  rect(ox + 10, oy + 8, 140, 40, 15);          // Tafel
  rect(ox + 14, oy + 12, 30, 4, 200);          // Beschriftung
  rect(ox + 110, oy + 12, 30, 4, 200);
  rect(ox + 70, oy + 30, 6, 6, 220);           // Doppelpunkt
  for (const [i, on] of digits.entries()) if (on) rect(ox + 20 + i * 28, oy + 22, 12, 20, 255);
  return d;
}
const RW = 160, RH = 56;
const ref = edgeMap(scene(RW, RH, 0, 0, [1, 1, 0, 1]), RW, RH);
const SW = Math.round(RW * 1.7), SH = Math.round(RH * 2.2), mx = (SW - RW) >> 1, my = (SH - RH) >> 1;
for (const [sx, sy] of [[0, 0], [9, -4], [-23, 11], [37, 17], [-40, -20]]) {
  const srch = edgeMap(scene(SW, SH, mx + sx, my + sy, [0, 1, 1, 1]), SW, SH);
  const m = matchOffset(ref, RW, RH, srch, SW, SH);
  assert.ok(Math.abs(m.dx - sx) <= 1 && Math.abs(m.dy - sy) <= 1, `erwartet ${sx},${sy} bekommen ${m.dx},${m.dy}`);
  assert.ok(m.ratio < 0.75, `ratio ${m.ratio}`);
}
console.log('Kamera-Ausgleich OK');
