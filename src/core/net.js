// Neuronales Netz fuer LED-Ziffern (laeuft im Browser, ohne Server und ohne KI-Schluessel).
// Trainiert mit training/gen.py + training/train.py auf kuenstlichen Tafel-Ziffern
// (Schein, Unschaerfe, niedrige Aufloesung, Beschriftung, Nachbarziffern, viele Farben).
//
// Ablauf: Die App bestimmt einmal die festen Ziffernplaetze (Slots) einer Box aus vielen Videobildern.
// Danach wird jeder Slot in jedem Bild einzeln erkannt: 0–9 oder leer.

import { MODEL } from './model.js';

const FW = 16, FH = 28;
export const LABELS = [...'0123456789', 'x'];

// ---------- Netz laden (Gewichte als Float16, Base64) ----------
function f16(h) {
  const s = (h & 0x8000) ? -1 : 1, e = (h >> 10) & 0x1f, m = h & 0x3ff;
  if (e === 0) return s * 2 ** -14 * (m / 1024);
  if (e === 31) return m ? NaN : s * Infinity;
  return s * 2 ** (e - 15) * (1 + m / 1024);
}
function decode(b64) {
  const bin = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary');
  const out = new Float32Array(bin.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = f16(bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8));
  return out;
}
let NET = null;
function net() {
  if (NET) return NET;
  NET = MODEL.layers.map((l) => ({ inN: l.in, outN: l.out, W: decode(l.W), b: decode(l.b) }));
  return NET;
}

// ---------- Merkmale (identisch zu training/gen.py: features) ----------
function integral(ch, w, h) {
  const I = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) { row += ch[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row; }
  }
  return I;
}
function Iat(I, w, h, x, y) {
  x = Math.min(Math.max(x, 0), w); y = Math.min(Math.max(y, 0), h);
  const xf = Math.floor(x), yf = Math.floor(y), ax = x - xf, ay = y - yf;
  const xf2 = Math.min(xf + 1, w), yf2 = Math.min(yf + 1, h), W = w + 1;
  return I[yf * W + xf] * (1 - ax) * (1 - ay) + I[yf * W + xf2] * ax * (1 - ay) + I[yf2 * W + xf] * (1 - ax) * ay + I[yf2 * W + xf2] * ax * ay;
}

/** Vorberechnung je Bild (Integralbilder fuer max- und min-Kanal). */
export function prepare(img) {
  const { data, width: w, height: h } = img, n = w * h;
  const mx = new Float32Array(n), mn = new Float32Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
    mx[p] = r > g ? (r > b ? r : b) : (g > b ? g : b);
    mn[p] = r < g ? (r < b ? r : b) : (g < b ? g : b);
  }
  return { w, h, Imx: integral(mx, w, h), Imn: integral(mn, w, h), mx, mn };
}

export function features(pre, x0, x1, y0, y1) {
  const { w, h } = pre, W = x1 - x0, H = y1 - y0;
  const X0 = x0 - 0.12 * W, X1 = x1 + 0.12 * W, Y0 = y0 - 0.08 * H, Y1 = y1 + 0.08 * H;
  const sx = (X1 - X0) / FW, sy = (Y1 - Y0) / FH, out = new Float32Array(FW * FH * 2);
  [pre.Imx, pre.Imn].forEach((I, c) => {
    let sum = 0;
    const base = c * FW * FH;
    for (let ty = 0; ty < FH; ty++) for (let tx = 0; tx < FW; tx++) {
      const xa = X0 + tx * sx, xb = xa + sx, ya = Y0 + ty * sy, yb = ya + sy;
      const v = (Iat(I, w, h, xb, yb) - Iat(I, w, h, xa, yb) - Iat(I, w, h, xb, ya) + Iat(I, w, h, xa, ya)) / (sx * sy);
      out[base + ty * FW + tx] = v; sum += v;
    }
    const mean = sum / (FW * FH);
    let sq = 0;
    for (let i = 0; i < FW * FH; i++) { const d = out[base + i] - mean; sq += d * d; }
    const sd = Math.max(Math.sqrt(sq / (FW * FH)), 0.03);
    for (let i = 0; i < FW * FH; i++) out[base + i] = (out[base + i] - mean) / sd;
  });
  return out;
}

