// Ziffern-Erkennung fuer Anzeigetafeln, ohne KI und ohne Internet.
//
// Statt fester Raster sucht der Leser die Ziffern selbst:
//  1. probiert 24 Bildvarianten durch (Farbkanal x hell/dunkel x 4 Schwellen),
//  2. findet in jeder Variante die leuchtenden Flecken und fasst sie zu Ziffern zusammen
//     (so ist egal, ob 1 oder 2 Stellen leuchten und wo genau die Box sitzt),
//  3. bestimmt Neigung und Segmente je Ziffer selbst,
//  4. nimmt die Variante, deren Ergebnis am sichersten ist,
//  5. vergleicht zusaetzlich mit gelernten Beispielen dieser Tafel (Korrekturen und sichere Lesungen).

// 'min' = hellster Kern der LEDs (der Schein drumherum ist farbig, der Kern fast weiss)
const CHANNELS = ['min', 'lum', 'max', 'chroma'];
const POLARITY = [false, true];          // false = Ziffern hell, true = Ziffern dunkel
const THRESH = ['otsu', 'low', 'high', 'local'];
const CLOSE = [0, 1];                    // Luecken zwischen Segmenten schliessen: aus / an
export const VARIANTS = [];
for (const ch of CHANNELS) for (const inv of POLARITY) for (const th of THRESH) for (const cl of CLOSE) VARIANTS.push({ ch, inv, th, cl });

// Segmente a..g plus die zwei Oeffnungen, abhaengig von der Strichstaerke.
// tv = Breite der senkrechten Striche, th = Hoehe der waagerechten Striche (Anteil vom Ziffernkoerper).
// Jeder Bereich: [x0, x1, y0, y1]
export function segBoxes(tv, th) {
  const m1 = 0.5 - th / 2, m2 = 0.5 + th / 2;
  return [
    [tv, 1 - tv, 0, th],        // a
    [1 - tv, 1, th, m1],        // b
    [1 - tv, 1, m2, 1 - th],    // c
    [tv, 1 - tv, 1 - th, 1],    // d
    [0, tv, m2, 1 - th],        // e
    [0, tv, th, m1],            // f
    [tv, 1 - tv, m1, m2],       // g
    [tv, 1 - tv, th, m1],       // obere Oeffnung (bei jeder Ziffer dunkel)
    [tv, 1 - tv, m2, 1 - th],   // untere Oeffnung (bei jeder Ziffer dunkel)
  ];
}

const PATTERNS = [
  ['0', '1111110'], ['2', '1101101'], ['3', '1111001'], ['4', '0110011'], ['5', '1011011'],
  ['6', '1011111'], ['6', '0011111'], ['7', '1110000'], ['7', '1110010'], ['8', '1111111'],
  ['9', '1111011'], ['9', '1110011'],
];
const SKEWS = [-0.08, -0.04, 0, 0.04, 0.08, 0.12, 0.16, 0.2, 0.25];
const FEAT_W = 10, FEAT_H = 16;

// ---------- Bildaufbereitung ----------

function channel(img, ch) {
  const { data, width, height } = img;
  const n = width * height, g = new Float32Array(n);
  for (let i = 0, p = 0; p < n; i += 4, p++) {
    const r = data[i], gg = data[i + 1], b = data[i + 2];
    const mx = r > gg ? (r > b ? r : b) : (gg > b ? gg : b);
    if (ch === 'max') g[p] = mx;
    else if (ch === 'min') g[p] = r < gg ? (r < b ? r : b) : (gg < b ? gg : b);
    else if (ch === 'lum') g[p] = 0.299 * r + 0.587 * gg + 0.114 * b;
    else { const mn = r < gg ? (r < b ? r : b) : (gg < b ? gg : b); g[p] = (mx - mn) * (mx / 255) * 1.4; }
  }
  return g;
}

/**
 * LED-Farbe finden: Leuchtziffern sind kraeftig farbig (rot, gelb, gruen, blau), Beschriftungen wie
 * "HEIM"/"GÄSTE", Rahmen und Wand dagegen weiss, grau oder braun. Gibt es genug kraeftig farbige
 * Pixel, wird alles andere ausgeblendet. Rueckgabe: Gewicht 0..1 je Pixel oder null.
 */
