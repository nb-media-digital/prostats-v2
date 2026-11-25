// Macht aus den rohen Ablesungen der Anzeigetafel einen sauberen Spielverlauf.
// Ablesung (Sample): [t, heim, gast, uhr, viertel]  (t in Sekunden Videozeit, Werte oder null)
//
// Einzelne Bilder werden nie fuer sich allein geglaubt. Gesucht wird der Verlauf, der
// - zu moeglichst vielen Ablesungen passt (davor UND danach),
// - die Regeln des Spiels einhaelt: Punkte steigen nur (in Schritten von 1 bis 3),
//   die Uhr laeuft nur rueckwaerts (oder steht), Ausnahmen kosten viel,
// - typische Lesefehler kennt: verlorene Ziffer (14 -> 4), verwechselte Ziffern (8/0, 9/3/5).
// Technisch: Viterbi-Suche (bester Pfad durch alle moeglichen Staende).

export const IDX = { t: 0, home: 1, away: 2, clock: 3, period: 4 };

// Ziffern, die die Erkennung leicht verwechselt
const CONFUSABLE = new Set(['08', '80', '09', '90', '89', '98', '39', '93', '59', '95', '38', '83', '68', '86', '56', '65', '06', '60', '17', '71', '35', '53', '28', '82', '47', '74', '45', '54', '14', '41']);

/** Wie gut passt eine Ablesung (Text) zu einem angenommenen echten Wert (Text)? 0 = perfekt. */
export function readingCost(o, s) {
  if (o === s) return 0;
  if (o.length === s.length) {
    let d = 0, conf = 0;
    for (let i = 0; i < o.length; i++) if (o[i] !== s[i]) { d++; if (CONFUSABLE.has(o[i] + s[i])) conf++; }
    if (d === 1) return conf ? 0.7 : 1.0;
    if (d === 2 && conf === 2) return 1.6;
    return 2.4;
  }
  if (o.length === s.length - 1 && (s.endsWith(o) || s.startsWith(o))) return 0.8; // eine Ziffer verloren
  if (o.length === s.length + 1 && (o.endsWith(s) || o.startsWith(s))) return 1.2; // Stoerung als Extra-Ziffer
  if (o.length === s.length - 1) return 1.6;
  return 2.6;
}
const NULL_COST = 0.6;

// ---------- Punkte ----------

/**
 * Bester steigender Punkteverlauf fuer ein Team.
 * allowed: optionale Liste der Staende laut Spielbericht (dann sind nur diese moeglich).
 * Rueckgabe: { start, changes: [{ t, from, to, flag, support }], path }
 */