/** Wahrscheinlichkeiten fuer 0–9 und "leer". */
export function classify(feat) {
  let a = feat;
  const L = net();
  L.forEach((l, li) => {
    const out = new Float32Array(l.outN);
    for (let o = 0; o < l.outN; o++) {
      let s = l.b[o];
      const off = o * l.inN;
      for (let i = 0; i < l.inN; i++) s += l.W[off + i] * a[i];
      out[o] = li < L.length - 1 ? (s > 0 ? s : 0) : s;
    }
    a = out;
  });
  let mx = -Infinity;
  for (const v of a) if (v > mx) mx = v;
  let sum = 0;
  const p = a.map((v) => { const e = Math.exp(v - mx); sum += e; return e; });
  return p.map((v) => v / sum);
}

// ---------- Ziffernplaetze finden ----------

/**
 * Leuchtkarte einer Box: wie stark leuchtet jedes Pixel in der LED-Farbe (Beschriftung ausgeblendet).
 * Bei weissen Tafeln (keine kraeftige Farbe) einfach die Helligkeit.
 */
export function glowMap(img, ledMask) {
  const { data, width: w, height: h } = img, n = w * h, m = ledMask ? ledMask(img) : null;
  const out = new Float32Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const v = Math.max(data[i], data[i + 1], data[i + 2]) / 255;
    out[p] = m ? v * m.w[p] : v;
  }
  return out;
}

/**
 * Feste Ziffernplaetze einer Box aus vielen Bildern derselben Stelle (z. B. 20 Stellen im Video).
 * maps: Leuchtkarten (gleiche Groesse). Rueckgabe in Anteilen der Box: { band: [y0, y1], slots: [[x0, x1], ...], colon }
 */