export function ledMask(img) {
  const { data, width, height } = img, n = width * height;
  const hue = new Float32Array(n), sat = new Float32Array(n), val = new Float32Array(n);
  let sx = 0, sy = 0, cnt = 0;
  for (let i = 0, p = 0; p < n; i += 4, p++) {
    const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let hh = 0;
    if (d > 1e-6) hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    hh = (hh * 60 + 360) % 360;
    hue[p] = hh; sat[p] = mx ? d / mx : 0; val[p] = mx;
    if (sat[p] > 0.55 && mx > 0.45) { sx += Math.cos(hh * Math.PI / 180); sy += Math.sin(hh * Math.PI / 180); cnt++; }
  }
  if (cnt < n * 0.008) return null;
  const h0 = (Math.atan2(sy, sx) * 180 / Math.PI + 360) % 360;
  const w = new Float32Array(n);
  for (let p = 0; p < n; p++) {
    let dh = Math.abs(hue[p] - h0); if (dh > 180) dh = 360 - dh;
    const hm = Math.max(0, Math.min(1, 1 - (dh - 20) / 30));
    const sm = Math.max(0, Math.min(1, (sat[p] - 0.18) / 0.2));
    const vm = Math.max(0, Math.min(1, (val[p] - 0.2) / 0.2));
    w[p] = hm * sm * vm;
  }
  return { w, hue: h0 };
}

function percentile(arr, q) {
  const s = Float32Array.from(arr).sort();
  return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))];
}

/** Kanal auf 0..255 strecken. Liefert null, wenn kaum Kontrast da ist (Tafel aus). */
function normalized(img, ch, mask = null) {
  const g = channel(img, ch);
  if (mask) for (let i = 0; i < g.length; i++) g[i] *= mask[i];
  const lo = percentile(g, 0.03), hi = percentile(g, 0.97);
  const range = hi - lo;
  if (range < 35) return { g: null, range };
  const out = new Uint8Array(g.length);
  for (let i = 0; i < g.length; i++) out[i] = Math.max(0, Math.min(255, ((g[i] - lo) / range) * 255));
  return { g: out, range };
}

function otsu(g) {
  const hist = new Array(256).fill(0);
  for (let i = 0; i < g.length; i++) hist[g[i]]++;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = -1, thr = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = g.length - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF, between = wB * wF * (mB - mF) ** 2;
    if (between > best) { best = between; thr = t; }
  }
  return thr;
}

function binarize(g, w, h, th, inv) {
  const bin = new Uint8Array(g.length);
  if (th === 'local') {
    // Schwelle = Mittelwert der Umgebung (Integralbild), hilft bei Spiegelungen und Verlauf
    const r = Math.max(3, Math.round(h * 0.35)), I = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) {
      let row = 0;
      for (let x = 0; x < w; x++) { row += g[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row; }
    }
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
        const s = I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0];
        const mean = s / ((x1 - x0) * (y1 - y0)), v = g[y * w + x];
        bin[y * w + x] = (inv ? v < mean - 12 : v > mean + 12) ? 1 : 0;
      }
    }
    return bin;
  }
  let t = otsu(g);
  if (th === 'low') t = inv ? t + 30 : t - 30;
  if (th === 'high') t = inv ? t - 30 : t + 30;
  for (let i = 0; i < g.length; i++) bin[i] = (inv ? g[i] < t : g[i] > t) ? 1 : 0;
  return bin;
}

function morph(bin, w, h, r, dilate) {
  if (r <= 0) return bin;
  const tmp = new Uint8Array(bin.length), out = new Uint8Array(bin.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = dilate ? 0 : 1;
    for (let k = -r; k <= r; k++) {
      const xx = x + k;
      const b = xx < 0 || xx >= w ? (dilate ? 0 : 1) : bin[y * w + xx];
      if (dilate ? b : !b) { v = dilate ? 1 : 0; break; }
    }
    tmp[y * w + x] = v;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = dilate ? 0 : 1;
    for (let k = -r; k <= r; k++) {
      const yy = y + k;
      const b = yy < 0 || yy >= h ? (dilate ? 0 : 1) : tmp[yy * w + x];
      if (dilate ? b : !b) { v = dilate ? 1 : 0; break; }
    }
    out[y * w + x] = v;
  }
  return out;
}

