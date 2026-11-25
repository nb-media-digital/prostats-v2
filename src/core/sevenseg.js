// Liest Sieben-Segment-Ziffern (LED-Anzeigetafel) aus einem Bildausschnitt.
// Eingabe ist ein ImageData-aehnliches Objekt: { data: RGBA-Bytes, width, height }.
// Laeuft komplett im Browser, ohne KI und ohne Internet.

export const DEFAULT_PARAMS = {
  digits: 2,      // Anzahl Ziffernstellen in der Box
  threshold: 0,   // 0 = automatisch (Otsu), sonst Helligkeit 1-255
  skew: 0.12,     // Neigung der Ziffern (0 = gerade, positiv = oben nach rechts)
  gap: 0.08,      // Rand je Ziffernzelle (Anteil der Zellbreite)
  segFill: 0.35,  // ab diesem Anteil heller Pixel gilt ein Segment als an
  invert: false,  // true = dunkle Ziffern auf hellem Grund
  colon: false,   // true = Doppelpunkt in der Mitte (Spieluhr mm:ss)
};

// Segmente a-g als Rechtecke im Einheitsquadrat einer Ziffer: [x0, x1, y0, y1]
const SEGS = [
  [0.22, 0.78, 0.00, 0.15], // a oben
  [0.76, 1.00, 0.10, 0.46], // b oben rechts
  [0.76, 1.00, 0.54, 0.90], // c unten rechts
  [0.22, 0.78, 0.85, 1.00], // d unten
  [0.00, 0.24, 0.54, 0.90], // e unten links
  [0.00, 0.24, 0.10, 0.46], // f oben links
  [0.22, 0.78, 0.43, 0.57], // g Mitte
];

// Bitmuster abcdefg je Ziffer, inklusive gaengiger Varianten (6, 7, 9).
const PATTERNS = [
  ['0', '1111110'], ['1', '0110000'], ['2', '1101101'], ['3', '1111001'],
  ['4', '0110011'], ['5', '1011011'], ['6', '1011111'], ['6', '0011111'],
  ['7', '1110000'], ['7', '1110010'], ['8', '1111111'], ['9', '1111011'],
  ['9', '1110011'],
];

/** Helligkeit je Pixel: Maximum aus R, G, B (rote/gelbe LEDs bleiben hell). */
export function toGray(img) {
  const { data, width, height } = img;
  const g = new Uint8Array(width * height);
  for (let i = 0, p = 0; p < g.length; i += 4, p++) {
    const r = data[i], gg = data[i + 1], b = data[i + 2];
    g[p] = r > gg ? (r > b ? r : b) : (gg > b ? gg : b);
  }
  return g;
}

/** Schwelle nach Otsu: trennt hell und dunkel automatisch. */
export function otsu(gray) {
  const hist = new Array(256).fill(0);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
  const total = gray.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, thr = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) { best = between; thr = t; }
  }
  return thr;
}

/** Schwarz-Weiss-Bild: 1 = leuchtend (Ziffer), 0 = Hintergrund. */
export function binarize(img, params = {}) {
  const p = { ...DEFAULT_PARAMS, ...params };
  const gray = toGray(img);
  const thr = p.threshold > 0 ? p.threshold : otsu(gray);
  const bin = new Uint8Array(gray.length);
  let sOn = 0, nOn = 0, sOff = 0, nOff = 0;
  for (let i = 0; i < gray.length; i++) {
    const bright = gray[i] > thr;
    if (bright) { sOn += gray[i]; nOn++; } else { sOff += gray[i]; nOff++; }
    bin[i] = (p.invert ? !bright : bright) ? 1 : 0;
  }
  // Kontrast zwischen hellen und dunklen Pixeln: bei reinem Rauschen sehr klein
  const contrast = nOn && nOff ? sOn / nOn - sOff / nOff : 0;
  return { bin, width: img.width, height: img.height, thr, contrast };
}

/** Zeilenbereich, in dem ueberhaupt Ziffern leuchten (Rand oben/unten abschneiden). */
function verticalExtent(bin, width, height) {
  const minOn = Math.max(1, Math.round(width * 0.02));
  let top = -1, bottom = -1;
  for (let y = 0; y < height; y++) {
    let c = 0;
    for (let x = 0; x < width; x++) c += bin[y * width + x];
    if (c >= minOn) { if (top < 0) top = y; bottom = y; }
  }
  return top < 0 ? null : [top, bottom + 1];
}

