// Ring und Netz finden, Netz-Bewegung, Ring verfolgen: node tests/rimfind.test.mjs
import { findRim, findHoop, netScore, netMotion, patchOf, trackPatch, isRimColor } from '../src/core/rimfind.js';

let fails = 0;
const ok = (c, msg) => { if (!c) { fails++; console.error('FEHLER:', msg); } else console.log('ok –', msg); };
const W = 320, H = 400;
function scene({ cx = 170, cy = 150, rw = 40, rh = 10, shift = 0, wall = [150, 40, 35], netMove = 0, rimCol = [235, 95, 35] } = {}) {
  const px = new Uint8ClampedArray(W * H * 4);
  const set = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= W || y >= H) return; const p = (y * W + x) * 4; px[p] = c[0]; px[p + 1] = c[1]; px[p + 2] = c[2]; px[p + 3] = 255; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) set(x, y, y > 260 ? wall : [70 + (x % 7), 72, 78]);                   // Wand oben grau, unten rote Tribüne
  for (let y = 60; y < 140; y++) for (let x = 120; x < 220; x++) if (x < 123 || x > 216 || y < 63 || y > 136) set(x + shift, y, [235, 235, 235]);   // Brett-Rahmen
  // Netz: Maschen (weiße Diagonalen) unter dem Ring
  for (let y = cy + rh / 2; y < cy + rw * 0.95; y++) {
    const f = (y - cy) / (rw * 0.95), half = (rw / 2) * (1 - 0.35 * f);
    for (let x = cx - half; x <= cx + half; x++) if (((Math.round(x + y + netMove) % 6) === 0) || ((Math.round(x - y) % 6 + 6) % 6 === 0)) set(x + shift, y, [225, 225, 228]);
  }
  for (let k = 0; k < 400; k++) { const a = (2 * Math.PI * k) / 400; for (let d = -1; d <= 1; d++) set(cx + shift + Math.cos(a) * (rw / 2 + d * 0.5), cy + Math.sin(a) * (rh / 2 + d * 0.5), rimCol); }
  return px;
}

ok(isRimColor(235, 95, 35) && isRimColor(200, 140, 120) && !isRimColor(230, 230, 230) && !isRimColor(60, 120, 200), 'Ring-Farbe: orange und blass-orange ja, weiß/blau nein');
{
  const px = scene();
  const r = findRim(px, W, H);
  ok(r && Math.abs(r.cx - 170) <= 3 && Math.abs(r.cy - 150) <= 3 && Math.abs(r.w - 40) <= 6, `Ring automatisch gefunden (${r && `${r.cx}/${r.cy} b${r.w}`})`);
  ok(r && r.net > 0.5, `Netz darunter erkannt (${r?.net})`);
  const s = findRim(px, W, H, { seed: { x: 175, y: 152 }, expW: 30 });
  if (!s || Math.abs(s.cx - 170) > 3 || Math.abs(s.w - 40) > 6) console.log('Antippen:', JSON.stringify(s));
  ok(s && Math.abs(s.cx - 170) <= 3 && Math.abs(s.w - 40) <= 6, 'Ring nach Antippen nachgeschärft');
  ok(netScore(px, W, H, { cx: 60, cy: 200, w: 40, h: 10 }) < 0.2, 'graue Wand ist kein Netz');
}
{
  // Ring ohne Netz (rote Linie an der Wand) wird nicht genommen, wenn es einen echten Ring gibt
  const px = scene({ cx: 100, cy: 200 });
  for (let x = 220; x < 300; x++) for (let y = 120; y < 124; y++) { const p = (y * W + x) * 4; px[p] = 230; px[p + 1] = 60; px[p + 2] = 40; }
  const r = findRim(px, W, H);
  ok(r && Math.abs(r.cx - 100) <= 3, 'rote Linie ohne Netz wird übergangen');
}
{
  const a = scene(), b = scene({ netMove: 3 }), c = scene();
  const rim = { cx: 170, cy: 150, w: 40, h: 10 };
  const m1 = netMotion(b, a, W, H, rim), m0 = netMotion(c, a, W, H, rim);
  ok(m1 > 10 && m0 < 1, `Netz-Bewegung messbar (ruhig ${m0?.toFixed(1)}, bewegt ${m1?.toFixed(1)})`);
}
{
  const a = scene(), b = scene({ shift: 5 });
  const ref = patchOf(a, W, H, { x0: 130, y0: 120, x1: 210, y1: 200 });
  const tr = trackPatch(ref, b, W, H, 10);
  ok(tr && tr.dx === 5 && tr.dy === 0, `Ring folgt der verschobenen Kamera (dx ${tr?.dx}, dy ${tr?.dy})`);
}
{
  // Blasser Ring vor roter Wand (Gegenlicht): Ringsuche allein schwer – über das Brett (Rahmen + Innenquadrat) gefunden
  const W2 = 320, H2 = 400, px = new Uint8ClampedArray(W2 * H2 * 4);
  const set = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= W2 || y >= H2) return; const p = (y * W2 + x) * 4; px[p] = c[0]; px[p + 1] = c[1]; px[p + 2] = c[2]; px[p + 3] = 255; };
  for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) set(x, y, [150, 45, 40]);                       // rote Wand überall
  const line = (x0, y0, x1, y1) => { for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) set(x, y, [235, 235, 235]); };
  const bx0 = 100, bx1 = 220, by0 = 100, by1 = 170;                                                        // Brett 120 × 70 (≈ 1,8 × 1,05)
  line(bx0, by0, bx1, by0 + 1); line(bx0, by1 - 1, 140, by1); line(180, by1 - 1, bx1, by1); line(bx0, by0, bx0 + 1, by1); line(bx1 - 1, by0, bx1, by1);
  const sx0 = 140, sx1 = 180, sy0 = 130, sy1 = 160;                                                         // Innenquadrat 40 × 30
  line(sx0, sy0, sx1, sy0 + 1); line(sx0, sy0, sx0 + 1, sy1); line(sx1 - 1, sy0, sx1, sy1);
  const cx = 160, cy = 161, rw = 31;
  for (let y = cy; y < cy + rw * 0.95; y++) for (let x = cx - rw / 2; x <= cx + rw / 2; x++) if ((Math.round(x + y) % 5) === 0 || ((Math.round(x - y) % 5) + 5) % 5 === 0) set(x, y, [225, 225, 228]);
  for (let k = 0; k < 300; k++) { const a = (2 * Math.PI * k) / 300; set(cx + Math.cos(a) * rw / 2, cy + Math.sin(a) * 4, [200, 150, 140]); }    // blasser Ring
  const r = findHoop(px, W2, H2);
  ok(r && r.board && Math.abs(r.rim.cx - cx) <= 4 && Math.abs(r.rim.cy - cy) <= 6 && Math.abs(r.rim.w - rw) <= 8, `Korb über das Brett gefunden (Ring ${r && `${r.rim.cx}/${r.rim.cy} b${r.rim.w}`}, Brett ${r?.board ? 'ja' : 'nein'})`);
}
console.log(fails ? `\n${fails} FEHLER` : '\nAlle Ring-Tests bestanden.');
process.exit(fails ? 1 : 0);