export function findSlots(maps, w, h, { maxDigits = 2, clock = false } = {}) {
  if (!maps.length) return null;
  // Haeufigkeit "leuchtet" je Pixel (robuster als Maximum gegen einzelne Stoerbilder)
  const M = new Float32Array(w * h);
  for (const m of maps) {
    let mx = 0;
    for (const v of m) if (v > mx) mx = v;
    if (mx < 0.15) continue;
    for (let p = 0; p < M.length; p++) if (m[p] > 0.45 * mx) M[p] += 1;
  }
  const rowP = new Float32Array(h), pk = Math.max(...M);
  if (pk < 2) return null;
  for (let y = 0; y < h; y++) { let s = 0; for (let x = 0; x < w; x++) s += M[y * w + x]; rowP[y] = s; }
  const rmax = Math.max(...rowP);
  let best = null, run = null;
  for (let y = 0; y <= h; y++) {
    if (y < h && rowP[y] >= 0.35 * rmax) { if (!run) run = { a: y, b: y + 1, m: 0 }; run.b = y + 1; run.m += rowP[y]; }
    else if (run) { if (!best || run.m > best.m) best = run; run = null; }
  }
  const y0 = best.a, y1 = best.b, bh = y1 - y0;
  const colP = new Float32Array(w);
  for (let x = 0; x < w; x++) { let s = 0; for (let y = y0; y < y1; y++) s += M[y * w + x]; colP[x] = s; }
  const cs = colP.map((_, x) => ((colP[x - 1] ?? colP[x]) + colP[x] * 2 + (colP[x + 1] ?? colP[x])) / 4);
  const cmax = Math.max(...cs);
  let spans = [];
  run = null;
  for (let x = 0; x <= w; x++) {
    if (x < w && cs[x] >= 0.12 * cmax) { if (!run) run = { a: x, b: x + 1, m: 0 }; run.b = x + 1; run.m += cs[x]; }
    else if (run) { spans.push(run); run = null; }
  }
  // Ziffern stehen rechtsbuendig in festen Plaetzen. Die rechte Stelle leuchtet (fast) immer voll,
  // weiter links leuchtet oft nur eine 1 (rechter Rand des Platzes). Darum: Platzbreite von der
  // breitesten Stelle nehmen und alle Plaetze am rechten Rand ihres Leuchtens ausrichten.
  const strong = Math.max(...spans.map((q) => q.m));
  spans = spans.filter((q) => q.m > 0.06 * strong);
  const colonSpans = clock ? spans.filter((q) => (q.b - q.a) < bh * 0.2 && q.m < 0.35 * strong) : [];
  let humps = spans.filter((q) => !colonSpans.includes(q)).sort((p, q) => q.b - p.b); // von rechts
  const widths = humps.map((q) => q.b - q.a).sort((p, q) => q - p);
  let dw = Math.min(Math.max(widths[0] || bh * 0.55, bh * 0.38), bh * 0.85);
  // sehr breite Stuecke = mehrere verschmolzene Ziffern
  const pieces = [];
  for (const q of humps) {
    const n = Math.max(1, Math.round((q.b - q.a) / (dw * 1.15)));
    if (n === 1) pieces.push(q);
    else { dw = Math.min(dw, (q.b - q.a) / n / 1.1); for (let k = n - 1; k >= 0; k--) pieces.push({ a: q.a + ((q.b - q.a) * k) / n, b: q.a + ((q.b - q.a) * (k + 1)) / n, m: q.m / n }); }
  }
  const slots = [];
  for (const q of pieces) {
    if (slots.length >= maxDigits) break;
    const right = q.b, left = right - dw;
    if (slots.length && right > slots[slots.length - 1].a + dw * 0.25) continue; // ueberlappt mit dem Platz rechts davon
    slots.push({ a: left, b: right });
  }
  slots.reverse();
  let digits = slots;
  if (!clock) {
    // Punkte: aus den einzelnen Bildern lernen. Am Anfang steht eine einzelne Ziffer (0, 2, ...),
    // spaeter zwei. Schmalste Leuchtbreite = eine Ziffer, breiteste = zwei Ziffern samt Abstand.
    const ext = [];
    for (const m of maps) {
      let mx = 0;
      for (let y = y0; y < y1; y++) for (let x = 0; x < w; x++) if (m[y * w + x] > mx) mx = m[y * w + x];
      if (mx < 0.15) continue;
      const cols = new Float32Array(w);
      for (let y = y0; y < y1; y++) for (let x = 0; x < w; x++) if (m[y * w + x] > 0.5 * mx) cols[x]++;
      let a = -1, b = -1;
      for (let x = 0; x < w; x++) if (cols[x] >= Math.max(1, bh * 0.08)) { if (a < 0) a = x; b = x + 1; }
      if (a >= 0 && b - a >= bh * 0.15) ext.push([a, b]);
    }
    if (ext.length >= 3) {
      const ws = ext.map(([a, b]) => b - a).sort((p, q) => p - q), rs = ext.map(([, b]) => b).sort((p, q) => p - q);
      const q = (arr, f) => arr[Math.min(arr.length - 1, Math.floor(f * arr.length))];
      const right = q(rs, 0.5);
      let one = Math.max(q(ws, 0.15), bh * 0.3);
      const two = q(ws, 0.9);
      if (one > bh * 0.75) one = bh * 0.55; // nie eine einzelne Ziffer gesehen
      digits = [{ a: right - one, b: right }];
      if (maxDigits >= 2) {
        const pitch = two > one * 1.6 ? two - one : one * 1.25;
        digits.unshift({ a: right - one - pitch, b: right - pitch, virtual: !(two > one * 1.6) });
      }
      // Hunderterstelle nur, wenn sie in die Box passt (sonst liest das Netz den Boxrand als 1)
      if (maxDigits >= 3) { const d = digits[1].a - digits[0].a, a = digits[0].a - d; if (a >= 0) digits.unshift({ a, b: digits[0].b - d, virtual: true }); }
    } else if (slots.length === 1 && maxDigits >= 2) {
      digits = [{ a: slots[0].a - dw * 1.3, b: slots[0].b - dw * 1.3, virtual: true }, slots[0]];
    }
  }
  return {
    band: [y0 / h, y1 / h],
    slots: digits.map((s) => [s.a / w, s.b / w]),
    colon: clock && colonSpans.length > 0,
  };
}

