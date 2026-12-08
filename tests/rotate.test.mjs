// Gedrehte Videos im schnellen Scan: drawShown muss jedes Pixel aus der gespeicherten Lage an die Stelle bringen,
// an der es in der angezeigten Lage steht. Prüfung mit einer Schein-Zeichenfläche, die die Matrix mitrechnet.
import assert from 'node:assert/strict';
import { drawShown, shownSize } from '../src/core/fieldread.js';

function mockCtx() {
  let m = [1, 0, 0, 1, 0, 0];
  const stack = [], calls = [];
  const mul = (n) => { const [a, b, c, d, e, f] = m; m = [a * n[0] + c * n[1], b * n[0] + d * n[1], a * n[2] + c * n[3], b * n[2] + d * n[3], a * n[4] + c * n[5] + e, b * n[4] + d * n[5] + f]; };
  return {
    calls,
    save() { stack.push(m.slice()); }, restore() { m = stack.pop(); },
    translate(x, y) { mul([1, 0, 0, 1, x, y]); },
    rotate(r) { const c = Math.round(Math.cos(r)), s = Math.round(Math.sin(r)); mul([c, s, -s, c, 0, 0]); },
    drawImage(_f, sx, sy, sw, sh, dx, dy, dw, dh) { calls.push({ m: m.slice(), sx, sy, sw, sh, dx, dy, dw, dh }); },
  };
}
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
// gespeicherter Punkt → angezeigter Punkt (Drehung im Uhrzeigersinn)
const shown = (rot, cw, ch, x, y) => rot === 90 ? [ch - y, x] : rot === 180 ? [cw - x, ch - y] : rot === 270 ? [y, cw - x] : [x, y];

const frame = { displayWidth: 1920, displayHeight: 1080 };
for (const rot of [0, 90, 180, 270]) {
  const { vw, vh, cw, ch } = shownSize(frame, rot);
  assert.deepEqual([vw, vh], rot % 180 ? [1080, 1920] : [1920, 1080]);
  // Feld in angezeigter Lage, Ziel 120 × 64 an Stelle (5, 7)
  const S = [vw * 0.3, vh * 0.1, vw * 0.08, vh * 0.05], D = [5, 7, 120, 64];
  const g = mockCtx();
  drawShown(g, frame, rot, ...S, ...D);
  const c = g.calls[0];
  assert.ok(c.sx >= 0 && c.sy >= 0 && c.sx + c.sw <= cw + 1e-9 && c.sy + c.sh <= ch + 1e-9, `Quelle im Bild (${rot}°)`);
  for (const [fx, fy] of [[0, 0], [1, 0], [0, 1], [1, 1], [0.37, 0.81]]) {
    const px = c.sx + fx * c.sw, py = c.sy + fy * c.sh;                       // Punkt im gespeicherten Bild
    const [ox, oy] = apply(c.m, c.dx + fx * c.dw, c.dy + fy * c.dh);          // wo er gezeichnet wird
    const [X, Y] = shown(rot, cw, ch, px, py);                                // wo er angezeigt steht
    const want = [D[0] + ((X - S[0]) / S[2]) * D[2], D[1] + ((Y - S[1]) / S[3]) * D[3]];
    assert.ok(Math.abs(ox - want[0]) < 1e-6 && Math.abs(oy - want[1]) < 1e-6, `${rot}°: (${fx},${fy}) → ${ox},${oy} statt ${want}`);
  }
}
console.log('Alle Dreh-Tests bestanden.');