/** Zusammenhaengende Flecken mit Rahmen und Flaeche. */
function components(bin, w, h) {
  const lab = new Int32Array(bin.length).fill(-1), comps = [], stack = [];
  for (let i = 0; i < bin.length; i++) {
    if (!bin[i] || lab[i] >= 0) continue;
    const c = { x0: w, x1: -1, y0: h, y1: -1, area: 0, id: comps.length };
    lab[i] = c.id; stack.push(i);
    while (stack.length) {
      const p = stack.pop(), x = p % w, y = (p - x) / w;
      c.area++;
      if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const q = yy * w + xx;
        if (bin[q] && lab[q] < 0) { lab[q] = c.id; stack.push(q); }
      }
    }
    c.x1++; c.y1++;
    comps.push(c);
  }
  return comps;
}

// ---------- Ziffern finden ----------

function findDigits(bin, w, h, maxDigits) {
  const minArea = Math.max(4, w * h * 0.004);
  let comps = components(bin, w, h).filter((c) => c.area >= minArea);
  // Rahmen/Hintergrund (fast die ganze Box) verwerfen
  comps = comps.filter((c) => !((c.x1 - c.x0) > 0.85 * w && (c.y1 - c.y0) > 0.85 * h && c.area > 0.45 * w * h));
  if (!comps.length) return { groups: [], colon: false, noise: 1 };
  // Ziffernband: die dichteste zusammenhaengende Zeilenzone. Stoerungen am oberen/unteren
  // Rand (Zuschauer, Werbebande, Rahmen) liegen meist ausserhalb und fliegen raus.
  {
    const prof = new Float32Array(h);
    const inner = comps.filter((c) => c.x0 > 0 && c.x1 < w);   // Stoerungen am Seitenrand zaehlen nicht mit
    for (const c of inner.length ? inner : comps) for (let y = c.y0; y < c.y1; y++) prof[y] += c.area / (c.y1 - c.y0);
    const gap = Math.max(1, Math.round(h * 0.015));
    let bestRun = null, run = null, empty = 0;
    for (let y = 0; y <= h; y++) {
      if (y < h && prof[y] > 0) {
        if (!run) run = { y0: y, y1: y + 1, mass: 0 };
        run.y1 = y + 1; run.mass += prof[y]; empty = 0;
      } else if (run) {
        empty++;
        if (empty > gap || y === h) { if (!bestRun || run.mass > bestRun.mass) bestRun = run; run = null; empty = 0; }
      }
    }
    if (bestRun) comps = comps.filter((c) => { const cy = (c.y0 + c.y1) / 2; return cy >= bestRun.y0 && cy <= bestRun.y1; });
    if (!comps.length) return { groups: [], colon: false, noise: 1 };
  }
  const hMax = Math.max(...comps.map((c) => c.y1 - c.y0));
  const big = comps.filter((c) => Math.max(c.x1 - c.x0, c.y1 - c.y0) >= 0.3 * hMax);
  const small = comps.filter((c) => !big.includes(c));
  // Flecken, die sich waagerecht ueberlappen, gehoeren zu derselben Ziffer
  big.sort((a, b) => a.x0 - b.x0);
  const groups = [];
  for (const c of big) {
    const g = groups.find((gr) => {
      const ov = Math.min(gr.x1, c.x1) - Math.max(gr.x0, c.x0);
      return ov > 0.3 * Math.min(gr.x1 - gr.x0, c.x1 - c.x0);
    });
    if (g) { g.x0 = Math.min(g.x0, c.x0); g.x1 = Math.max(g.x1, c.x1); g.y0 = Math.min(g.y0, c.y0); g.y1 = Math.max(g.y1, c.y1); g.area += c.area; g.parts++; }
    else groups.push({ x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1, area: c.area, parts: 1 });
  }
  const gh = Math.max(...groups.map((g) => g.y1 - g.y0));
  let digits = groups.filter((g) => g.y1 - g.y0 >= 0.6 * gh && g.y1 - g.y0 >= 0.3 * h);
  // Zu viele Kandidaten: erst Stuecke am Rand, dann die kleinsten weg
  while (digits.length > maxDigits) {
    const edge = digits.filter((g) => g.x0 <= 1 || g.x1 >= w - 1);
    const drop = (edge.length ? edge : digits).reduce((a, b) => (a.area < b.area ? a : b));
    digits = digits.filter((g) => g !== drop);
  }
  digits.sort((a, b) => a.x0 - b.x0);
  // Doppelpunkt: kleine Flecken zwischen zwei Ziffern
  const colon = small.some((c) => digits.length >= 2 && c.x0 >= digits[0].x1 - 2 && c.x1 <= digits[digits.length - 1].x0 + 2);
  const used = digits.reduce((s, g) => s + g.area, 0), all = comps.reduce((s, c) => s + c.area, 0);
  return { groups: digits, colon, noise: all ? 1 - used / all : 1 };
}

