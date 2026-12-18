// Bilder aus dem Video holen – je Stelle mehrere Bilder direkt hintereinander, zusammengefasst (hellster Wert je
// Bildpunkt). So fehlen keine Ziffern, wenn die LEDs der Tafel flackern.
// Schneller Weg: WebCodecs (dekodiert nur die nötigen Bildgruppen). Sonst: zweites Video-Element und Springen.
import { probeVideo, decodeFeed } from '../core/wcscan.js';
import { framesPlan, burstPlan, usOf, gops, MEHRBILD } from '../core/scanplan.js';
import { shownSize, drawShown } from '../core/fieldread.js';
import { mergeMax } from '../core/led.js';
import { seekTo } from './frame.js';

/** Zielgröße eines Ausschnitts: höchstens maxW × maxH, nicht größer als die Videopixel (außer minH verlangt es). */
function outSize(sw, sh, { maxW = 1920, maxH = 100000, minH = 0 } = {}) {
  let s = Math.min(1, maxW / sw, maxH / sh);
  if (sh * s < minH) s = Math.min(minH / sh, maxW / sw * 2);
  return { w: Math.max(8, Math.round(sw * s)), h: Math.max(8, Math.round(sh * s)) };
}

/**
 * Zu jeder Zeit in `times` (Sekunden) n Bilder holen und zusammenfassen.
 * rect = Ausschnitt (0..1, angezeigte Lage) oder null = ganzes Bild. Größe: maxW/maxH/minH.
 * Rückgabe [{ t, img }] in der Reihenfolge von times (img = null, wenn nichts kam).
 */
export async function grabBursts(ctx, times, { n = MEHRBILD, spanS = 0, rect = null, maxW = 1920, maxH = 100000, minH = 0, probe = null, onProgress = () => {}, shouldStop = () => false } = {}) {
  // probe: Ergebnis von probeVideo() wiederverwenden (bei vielen Aufrufen hintereinander, z. B. KI-Scan in Stücken)
  const pr = probe || (ctx.file ? await probeVideo(ctx.file).catch(() => ({ ok: false })) : { ok: false });
  if (pr.ok) {
    try { return await viaCodecs(ctx, pr, times, { n, spanS, rect, maxW, maxH, minH, onProgress, shouldStop }); } catch (e) { console.warn('Bilder per WebCodecs gingen nicht, nehme das Video-Element', e); }
  }
  return viaVideo(ctx, times, { n, spanS, rect, maxW, maxH, minH, onProgress, shouldStop });
}

const ORDER = new WeakMap();   // Bilder nach Zeit sortiert, je Video einmal

async function viaCodecs(ctx, pr, times, { n, spanS, rect, maxW, maxH, minH, onProgress, shouldStop }) {
  const v = pr.video, s = v.samples, rot = v.rotation || 0;
  const vw = rot % 180 ? v.codedHeight : v.codedWidth, vh = rot % 180 ? v.codedWidth : v.codedHeight;
  const r = rect || { x: 0, y: 0, w: 1, h: 1 };
  const sx = r.x * vw, sy = r.y * vh, sw = r.w * vw, sh = r.h * vh;
  const { w, h } = outSize(sw, sh, { maxW, maxH, minH });
  // je Zeit das nächste Bild (wie framesPlan) – als Anker der Stelle
  let order = ORDER.get(s);
  if (!order) { order = Array.from({ length: s.count }, (_, i) => i).sort((a, b) => s.time[a] - s.time[b]); ORDER.set(s, order); }
  const anchorOf = (t) => { let lo = 0, hi = order.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (s.time[order[m]] < t) lo = m + 1; else hi = m; } const a = order[lo], b = order[Math.max(0, lo - 1)]; const da = Math.abs(s.time[a] - t), db = Math.abs(s.time[b] - t); return usOf(s.time[da < db || (da === db && a < b) ? a : b]); };   // wie framesPlan: bei Gleichstand das früher dekodierte Bild
  const anchors = times.map(anchorOf);
  const plan = burstPlan(s, framesPlan(s, times), n, spanS);
  const canvas = new OffscreenCanvas(w, h), g = canvas.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  const acc = new Map();
  let got = 0;
  await decodeFeed({
    file: ctx.file, video: v, config: pr.config, feed: plan.feed, segments: 1, shouldStop,
    onFrame: (f) => {
      try {
        const b = plan.burst?.get(f.timestamp);
        const key = b ? b.key : plan.want.has(f.timestamp) ? f.timestamp : null;
        if (key === null) return;
        g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
        drawShown(g, f, rot, sx, sy, sw, sh, 0, 0, w, h);
        const img = g.getImageData(0, 0, w, h);
        const prev = acc.get(key);
        acc.set(key, prev ? mergeMax([prev, img]) : img);
        if (!b || b.last) { got++; onProgress(got / times.length); }
      } finally { f.close(); }
    },
  });
  return times.map((t, i) => ({ t, img: acc.get(anchors[i]) || null }));
}

