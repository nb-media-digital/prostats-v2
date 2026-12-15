// LED-Anzeigetafel: Tafel im Bild finden, Zahlen darauf finden, Ziffern lesen – flackerfest.
// Reine Rechenlogik ohne Bildschirm (läuft im Hauptfenster, im Worker und mit node gleich).
//
// Grundidee:
//  - LED-Ziffern leuchten in kräftiger Farbe (rot, orange, gelb, grün, blau). Beschriftungen („HEIM“, „GÄSTE“)
//    sind grau/weiß, Holz und Wände matt. „Leuchtstärke“ eines Bildpunkts = Farbkraft × Helligkeit.
//  - LEDs flackern (Multiplex): in einem einzelnen Bild fehlen manchmal Segmente oder ganze Ziffern. Mehrere Bilder
//    kurz hintereinander zusammengefasst (hellster Wert je Bildpunkt) zeigen die Ziffer vollständig.
//  - Über das ganze Spiel leuchtet in jedem Ziffernplatz irgendwann jedes Segment („8“). Daraus ergeben sich die
//    Ziffernplätze von selbst; gelesen wird dann Segment für Segment (7-Segment-Muster).
//  - Welche Zahl was ist, zeigt ihr Verhalten: die Uhr ändert sich fast immer, Punkte steigen, Fouls bleiben klein,
//    das Viertel ändert sich fast nie. Dazu die Lage: Heim links, Gast rechts.

import { LABELS, prepare, readSlots, refineLayout, findSlots, glowMap } from './net.js';
import { ledMask } from './digits.js';
import { plausibility } from './tafel.js';
import { REGELN, regelTreue } from './regeln.js';

/** Ab dieser Leuchtstärke (0–255) zählt ein Bildpunkt als „leuchtet“. */
export const LIT = 110;

/** Leuchtstärke eines Bildpunkts (0–255): kräftige Farbe und hell; sehr helle, übersteuerte Kerne zählen auch. */
export function levelOf(r, g, b) {
  const v = r > g ? (r > b ? r : b) : (g > b ? g : b);
  const m = r < g ? (r < b ? r : b) : (g < b ? g : b);
  let L = (v - m) * 1.5 * (v / 255);
  if (v >= 240) { const w = (v - 230) * 10; if (w > L) L = w; }
  return L > 255 ? 255 : L;
}

/**
 * Weiße LEDs (z. B. das Viertel): fast farblos und sehr hell. Beschriftungen sind heller Lack (deutlich dunkler,
 * gemessen ~175–195), weiße LEDs ~215–255. Nur auf der Tafel benutzen (im ganzen Bild wären Lampen und Fenster weiß).
 */
export function whiteOf(r, g, b) {
  const v = r > g ? (r > b ? r : b) : (g > b ? g : b), m = r < g ? (r < b ? r : b) : (g < b ? g : b);
  if (v - m >= 45) return 0;
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  return y < 205 ? 0 : Math.min(255, (y - 150) * 2.5);
}
/** Leuchtstärke auf der Tafel: farbige oder weiße LEDs. */
export function boardLevelOf(r, g, b) { const a = levelOf(r, g, b), w = whiteOf(r, g, b); return a > w ? a : w; }
export function boardLevelMap(img) {
  const { data, width: w, height: h } = img, out = new Uint8Array(w * h);
  for (let p = 0, i = 0; p < w * h; p++, i += 4) out[p] = boardLevelOf(data[i], data[i + 1], data[i + 2]);
  return out;
}

/**
 * Lese-Helligkeit (0–255) für das Lesen der Segmente: Farbkraft und Helligkeit zusammen (geometrisches Mittel).
 * Bei starkem Schein ist der Hof genauso farbig wie die Ziffer, aber dunkler – der Kern der Ziffer ist heller
 * (oft fast weiß). Graue Beschriftung bleibt dunkel.
 */
export function readLevelOf(r, g, b) {
  const wv = whiteOf(r, g, b);
  if (wv) return wv;
  const L = levelOf(r, g, b);
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  const v = Math.sqrt(L * Math.min(255, y * 1.5));
  return v > 255 ? 255 : v;
}

export function readLevelMap(img) {
  const { data, width: w, height: h } = img, out = new Uint8Array(w * h);
  for (let p = 0, i = 0; p < w * h; p++, i += 4) out[p] = readLevelOf(data[i], data[i + 1], data[i + 2]);
  return out;
}

/** Leuchtstärke je Bildpunkt eines Bilds { data, width, height }. */
export function levelMap(img) {
  const { data, width: w, height: h } = img, out = new Uint8Array(w * h);
  for (let p = 0, i = 0; p < w * h; p++, i += 4) out[p] = levelOf(data[i], data[i + 1], data[i + 2]);
  return out;
}

/**
 * Flackern ausgleichen: mehrere gleich große Bilder kurz hintereinander → je Bildpunkt und Farbkanal der hellste Wert.
 * (Eine Ziffer, die in einem Bild dunkel ist, leuchtet im nächsten.)
 */
export function mergeMax(imgs) {
  const list = imgs.filter(Boolean);
  if (!list.length) return null;
  const { width: w, height: h } = list[0];
  const out = new Uint8ClampedArray(list[0].data);
  for (let k = 1; k < list.length; k++) {
    const d = list[k].data;
    if (list[k].width !== w || list[k].height !== h) continue;
    for (let i = 0; i < out.length; i++) if (d[i] > out[i]) out[i] = d[i];
  }
  return { data: out, width: w, height: h };
}

// ---------------------------------------------------------------------------------------------------- Hilfen

function components(mask, w, h, { minArea = 1 } = {}) {
  const lab = new Int32Array(w * h).fill(-1), comps = [], stack = [];
  for (let s = 0; s < w * h; s++) {
    if (!mask[s] || lab[s] >= 0) continue;
    const c = { x0: w, y0: h, x1: 0, y1: 0, n: 0, id: comps.length, px: [] };
    lab[s] = c.id; stack.push(s);
    while (stack.length) {
      const p = stack.pop(), x = p % w, y = (p / w) | 0;
      c.n++; c.px.push(p);
      if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      if (x > 0 && mask[p - 1] && lab[p - 1] < 0) { lab[p - 1] = c.id; stack.push(p - 1); }
      if (x < w - 1 && mask[p + 1] && lab[p + 1] < 0) { lab[p + 1] = c.id; stack.push(p + 1); }
      if (y > 0 && mask[p - w] && lab[p - w] < 0) { lab[p - w] = c.id; stack.push(p - w); }
      if (y < h - 1 && mask[p + w] && lab[p + w] < 0) { lab[p + w] = c.id; stack.push(p + w); }
    }
    if (c.n >= minArea) { c.w = c.x1 - c.x0 + 1; c.h = c.y1 - c.y0 + 1; comps.push(c); } else comps.push(null);
  }
  return { comps: comps.filter(Boolean), lab };
}

/** Maske um r Bildpunkte verbreitern (Quadrat, getrennt in x und y). */
function dilate(mask, w, h, r) {
  if (r <= 0) return mask;
  const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    let run = -1;
    for (let x = 0; x < w; x++) if (mask[y * w + x]) run = x; else if (run >= 0 && x - run <= r) tmp[y * w + x] = 1;
    run = -1;
    for (let x = w - 1; x >= 0; x--) { if (mask[y * w + x]) { run = x; tmp[y * w + x] = 1; } else if (run >= 0 && run - x <= r) tmp[y * w + x] = 1; }
  }
  for (let x = 0; x < w; x++) {
    let run = -1;
    for (let y = 0; y < h; y++) if (tmp[y * w + x]) run = y; else if (run >= 0 && y - run <= r) out[y * w + x] = 1;
    run = -1;
    for (let y = h - 1; y >= 0; y--) { if (tmp[y * w + x]) { run = y; out[y * w + x] = 1; } else if (run >= 0 && run - y <= r) out[y * w + x] = 1; }
  }
  return out;
}