export function decodeScore(samples, key, { allowed = null } = {}) {
  const k = IDX[key], T = samples.length;
  if (!T) return { start: null, changes: [], path: [] };
  let values;
  if (allowed?.length) values = [...new Set([0, ...allowed])].sort((a, b) => a - b);
  else {
    const counts = new Map();
    for (const s of samples) if (Number.isFinite(s[k])) counts.set(s[k], (counts.get(s[k]) || 0) + 1);
    let max = 0;
    for (const [v, n] of counts) if (n >= 2 && v > max) max = v;
    max = Math.min(250, max + 3);
    values = Array.from({ length: max + 1 }, (_, i) => i);
  }
  const S = values.length, strs = values.map(String);
  // Uebergangskosten (nach Index-Abstand bei Bericht, nach Punkten sonst)
  const up = (i, j) => {
    if (allowed?.length) { const n = j - i; return n === 1 ? 2 : 5 + 3 * (n - 2); }
    const d = values[j] - values[i];
    return d <= 3 ? 2.5 : d <= 6 ? 5.5 : 8;
  };
  const DOWN = 14, NEAR = allowed?.length ? 3 : 6;
  let D = new Float64Array(S), N = new Float64Array(S);
  const back = new Int16Array(T * S);
  const obsCost = (t, j) => { const o = samples[t][k]; return Number.isFinite(o) ? readingCost(String(o), strs[j]) : NULL_COST; };
  for (let j = 0; j < S; j++) D[j] = obsCost(0, j) + values[j] * 0.02; // leicht bevorzugt: Start bei kleinen Werten
  const pre = new Float64Array(S), preI = new Int16Array(S), suf = new Float64Array(S), sufI = new Int16Array(S);
  for (let t = 1; t < T; t++) {
    // Praefix-/Suffix-Minima fuer grosse Spruenge und Korrekturen
    for (let j = 0; j < S; j++) {
      if (j === 0 || D[j] < pre[j - 1]) { pre[j] = D[j]; preI[j] = j; } else { pre[j] = pre[j - 1]; preI[j] = preI[j - 1]; }
    }
    for (let j = S - 1; j >= 0; j--) {
      if (j === S - 1 || D[j] < suf[j + 1]) { suf[j] = D[j]; sufI[j] = j; } else { suf[j] = suf[j + 1]; sufI[j] = sufI[j + 1]; }
    }
    for (let j = 0; j < S; j++) {
      let best = D[j], bi = j;                                         // bleibt
      for (let i = Math.max(0, j - NEAR); i < j; i++) { const c = D[i] + up(i, j); if (c < best) { best = c; bi = i; } }
      if (j - NEAR - 1 >= 0) { const i = preI[j - NEAR - 1], c = D[i] + (allowed?.length ? up(i, j) : 8 + 0.15 * (values[j] - values[i])); if (c < best) { best = c; bi = i; } }
      if (j + 1 < S) { const i = sufI[j + 1], c = D[i] + DOWN; if (c < best) { best = c; bi = i; } }
      N[j] = best + obsCost(t, j);
      back[t * S + j] = bi;
    }
    [D, N] = [N, D];
  }
  // Rueckverfolgen
  let j = 0;
  for (let i = 1; i < S; i++) if (D[i] < D[j]) j = i;
  const path = new Array(T);
  for (let t = T - 1; t >= 0; t--) { path[t] = j; if (t) j = back[t * S + j]; }
  const changes = [];
  for (let t = 1; t < T; t++) {
    if (path[t] === path[t - 1]) continue;
    const from = values[path[t - 1]], to = values[path[t]];
    // Wie viele der naechsten Ablesungen bestaetigen den neuen Stand?
    let agree = 0, seen = 0;
    for (let u = t; u < Math.min(T, t + 8) && path[u] === path[t]; u++) { const o = samples[u][k]; if (Number.isFinite(o)) { seen++; if (o === to) agree++; } }
    changes.push({ t: samples[t][0], from, to, flag: to < from ? 'korrektur' : (to - from > 3 ? 'sprung' : null), support: seen ? agree / seen : 0 });
  }
  return { start: values[path[0]], changes, path: path.map((p) => values[p]) };
}

const cache = new WeakMap();
/** Beide Teams auf einmal. allowedHome/allowedAway: Staende laut Bericht (optional). */
export function scoreChanges(samples, { allowedHome = null, allowedAway = null } = {}) {
  const key = `${samples.length}|${allowedHome?.length || 0}|${allowedAway?.length || 0}`;
  const c = cache.get(samples);
  if (c && c.key === key) return c.res;
  const res = { home: decodeScore(samples, 'home', { allowed: allowedHome }), away: decodeScore(samples, 'away', { allowed: allowedAway }) };
  cache.set(samples, { key, res });
  return res;
}

// ---------- Spieluhr ----------

const clockText = (sec) => `${Math.floor(sec / 60)}${String(sec % 60).padStart(2, '0')}`;
function parseClock(txt) {
  if (!txt || !/^\d{3,4}$/.test(txt)) return null;
  const m = parseInt(txt.slice(0, -2), 10), s = parseInt(txt.slice(-2), 10);
  return s < 60 ? m * 60 + s : null;
}