async function viaVideo(ctx, times, { n, spanS = 0, rect, maxW, maxH, minH, onProgress, shouldStop }) {
  const v2 = document.createElement('video');
  v2.muted = true; v2.preload = 'auto'; v2.src = ctx.url;
  await new Promise((res) => { v2.onloadeddata = res; v2.onerror = res; });
  const vw = v2.videoWidth, vh = v2.videoHeight;
  const r = rect || { x: 0, y: 0, w: 1, h: 1 };
  const sx = r.x * vw, sy = r.y * vh, sw = r.w * vw, sh = r.h * vh;
  const { w, h } = outSize(sw, sh, { maxW, maxH, minH });
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  const out = [];
  for (let i = 0; i < times.length; i++) {
    if (shouldStop()) break;
    const list = [];
    for (let k = 0; k < n; k++) {
      await seekTo(v2, times[i] + (spanS > 0 && n > 1 ? (k * spanS) / (n - 1) : k / 30));
      g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
      g.drawImage(v2, sx, sy, sw, sh, 0, 0, w, h);
      list.push(g.getImageData(0, 0, w, h));
    }
    out.push({ t: times[i], img: mergeMax(list) });
    onProgress((i + 1) / times.length);
  }
  v2.removeAttribute('src');
  return out;
}

/** Größe des Videos in angezeigter Lage (für Umrechnungen). */
export function videoSize(ctx) {
  const v = ctx.video;
  return { vw: v?.videoWidth || 0, vh: v?.videoHeight || 0 };
}
export { shownSize };


/** Hellster Wert je Bildpunkt, direkt in dst (schneller als mergeMax bei vielen Bildern). */
function maxInto(dst, src) { const a = dst.data, b = src.data; for (let i = 0; i < a.length; i++) if (b[i] > a[i]) a[i] = b[i]; }

/**
 * Bilder für den KI-Scan: je Zeit ZWEI Zusammenfassungen und daraus ein Bild.
 * - lang (langS Sekunden um die Stelle, langN Bilder): Punkte, Viertel, Fouls – die ändern sich selten, und bei langsam
 *   flackernden LED-Tafeln bleiben ganze Ziffern sonst über viele Bilder dunkel (Lern-Protokolle 15.12.).
 * - kurz (kurzS Sekunden, kurzN Bilder): die Uhr – die ändert sich jede Sekunde, lang zusammengefasst würde sie verschmieren.
 * uhr = Rechteck der Uhr innerhalb von rect (0..1); dort kommt die kurze Zusammenfassung ins Bild.
 * Fenster dürfen sich überlappen (ein Videobild zählt für mehrere Stellen). Rückgabe [{ t, img }] wie grabBursts.
 */
export async function grabKI(ctx, times, { rect, uhr = null, langS = 3, langN = 16, kurzS = 0.3, kurzN = 5, maxW = 640, maxH = 220, minH = 220, probe = null, onProgress = () => {}, shouldStop = () => false } = {}) {
  const pr = probe || (ctx.file ? await probeVideo(ctx.file).catch(() => ({ ok: false })) : { ok: false });
  const compose = (lang, kurz) => {
    if (!lang) return kurz || null;
    if (!kurz || !uhr) return lang;
    const out = new ImageData(new Uint8ClampedArray(lang.data), lang.width, lang.height);
    const x0 = Math.max(0, Math.floor(uhr.x * out.width)), x1 = Math.min(out.width, Math.ceil((uhr.x + uhr.w) * out.width));
    const y0 = Math.max(0, Math.floor(uhr.y * out.height)), y1 = Math.min(out.height, Math.ceil((uhr.y + uhr.h) * out.height));
    for (let y = y0; y < y1; y++) { const o = (y * out.width + x0) * 4; out.data.set(kurz.data.subarray(o, o + (x1 - x0) * 4), o); }
    return out;
  };
  if (pr.ok) {
    try { return await kiViaCodecs(ctx, pr, times, { rect, langS, langN, kurzS, kurzN, maxW, maxH, minH, onProgress, shouldStop, compose }); } catch (e) { console.warn('KI-Bilder per WebCodecs gingen nicht, nehme das Video-Element', e); }
  }
  // Ausweg ohne WebCodecs: zwei Durchgänge mit dem Video-Element (Fenster ohne Überlappung)
  const lang = await viaVideo(ctx, times, { n: Math.min(langN, 10), spanS: langS, rect, maxW, maxH, minH, onProgress: (p) => onProgress(p * 0.7), shouldStop });
  const kurz = uhr ? await viaVideo(ctx, times, { n: kurzN, spanS: kurzS, rect, maxW, maxH, minH, onProgress: (p) => onProgress(0.7 + p * 0.3), shouldStop }) : [];
  return times.map((t, i) => ({ t, img: compose(lang[i]?.img, kurz[i]?.img) }));
}