function luma(d, i) { return 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; }
const median = (a) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
const colorDist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Farbe als Name (für Anzeige und Prüfung). */
export function colorName([r, g, b]) {
  const v = Math.max(r, g, b), m = Math.min(r, g, b);
  if (v - m < 40) return 'weiß';
  let hue;
  if (v === r) hue = (60 * ((g - b) / (v - m)) + 360) % 360;
  else if (v === g) hue = 60 * ((b - r) / (v - m)) + 120;
  else hue = 60 * ((r - g) / (v - m)) + 240;
  if (hue < 18 || hue >= 330) return 'rot';
  if (hue < 45) return 'orange';
  if (hue < 70) return 'gelb';
  if (hue < 165) return 'grün';
  if (hue < 260) return 'blau';
  return 'lila';
}

// ---------------------------------------------------------------------------------------------------- Tafel im Bild

/**
 * Anzeigetafel im ganzen Bild finden.
 * frames: Bilder { data, width, height } quer durchs Video (gleiche Größe, am besten je Stelle schon mergeMax
 * über 2–4 Bilder), z. B. 16–30 Stück, Breite ~1280–1920.
 * Rückgabe { box: { x, y, w, h } (0..1), score, digits, sicher, kandidaten: [...] } oder null.
 *
 * Merkmale der Tafel: viele kleine Leucht-Flecken in Ziffern-Größe, an fester Stelle, nebeneinander in Reihen,
 * die sich im Lauf des Spiels ändern, auf dunklem Grund. Trikots bewegen sich (selten an derselben Stelle),
 * Notausgang-Schilder und Werbung ändern sich nicht, Lampen sind weiß.
 */
export function findBoard(frames, { T = LIT } = {}) {
  const list = frames.filter((f) => f && f.width === frames[0].width && f.height === frames[0].height);
  const N = list.length;
  if (N < 2) return null;
  const { width: w, height: h } = list[0], n = w * h;
  const masks = list.map((f) => { const L = levelMap(f), m = new Uint8Array(n); for (let p = 0; p < n; p++) m[p] = L[p] >= T ? 1 : 0; return m; });
  const F = new Uint16Array(n);
  for (const m of masks) for (let p = 0; p < n; p++) F[p] += m[p];
  const minF = Math.max(2, Math.ceil(0.1 * N));
  const cand = new Uint8Array(n);
  for (let p = 0; p < n; p++) cand[p] = F[p] >= minF ? 1 : 0;
  const { comps } = components(dilate(cand, w, h, 1), w, h, { minArea: 6 });
  // Ziffern-Flecken: nicht zu groß, eher hoch als breit (zwei Ziffern können verschmelzen), nicht voll ausgefüllt
  const digits = [];
  for (const c of comps) {
    if (c.h < 5 || c.h > h * 0.3 || c.w > c.h * 3.2 || c.w < 2) continue;
    let lit = 0, sumF = 0, var_ = 0;
    const own = c.px.filter((p) => cand[p]);
    for (const p of own) { lit++; sumF += F[p]; }
    const fill = lit / (c.w * c.h);
    if (fill > 0.92) continue;                                         // volle Fläche: Schild, Lampe, Trikot
    // Veränderung: wie oft sich das Leuchtmuster zwischen zwei Bildern deutlich ändert
    for (let k = 1; k < N; k++) {
      let x = 0;
      for (const p of own) if (masks[k][p] !== masks[k - 1][p]) x++;
      if (x > 0.12 * own.length) var_++;
    }
    const pres = sumF / Math.max(1, lit) / N;                         // wie oft die leuchtenden Punkte leuchten
    let r = 0, g = 0, b = 0, cn = 0;
    for (let k = 0; k < N; k += Math.max(1, Math.floor(N / 6))) for (const p of own) if (masks[k][p]) { const i = p * 4; r += list[k].data[i]; g += list[k].data[i + 1]; b += list[k].data[i + 2]; cn++; }
    digits.push({ ...c, px: undefined, own: own.length, fill, change: var_ / (N - 1), pres, rgb: cn ? [r / cn, g / cn, b / cn] : [0, 0, 0] });
  }
  if (!digits.length) return null;
  // Gruppen: Flecken, die nahe beieinander liegen (bis ~6 Ziffernhöhen), mit ähnlicher Größe
  const parent = digits.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < digits.length; i++) for (let j = i + 1; j < digits.length; j++) {
    const a = digits[i], b = digits[j];
    const hh = Math.max(a.h, b.h);
    if (Math.max(a.h, b.h) > 3 * Math.min(a.h, b.h)) continue;
    const dx = Math.max(0, Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1)), dy = Math.max(0, Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1));
    if (dx <= 6 * hh && dy <= 4 * hh) parent[find(i)] = find(j);
  }
  const groups = new Map();
  digits.forEach((d, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(d); });
  // Bild in der Mitte der Reihe (für den Hintergrund)
  const mid = list[N >> 1];
  const cands = [];
  for (const g of groups.values()) {
    const changing = g.filter((d) => d.change >= 0.04);
    if (g.length < 2 && !(g.length === 1 && g[0].w > 1.1 * g[0].h && g[0].change > 0.1)) continue;
    const x0 = Math.min(...g.map((d) => d.x0)), x1 = Math.max(...g.map((d) => d.x1));
    const y0 = Math.min(...g.map((d) => d.y0)), y1 = Math.max(...g.map((d) => d.y1));
    const dh = median(g.map((d) => d.h));
    // dunkler Grund: Helligkeit der nicht leuchtenden Punkte im Bereich
    const lum = [];
    const stepS = Math.max(1, Math.round((x1 - x0) / 40));
    for (let y = y0; y <= y1; y += stepS) for (let x = x0; x <= x1; x += stepS) { const p = y * w + x; if (!cand[p]) lum.push(luma(mid.data, p * 4)); }
    const bg = median(lum);
    const dark = Math.max(0.15, Math.min(1, (150 - bg) / 90));
    // Reihen: Flecken mit ähnlicher Höhe auf gleicher Zeile
    let rowPairs = 0;
    for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
      const a = g[i], b = g[j];
      if (Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0.5 * Math.min(a.h, b.h) && Math.abs(a.h - b.h) < 0.35 * Math.max(a.h, b.h)) rowPairs++;
    }
    const colors = new Set(g.map((d) => colorName(d.rgb)));
    // zu viele Flecken auf großer Fläche = Zuschauer, Werbung, Trikots
    const area = (x1 - x0 + 1) * (y1 - y0 + 1), density = g.length / Math.max(1, area / (dh * dh * 6));
    const crowd = g.length > 40 ? 0.3 : 1;
    const score = (changing.length * 2 + g.length * 0.5 + Math.min(6, rowPairs) * 0.7) * dark * crowd * Math.min(1, 0.4 + density);
    cands.push({ x0, y0, x1, y1, dh, n: g.length, changing: changing.length, bg: Math.round(bg), colors: [...colors], score });
  }
  if (!cands.length) return null;
  cands.sort((a, b) => b.score - a.score);
  const b = cands[0];
  // Rand: die Tafel reicht etwas über die Ziffern hinaus (Beschriftungen, Platz für weitere Ziffern)
  const mx = Math.max(1.2 * b.dh, 0.12 * (b.x1 - b.x0)), my = Math.max(1.0 * b.dh, 0.15 * (b.y1 - b.y0));
  const bx0 = Math.max(0, b.x0 - mx), by0 = Math.max(0, b.y0 - my), bx1 = Math.min(w, b.x1 + 1 + mx), by1 = Math.min(h, b.y1 + 1 + my);
  const second = cands[1]?.score || 0;
  return {
    box: { x: bx0 / w, y: by0 / h, w: (bx1 - bx0) / w, h: (by1 - by0) / h },
    score: b.score, digits: b.n, changing: b.changing, bg: b.bg, colors: b.colors,
    sicher: b.changing >= 2 && b.score > 2 * second,
    kandidaten: cands.slice(0, 5).map((c) => ({ x: c.x0 / w, y: c.y0 / h, w: (c.x1 - c.x0 + 1) / w, h: (c.y1 - c.y0 + 1) / h, score: +c.score.toFixed(2), n: c.n, changing: c.changing, bg: c.bg })),
  };
}