/**
 * Anteil heller Pixel im Segment eines geneigten Ziffernkoerpers.
 * anchor 'A': Koerper sitzt unten links im Rahmen (normale Ziffern).
 * anchor 'B': Koerper haengt oben rechts (Ziffern ohne Strich unten links: 7, 4, manche 9) –
 *             dort ist der Rahmen nicht so breit wie der Koerper plus Neigung.
 */
function segFill(bin, w, g, s, seg, anchor = 'A') {
  const gw = g.x1 - g.x0, gh = g.y1 - g.y0;
  const bodyW = anchor === 'A' ? gw - Math.abs(s) * gh : gw;
  if (bodyW < 0.25 * gw || bodyW < 2) return null;
  // nur den inneren Teil jedes Bereichs pruefen (Raender sind unscharf)
  const mx = (seg[1] - seg[0]) * 0.2, my = (seg[3] - seg[2]) * 0.2;
  const sx0 = seg[0] + mx, sx1 = seg[1] - mx, sy0 = seg[2] + my, sy1 = seg[3] - my;
  const y0 = Math.floor(g.y0 + sy0 * gh), y1 = Math.max(y0 + 1, Math.ceil(g.y0 + sy1 * gh));
  let on = 0, n = 0;
  for (let y = y0; y < y1; y++) {
    const left = anchor === 'A'
      ? g.x0 + Math.max(0, s) * (g.y1 - y) + Math.max(0, -s) * (y - g.y0)
      : g.x1 - Math.max(0, s) * (y - g.y0) - bodyW;
    const x0 = Math.floor(left + sx0 * bodyW), x1 = Math.max(x0 + 1, Math.ceil(left + sx1 * bodyW));
    for (let x = x0; x < x1; x++) { if (x < 0 || x >= w) { n++; continue; } on += bin[y * w + x]; n++; }
  }
  return n ? on / n : 0;
}

/** Strichstaerke schaetzen: typische Laenge waagerechter bzw. senkrechter Laeufe. */
function strokes(bin, w, g) {
  const gw = g.x1 - g.x0, gh = g.y1 - g.y0, hr = [], vr = [];
  for (let y = g.y0; y < g.y1; y++) {
    let len = 0;
    for (let x = g.x0; x <= g.x1; x++) {
      if (x < g.x1 && bin[y * w + x]) len++; else if (len) { hr.push(len); len = 0; }
    }
  }
  for (let x = g.x0; x < g.x1; x++) {
    let len = 0;
    for (let y = g.y0; y <= g.y1; y++) {
      if (y < g.y1 && bin[y * w + x]) len++; else if (len) { vr.push(len); len = 0; }
    }
  }
  const med = (a) => (a.length ? a.sort((p, q) => p - q)[Math.floor(a.length * 0.4)] : 0);
  return [med(hr) / gw || 0.25, med(vr) / gh || 0.15];
}