async function kiViaCodecs(ctx, pr, times, { rect, langS, langN, kurzS, kurzN, maxW, maxH, minH, onProgress, shouldStop, compose }) {
  const v = pr.video, s = v.samples, rot = v.rotation || 0;
  const vw = rot % 180 ? v.codedHeight : v.codedWidth, vh = rot % 180 ? v.codedWidth : v.codedHeight;
  const r = rect || { x: 0, y: 0, w: 1, h: 1 };
  const sx = r.x * vw, sy = r.y * vh, sw = r.w * vw, sh = r.h * vh;
  const { w, h } = outSize(sw, sh, { maxW, maxH, minH });
  let order = ORDER.get(s);
  if (!order) { order = Array.from({ length: s.count }, (_, i) => i).sort((a, b) => s.time[a] - s.time[b]); ORDER.set(s, order); }
  const nearest = (t) => { let lo = 0, hi = order.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (s.time[order[m]] < t) lo = m + 1; else hi = m; } const a = order[lo], b = order[Math.max(0, lo - 1)]; return Math.abs(s.time[a] - t) <= Math.abs(s.time[b] - t) ? a : b; };
  const G = gops(s), gOf = new Int32Array(s.count);
  G.forEach((g, j) => { for (let i = g.start; i < g.end; i++) gOf[i] = j; });
  const wer = new Map(), need = new Map();     // Bild (µs) → [[Stelle, 0 = lang | 1 = kurz]]
  const add = (j, i, art) => {
    const u = usOf(s.time[j]);
    if (!wer.has(u)) wer.set(u, []);
    const l = wer.get(u);
    if (!l.some((x) => x[0] === i && x[1] === art)) l.push([i, art]);
    need.set(gOf[j], Math.max(need.get(gOf[j]) ?? -1, j));
  };
  times.forEach((t, i) => {
    for (let q = 0; q < langN; q++) add(nearest(t - langS / 2 + (langN > 1 ? (q * langS) / (langN - 1) : langS / 2)), i, 0);
    for (let q = 0; q < kurzN; q++) add(nearest(t - kurzS / 2 + (kurzN > 1 ? (q * kurzS) / (kurzN - 1) : kurzS / 2)), i, 1);
  });
  const feed = [];
  for (const [g, last] of [...need.entries()].sort((a, b) => a[0] - b[0])) for (let i = G[g].start; i <= last; i++) feed.push(i);
  const canvas = new OffscreenCanvas(w, h), g = canvas.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  const acc = [new Array(times.length).fill(null), new Array(times.length).fill(null)];
  let done = 0;
  const gesamt = wer.size || 1;
  await decodeFeed({
    file: ctx.file, video: v, config: pr.config, feed, segments: 1, shouldStop,
    onFrame: (f) => {
      try {
        const l = wer.get(f.timestamp);
        if (!l) return;
        g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
        drawShown(g, f, rot, sx, sy, sw, sh, 0, 0, w, h);
        const img = g.getImageData(0, 0, w, h);
        for (const [i, art] of l) {
          const a = acc[art];
          if (!a[i]) a[i] = new ImageData(new Uint8ClampedArray(img.data), w, h); else maxInto(a[i], img);
        }
        done++; if (done % 20 === 0) onProgress(Math.min(1, done / gesamt));
      } finally { f.close(); }
    },
  });
  onProgress(1);
  return times.map((t, i) => ({ t, img: compose(acc[0][i], acc[1][i]) }));
}