// ---------------------------------------------------------------------------------------------------- Zahlen auf der Tafel

/**
 * Zahlen auf der Tafel finden.
 * imgs: Bilder der Tafel (gleicher Ausschnitt, gleiche Größe), quer durchs Video, je Stelle mit mergeMax über
 * mehrere Bilder (flackerfest). Ziffern sollten mindestens ~14 Bildpunkte hoch sein.
 * Rückgabe { w, h, numbers: [{ x0, y0, x1, y1, dh, cells: [{ x0, x1, y0, y1 }], slant, rgb, farbe, colon, change, static }] }.
 */
export function analyzeBoard(imgs, { T = LIT } = {}) {
  const list = imgs.filter((f) => f && f.width === imgs[0].width && f.height === imgs[0].height);
  const N = list.length;
  if (!N) return null;
  const { width: w, height: h } = list[0], n = w * h;
  const Ls = list.map(boardLevelMap);
  const U = new Uint16Array(n);
  for (const L of Ls) for (let p = 0; p < n; p++) if (L[p] >= T) U[p]++;
  const union = new Uint8Array(n);
  for (let p = 0; p < n; p++) union[p] = U[p] ? 1 : 0;
  // Hellster Lese-Wert je Bildpunkt über alle Bilder (Kern der Ziffern heller als ihr Schein)
  const A = new Uint8Array(n);
  for (const img of list) { const R = readLevelMap(img); for (let p = 0; p < n; p++) if (R[p] > A[p]) A[p] = R[p]; }
  // Weiß und farbig getrennt behandeln (weiße Fensterknöpfe/Lampen neben roten Ziffern verfälschen sonst deren Kern)
  const isWhite = new Uint8Array(n);
  for (let k = 0; k < N; k++) { const d = list[k].data; for (let p = 0; p < n; p++) if (!isWhite[p] && Ls[k][p] >= T && whiteOf(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]) >= T && levelOf(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]) < T) isWhite[p] = 1; }
  // 1. Leucht-Flecken; darin nur der helle Kern (Schein/Überstrahlung verbindet sonst Nachbarziffern)
  const core = new Uint8Array(n);
  for (const white of [0, 1]) {
    const um = new Uint8Array(n);
    for (let p = 0; p < n; p++) um[p] = union[p] && isWhite[p] === white ? 1 : 0;
    const { comps: blobs } = components(dilate(um, w, h, 1), w, h, { minArea: 6 });
    for (const c of blobs) {
      const own = c.px.filter((p) => um[p]);
      const vals = own.map((p) => A[p]).sort((a, b) => a - b);
      const peak = vals[Math.floor(vals.length * 0.92)] || 0;
      const th = Math.max(T * 0.6, 0.7 * peak);
      for (const p of c.px) if (A[p] >= th && (um[p] || !union[p])) core[p] = 1;
    }
  }
  const raw = components(core, w, h, { minArea: 3 }).comps;
  // 2. Kern-Stücke einer Ziffer zusammenfassen: sie überlappen sich in x (Segmente übereinander)
  const pieces = raw.map((c) => ({ x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1, own: c.px, weiss: c.px.filter((p) => isWhite[p]).length * 2 > c.px.length }));
  for (let merged = true; merged;) {
    merged = false;
    for (let i = 0; i < pieces.length && !merged; i++) for (let j = i + 1; j < pieces.length; j++) {
      const a = pieces[i], b = pieces[j];
      if (a.weiss !== b.weiss) continue;                               // weiß und farbig nie zusammen
      const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) + 1, oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) + 1;
      const minW = Math.min(a.x1 - a.x0 + 1, b.x1 - b.x0 + 1);
      const gapY = Math.max(0, -oy), hh = Math.max(a.y1 - a.y0 + 1, b.y1 - b.y0 + 1);
      if (ox >= 0.4 * minW && gapY <= 0.35 * hh) {
        pieces[i] = { x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1), own: a.own.concat(b.own), weiss: a.weiss };
        pieces.splice(j, 1); merged = true; break;
      }
    }
  }
  // zu breite Stücke (zwei Ziffern oder Ziffer + Punkt durch Schein verbunden) an der dünnsten Spalte teilen
  const split = (q, depth = 0) => {
    const W = q.x1 - q.x0 + 1, H = q.y1 - q.y0 + 1;
    if (W <= 0.85 * H || depth > 3) return [q];
    const cols = new Array(W).fill(0);
    for (const p of q.own) cols[(p % w) - q.x0]++;
    const mx = Math.max(...cols);
    let bi = -1;
    for (let i = Math.floor(W * 0.25); i <= Math.ceil(W * 0.8); i++) if (cols[i] <= 0.35 * mx && (bi < 0 || cols[i] < cols[bi])) bi = i;
    if (bi < 0) return [q];
    const cut = q.x0 + bi;
    const L1 = q.own.filter((p) => p % w < cut), R1 = q.own.filter((p) => p % w > cut);
    const box = (own) => { let x0 = w, y0 = h, x1 = 0, y1 = 0; for (const p of own) { const x = p % w, y = (p / w) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return { x0, y0, x1, y1, own, weiss: q.weiss }; };
    return [L1, R1].filter((o) => o.length).flatMap((o) => split(box(o), depth + 1));
  };
  const parts = [];
  for (const q of pieces.flatMap((x) => split(x))) {
    const c = { x0: q.x0, y0: q.y0, x1: q.x1, y1: q.y1, w: q.x1 - q.x0 + 1, h: q.y1 - q.y0 + 1, own: q.own };
    if (c.h < 3 || c.w > 2.5 * c.h + 4) continue;
    const own = c.own;
    // Farbe und Veränderung
    let rr = 0, gg = 0, bb = 0, cn = 0, ch = 0;
    for (let k = 0; k < N; k++) {
      let x = 0;
      for (const p of own) {
        const on = Ls[k][p] >= T;
        if (on) { const i = p * 4; rr += list[k].data[i]; gg += list[k].data[i + 1]; bb += list[k].data[i + 2]; cn++; }
        if (k > 0 && on !== (Ls[k - 1][p] >= T)) x++;
      }
      if (k > 0 && x > 0.1 * own.length) ch++;
    }
    c.rgb = cn ? [rr / cn, gg / cn, bb / cn] : [0, 0, 0];
    c.change = N > 1 ? ch / (N - 1) : 0;
    parts.push(c);
  }
  if (!parts.length) return { w, h, numbers: [] };
  const hs = parts.map((c) => c.h).sort((a, b) => b - a);
  const dh0 = hs[Math.min(hs.length - 1, Math.floor(hs.length / 3))];
  // 3. Ziffern (groß) und Punkte (klein, Doppelpunkt der Uhr) trennen; Ziffern zu Zahlen gruppieren
  const big = parts.filter((c) => c.h >= 0.45 * dh0 || (c.h >= 0.06 * h && c.h > 2.2 * c.w));
  const small = parts.filter((c) => !big.includes(c));
  big.sort((a, b) => a.x0 - b.x0);
  const used = new Set(), numbers = [];
  for (const d of big) {
    if (used.has(d)) continue;
    const g = [d]; used.add(d);
    for (let grew = true; grew;) {
      grew = false;
      for (const e of big) {
        if (used.has(e)) continue;
        const last = g[g.length - 1];
        const ov = Math.min(last.y1, e.y1) - Math.max(last.y0, e.y0);
        const hh = Math.max(last.h, e.h);
        const gap = e.x0 - last.x1;
        // Lücke: normal < 0,9 Ziffernhöhen; mit Doppelpunkt dazwischen etwas mehr
        const colonBetween = small.some((s) => s.x0 >= last.x1 - 1 && s.x1 <= e.x0 + 1 && s.y0 >= Math.min(last.y0, e.y0) - 2 && s.y1 <= Math.max(last.y1, e.y1) + 2 && colorDist(s.rgb, last.rgb) < 120);
        if (ov > 0.6 * Math.min(last.h, e.h) && Math.abs(last.h - e.h) < 0.3 * hh && gap > -0.2 * hh && gap < (colonBetween ? 1.3 : 0.75) * hh && colorDist(last.rgb, e.rgb) < 110) {
          g.push(e); used.add(e); grew = true;
        }
      }
    }
    const x0 = Math.min(...g.map((q) => q.x0)), x1 = Math.max(...g.map((q) => q.x1));
    const y0 = Math.min(...g.map((q) => q.y0)), y1 = Math.max(...g.map((q) => q.y1));
    const dh = y1 - y0 + 1;
    // Ziffernbreite: breiteste „normale“ Ziffer (eine „1“ ist schmal und steht rechts in ihrem Platz)
    const wide = g.filter((q) => q.w >= 0.4 * q.h);
    let dw = wide.length ? Math.max(...wide.map((q) => q.w)) : Math.round(0.55 * dh);
    // zwei verschmolzene Ziffern (selten): teilen
    const cells = [];
    for (const q of g) {
      const k = q.w > 1.55 * dw && wide.length > 1 ? Math.round(q.w / dw) : 1;
      if (k > 1) { const cw = q.w / k; for (let i = 0; i < k; i++) cells.push({ x0: q.x0 + i * cw, x1: q.x0 + (i + 1) * cw - 1, y0, y1 }); }
      else if (q.w < 0.6 * dw && wide.length) cells.push({ x0: q.x1 - dw + 1, x1: q.x1, y0, y1, eins: true });
      else if (!wide.length && q.w < 0.4 * q.h) {
        // nur eine „1“ gesehen (z. B. immer 1. Viertel): Ziffer ist etwas höher (ohne oberen/unteren Balken) und breiter
        const ey = Math.round(0.07 * q.h);
        cells.push({ x0: q.x1 - Math.round(0.62 * (q.h + 2 * ey)) + 1, x1: q.x1, y0: y0 - ey, y1: y1 + ey, eins: true });
      } else cells.push({ x0: q.x0, x1: q.x1, y0, y1 });
    }
    if (!wide.length) dw = Math.round(0.55 * dh);
    for (const c of cells) { c.x0 = Math.max(0, c.x0); c.y0 = Math.max(0, c.y0); c.x1 = Math.min(w - 1, c.x1); c.y1 = Math.min(h - 1, c.y1); }
    // Höhe der Zahl aus den Plätzen (eine einzelne „1“ wurde oben erweitert)
    const cy0 = Math.min(...cells.map((c) => c.y0)), cy1 = Math.max(...cells.map((c) => c.y1));
    const colon = small.some((s) => s.x0 >= x0 && s.x1 <= x1 && colorDist(s.rgb, g[0].rgb) < 120 && s.y0 >= y0 - 2 && s.y1 <= y1 + 2);
    const change = g.reduce((s, q) => s + q.change * q.own.length, 0) / Math.max(1, g.reduce((s, q) => s + q.own.length, 0));
    numbers.push({
      x0: Math.min(x0, ...cells.map((c) => c.x0)), y0: cy0, x1, y1: cy1, dh: cy1 - cy0 + 1, dw, cells, colon, rgb: g[0].rgb.map(Math.round), farbe: colorName(g[0].rgb),
      change: +change.toFixed(3), static: change < 0.02,
      slant: estimateSlant(core, w, cells),
    });
  }
  // sehr kleine Zahlen (Reste, Spiegelungen) weg; was am Rand des Ausschnitts klebt, ist keine Ziffer der Tafel
  // (Rahmen, Wand, Fensterkante) – die Tafel-Box hat immer etwas Rand
  const maxDh = Math.max(0, ...numbers.map((q) => q.dh));
  const edge = (q) => q.x0 <= 1 || q.y0 <= 1 || q.x1 >= w - 2 || q.y1 >= h - 2;
  return { w, h, dh: dh0, numbers: numbers.filter((q) => q.dh >= 0.3 * maxDh && !edge(q)) };
}