/** Wie sehr sieht die Gruppe wie ein einzelner senkrechter Strich aus (eine 1)? */
function oneScore(bin, w, g) {
  const gh = g.y1 - g.y0, gw = g.x1 - g.x0, centers = [];
  let rows = 0;
  for (let y = g.y0; y < g.y1; y++) {
    let runs = 0, len = 0, maxLen = 0, start = 0, bestC = 0, prev = 0;
    for (let x = g.x0; x <= g.x1; x++) {
      const v = x < g.x1 ? bin[y * w + x] : 0;
      if (v) { if (!prev) start = x; len++; }
      else if (prev) { if (len > 2) runs++; if (len > maxLen) { maxLen = len; bestC = (start + x) / 2; } len = 0; }
      prev = v;
    }
    if (!maxLen) continue;
    rows++;
    if (runs <= 1 && maxLen <= 0.5 * gh && maxLen <= 0.8 * gw) centers.push(bestC);
  }
  if (rows < 0.6 * gh || !centers.length) return 0;
  // Eine 1 steht oben und unten an derselben Stelle. 2 und 5 wechseln die Seite (Zickzack).
  const cm = (ya, yb) => { let sx = 0, n = 0; for (let y = ya; y < yb; y++) for (let x = g.x0; x < g.x1; x++) if (bin[y * w + x]) { sx += x; n++; } return n ? sx / n : null; };
  const top = cm(g.y0 + Math.round(gh * 0.12), g.y0 + Math.round(gh * 0.45)), bot = cm(g.y0 + Math.round(gh * 0.55), g.y1 - Math.round(gh * 0.12));
  if (top !== null && bot !== null && Math.abs(top - bot) > 0.2 * gw) return 0;
  // alle Zeilen muessen ungefaehr an derselben Stelle liegen (ein Strich, kein Zickzack wie bei 2 oder 5)
  const sorted = [...centers].sort((a, b) => a - b), med = sorted[Math.floor(sorted.length / 2)];
  const aligned = centers.filter((c) => Math.abs(c - med) <= Math.max(2, 0.18 * gw + 0.08 * gh)).length;
  return aligned / rows;
}

/** Merkmal fuer das Lernen: Ziffer auf 10x16 Raster verkleinert. */
export function featureOf(bin, w, g) {
  const out = new Uint8Array(FEAT_W * FEAT_H), gw = g.x1 - g.x0, gh = g.y1 - g.y0;
  for (let fy = 0; fy < FEAT_H; fy++) for (let fx = 0; fx < FEAT_W; fx++) {
    const xa = g.x0 + (fx / FEAT_W) * gw, xb = g.x0 + ((fx + 1) / FEAT_W) * gw;
    const ya = g.y0 + (fy / FEAT_H) * gh, yb = g.y0 + ((fy + 1) / FEAT_H) * gh;
    let on = 0, n = 0;
    for (let y = Math.floor(ya); y < Math.max(Math.floor(ya) + 1, Math.ceil(yb)); y++)
      for (let x = Math.floor(xa); x < Math.max(Math.floor(xa) + 1, Math.ceil(xb)); x++) { on += bin[y * w + x] || 0; n++; }
    out[fy * FEAT_W + fx] = on * 2 >= n ? 1 : 0;
  }
  let hex = '';
  for (let i = 0; i < out.length; i += 4) hex += ((out[i] << 3) | (out[i + 1] << 2) | (out[i + 2] << 1) | out[i + 3]).toString(16);
  return `${(gw / gh).toFixed(2)}:${hex}`;
}

function featBits(f) {
  const [ar, hex] = f.split(':');
  const bits = [];
  for (const c of hex) { const v = parseInt(c, 16); bits.push((v >> 3) & 1, (v >> 2) & 1, (v >> 1) & 1, v & 1); }
  return { ar: parseFloat(ar), bits };
}

function learnedGuess(feat, samples) {
  if (!samples?.length) return null;
  const a = featBits(feat), best = {};
  for (const s of samples) {
    const b = featBits(s.f);
    let same = 0;
    for (let i = 0; i < a.bits.length; i++) if (a.bits[i] === b.bits[i]) same++;
    const sim = same / a.bits.length - Math.min(0.3, Math.abs(a.ar - b.ar) * 0.6);
    if (!(s.c in best) || sim > best[s.c]) best[s.c] = sim;
  }
  const ranked = Object.entries(best).sort((x, y) => y[1] - x[1]);
  const [ch, sim] = ranked[0], second = ranked[1]?.[1] ?? 0;
  return { ch, sim, margin: sim - second };
}