/** Zellen (x0, x1) fuer jede Ziffernstelle. */
function cells(width, p) {
  const out = [];
  if (p.colon && p.digits >= 2) {
    const left = Math.floor(p.digits / 2), right = p.digits - left;
    const mid0 = width * 0.44, mid1 = width * 0.56;   // Platz fuer den Doppelpunkt
    const wl = mid0 / left, wr = (width - mid1) / right;
    for (let i = 0; i < left; i++) out.push([i * wl, (i + 1) * wl]);
    for (let i = 0; i < right; i++) out.push([mid1 + i * wr, mid1 + (i + 1) * wr]);
  } else {
    const w = width / p.digits;
    for (let i = 0; i < p.digits; i++) out.push([i * w, (i + 1) * w]);
  }
  return out;
}

/** Anteil leuchtender Pixel in einem Segment, mit Neigung. */
function segmentFill(bin, width, cell, ext, seg, skew) {
  const [cx0, cx1] = cell, [ty, by] = ext;
  const cw = cx1 - cx0, ch = by - ty;
  const y0 = Math.floor(ty + seg[2] * ch), y1 = Math.max(y0 + 1, Math.ceil(ty + seg[3] * ch));
  let on = 0, n = 0;
  for (let y = y0; y < y1; y++) {
    const yn = (y - ty) / ch;
    const shift = skew * (0.5 - yn) * cw;
    const x0 = Math.floor(cx0 + seg[0] * cw + shift), x1 = Math.max(x0 + 1, Math.ceil(cx0 + seg[1] * cw + shift));
    for (let x = x0; x < x1; x++) {
      if (x < 0 || x >= width) continue;
      on += bin[y * width + x];
      n++;
    }
  }
  return n ? on / n : 0;
}

/** Bitmuster zu Ziffer: bis zu einem falschen Segment wird toleriert. */
export function decodeBits(bits) {
  if (!bits.includes('1')) return { ch: '', dist: 0 };
  let best = null, bestDist = 99, tie = false;
  for (const [ch, pat] of PATTERNS) {
    let d = 0;
    for (let i = 0; i < 7; i++) if (pat[i] !== bits[i]) d++;
    if (d < bestDist) { best = ch; bestDist = d; tie = false; }
    else if (d === bestDist && ch !== best) tie = true;
  }
  if (bestDist > 1 || tie) return { ch: '?', dist: bestDist };
  return { ch: best, dist: bestDist };
}

/**
 * Liest alle Ziffern einer Box.
 * Rueckgabe: { text, value, ok, digits: [{ ch, bits, fills, cell }], ext, bin }
 * value ist eine Zahl, wenn alles sauber gelesen wurde, sonst null.
 */
export function readDigits(img, params = {}) {
  const p = { ...DEFAULT_PARAMS, ...params };
  const b = binarize(img, p);
  const ext = b.contrast >= (p.minContrast ?? 40) ? verticalExtent(b.bin, b.width, b.height) : null;
  if (!ext || ext[1] - ext[0] < 5) {
    return { text: '', value: null, ok: false, digits: [], ext: null, bin: b };
  }
  const digits = cells(b.width, p).map(([x0, x1]) => {
    const pad = (x1 - x0) * p.gap;
    const cell = [x0 + pad, x1 - pad];
    const fills = SEGS.map((s) => segmentFill(b.bin, b.width, cell, ext, s, p.skew));
    const bits = fills.map((f) => (f >= p.segFill ? '1' : '0')).join('');
    return { ...decodeBits(bits), bits, fills, cell };
  });
  const text = digits.map((d) => d.ch).join('');
  const clean = text.replace(/^\s+/, '');
  const ok = clean.length > 0 && /^\d+$/.test(clean);
  return { text: clean, value: ok ? parseInt(clean, 10) : null, ok, digits, ext, bin: b };
}

/** Spieluhr-Text (z. B. "0712") in Anzeige-Format "07:12". */
export function formatClock(text) {
  if (!text || !/^\d{3,4}$/.test(text)) return null;
  const t = text.padStart(4, '0');
  return `${t.slice(0, 2)}:${t.slice(2)}`;
}

export const SEGMENT_BOXES = SEGS;
