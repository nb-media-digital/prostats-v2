// Planung des schnellen Scans (WebCodecs) – reine Rechenlogik, mit node testbar.
//  Grobdurchgang: nur Schlüsselbilder (oder 1 Bild pro Sekunde, wenn sie seltener als alle 2 s kommen).
//  Feindurchgang: ±3 s um jede erkannte Änderung (Punkte, Uhr startet/stoppt, Viertel) alle Bilder.
//  PaddleOCR: erst nach dem Verlauf, nur wo er unsicher bleibt, höchstens 150 Ausschnitte.
// "s" ist die Bild-Tabelle aus mp4.js: { count, time (Anzeige, s), sync (Schlüsselbild), offset, size } in Dekodier-Reihenfolge.

import { analyse, scoreChanges } from './timeline.js';

export const GROB_MAX_ABSTAND = 2;   // Schlüsselbilder seltener als alle 2 s -> 1 Bild pro Sekunde
export const FEIN_RAND = 3;          // ±3 s um jede Änderung
export const ZWEIT_MAX = 150;        // höchstens so viele PaddleOCR-Ausschnitte
// Feindurchgang: alle Bilder in den Fenstern lesen (für das Mehrbild-Lesen, Prompt 07) oder nur die, die der
// Verlauf jetzt braucht (je Rasterpunkt eins, sofern nicht schon im Grobdurchgang gelesen). Gemessen: Lesen kostet
// ~8 ms/Bild, Dekodieren < 2 ms – alle Bilder lesen macht den Feindurchgang ~10× teurer, ohne dass der Verlauf sie nutzt.
export const FEIN_ALLE_LESEN = false;

export const usOf = (t) => Math.round(t * 1e6);
const inAny = (t, iv) => iv.some(([a, b]) => t >= a - 1e-6 && t <= b + 1e-6);

/** Bildgruppen (GOP) in Dekodier-Reihenfolge: [{ start, end (exklusiv), t0 (Zeit des Schlüsselbilds) }]. */
export function gops(s) {
  const out = [];
  for (let i = 0; i < s.count; i++) if (s.sync[i]) { if (out.length) out[out.length - 1].end = i; out.push({ start: i, end: s.count, t0: s.time[i] }); }
  if (!out.length && s.count) out.push({ start: 0, end: s.count, t0: s.time[0] });
  return out;
}

/** Feed-Liste auf k Teile verteilen (an Gruppen-Grenzen, etwa gleich viele Bilder) – je Teil ein eigener Decoder. */
export function splitFeed(feed, s, k) {
  if (k <= 1 || feed.length < 2) return [feed];
  const cuts = [];
  for (let j = 1; j < feed.length; j++) if (s.sync[feed[j]]) cuts.push(j);   // nur an Schlüsselbildern teilen
  const target = feed.length / k, parts = [];
  let last = 0;
  for (let p = 1; p < k; p++) {
    const want = Math.round(target * p);
    const c = cuts.reduce((best, x) => (Math.abs(x - want) < Math.abs(best - want) ? x : best), Infinity);
    if (Number.isFinite(c) && c > last && c < feed.length) { parts.push(feed.slice(last, c)); last = c; }
  }
  parts.push(feed.slice(last));
  return parts.filter((x) => x.length);
}

/** Bilder einer Gruppe, die ohne die vorige Gruppe nicht sauber dekodierbar sind (offene GOP: vor dem Schlüsselbild angezeigt). */
function leading(s, g) {
  const out = [];
  for (let i = g.start + 1; i < g.end; i++) if (s.time[i] < g.t0 - 1e-6) out.push(i);
  return out;
}

/**
 * Grobdurchgang planen. todo = noch offene Abschnitte [[von, bis]] (Sekunden).
 * Rückgabe { mode: 'schluessel' | 'sekunde', feed: [Bild-Indizes in Dekodier-Reihenfolge], want: Set(µs), n }.
 */