/** Neigung der Ziffern (Kursiv): Verschiebung in x je Bildpunkt nach oben, aus linker und rechter Kante. */
function estimateSlant(mask, w, cells) {
  const ks = [];
  for (const c of cells) {
    if (c.eins) continue;
    const x0 = Math.round(c.x0), x1 = Math.round(c.x1), y0 = Math.round(c.y0), y1 = Math.round(c.y1), H = y1 - y0 + 1;
    const edge = (ya, yb, left) => {
      const xs = [];
      for (let y = ya; y <= yb; y++) {
        if (left) { for (let x = x0; x <= x1; x++) if (mask[y * w + x]) { xs.push(x); break; } }
        else for (let x = x1; x >= x0; x--) if (mask[y * w + x]) { xs.push(x); break; }
      }
      return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
    };
    for (const left of [true, false]) {
      const top = edge(y0 + Math.round(0.15 * H), y0 + Math.round(0.35 * H), left), bot = edge(y0 + Math.round(0.65 * H), y0 + Math.round(0.85 * H), left);
      if (top === null || bot === null) continue;
      const k = (top - bot) / (0.5 * H);
      if (Math.abs(k) <= 0.3) ks.push(k);
    }
  }
  const k = median(ks);
  return Math.max(0, Math.min(0.3, +k.toFixed(3) || 0));
}

// ---------------------------------------------------------------------------------------------------- 7 Segmente lesen

// Segmente a (oben), b (oben rechts), c (unten rechts), d (unten), e (unten links), f (oben links), g (Mitte)
// Prüfflächen in Ziffern-Koordinaten (u quer 0..1, v nach unten 0..1)
const SEG = [
  [0.25, 0.75, 0.0, 0.14], [0.70, 1.0, 0.12, 0.42], [0.70, 1.0, 0.58, 0.88], [0.25, 0.75, 0.86, 1.0],
  [0.0, 0.30, 0.58, 0.88], [0.0, 0.30, 0.12, 0.42], [0.25, 0.75, 0.43, 0.57],
];
// Muster je Ziffer (mehrere Schreibweisen für 6, 7, 9)
const PATTERNS = [
  ['0', 'abcdef'], ['1', 'bc'], ['2', 'abdeg'], ['3', 'abcdg'], ['4', 'bcfg'], ['5', 'acdfg'], ['6', 'acdefg'], ['6', 'cdefg'],
  ['7', 'abc'], ['7', 'abcf'], ['8', 'abcdefg'], ['9', 'abcdfg'], ['9', 'abcfg'], ['x', ''],
].map(([ch, s]) => ({ ch, bits: [...'abcdefg'].map((c) => (s.includes(c) ? 1 : 0)) }));

/** Mittelwert der hellsten Hälfte der Leuchtstärke in einer Prüffläche (u/v in Ziffern-Koordinaten, schräg). */
function areaLevel(L, w, h, cell, slant, u0, u1, v0, v1, frac = 0.5) {
  const cw = cell.x1 - cell.x0 + 1, ch = cell.y1 - cell.y0 + 1, yc = cell.y0 + ch / 2;
  const ya = Math.max(0, Math.round(cell.y0 + v0 * ch)), yb = Math.min(h - 1, Math.round(cell.y0 + v1 * ch - 1));
  const vals = [];
  for (let y = ya; y <= Math.max(ya, yb); y++) {
    const dx = slant * (yc - y);
    const xa = Math.max(0, Math.round(cell.x0 + u0 * cw + dx)), xb = Math.min(w - 1, Math.round(cell.x0 + u1 * cw - 1 + dx));
    for (let x = xa; x <= Math.max(xa, xb); x++) vals.push(L[y * w + x]);
  }
  if (!vals.length) return 0;
  vals.sort((a, b) => b - a);
  const k = Math.max(1, Math.ceil(vals.length * frac));
  let s = 0;
  for (let i = 0; i < k; i++) s += vals[i];
  return s / k;
}