function classify(bin, w, g, samples) {
  const gw = g.x1 - g.x0, gh = g.y1 - g.y0, aspect = gw / gh;
  const feat = featureOf(bin, w, g);
  let res;
  const one = aspect < 0.7 ? oneScore(bin, w, g) : 0;
  if (aspect < 0.36) {
    // Schmaler Balken: eine 1
    let on = 0;
    for (let y = g.y0; y < g.y1; y++) for (let x = g.x0; x < g.x1; x++) on += bin[y * w + x];
    const fill = on / (gw * gh);
    res = { ch: '1', score: 0.6 + 0.4 * Math.min(1, fill / 0.6), conf: 0.15, skew: 0 };
  } else {
    let best = { ch: '?', score: 0, conf: 0, skew: 0 };
    const [tv0, th0] = strokes(bin, w, g);
    const geoms = [];
    for (const kv of [0.8, 1, 1.25]) for (const kh of [0.8, 1, 1.25])
      geoms.push(segBoxes(Math.min(0.45, Math.max(0.12, tv0 * kv)), Math.min(0.3, Math.max(0.08, th0 * kh))));
    for (const anchor of ['A', 'B']) for (const s of SKEWS) for (const SEGS of geoms) {
      if (anchor === 'B' && (s <= 0 || aspect < 0.5)) continue;
      const fills = SEGS.map((seg) => segFill(bin, w, g, s, seg, anchor));
      if (fills.some((f) => f === null)) continue;
      if (fills[7] > 0.5 && fills[8] > 0.5) continue; // voller Klumpen, keine Ziffer erkennbar
      const scores = {};
      for (const [ch, pat] of PATTERNS) {
        let sc = 0;
        for (let i = 0; i < 7; i++) sc += pat[i] === '1' ? Math.min(1, fills[i] / 0.55) : 1 - Math.min(1, fills[i] / 0.45);
        for (let i = 7; i < 9; i++) sc += 1.5 * (1 - Math.min(1, fills[i] / 0.35)); // Oeffnungen muessen dunkel sein
        sc /= 10;
        if (anchor === 'B') sc -= 0.03; // nur nehmen, wenn klar besser
        if (!(ch in scores) || sc > scores[ch]) scores[ch] = sc;
      }
      const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
      if (ranked[0][1] > best.score) best = { ch: ranked[0][0], score: ranked[0][1], conf: ranked[0][1] - ranked[1][1], skew: s, fills };
    }
    res = best;
    // Breite, unscharfe 1: einzelner senkrechter Strich, der besser passt als jedes Segmentmuster
    if (one > 0.8 && one * 0.97 > best.score) res = { ch: '1', score: one * 0.97, conf: Math.min(0.15, one * 0.97 - best.score), skew: 0 };
  }
  // Gelerntes nur nutzen, wenn es sehr gut passt. Ist die Segment-Erkennung selbst sicher, hat sie Vorrang:
  // sonst wuerde z. B. eine gelernte 0 jede noch nie gesehene 8 ueberstimmen.
  const learned = learnedGuess(feat, samples);
  if (learned && learned.sim >= 0.9 && learned.margin >= 0.04) {
    if (learned.ch === res.ch) res = { ...res, score: Math.max(res.score, learned.sim), conf: Math.max(res.conf, learned.margin), confirmed: true };
    else if (res.ch === '?' || res.score < 0.85 || res.conf < 0.08) res = { ...res, ch: learned.ch, score: Math.max(0.8, learned.sim * 0.95), conf: learned.margin, learned: true };
  }
  return { ...res, feat, box: { x0: g.x0, x1: g.x1, y0: g.y0, y1: g.y1 } };
}

// ---------- Hauptfunktion ----------

/**
 * Liest eine Box. opts: { maxDigits, clock, samples, prefer } (prefer = Variantennummer, die zuletzt am besten war)
 * Rueckgabe: { text, value, ok, conf, digits, variant, tried, bin, width, height, empty }
 */
export function recognize(img, opts = {}) {
  // Erst mit ausgeblendeter Umgebung (nur LED-Farbe); ist das unsicher, auch ohne Maske probieren
  if (opts.noLed === undefined) {
    const a = recognizeInner(img, { ...opts, noLed: false });
    if (a.matched === false || (a.ok && a.conf >= 0.5) || opts.fast) return a;
    const b = recognizeInner(img, { ...opts, noLed: true });
    if (b.matched === false) return a;
    return (b.ok && !a.ok) || (b.ok === a.ok && b.conf > a.conf + 0.05) ? b : a;
  }
  return recognizeInner(img, opts);
}