export function coarsePlan(s, { todo, keyInterval, maxGap = GROB_MAX_ABSTAND }) {
  const want = new Set();
  if (keyInterval <= maxGap) {
    const feed = [];
    for (let i = 0; i < s.count; i++) if (s.sync[i] && inAny(s.time[i], todo)) { feed.push(i); want.add(usOf(s.time[i])); }
    return { mode: 'schluessel', feed, want, n: want.size };
  }
  // 1 Bild pro Sekunde: das Bild, das der vollen Sekunde am nächsten liegt; dafür ganze Gruppen dekodieren
  const G = gops(s);
  const order = Array.from({ length: s.count }, (_, i) => i).sort((a, b) => s.time[a] - s.time[b]);
  const gOf = new Int32Array(s.count);
  G.forEach((g, j) => { for (let i = g.start; i < g.end; i++) gOf[i] = j; });
  const useG = new Set();
  let p = 0;
  for (const [a, b] of todo) {
    for (let sec = Math.ceil(a - 1e-6); sec <= b + 1e-6; sec++) {
      while (p + 1 < order.length && Math.abs(s.time[order[p + 1]] - sec) <= Math.abs(s.time[order[p]] - sec)) p++;
      const i = order[p];
      if (Math.abs(s.time[i] - sec) > 0.6) continue;
      want.add(usOf(s.time[i])); useG.add(gOf[i]);
    }
  }
  const feed = [];
  for (const j of [...useG].sort((x, y) => x - y)) for (let i = G[j].start; i < G[j].end; i++) feed.push(i);
  // Bilder vor dem Schlüsselbild einer allein dekodierten Gruppe nicht lesen
  for (const j of useG) if (!useG.has(j - 1)) for (const i of leading(s, G[j])) want.delete(usOf(s.time[i]));
  return { mode: 'sekunde', feed, want, n: want.size };
}

/** Fenster zusammenführen (überlappend oder < gap auseinander), auf [von, bis] begrenzt. */
export function mergeWindows(list, { from = -Infinity, to = Infinity, gap = 0.5 } = {}) {
  const w = list.map(([a, b]) => [Math.max(from, a), Math.min(to, b)]).filter(([a, b]) => b > a).sort((p, q) => p[0] - q[0]);
  const out = [];
  for (const x of w) { const l = out[out.length - 1]; if (l && x[0] <= l[1] + gap) l[1] = Math.max(l[1], x[1]); else out.push([...x]); }
  return out;
}

/**
 * Feindurchgang: wo hat sich laut Grobdurchgang etwas geändert? Punkte (beide Teams), Uhr startet/stoppt, Viertel.
 * Rückgabe { windows: [[a, b]], anlass: { punkte, uhr, viertel } }.
 */
export function changeWindows(samples, opts = {}, { pad = FEIN_RAND, from = 0, to = Infinity } = {}) {
  if (!samples.length) return { windows: [], anlass: { punkte: 0, uhr: 0, viertel: 0 } };
  const a = analyse(samples, opts);
  const pts = [...a.score.home.changes, ...a.score.away.changes].map((c) => c.t);
  const clk = [];
  const mode = a.clock.mode;
  for (let i = 1; i < samples.length; i++) {
    const was = mode[i - 1] === 'run', now = mode[i] === 'run';
    if (was !== now && mode[i] !== 'unlesbar' && mode[i - 1] !== 'unlesbar') clk.push(samples[i][0]);
  }
  const per = (a.starts || []).map((i) => samples[i]?.[0]).filter((t) => Number.isFinite(t));
  // Zeitpunkt einer Änderung: zwischen der letzten Ablesung davor und der ersten danach -> Fenster über beide
  const prevT = (t) => { let b = t; for (let i = samples.length - 1; i >= 0; i--) if (samples[i][0] < t) { b = samples[i][0]; break; } return b; };
  const win = (t) => [prevT(t) - pad, t + pad];
  const windows = mergeWindows([...pts, ...clk, ...per].map(win), { from, to });
  return { windows, anlass: { punkte: pts.length, uhr: clk.length, viertel: per.length } };
}

/**
 * Feindurchgang planen. all = true: alle Bilder in den Fenstern lesen; sonst je Rasterpunkt (step) das nächste Bild,
 * außer es wurde schon gelesen (have = Zeiten der vorhandenen Ablesungen in s). Dekodiert wird je Gruppe nur bis
 * zum letzten gebrauchten Bild. Rückgabe { feed, want: Set(µs), n }.
 */