/**
 * Profil einer Ziffer: je Zeile (v = 0..1) ein Wert aus den Spalten u0..u1 (schräg verschoben), mode 'min' oder 'max'.
 */
function rowProfile(L, w, h, cell, slant, u0, u1, mode) {
  const cw = cell.x1 - cell.x0 + 1, ch = cell.y1 - cell.y0 + 1, yc = cell.y0 + ch / 2;
  const ya = Math.max(0, Math.round(cell.y0)), yb = Math.min(h - 1, Math.round(cell.y1));
  const out = [];
  for (let y = ya; y <= yb; y++) {
    const dx = slant * (yc - y);
    const xa = Math.max(0, Math.round(cell.x0 + u0 * cw + dx)), xb = Math.min(w - 1, Math.round(cell.x0 + u1 * cw - 1 + dx));
    let v = mode === 'min' ? 255 : 0;
    for (let x = xa; x <= Math.max(xa, xb); x++) { const q = L[y * w + x]; if (mode === 'min' ? q < v : q > v) v = q; }
    out.push(v);
  }
  return out;
}
const pmax = (p, a, b) => { let m = 0; const i0 = Math.floor(a * (p.length - 1)), i1 = Math.ceil(b * (p.length - 1)); for (let i = i0; i <= i1; i++) if (p[i] > m) m = p[i]; return m; };
const pmin = (p, a, b) => { let m = 255; const i0 = Math.floor(a * (p.length - 1)), i1 = Math.ceil(b * (p.length - 1)); for (let i = i0; i <= i1; i++) if (p[i] < m) m = p[i]; return m; };
const pmean = (p, a, b) => { let s = 0, k = 0; const i0 = Math.floor(a * (p.length - 1)), i1 = Math.ceil(b * (p.length - 1)); for (let i = i0; i <= i1; i++) { s += p[i]; k++; } return k ? s / k : 0; };

/**
 * Segment-Stärken einer Ziffer (0..1 je Segment a–g). L = Leuchtstärke, Zelle in Bildpunkten, on = Leuchtstärke „an“.
 * Über Profile statt fester Prüfflächen, damit dicke, überstrahlte und leicht verschobene Ziffern gehen:
 *  - Mittelspalte (je Zeile das Minimum): waagrechte Balken a/g/d sind Spitzen, die „Löcher“ der Ziffer Täler.
 *  - linke/rechte Spalte (je Zeile das Maximum): senkrechte Balken f/e bzw. b/c.
 * Ein Segment zählt nur so weit, wie es heller ist als das Loch daneben (Schein füllt sonst eine 0 zur 8 auf).
 */
export function segmentLevels(L, w, h, cell, slant = 0, on = 200) {
  const C = rowProfile(L, w, h, cell, slant, 0.38, 0.62, 'min');
  const Lf = rowProfile(L, w, h, cell, slant, 0.0, 0.34, 'max');
  const R = rowProfile(L, w, h, cell, slant, 0.66, 1.0, 'max');
  const a = pmax(C, 0, 0.2), g = pmax(C, 0.38, 0.62), d = pmax(C, 0.8, 1);
  const holeT = pmin(C, 0.15, 0.48), holeB = pmin(C, 0.52, 0.85);
  // senkrechte Balken: durchgehend hell in der Mitte der Hälfte (nicht nur Schein von den Enden der Querbalken)
  const f = pmin(Lf, 0.2, 0.38), e = pmin(Lf, 0.62, 0.8), b = pmin(R, 0.2, 0.38), c = pmin(R, 0.62, 0.8);
  const S = (v, base) => {
    const raw = v / Math.max(1, on);
    const bb = Math.min(base, 0.85 * on);
    const con = (v - bb) / Math.max(25, on - bb);
    return Math.max(0, Math.min(1.2, Math.min(raw, con * 1.15)));
  };
  const hole = Math.min(holeT, holeB);
  // Reihenfolge a b c d e f g
  return [S(a, holeT), S(b, holeT), S(c, holeB), S(d, holeB), S(e, holeB), S(f, holeT), S(g, Math.max(holeT, holeB) * 0.5 + hole * 0.5)];
}

/** Wie klar passt die Ziffer zu einem Muster? (1 = Segmente eindeutig an/aus, 0 = alles halb) */
function segFit(seg) {
  let best = Infinity;
  for (const p of PATTERNS) {
    let c = 0;
    for (let i = 0; i < 7; i++) { const v = Math.min(1, seg[i]); c += p.bits[i] ? (1 - v) * (1 - v) : v * v; }
    if (c < best) best = c;
  }
  // „leer“ zählt weniger als eine klare Ziffer (sonst gewinnt eine Lage neben der Ziffer)
  const lit = seg.reduce((a, b) => a + Math.min(1, b), 0);
  return 1 - best / 1.5 + (lit > 1.5 ? 0.15 : 0);
}

/** Wahrscheinlichkeiten 0–9 und leer (Reihenfolge wie net.js LABELS) aus Segment-Stärken. */
export function digitProbs(seg, tau = 0.12) {
  const cost = {};
  for (const p of PATTERNS) {
    let c = 0;
    for (let i = 0; i < 7; i++) { const v = Math.min(1, seg[i]); c += p.bits[i] ? (1 - v) * (1 - v) : v * v; }
    if (cost[p.ch] === undefined || c < cost[p.ch]) cost[p.ch] = c;
  }
  const raw = LABELS.map((ch) => Math.exp(-(cost[ch] ?? 9) / tau));
  const s = raw.reduce((a, b) => a + b, 0) || 1;
  return raw.map((v) => v / s);
}

/**
 * Eine Zahl lesen. img = Ausschnitt (Feld), geo = { cells: [[u0, u1, v0, v1]] (relativ zum Ausschnitt), slant, on }.
 * Rückgabe wie net.js readSlots: { text, ok, conf, digits, value, raw, nll }.
 */
export function readLed(img, geo, { L = null } = {}) {
  const { width: w, height: h } = img;
  const lv = L || readLevelMap(img);
  // Bezug „Segment an“: aus der Einrichtung (geo.on, 0..255) – aber nie weit über dem hellsten Punkt dieses Bilds,
  // damit eine insgesamt dunklere Aufnahme (Belichtung) noch gelesen wird
  let peak = 0;
  for (const [u0, u1, v0, v1] of geo.cells) {
    for (let y = Math.max(0, Math.floor(v0 * h)); y < Math.min(h, Math.ceil(v1 * h)); y++) for (let x = Math.max(0, Math.floor(u0 * w)); x < Math.min(w, Math.ceil(u1 * w)); x++) if (lv[y * w + x] > peak) peak = lv[y * w + x];
  }
  // Bezug „Segment an“: der hellste Punkt dieses Bilds (Belichtung schwankt); ist alles dunkel (Tafel aus,
  // leere Stellen), nicht unter die Hälfte des Werts aus der Einrichtung – sonst würde Rauschen zur Ziffer
  const on = Math.max(60, peak * 0.95, 0.5 * (geo.on || 200));
  const readAt = (dx, dy) => geo.cells.map(([u0, u1, v0, v1]) => {
    const cw = (u1 - u0) * w, ch = (v1 - v0) * h;
    const cell = { x0: u0 * w + dx * cw, x1: u1 * w - 1 + dx * cw, y0: v0 * h + dy * ch, y1: v1 * h - 1 + dy * ch };
    const seg = segmentLevels(lv, w, h, cell, geo.slant || 0, on);
    const probs = digitProbs(seg);
    let bi = 0;
    for (let i = 1; i < probs.length; i++) if (probs[i] > probs[bi]) bi = i;
    return { ch: LABELS[bi], p: probs[bi], probs, seg: seg.map((v) => +v.toFixed(2)), box: cell, fit: segFit(seg) };
  });
  // Kleine Verschiebung (Wackeln, ungenaue Einrichtung): die Lage nehmen, bei der die Segmente am klarsten an/aus sind
  let digits = readAt(0, 0), best = digits.reduce((s, d) => s + d.fit, 0), shift = [0, 0];
  if (geo.suchen !== false) {
    for (const dx of [-0.16, -0.08, 0.08, 0.16]) for (const dy of [-0.05, 0, 0.05]) {
      const d = readAt(dx, dy), sc = d.reduce((s, q) => s + q.fit, 0);
      if (sc > best + 0.05 * geo.cells.length) { best = sc; digits = d; shift = [dx, dy]; }
    }
  }
  let text = '', bad = false, started = false;
  for (const d of digits) {
    if (d.ch === 'x') { if (started) bad = true; continue; }
    started = true; text += d.ch;
  }
  const conf = digits.reduce((m, d) => Math.min(m, d.p), 1);
  let nll = '';
  for (const d of digits) for (let i = 0; i < 11; i++) nll += Math.min(35, Math.round(-Math.log(Math.max(d.probs[i], 1e-12)) / 0.35)).toString(36);
  return {
    text, ok: !!text && !bad && conf >= 0.5, conf, digits, value: text && !bad ? parseInt(text, 10) : null,
    raw: digits.map((d) => d.ch).join(''), nll, net: true, led: true, empty: !text && digits.every((d) => d.ch === 'x'), shift,
  };
}