/** Eine Box mit bekannten Slots lesen. pre = prepare(img). */
export function readSlots(pre, layout, { samples = null } = {}) {
  const { w, h } = pre, y0 = layout.band[0] * h, y1 = layout.band[1] * h;
  const digits = layout.slots.map(([a, b], si) => {
    const x0 = a * w, x1 = b * w;
    const feat = features(pre, x0, x1, y0, y1);
    const p = classify(feat);
    let bi = 0;
    for (let i = 1; i < p.length; i++) if (p[i] > p[bi]) bi = i;
    let ch = LABELS[bi], prob = p[bi];
    // Gelernte Beispiele dieser Tafel (Korrekturen): naechster Nachbar mit hoher Aehnlichkeit gewinnt
    const lv = samples?.filter((s) => s.f?.startsWith('n:') && (s.slot === undefined || s.slot === si));
    if (lv?.length) {
      let bestSim = -1, bestCh = null;
      for (const s of lv) { const sim = cosine(feat, strToFeat(s.f)); if (sim > bestSim) { bestSim = sim; bestCh = s.c; } }
      // Beispiele der eigenen Tafel schlagen das allgemeine Netz (getestet: deutlich besser)
      if (bestSim >= 0.6) { ch = bestCh; prob = bestCh === LABELS[bi] ? Math.max(prob, bestSim) : bestSim; }
    }
    return { ch, p: prob, probs: p, feat: featToStr(feat), box: { x0, x1, y0, y1 } };
  });
  // Text: fuehrende Leerstellen weglassen; Leerstelle mitten in der Zahl = unsicher
  let text = '', bad = false, started = false;
  for (const d of digits) {
    if (d.ch === 'x') { if (started) bad = true; continue; }
    started = true; text += d.ch;
  }
  const conf = digits.reduce((m, d) => Math.min(m, d.p), 1);
  return { text, ok: !!text && !bad && conf >= 0.5, conf, digits, value: text && !bad ? parseInt(text, 10) : null };
}

function cosine(a, b) { let s = 0, na = 0, nb = 0; for (let i = 0; i < a.length; i++) { s += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; } return s / Math.sqrt(na * nb || 1); }
function featToStr(f) {
  let s = 'n:';
  for (const v of f) s += Math.max(0, Math.min(15, Math.round(v * 2.5 + 7.5))).toString(16);
  return s;
}
function strToFeat(str) {
  const hex = str.slice(2), f = new Float32Array(hex.length);
  for (let i = 0; i < hex.length; i++) f[i] = (parseInt(hex[i], 16) - 7.5) / 2.5;
  return f;
}

/**
 * Korrektur merken: fuer jeden Ziffernplatz ein Beispiel (auch "leer").
 * text: richtiger Wert, z. B. "15" (bei 2 Plaetzen) oder "915" fuer 9:15 (bei 4 Plaetzen).
 */
export function teachSlots(pre, layout, text, samples = [], cap = 8) {
  const n = layout.slots.length;
  if (!text || text.length > n) return { samples, ok: false };
  const labels = text.padStart(n, 'x');
  const r = readSlots(pre, layout);
  const out = [...samples];
  r.digits.forEach((d, si) => {
    out.push({ c: labels[si], f: d.feat, slot: si });
    const same = out.filter((s) => s.c === labels[si] && s.slot === si);
    if (same.length > cap) out.splice(out.indexOf(same[0]), 1);
  });
  return { samples: out, ok: true };
}