export function finePlan(s, windows, { all = FEIN_ALLE_LESEN, step = 1, have = [] } = {}) {
  const G = gops(s);
  const want = new Set(), useG = new Map();               // Gruppe -> letzter gebrauchter Index (Dekodier-Reihenfolge)
  if (!windows.length) return { feed: [], want, n: 0 };
  const gOf = new Int32Array(s.count);
  G.forEach((g, j) => { for (let i = g.start; i < g.end; i++) gOf[i] = j; });
  const use = (i) => { want.add(usOf(s.time[i])); const j = gOf[i]; useG.set(j, Math.max(useG.get(j) ?? -1, i)); };
  if (all) {
    for (let i = 0; i < s.count; i++) if (inAny(s.time[i], windows)) use(i);
  } else {
    const hv = [...have].sort((a, b) => a - b);
    const had = (t) => { let lo = 0, hi = hv.length; while (lo < hi) { const m = (lo + hi) >> 1; if (hv[m] < t) lo = m + 1; else hi = m; } return (lo < hv.length && hv[lo] - t < 0.002) || (lo > 0 && t - hv[lo - 1] < 0.002); };
    const order = Array.from({ length: s.count }, (_, i) => i).sort((a, b) => s.time[a] - s.time[b]);
    let p = 0;
    for (const [a, b] of windows) {
      for (let g = Math.ceil(a / step - 1e-9) * step; g <= b + 1e-9; g += step) {
        while (p + 1 < order.length && Math.abs(s.time[order[p + 1]] - g) <= Math.abs(s.time[order[p]] - g)) p++;
        const i = order[p];
        if (Math.abs(s.time[i] - g) > step / 2 + 1e-6 || had(s.time[i])) continue;
        use(i);
      }
    }
  }
  const feed = [];
  for (const j of [...useG.keys()].sort((x, y) => x - y)) {
    const g = G[j];
    const last = all ? g.end - 1 : useG.get(j);
    for (let i = g.start; i <= last; i++) feed.push(i);
    if (!useG.has(j - 1)) for (const i of leading(s, g)) want.delete(usOf(s.time[i]));
  }
  return { feed, want, n: want.size };
}

/** Flackern der LEDs: je Lesestelle so viele Bilder direkt hintereinander zusammenfassen (hellster Wert). */
export const MEHRBILD = 3;

/**
 * Mehrbild-Lesen: zu jedem gewollten Bild (Anker) die nächsten n−1 Bilder in Anzeige-Reihenfolge dazunehmen
 * (innerhalb derselben Bildgruppe) und die Feed-Liste so erweitern, dass sie dekodiert werden.
 * Rückgabe { feed, want, n, burst: Map(µs eines Bilds → { key: µs des Ankers, last }) } (burst = null bei n ≤ 1).
 */
export function burstPlan(s, plan, n = MEHRBILD, spanS = 0) {
  // spanS > 0: die n Bilder einer Stelle nicht direkt hintereinander, sondern über spanS Sekunden verteilt
  // (gegen langsames LED-Flackern, bei dem ganze Ziffern über mehrere Bilder dunkel bleiben).
  if (n <= 1 || !plan.want.size) return { ...plan, burst: null };
  const G = gops(s);
  const gOf = new Int32Array(s.count);
  G.forEach((g, j) => { for (let i = g.start; i < g.end; i++) gOf[i] = j; });
  const order = Array.from({ length: s.count }, (_, i) => i).sort((a, b) => s.time[a] - s.time[b]);
  const posOf = new Int32Array(s.count);
  order.forEach((i, k) => { posOf[i] = k; });
  const idxOf = new Map();
  for (let i = 0; i < s.count; i++) idxOf.set(usOf(s.time[i]), i);
  const burst = new Map(), need = new Map();
  for (const u of plan.want) {
    const i = idxOf.get(u);
    if (i === undefined) continue;
    const list = [i];
    if (spanS > 0) {
      for (let q = 1, k = posOf[i]; q < n; q++) {
        const ziel = s.time[i] + (q * spanS) / (n - 1);
        while (k + 1 < order.length && s.time[order[k + 1]] <= ziel) k++;
        const j = order[k];
        if (j === list.at(-1) || plan.want.has(usOf(s.time[j])) || burst.has(usOf(s.time[j]))) continue;
        list.push(j);
      }
    } else {
      for (let k = posOf[i] + 1; list.length < n && k < order.length; k++) {
        const j = order[k];
        if (gOf[j] !== gOf[i] || plan.want.has(usOf(s.time[j])) || burst.has(usOf(s.time[j]))) break;
        list.push(j);
      }
    }
    list.forEach((j, q) => {
      burst.set(usOf(s.time[j]), { key: u, last: q === list.length - 1 });
      need.set(gOf[j], Math.max(need.get(gOf[j]) ?? -1, j));
    });
  }
  const feed = new Set(plan.feed);
  for (const [g, last] of need) {
    // bis zum letzten gebrauchten Bild alles ab dem Schlüsselbild (sicher für B-Bilder), sofern noch nicht drin
    for (let i = G[g].start; i <= last; i++) feed.add(i);
  }
  return { ...plan, feed: [...feed].sort((a, b) => a - b), burst };
}