/** Ergebnis wie readSlots aus Wahrscheinlichkeiten je Ziffernplatz bauen. */
export function resultFromProbs(list, extra = {}) {
  const digits = list.map((probs) => {
    let bi = 0;
    for (let i = 1; i < probs.length; i++) if (probs[i] > probs[bi]) bi = i;
    return { ch: LABELS[bi], p: probs[bi], probs };
  });
  let text = '', bad = false, started = false;
  for (const d of digits) {
    if (d.ch === 'x') { if (started) bad = true; continue; }
    started = true; text += d.ch;
  }
  const conf = digits.reduce((m, d) => Math.min(m, d.p), 1);
  let nll = '';
  for (const d of digits) for (let i = 0; i < 11; i++) nll += Math.min(35, Math.round(-Math.log(Math.max(d.probs[i], 1e-12)) / 0.35)).toString(36);
  return { text, ok: !!text && !bad && conf >= 0.5, conf, digits, value: text && !bad ? parseInt(text, 10) : null, raw: digits.map((d) => d.ch).join(''), nll, net: true, ...extra };
}

/**
 * Zwei Leser zusammen (gleiche Ziffernplätze): je Platz Wahrscheinlichkeiten multiplizieren (gewichtet).
 * Sind beide sicher und einig → sehr sicher; ist einer unsicher, entscheidet der andere.
 */
export function fuseReads(a, b, wa = 0.5) {
  if (!a?.digits?.length) return b;
  if (!b?.digits?.length || a.digits.length !== b.digits.length) return a;
  const list = a.digits.map((d, i) => {
    const pa = d.probs, pb = b.digits[i].probs;
    const q = pa.map((v, k) => Math.exp(wa * Math.log(Math.max(v, 1e-9)) + (1 - wa) * Math.log(Math.max(pb[k], 1e-9))));
    const s = q.reduce((x, y) => x + y, 0) || 1;
    return q.map((v) => v / s);
  });
  return resultFromProbs(list, { led: true, fused: true, shift: b.shift || a.shift });
}

// ---------------------------------------------------------------------------------------------------- Rollen

/**
 * Feldbox (Bildpunkte im Tafelbild) und LED-Geometrie für eine Zahl. extra = zusätzliche Ziffernplätze links
 * (Zehner bei bisher einstelligen Punkten, Minuten-Zehner der Uhr).
 */
export function numberGeometry(num, { extra = 0, w, h, on = 200 } = {}) {
  const pitch = num.cells.length > 1 ? (num.cells[num.cells.length - 1].x0 - num.cells[0].x0) / (num.cells.length - 1) : num.dw * 1.3;
  const cells = [...num.cells];
  for (let i = 0; i < extra; i++) { const c = cells[0]; cells.unshift({ x0: c.x0 - pitch, x1: c.x1 - pitch, y0: c.y0, y1: c.y1 }); }
  const padX = 0.18 * num.dh, padY = 0.15 * num.dh;
  const fx0 = Math.max(0, Math.min(...cells.map((c) => c.x0)) - padX), fx1 = Math.min(w, Math.max(...cells.map((c) => c.x1)) + 1 + padX);
  const fy0 = Math.max(0, num.y0 - padY), fy1 = Math.min(h, num.y1 + 1 + padY);
  const fw = fx1 - fx0, fh = fy1 - fy0;
  const r = (v) => +v.toFixed(4);
  return {
    box: { x0: fx0, y0: fy0, x1: fx1, y1: fy1 },
    geo: { cells: cells.map((c) => [r((c.x0 - fx0) / fw), r((c.x1 + 1 - fx0) / fw), r((c.y0 - fy0) / fh), r((c.y1 + 1 - fy0) / fh)]), slant: num.slant || 0, on: Math.round(on) },
  };
}

/** Lese-Helligkeit „Segment an“ einer Zahl: hoher Wert der hellen Punkte über alle Bilder. */
function onLevelOf(Rs, w, num) {
  const vals = [];
  let mx = 0;
  for (const R of Rs) for (let y = Math.round(num.y0); y <= num.y1; y++) for (let x = Math.round(num.x0); x <= num.x1; x++) { const v = R[y * w + x]; if (v > mx) mx = v; }
  for (const R of Rs) for (let y = Math.round(num.y0); y <= num.y1; y++) for (let x = Math.round(num.x0); x <= num.x1; x++) { const v = R[y * w + x]; if (v >= 0.5 * mx) vals.push(v); }
  if (!vals.length) return 200;
  vals.sort((a, b) => a - b);
  return vals[Math.floor(vals.length * 0.7)];
}

/** Uhrzeit-Text „x915“ / „1000“ / „552x“ → Sekunden Restzeit (oder null). */
export function clockSeconds(raw) {
  if (!raw) return null;
  const s = raw.replace(/x/g, '');
  if (!/^\d{1,4}$/.test(s)) return null;
  if (raw.length === 4 && raw.endsWith('x') && s.length === 3) return Number(s.slice(0, 2)) + Number(s[2]) / 10;   // 55.2
  if (s.length <= 2) return Number(s);
  const mm = Number(s.slice(0, s.length - 2)), ss = Number(s.slice(-2));
  return ss < 60 ? mm * 60 + ss : null;
}

/**
 * Felder automatisch zuordnen.
 * imgs: Tafelbilder (je Stelle mergeMax), zeiten: Videozeit je Bild (aufsteigend).
 * Rückgabe { fields: { home, away, clock, period, foulsHome, foulsAway } (Bildpunkte im Tafelbild + geo),
 *            numbers, reads, gruende }.
 */