/**
 * Glaettet die Spieluhr: laeuft rueckwaerts im Takt der Videozeit oder steht,
 * springt nur selten (neues Viertel). Flackernde Einzelbilder werden ueberstimmt.
 * Rueckgabe: Array mit Uhr-Text je Sample (z. B. "915" fuer 9:15) oder null.
 */
export function decodeClock(samples, { beam = 40 } = {}) {
  const k = IDX.clock, T = samples.length;
  if (!T || !samples.some((s) => s[k])) return samples.map(() => null);
  const steps = []; // je Zeitpunkt: [{ c, cost, prev }]
  const obsCost = (t, c) => { const o = samples[t][k]; return o ? readingCost(o, clockText(c)) : NULL_COST; };
  const seeds = (t) => {
    const o = samples[t][k], out = [];
    const v = parseClock(o);
    if (v !== null) out.push(v);
    if (o && o.length >= 2) { const v2 = parseClock(`5${o}`); if (v2 !== null) out.push(v2); } // verlorene fuehrende Ziffer
    return out;
  };
  let cur = [];
  for (const c of new Set(seeds(0))) cur.push({ c, cost: obsCost(0, c), prev: -1 });
  if (!cur.length) cur.push({ c: 600, cost: NULL_COST + 3, prev: -1 });
  steps.push(cur);
  for (let t = 1; t < T; t++) {
    const dt = Math.max(1, Math.round(samples[t][0] - samples[t - 1][0]));
    const cand = new Set(seeds(t));
    for (const p of cur) { cand.add(p.c); for (const d of [dt - 1, dt, dt + 1]) if (p.c - d >= 0) cand.add(p.c - d); }
    const next = [];
    for (const c of cand) {
      let best = Infinity, bi = -1;
      cur.forEach((p, i) => {
        const fall = p.c - c;
        let tr;
        if (fall === 0) tr = 0.4;                          // Uhr steht
        else if (Math.abs(fall - dt) <= 1) tr = 0;          // Uhr laeuft
        else if (fall > 0) tr = 3 + 0.01 * fall;            // Sprung nach unten (Bildausfall)
        else tr = 6;                                        // Sprung nach oben (neues Viertel, Korrektur)
        const v = p.cost + tr;
        if (v < best) { best = v; bi = i; }
      });
      next.push({ c, cost: best + obsCost(t, c), prev: bi });
    }
    next.sort((a, b) => a.cost - b.cost);
    cur = next.slice(0, beam);
    steps.push(cur);
  }
  const out = new Array(T);
  let idx = 0;
  for (let t = T - 1; t >= 0; t--) { const e = steps[t][idx]; out[t] = clockText(e.c); idx = e.prev; }
  // Wo nie eine Uhr zu sehen war, nichts erfinden
  let seen = false;
  for (let t = 0; t < T; t++) { if (samples[t][k]) seen = true; if (!seen) out[t] = null; }
  return out;
}

/** Samples mit geglaetteten Werten (fuer Anzeige und Abgleich). */
export function smoothSamples(samples, opts = {}) {
  const sc = scoreChanges(samples, opts), clock = decodeClock(samples);
  return samples.map((s, i) => [s[0], sc.home.path[i] ?? null, sc.away.path[i] ?? null, clock[i], s[4] ?? null]);
}

/** Naechste gelesene Spieluhr/Viertel zu einer Videozeit (innerhalb von `win` Sekunden). */
export function nearest(samples, t, key, win = 3) {
  const k = IDX[key];
  let best = null, bestD = win + 1e-9;
  let lo = 0, hi = samples.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (samples[m][0] < t) lo = m + 1; else hi = m; }
  for (let i = Math.max(0, lo - 6); i < Math.min(samples.length, lo + 6); i++) {
    const s = samples[i], d = Math.abs(s[0] - t);
    if (s[k] !== null && s[k] !== undefined && d <= bestD) { best = s[k]; bestD = d; }
  }
  return best;
}