/** Bestimmte Bilder (Zeiten) dekodieren, z. B. für PaddleOCR: kleinste Gruppen, die sie enthalten. */
export function framesPlan(s, times) {
  const G = gops(s);
  const want = new Set(), useG = new Map();               // Gruppe -> letzter gebrauchter Index (Dekodier-Reihenfolge)
  for (const t of times) {
    let best = -1, bd = Infinity;
    for (let i = 0; i < s.count; i++) { const d = Math.abs(s.time[i] - t); if (d < bd) { bd = d; best = i; } }
    if (best < 0) continue;
    want.add(usOf(s.time[best]));
    const j = G.findIndex((g) => best >= g.start && best < g.end);
    if (j >= 0) useG.set(j, Math.max(useG.get(j) ?? -1, best));
  }
  // je Gruppe nur bis zum gebrauchten Bild dekodieren (ein Bild hängt nur von früher dekodierten ab)
  const feed = [];
  for (const j of [...useG.keys()].sort((x, y) => x - y)) for (let i = G[j].start; i <= useG.get(j); i++) feed.push(i);
  return { feed, want, n: want.size };
}

/**
 * Ablesungen des Fein- und Grobdurchgangs zu den Scan-Ablesungen für den Verlauf zusammenführen.
 * Der Verlauf ist auf etwa gleichmäßige Abstände (≥ step) abgestimmt: in den Fenstern je Rasterpunkt (step) das
 * nächste Bild, außerhalb die Schlüsselbilder. rows = [[t, heim, gast, uhr, viertel, P?], …].
 */
export function mergeRows(coarse, fine, windows, step) {
  const pick = [];
  if (fine.length) {
    const f = [...fine].sort((a, b) => a[0] - b[0]);
    let p = 0;
    for (const [a, b] of windows) {
      for (let g = Math.ceil(a / step - 1e-9) * step; g <= b + 1e-9; g += step) {
        while (p + 1 < f.length && Math.abs(f[p + 1][0] - g) <= Math.abs(f[p][0] - g)) p++;
        if (Math.abs(f[p][0] - g) <= step / 2 + 1e-6) pick.push(f[p]);
      }
    }
  }
  return thin([...coarse, ...pick], step);
}

/** Sortieren, doppelte/zu dichte Ablesungen (< 0,6 × step) zusammenfassen – wie im alten Scan. */
export function thin(rows, step) {
  const out = [];
  for (const x of [...rows].sort((p, q) => p[0] - q[0])) if (!out.length || x[0] - out[out.length - 1][0] >= step * 0.6) out.push(x);
  return out;
}

/**
 * Wo kann der Verlauf den Stand nicht sicher klären? Stand-Änderungen mit wenig Unterstützung, Sprünge (> 3 Punkte)
 * und Korrekturen. Je Stelle die 2 Ablesungen danach und 1 davor – höchstens max Ausschnitte, unsicherste zuerst.
 * Rückgabe [{ i, t, side, short: 'oh' | 'oa', support }].
 */
export function paddleTargets(samples, opts = {}, { max = ZWEIT_MAX } = {}) {
  if (!samples.length) return [];
  const ch = scoreChanges(samples, opts);
  const spots = [];
  for (const side of ['home', 'away']) {
    for (const c of ch[side].changes) {
      if (!(c.support < 0.7 || c.flag)) continue;
      spots.push({ side, t: c.t, support: c.support ?? 0 });
    }
  }
  spots.sort((a, b) => a.support - b.support || a.t - b.t);
  const out = [], seen = new Set();
  const idxAt = (t) => { let lo = 0, hi = samples.length; while (lo < hi) { const m = (lo + hi) >> 1; if (samples[m][0] < t) lo = m + 1; else hi = m; } return lo; };
  for (const sp of spots) {
    const k = idxAt(sp.t);
    for (const i of [k, k + 1, k - 1]) {
      if (i < 0 || i >= samples.length) continue;
      const short = sp.side === 'home' ? 'oh' : 'oa';
      const key = `${i}|${short}`;
      if (seen.has(key) || samples[i][5]?.[short]) continue;
      seen.add(key);
      out.push({ i, t: samples[i][0], side: sp.side, short, support: sp.support });
      if (out.length >= max) return out;
    }
  }
  return out;
}

/** Zeitmessung je Phase: start('grob') … stop(); add(name, ms) für parallel laufende Arbeit. result() in ms (gerundet). */
export function phaseTimer(now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())) {
  const ms = {};
  let cur = null, t0 = 0;
  const t = {
    start(name) { t.stop(); cur = name; t0 = now(); },
    stop() { if (cur) { ms[cur] = (ms[cur] || 0) + (now() - t0); cur = null; } },
    add(name, d) { ms[name] = (ms[name] || 0) + d; },
    get current() { return cur; },
    result() { t.stop(); const o = {}; for (const [k, v] of Object.entries(ms)) o[k] = Math.round(v); return o; },
  };
  return t;
}

/** x-fache Echtzeit und Restzeit. */
export function tempo(videoS, elapsedS) { return elapsedS > 0 ? videoS / elapsedS : null; }
export function restzeit(done, total, elapsedS) { return done > 0 && total > done ? (elapsedS / done) * (total - done) : 0; }