export function autoAssign(imgs, zeiten = null, { T = LIT, tune = true } = {}) {
  const an = analyzeBoard(imgs, { T });
  if (!an || !an.numbers.length) return { fields: {}, numbers: [], gruende: ['Keine leuchtenden Ziffern gefunden.'] };
  const { w, h } = an;
  const Rs = imgs.map(readLevelMap);
  const times = zeiten || imgs.map((_, i) => i);
  // jede Zahl in jedem Bild lesen (Ziffernplätze wie gefunden, ohne Zusatzplätze)
  for (const num of an.numbers) {
    num.on = onLevelOf(Rs, w, num);
    const { box, geo } = numberGeometry(num, { w, h, on: num.on });
    const lay = layoutFromGeo(geo);
    num.reads = imgs.map((img, k) => {
      const sub = crop(img, box), Lsub = cropL(Rs[k], w, box);
      // beide Leser, der sicherere zählt (Segmente: scharfe kleine Ziffern; Netz: unscharfe, überstrahlte)
      const a = readLed(sub, geo, { L: Lsub }), b = readSlots(prepare(sub), lay);
      const r = b.conf > a.conf ? b : a;
      return { t: times[k], raw: r.raw, text: r.text, value: r.ok ? r.value : null, ok: r.ok, conf: r.conf };
    });
    const vals = num.reads.map((x) => x.value).filter((v) => v !== null);
    num.distinct = new Set(num.reads.map((x) => x.raw)).size;
    num.maxVal = vals.length ? Math.max(...vals) : null;
    // Wie oft ändert sich der Wert zwischen zwei Stellen?
    let ch = 0;
    for (let k = 1; k < num.reads.length; k++) if (num.reads[k].raw !== num.reads[k - 1].raw) ch++;
    num.wechsel = num.reads.length > 1 ? ch / (num.reads.length - 1) : 0;
    // Punkte steigen: Anteil der Schritte, in denen der Wert fällt
    let down = 0, steps = 0, last = null;
    for (const x of num.reads) { if (x.value === null) continue; if (last !== null) { steps++; if (x.value < last) down++; } last = x.value; }
    num.faellt = steps ? down / steps : 0;
    num.lesbar = num.reads.filter((x) => x.ok).length / Math.max(1, num.reads.length);
    num.cx = (num.x0 + num.x1) / 2 / w; num.cy = (num.y0 + num.y1) / 2 / h;
  }
  const nums = an.numbers.filter((q) => !q.static || q.cells.length >= 1);
  const gruende = [];
  // ---- Uhr: Doppelpunkt oder 3–4 Ziffern, ändert sich am häufigsten, Werte sind Uhrzeiten
  // Regel: die Uhr zeigt nie mehr als 10:00 (4 × 10 Minuten)
  const clockScore = (q) => {
    const sek = q.reads.map((x) => clockSeconds(x.raw));
    const okClock = regelTreue('clock', sek);
    const zuHoch = sek.filter((v) => v !== null && v > REGELN.viertelSek).length / Math.max(1, sek.length);
    return q.wechsel * 2 + (q.colon ? 1 : 0) + (q.cells.length >= 3 ? 0.8 : q.cells.length === 2 ? 0.2 : -1) + okClock * 0.8 - zuHoch * 2;
  };
  // ---- Punkte: Paar links/rechts auf gleicher Höhe, gleiche Farbe und Größe, steigen
  let best = null;
  for (const a of nums) for (const b of nums) {
    if (a === b || a.cx >= b.cx) continue;
    if (Math.abs(a.cy - b.cy) > 0.15 || Math.abs(a.dh - b.dh) > 0.3 * Math.max(a.dh, b.dh) || colorDist(a.rgb, b.rgb) > 120) continue;
    if (a.colon || b.colon) continue;
    const size = (a.dh + b.dh) / 2 / Math.max(...nums.map((q) => q.dh));
    // Punkte fallen nie (einzelne Fehllesungen schon) – zählt nur, soweit die Ablesungen sicher sind
    const steigt = 1 - (a.faellt + b.faellt) * 2 * Math.min(a.lesbar, b.lesbar);
    const digits = Math.max(a.cells.length, b.cells.length);
    const breite = digits >= 2 ? 1 : 0.3;
    const sym = 1 - Math.abs((a.cx + b.cx) / 2 - 0.5);
    const score = size * 3 + steigt + breite + sym + (b.cx - a.cx) - (a.cy + b.cy) * 0.3 - (a.cells.length > 3 || b.cells.length > 3 ? 2 : 0);
    if (!best || score > best.score) best = { a, b, score };
  }
  const home = best?.a || null, away = best?.b || null;
  if (!home) gruende.push('Kein Paar für Heim/Gast gefunden.');
  const rest = nums.filter((q) => q !== home && q !== away);
  const clock = rest.filter((q) => q.cells.length >= 2 || q.colon).sort((p, q) => clockScore(q) - clockScore(p))[0] || null;
  const rest2 = rest.filter((q) => q !== clock);
  // ---- Teamfouls: weiteres Paar links/rechts, 1 (selten 2) Ziffern, kleine Werte
  let fouls = null;
  for (const a of rest2) for (const b of rest2) {
    if (a === b || a.cx >= b.cx || a.cells.length > 2 || b.cells.length > 2) continue;
    if (Math.abs(a.cy - b.cy) > 0.15 || Math.abs(a.dh - b.dh) > 0.35 * Math.max(a.dh, b.dh) || colorDist(a.rgb, b.rgb) > 120) continue;
    // Regel: Teamfouls zeigen 0–5
    const fm = Math.max(a.maxVal ?? 0, b.maxVal ?? 0);
    const small = fm <= REGELN.foulsMax ? 1 : fm <= 9 ? 0.3 : 0;
    const score = small + (b.cx - a.cx) + (1 - Math.abs((a.cx + b.cx) / 2 - 0.5));
    if (!fouls || score > fouls.score) fouls = { a, b, score };
  }
  const rest3 = rest2.filter((q) => q !== fouls?.a && q !== fouls?.b);
  // ---- Viertel: einzelne Ziffer 1–4, ändert sich selten
  // Regel: das Viertel zeigt 1–4 und wird nie kleiner
  const periodScore = (q) => (q.cells.length === 1 ? 1 : -1) + regelTreue('period', q.reads.map((x) => x.value)) * 1.5 - q.wechsel * 2;
  const period = rest3.sort((p, q) => periodScore(q) - periodScore(p))[0] || null;
  if (clock && clockScore(clock) < 1.2) gruende.push('Uhr unsicher (ändert sich selten oder liest sich nicht wie eine Uhrzeit).');
  // ---- Felder mit Zusatzplätzen
  const out = {};
  const put = (key, num) => {
    const f = fieldFor(key, num, w, h);
    if (!f) return;
    if (tune) { const t = tuneField(key, imgs, f); f.leser = t.leser; f.layout = t.layout; f.punkte = t.alle; }
    out[key] = f;
  };
  put('home', home);
  put('away', away);
  put('clock', clock);
  put('period', period);
  put('foulsHome', fouls?.a);
  put('foulsAway', fouls?.b);
  const wahl = { home, away, clock, period, foulsHome: fouls?.a || null, foulsAway: fouls?.b || null };
  return { fields: out, numbers: an.numbers, wahl, w, h, gruende };
}

/** Zusatzplätze je Rolle: Punkte mindestens 2 Stellen, Uhr 4 Stellen. */
export function extraFor(key, num) {
  if (!num) return 0;
  if (key === 'home' || key === 'away') return num.cells.length < 2 ? 1 : 0;
  if (key === 'clock') return Math.max(0, 4 - num.cells.length);
  return 0;
}

/** Mehrere Zahlen zu einer zusammenfassen (z. B. Uhr als „MM“ und „SS“ gefunden, Nutzer kreist beide ein). */
export function joinNumbers(list) {
  if (!list.length) return null;
  if (list.length === 1) return list[0];
  const s = [...list].sort((a, b) => a.x0 - b.x0);
  const cells = s.flatMap((q) => q.cells.map((c) => ({ ...c })));
  const y0 = Math.min(...s.map((q) => q.y0)), y1 = Math.max(...s.map((q) => q.y1));
  for (const c of cells) { c.y0 = y0; c.y1 = y1; }
  return { ...s[0], x0: Math.min(...s.map((q) => q.x0)), x1: Math.max(...s.map((q) => q.x1)), y0, y1, dh: y1 - y0 + 1, dw: Math.max(...s.map((q) => q.dw)), cells, colon: s.length > 1 || s.some((q) => q.colon), on: Math.max(...s.map((q) => q.on || 0)) || 200 };
}

/** Feld-Daten (Box in Tafelbild-Pixeln + LED-Geometrie) für eine Zahl in einer Rolle. */
export function fieldFor(key, num, w, h) {
  if (!num) return null;
  const extra = extraFor(key, num);
  const g = numberGeometry(num, { w, h, extra, on: num.on || 200 });
  return { ...g, farbe: num.farbe, n: num.cells.length + extra };
}

