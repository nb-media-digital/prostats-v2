// Tests für src/core/led.js: Tafel im Bild finden, Zahlen auf der Tafel finden und zuordnen, 7-Segment-Lesen,
// Flacker-Ausgleich (mergeMax) und Mehrbild-Planung (scanplan.burstPlan).
// Echtes Bild: Ausschnitt einer Hallentafel aus einem 4K-Video (tests/real/tafel_echt.json, nur Tafel).
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { analyzeBoard, autoAssign, readLed, mergeMax, findBoard, clockSeconds, fieldFor, joinNumbers, layoutFromGeo, cropImage, levelOf } from '../src/core/led.js';
import { burstPlan, framesPlan, usOf } from '../src/core/scanplan.js';
import { prepare, readSlots } from '../src/core/net.js';

let failed = 0;
const test = (name, fn) => { try { fn(); console.log('OK  ', name); } catch (e) { failed++; console.log('FEHLER', name, '\n   ', e.message); } };

// ---------------------------------------------------------------- Zeichnen (künstliche LED-Ziffern)
const SEGS = { 0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg', 5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };
function blank(w, h, bg = [34, 34, 38]) { const d = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) { d[i * 4] = bg[0]; d[i * 4 + 1] = bg[1]; d[i * 4 + 2] = bg[2]; d[i * 4 + 3] = 255; } return { data: d, width: w, height: h }; }
/** LED-Ebene (0..1) einer Ziffer in eine Float-Ebene schreiben (3×3 Überabtastung, schräg). */
function digitLayer(lay, W, ch, x, y, w, h, slant = 0.1) {
  const t = 0.17 * h, hw = h / 2;
  const R = { a: [t, w - t, 0, t], d: [t, w - t, h - t, h], g: [t, w - t, hw - t / 2, hw + t / 2], f: [0, t, t * 0.8, hw - t * 0.3], e: [0, t, hw + t * 0.3, h - t * 0.8], b: [w - t, w, t * 0.8, hw - t * 0.3], c: [w - t, w, hw + t * 0.3, h - t * 0.8] };
  const on = SEGS[ch] || '';
  for (let py = Math.floor(y); py < y + h + 1; py++) for (let px = Math.floor(x - 2); px < x + w + slant * h + 2; px++) {
    let cov = 0;
    for (let sy = 0; sy < 3; sy++) for (let sx = 0; sx < 3; sx++) {
      const fy = py + (sy + 0.5) / 3 - y, fx = px + (sx + 0.5) / 3 - x - slant * (h - fy);
      for (const s of on) { const r = R[s]; if (fx >= r[0] && fx < r[1] && fy >= r[2] && fy < r[3]) { cov++; break; } }
    }
    if (cov && px >= 0 && px < W) lay[py * W + px] = Math.max(lay[py * W + px], cov / 9);
  }
}
/** Ebene mit Schein in Farbe auf das Bild legen. */
function paint(img, lay, rgb, glow = 1.6) {
  const { width: W, height: H } = img;
  // Schein: zweimal Kastenweichzeichner
  let b = Float32Array.from(lay);
  for (let it = 0; it < 2; it++) {
    const o = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0, n = 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const yy = y + dy, xx = x + dx; if (yy >= 0 && yy < H && xx >= 0 && xx < W) { s += b[yy * W + xx]; n++; } } o[y * W + x] = s / n; }
    b = o;
  }
  for (let p = 0; p < W * H; p++) {
    const v = Math.min(1, lay[p] + b[p] * glow * 0.5);
    if (v <= 0) continue;
    for (let c = 0; c < 3; c++) img.data[p * 4 + c] = Math.min(255, img.data[p * 4 + c] * (1 - v) + rgb[c] * v);
  }
}
const RED = [255, 50, 70], BLUE = [70, 160, 255], ORANGE = [255, 180, 70];
/** Tafel wie bei Niclas: Punkte rot oben links/rechts, Uhr blau Mitte (MM:SS), Fouls blau unten, Viertel orange. */
function board(st, { W = 340, H = 215, drop = new Set() } = {}) {
  const img = blank(W, H);
  const lay = (color) => ({ color, L: new Float32Array(W * H) });
  const red = lay(RED), blue = lay(BLUE), orange = lay(ORANGE);
  const put = (layer, key, text, cells, dh) => { const s = text.padStart(cells.length, ' '); cells.forEach(([x, y], i) => { if (s[i] !== ' ' && !drop.has(`${key}${i}`)) digitLayer(layer.L, W, s[i], x, y, dh * 0.62, dh); }); };
  put(red, 'h', String(st.h), [[44, 16], [72, 16]], 34);
  put(red, 'a', String(st.a), [[234, 16], [262, 16]], 34);
  const mm = Math.floor(st.c / 60), ss = st.c % 60;
  put(blue, 'c', `${mm}${String(ss).padStart(2, '0')}`, [[96, 100], [120, 100], [154, 100], [178, 100]], 30);
  if (!drop.has('colon')) { digitLayer(blue.L, W, '', 0, 0, 1, 1); for (const yy of [107, 120]) for (let y = yy; y < yy + 4; y++) for (let x = 146; x < 150; x++) blue.L[y * W + x] = 1; }
  put(blue, 'fh', String(st.fh), [[40, 162]], 24);
  put(blue, 'fa', String(st.fa), [[284, 162]], 24);
  put(orange, 'p', String(st.p), [[240, 162]], 26);
  for (const l of [red, blue, orange]) paint(img, l.L, l.color);
  // graue Beschriftung (Balken) unter den Punkten
  for (const [x0, y0, x1, y1] of [[20, 60, 110, 74], [205, 60, 310, 74]]) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if ((x + y) % 7 < 4) { const i = (y * W + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = 175; }
  return img;
}
function gameStates(n, seed = 3) {
  let r = seed; const rnd = () => ((r = (r * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const out = []; let h = 0, a = 0, c = 600, p = 1, fh = 0, fa = 0;
  for (let i = 0; i < n; i++) { c -= 7 + Math.floor(rnd() * 20); if (c < 0) { c = 600; p++; fh = fa = 0; } if (rnd() < 0.6) h += 1 + Math.floor(rnd() * 3); if (rnd() < 0.6) a += 1 + Math.floor(rnd() * 3); if (rnd() < 0.3) fh = Math.min(9, fh + 1); if (rnd() < 0.3) fa = Math.min(9, fa + 1); out.push({ h, a, c, p: Math.min(4, p), fh, fa }); }
  return out;
}

// ---------------------------------------------------------------- 1. Echtes Bild (Niclas' Halle)
test('Echte Tafel: 5 Zahlen gefunden, Heim 10 / Gast 3 richtig zugeordnet und gelesen', () => {
  const c = JSON.parse(readFileSync(new URL('./real/tafel_echt.json', import.meta.url)));
  const img = { data: new Uint8ClampedArray(Buffer.from(c.rgba, 'base64')), width: c.w, height: c.h };
  const an = analyzeBoard([img]);
  assert.equal(an.numbers.length, 5, `Zahlen: ${an.numbers.length}`);
  const as = autoAssign([img]);
  const read = (k) => { const f = as.fields[k]; const r = readLed(cropImage(img, f.box), f.geo); return r.text; };
  assert.equal(read('home'), '10');
  assert.equal(read('away'), '3');
  assert.equal(as.fields.home.farbe, 'rot');
  // dieselben Plätze für das Netz: liest ebenfalls richtig
  const f = as.fields.home, n = readSlots(prepare(cropImage(img, f.box)), layoutFromGeo(f.geo));
  assert.equal(n.text, '10');
  const vals = an.numbers.map((num) => { const g = fieldFor('period', num, an.w, an.h); return readLed(cropImage(img, g.box), g.geo).text; }).sort();
  assert.deepEqual(vals, ['10', '2', '3', '3', '4']);
});

// ---------------------------------------------------------------- 2. Künstliche Tafel über ein Spiel
const states = gameStates(30);
const boards = states.map((s) => board(s));
test('Künstliche Tafel: alle 6 Felder richtig zugeordnet', () => {
  const as = autoAssign(boards, states.map((_, i) => i * 20));
  const cx = (k) => (as.fields[k].box.x0 + as.fields[k].box.x1) / 2, cy = (k) => (as.fields[k].box.y0 + as.fields[k].box.y1) / 2;
  for (const k of ['home', 'away', 'clock', 'period', 'foulsHome', 'foulsAway']) assert.ok(as.fields[k], `${k} fehlt`);
  assert.ok(cx('home') < 120 && cy('home') < 60, 'Heim links oben');
  assert.ok(cx('away') > 220 && cy('away') < 60, 'Gast rechts oben');
  assert.ok(cx('clock') > 100 && cx('clock') < 210 && cy('clock') > 95 && cy('clock') < 135, 'Uhr Mitte');
  assert.ok(cx('foulsHome') < 70 && cy('foulsHome') > 150, 'Fouls Heim');
  assert.ok(cx('foulsAway') > 270 && cy('foulsAway') > 150, 'Fouls Gast');
  assert.ok(cx('period') > 230 && cx('period') < 270, 'Viertel');
  assert.equal(as.fields.clock.geo.cells.length, 4);
});
test('Künstliche Tafel: Lesen je Feld (LED-Segmente und Netz auf denselben Plätzen) ≥ 97 %', () => {
  const as = autoAssign(boards, states.map((_, i) => i * 20));
  const want = (s, k) => ({ home: String(s.h), away: String(s.a), clock: `${Math.floor(s.c / 60)}${String(s.c % 60).padStart(2, '0')}`, period: String(s.p), foulsHome: String(s.fh), foulsAway: String(s.fa) })[k];
  let ok = 0, okNet = 0, n = 0;
  const bad = [];
  states.forEach((s, i) => {
    for (const [k, f] of Object.entries(as.fields)) {
      const c = cropImage(boards[i], f.box);
      const r = readLed(c, f.geo), q = readSlots(prepare(c), layoutFromGeo(f.geo));
      n++; if (r.text === want(s, k)) ok++; else bad.push(`${k} ${want(s, k)}→${r.raw}`);
      if (q.text === want(s, k)) okNet++;
    }
  });
  console.log(`      LED ${ok}/${n}, Netz ${okNet}/${n}${bad.length ? ' · LED falsch: ' + bad.slice(0, 6).join(', ') : ''}`);
  assert.ok(ok / n >= 0.97, `LED ${ok}/${n}`);
});

// ---------------------------------------------------------------- 3. Flackern
test('Flackern: fehlende Ziffern in einzelnen Bildern, zusammengefasst wieder vollständig', () => {
  const s = { h: 47, a: 52, c: 437, p: 2, fh: 3, fa: 4 };
  const as = autoAssign(boards, states.map((_, i) => i * 20));
  const f1 = board(s, { drop: new Set(['h0', 'c2', 'fa0']) }), f2 = board(s, { drop: new Set(['h1', 'a0', 'c0']) }), f3 = board(s, { drop: new Set(['c3', 'p0']) });
  const r = (img, k) => readLed(cropImage(img, as.fields[k].box), as.fields[k].geo).text;
  assert.notEqual(r(f1, 'home'), '47');
  const m = mergeMax([f1, f2, f3]);
  assert.equal(r(m, 'home'), '47'); assert.equal(r(m, 'away'), '52'); assert.equal(r(m, 'clock'), '717'); assert.equal(r(m, 'period'), '2'); assert.equal(r(m, 'foulsAway'), '4');
});

// ---------------------------------------------------------------- 4. Tafel im ganzen Bild
test('Tafel im Bild finden (kleine Tafel, bewegte rote/blaue Flecken, grünes Schild)', () => {
  const W = 960, H = 540;
  const frames = states.slice(0, 16).map((s, k) => {
    const img = blank(W, H, [190, 150, 110]);
    for (let y = 0; y < 200; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; img.data[i] = 200; img.data[i + 1] = 205; img.data[i + 2] = 210; }
    // Tafel (halbe Größe) an 600,80
    const b = board(s);
    for (let y = 0; y < 108; y++) for (let x = 0; x < 170; x++) { const si = ((y * 2) * 340 + x * 2) * 4, di = ((80 + y) * W + 600 + x) * 4; for (let c = 0; c < 3; c++) img.data[di + c] = b.data[si + c]; }
    // Trikots (wandern), Notausgang (fest)
    for (let j = 0; j < 8; j++) { const cx = (j * 120 + k * 37) % W, cy = 300 + (j % 3) * 60; for (let y = cy; y < cy + 40; y++) for (let x = cx; x < Math.min(W, cx + 22); x++) { const i = (y * W + x) * 4; img.data[i] = j % 2 ? 220 : 30; img.data[i + 1] = 30; img.data[i + 2] = j % 2 ? 40 : 200; } }
    for (let y = 120; y < 150; y++) for (let x = 850; x < 910; x++) { const i = (y * W + x) * 4; img.data[i] = 40; img.data[i + 1] = 200; img.data[i + 2] = 60; }
    return img;
  });
  const fb = findBoard(frames);
  assert.ok(fb, 'nichts gefunden');
  const bx = fb.box.x * W, by = fb.box.y * H, bw = fb.box.w * W, bh = fb.box.h * H;
  assert.ok(bx <= 620 && by <= 88 && bx + bw >= 750 && by + bh >= 175, `Box ${[bx, by, bw, bh].map(Math.round)}`);
});

// ---------------------------------------------------------------- 5. Kleinkram
test('Uhrzeit lesen: 1000, x915, 552x, 45', () => {
  assert.equal(clockSeconds('1000'), 600); assert.equal(clockSeconds('x915'), 555); assert.equal(clockSeconds('552x'), 55.2); assert.equal(clockSeconds('xx45'), 45); 
});
test('Leuchtstärke: LED rot/blau/orange hoch, graue Schrift und Holz niedrig', () => {
  assert.ok(levelOf(255, 70, 94) > 200 && levelOf(78, 163, 255) > 200 && levelOf(255, 184, 78) > 200);
  assert.ok(levelOf(195, 175, 173) < 60 && levelOf(171, 130, 100) < 110);
});
test('Zahlen zusammenfassen (Uhr als MM und SS eingekreist)', () => {
  const a = { x0: 10, x1: 40, y0: 5, y1: 35, dh: 31, dw: 13, cells: [{ x0: 10, x1: 23, y0: 5, y1: 35 }, { x0: 27, x1: 40, y0: 5, y1: 35 }], on: 220 };
  const b = { x0: 50, x1: 80, y0: 6, y1: 35, dh: 30, dw: 13, cells: [{ x0: 50, x1: 63, y0: 6, y1: 35 }, { x0: 67, x1: 80, y0: 6, y1: 35 }], on: 210 };
  const j = joinNumbers([b, a]);
  assert.equal(j.cells.length, 4); assert.equal(j.x0, 10); assert.equal(j.x1, 80); assert.ok(j.colon);
});
test('Mehrbild-Planung: je Anker 3 Bilder derselben Gruppe, Feed bis dahin', () => {
  // 90 Bilder, 30 Bilder/s, Schlüsselbild alle 30, B-Bilder (Anzeige-Reihenfolge ≠ Dekodier-Reihenfolge)
  const count = 90, time = new Float64Array(count), sync = new Uint8Array(count);
  for (let i = 0; i < count; i++) { const g = Math.floor(i / 30), k = i % 30; const disp = k === 0 ? 0 : (k % 3 === 1 ? k + 1 : k % 3 === 2 ? k - 1 : k); time[i] = (g * 30 + disp) / 30; sync[i] = k === 0 ? 1 : 0; }
  const s = { count, time, sync };
  const plan = framesPlan(s, [0, 1.0, 2.0]);
  const bp = burstPlan(s, plan, 3);
  assert.equal(bp.burst.size, 9);
  for (const t0 of [0, 1, 2]) {
    const ks = [...bp.burst.entries()].filter(([, v]) => v.key === usOf(t0));
    assert.equal(ks.length, 3);
    assert.deepEqual(ks.map(([u]) => u).sort((a, b) => a - b), [0, 1, 2].map((k) => usOf(t0 + k / 30)));
    assert.equal(ks.filter(([, v]) => v.last).length, 1);
  }
  for (const [u] of bp.burst) { const i = [...time].findIndex((t) => usOf(t) === u); assert.ok(bp.feed.includes(i), `Bild ${i} fehlt im Feed`); }
  assert.equal(burstPlan(s, plan, 1).burst, null);
});

console.log(failed ? `${failed} Test(s) fehlgeschlagen` : 'Alle LED-Tests bestanden');
if (failed) process.exitCode = 1;