function recognizeInner(img, opts = {}) {
  const w = img.width, h = img.height, maxDigits = opts.maxDigits || 2;
  const close = Math.max(1, Math.round(h / 32));
  const cache = {};
  // Leuchtfarbe der Tafel: Beschriftungen und Umgebung ausblenden (Ausnahme: weisse LED-Tafeln, dann null)
  const led = opts.noLed ? null : ledMask(img);
  let best = null, bestTarget = null, tried = 0, stop = false;
  const order = opts.prefer != null ? [opts.prefer, ...VARIANTS.keys()].filter((v, i, a) => a.indexOf(v) === i) : [...VARIANTS.keys()];
  let maxRange = 0;
  for (const vi of order) {
    const v = VARIANTS[vi];
    if (!(v.ch in cache)) cache[v.ch] = normalized(img, v.ch, led?.w);
    const { g, range } = cache[v.ch];
    maxRange = Math.max(maxRange, range);
    if (!g) continue;
    tried++;
    let bin = binarize(g, w, h, v.th, v.inv);
    if (v.cl) bin = morph(morph(bin, w, h, close, true), w, h, close, false); // Segmente schliessen
    const found = findDigits(bin, w, h, maxDigits);
    if (!found.groups.length) continue;
    // Ziffern, die am Seitenrand abgeschnitten sind, sind meist Rahmen oder Wand: Variante ohne sie mitpruefen
    const inner = found.groups.filter((gr) => gr.x0 > 0 && gr.x1 < w);
    // Farbe je Gruppe: alle Ziffern einer Tafel leuchten gleich. Andersfarbige Stuecke (Wand, Werbung) sind Stoerung.
    const colorOf = (gr) => {
      let r = 0, g2 = 0, b = 0, n = 0;
      for (let y = gr.y0; y < gr.y1; y++) for (let x = gr.x0; x < gr.x1; x++) {
        if (!bin[y * w + x]) continue;
        const i = (y * w + x) * 4; r += img.data[i]; g2 += img.data[i + 1]; b += img.data[i + 2]; n++;
      }
      const sum = r + g2 + b || 1;
      return { cr: r / sum, cg: g2 / sum, br: sum / (3 * (n || 1)) };
    };
    const cols = found.groups.map(colorOf);
    const odd = new Set();
    if (found.groups.length >= 2) {
      found.groups.forEach((gr, i) => {
        const others = cols.filter((_, j) => j !== i);
        const mr = others.reduce((a, c) => a + c.cr, 0) / others.length, mg = others.reduce((a, c) => a + c.cg, 0) / others.length;
        const mb = others.reduce((a, c) => a + c.br, 0) / others.length;
        const dist = Math.hypot(cols[i].cr - mr, cols[i].cg - mg) * 4 + Math.abs(cols[i].br - mb) / 255;
        if (dist > 0.45) odd.add(gr);
      });
    }
    const options = [found.groups];
    if (inner.length && inner.length < found.groups.length) options.push(inner);
    const sameColor = found.groups.filter((gr) => !odd.has(gr));
    if (sameColor.length && sameColor.length < found.groups.length) options.push(sameColor);
    for (const groups of options) {
    const oddPenalty = groups.filter((gr) => odd.has(gr)).length;
    // Strafe nur fuer Randstuecke, die nicht wie die anderen Ziffern aussehen (andere Hoehe/Lage).
    // Eine echte Ziffer, die nur knapp am Boxrand klebt (z. B. die fuehrende 1), bleibt ohne Strafe.
    const innerG = groups.filter((gr) => gr.x0 > 0 && gr.x1 < w);
    const medH = innerG.length ? innerG.map((gr) => gr.y1 - gr.y0).sort((a, b) => a - b)[Math.floor(innerG.length / 2)] : 0;
    const medC = innerG.length ? innerG.map((gr) => (gr.y0 + gr.y1) / 2).sort((a, b) => a - b)[Math.floor(innerG.length / 2)] : 0;
    const edgePenalty = groups.filter((gr) => {
      if (gr.x0 > 0 && gr.x1 < w) return false;
      const borders = (gr.x0 <= 0) + (gr.x1 >= w) + (gr.y0 <= 0) + (gr.y1 >= h);
      if (borders >= 3) return true;                       // Klumpen, der die ganze Box fuellt
      if (!medH) return groups.length > 1 && (gr.y1 - gr.y0) < 0.8 * Math.max(...groups.map((x) => x.y1 - x.y0));
      const hr = (gr.y1 - gr.y0) / medH, off = Math.abs((gr.y0 + gr.y1) / 2 - medC) / h;
      return hr < 0.8 || hr > 1.2 || off > 0.12;
    }).length;
    const digits = groups.map((gr) => classify(bin, w, gr, opts.samples));
    const unknown = digits.filter((d) => d.ch === '?').length;
    const meanScore = digits.reduce((s, d) => s + d.score, 0) / digits.length;
    const meanConf = digits.reduce((s, d) => s + Math.min(0.15, d.conf), 0) / digits.length;
    const fg = bin.reduce((s, x) => s + x, 0) / bin.length;
    // Wie viel vom hellen Signal erklaeren die gefundenen Ziffern? (verhindert, dass eine schwache 2. Stelle unter den Tisch faellt)
    let sig = 0, inBox = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const val = v.inv ? 255 - g[y * w + x] : g[y * w + x];
      if (val < 110) continue;
      sig += val;
      if (groups.some((gr) => x >= gr.x0 && x < gr.x1 && y >= gr.y0 && y < gr.y1)) inBox += val;
    }
    const coverage = sig ? inBox / sig : 0;
    let total = meanScore + meanConf - unknown * 0.4 - found.noise * 0.25 - edgePenalty * 0.12 - oddPenalty * 0.15 + coverage * 0.25;
    if (fg > 0.6) total -= 0.3;                       // eher Hintergrund erwischt
    if (vi === opts.prefer) total += 0.02;            // Bewaehrtes leicht bevorzugen
    if (opts.debug) opts.debug.push({ vi, v: `${v.ch}/${v.inv ? 'dunkel' : 'hell'}/${v.th}/${v.cl ? 'zu' : 'offen'}`, text: digits.map((d) => d.ch).join(''), total: +total.toFixed(3), cov: +coverage.toFixed(2), score: +meanScore.toFixed(2), boxes: digits.map((d) => `${d.box.x1 - d.box.x0}x${d.box.y1 - d.box.y0}@${d.box.x0}`).join(' '), bin });
    const cand = { total, digits, variant: vi, bin, colon: found.colon, meanScore };
    if (!best || total > best.total) best = cand;
    // Lernen: welche Einstellung liefert den Wert, den der Nutzer als richtig angegeben hat?
    if (opts.target && digits.map((d) => d.ch).join('') === opts.target && (!bestTarget || total > bestTarget.total)) bestTarget = cand;
    // Schnellweg beim Scannen: bewaehrte Variante sehr sicher -> fertig
    if (opts.fast && vi === opts.prefer && !unknown && meanScore > 0.86 && meanConf > 0.08) { stop = true; break; }
    }
    if (stop) break;
  }
  if (!best) return { text: '', value: null, ok: false, conf: 0, digits: [], variant: null, tried, bin: null, width: w, height: h, empty: maxRange < 35 };
  if (opts.target) {
    if (!bestTarget) return { matched: false, tried };
    best = { ...bestTarget, meanScore: Math.max(bestTarget.meanScore, 0.7) };
  }
  const text = best.digits.map((d) => d.ch).join('');
  const ok = /^\d+$/.test(text) && best.meanScore >= 0.7;
  const conf = Math.max(0, Math.min(1, (best.meanScore - 0.6) * 2.5));
  return {
    text, ok, conf, value: ok && !opts.clock ? parseInt(text, 10) : null,
    digits: best.digits, variant: best.variant, tried, bin: best.bin, width: w, height: h, colon: best.colon, empty: false,
    matched: opts.target ? true : undefined,
  };
}

/** Uhr-Text (z. B. "216" oder "0712") als "2:16" bzw. "07:12". */
export function formatClock(text) {
  if (!text || !/^\d{3,4}$/.test(text)) return null;
  return `${text.slice(0, -2)}:${text.slice(-2)}`;
}

/** Lernbeispiele ergaenzen: je Zeichen hoechstens `cap` Stueck, aelteste fliegen raus. */
export function addSamples(samples = [], digits, text, cap = 8) {
  if (!text || text.length !== digits.length) return samples;
  const out = [...samples];
  digits.forEach((d, i) => {
    const c = text[i];
    if (!/\d/.test(c)) return;
    if (out.some((s) => s.c === c && s.f === d.feat)) return;
    out.push({ c, f: d.feat });
    const same = out.filter((s) => s.c === c);
    if (same.length > cap) out.splice(out.indexOf(same[0]), 1);
  });
  return out;
}