/** Ziffernplätze gleichmäßig in einer von Hand gezogenen Box (Uhr: Lücke für den Doppelpunkt). */
const STELLEN = { home: 2, away: 2, clock: 4, period: 1, foulsHome: 1, foulsAway: 1 };
export function defaultGeo(key, n = STELLEN[key] || 1) {
  const cells = [];
  if (key === 'clock' && n === 4) for (const u of [0.02, 0.26, 0.54, 0.78]) cells.push([u, u + 0.2, 0.04, 0.96]);
  else {
    const gap = 0.05, cw = (0.96 - (n - 1) * gap) / n;
    for (let i = 0; i < n; i++) cells.push([+(0.02 + i * (cw + gap)).toFixed(4), +(0.02 + i * (cw + gap) + cw).toFixed(4), 0.04, 0.96]);
  }
  return { cells, slant: 0, on: 200 };
}

/** Anzahl Ziffernplätze ändern: links einen Platz dazu oder weg (die Box wächst/schrumpft nach links). */
export function setDigits(f, n) {
  const bw = f.box.x1 - f.box.x0;
  let abs = f.geo.cells.map(([u0, u1, v0, v1]) => ({ x0: f.box.x0 + u0 * bw, x1: f.box.x0 + u1 * bw, v0, v1 }));
  const padL = abs[0].x0 - f.box.x0;
  while (abs.length < n) {
    const pitch = abs.length > 1 ? abs[1].x0 - abs[0].x0 : (abs[0].x1 - abs[0].x0) * 1.3;
    abs.unshift({ x0: abs[0].x0 - pitch, x1: abs[0].x1 - pitch, v0: abs[0].v0, v1: abs[0].v1 });
  }
  while (abs.length > n && abs.length > 1) abs = abs.slice(1);
  const x0 = abs[0].x0 - padL, nw = f.box.x1 - x0;
  return {
    ...f, box: { ...f.box, x0 }, leser: null, layout: null, changed: true,
    geo: { ...f.geo, cells: abs.map((c) => [+((c.x0 - x0) / nw).toFixed(4), +((c.x1 - x0) / nw).toFixed(4), c.v0, c.v1]) },
  };
}

/** Netz-Ziffernplätze (net.js) aus der LED-Geometrie. */
export function layoutFromGeo(geo) {
  return { band: [Math.min(...geo.cells.map((c) => c[2])), Math.max(...geo.cells.map((c) => c[3]))], slots: geo.cells.map((c) => [c[0], c[1]]), ausLed: true };
}

/** Ausschnitt box (Bildpunkte) auf Höhe H bringen (bilinear) – wie der Scan seine Felder ausschneidet. */
export function scaleToHeight(img, box, H = 64) {
  const sw = Math.max(1, box.x1 - box.x0), sh = Math.max(1, box.y1 - box.y0), W = Math.max(8, Math.round((sw / sh) * H));
  const out = new Uint8ClampedArray(W * H * 4), d = img.data, iw = img.width, ih = img.height;
  for (let y = 0; y < H; y++) {
    const sy = box.y0 + ((y + 0.5) / H) * sh - 0.5, yi = Math.max(0, Math.min(ih - 2, Math.floor(sy))), ay = Math.max(0, Math.min(1, sy - yi));
    for (let x = 0; x < W; x++) {
      const sx = box.x0 + ((x + 0.5) / W) * sw - 0.5, xi = Math.max(0, Math.min(iw - 2, Math.floor(sx))), ax = Math.max(0, Math.min(1, sx - xi));
      const i00 = (yi * iw + xi) * 4, i01 = i00 + 4, i10 = i00 + iw * 4, i11 = i10 + 4, o = (y * W + x) * 4;
      for (let c = 0; c < 4; c++) out[o + c] = d[i00 + c] * (1 - ax) * (1 - ay) + d[i01 + c] * ax * (1 - ay) + d[i10 + c] * (1 - ax) * ay + d[i11 + c] * ax * ay;
    }
  }
  return { data: out, width: W, height: H };
}

/**
 * Bester Leser für ein Feld, geprüft an den Stichproben (wie der Scan: Ausschnitt auf 64 px Höhe):
 * Netz auf den LED-Plätzen, Netz nachjustiert, Netz mit eigener Platzsuche (wie der 20-Stellen-Check),
 * oder nur die Segmente. Maß: Plausibilität der Ablesungen (gültige Uhrzeiten, Punkte sinken nicht,
 * verschiedene Werte). Rückgabe { leser: 'netz' | 'led', layout, punkte }.
 */
export function tuneField(key, imgs, f, { H = 64 } = {}) {
  const clock = key === 'clock';
  const crops = imgs.filter(Boolean).map((img) => scaleToHeight(img, f.box, H));
  if (!crops.length) return { leser: 'netz', layout: layoutFromGeo(f.geo), punkte: 0 };
  const w = crops[0].width, same = crops.filter((c) => c.width === w);
  const pres = same.map((c) => prepare(c));
  const textOf = (r) => (r?.ok || (clock && r?.text) ? r.text : null);
  const scoreNet = (layout) => (layout?.slots?.length ? plausibility(pres.map((p) => textOf(readSlots(p, layout))), { clock }) : -1);
  const cands = [];
  const base = layoutFromGeo(f.geo);
  const baseTexts = pres.map((p) => textOf(readSlots(p, base)));
  cands.push({ leser: 'netz', layout: base, punkte: plausibility(baseTexts, { clock }) });
  // Nachjustieren (an höchstens 12 Stichproben, dauert je Feld etwa eine Sekunde); die eigene Platzsuche des
  // Netzes nur für die Uhr (Doppelpunkt) oder wenn das Nachjustieren nicht fast überall gültig liest
  const sub = pres.length > 12 ? pres.filter((_, i) => i % Math.ceil(pres.length / 12) === 0) : pres;
  let refined = null;
  try { refined = refineLayout(sub, base, { clock }); cands.push({ leser: 'netz', layout: refined, punkte: scoreNet(refined) }); } catch { /* egal */ }
  const validOf = (layout) => pres.filter((p) => { const t = textOf(readSlots(p, layout)); return t != null && (!clock || (clockSeconds(t.length < 4 ? t.padStart(4, 'x') : t) ?? 999) <= 720); }).length;
  if (clock || !refined || validOf(refined) < 0.9 * pres.length) {
    try {
      const maxDigits = clock ? 4 : key === 'home' || key === 'away' ? 3 : 1;
      const rough = findSlots(same.map((c) => glowMap(c, ledMask)), w, H, { maxDigits, clock });
      if (rough) { const r = refineLayout(sub, rough, { clock }); cands.push({ leser: 'netz', layout: r, punkte: scoreNet(r) }); }
    } catch { /* egal */ }
  }
  cands.push({ leser: 'led', layout: base, punkte: plausibility(same.map((c) => textOf(readLed(c, f.geo))), { clock }) });
  // bei Gleichstand die erste (Netz auf den LED-Plätzen)
  let best = cands[0];
  for (const c of cands) if (c.punkte > best.punkte) best = c;
  return { ...best, alle: cands.map((c) => c.punkte) };
}

function crop(img, box) {
  const x0 = Math.max(0, Math.floor(box.x0)), y0 = Math.max(0, Math.floor(box.y0));
  const x1 = Math.min(img.width, Math.ceil(box.x1)), y1 = Math.min(img.height, Math.ceil(box.y1));
  const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0), out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) out.set(img.data.subarray(((y + y0) * img.width + x0) * 4, ((y + y0) * img.width + x0 + w) * 4), y * w * 4);
  return { data: out, width: w, height: h };
}
function cropL(L, W, box) {
  const x0 = Math.max(0, Math.floor(box.x0)), y0 = Math.max(0, Math.floor(box.y0));
  const x1 = Math.min(W, Math.ceil(box.x1)), y1 = Math.min(L.length / W, Math.ceil(box.y1));
  const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) out.set(L.subarray((y + y0) * W + x0, (y + y0) * W + x0 + w), y * w);
  return out;
}
export { crop as cropImage };
