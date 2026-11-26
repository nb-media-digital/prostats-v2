// Macht aus den rohen Ablesungen der Anzeigetafel einen sauberen Spielverlauf.
// Ablesung (Sample): [t, heim, gast, uhr, viertel]  (t in Sekunden Videozeit, Werte oder null)
//
// Einzelne Bilder werden nie fuer sich allein geglaubt. Gesucht wird der Verlauf, der
// - zu moeglichst vielen Ablesungen passt (davor UND danach),
// - die Regeln des Spiels einhaelt: Punkte steigen nur (in Schritten von 1 bis 3),
//   die Uhr laeuft nur rueckwaerts (oder steht), Ausnahmen kosten viel,
// - typische Lesefehler kennt: verlorene Ziffer (14 -> 4), verwechselte Ziffern (8/0, 9/3/5).
// Technisch: Viterbi-Suche (bester Pfad durch alle moeglichen Staende).

export const IDX = { t: 0, home: 1, away: 2, clock: 3, period: 4, foulsHome: 6, foulsAway: 7, shot: 8 };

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

// ---------- Wahrscheinlichkeiten vom Ziffern-Netz ----------
// Neuere Scans speichern je Ablesung in samples[t][5] = { h, a, c, p } pro Feld einen Text:
// je Ziffernplatz 11 Zeichen (0–9, leer) = "wie unwahrscheinlich" (-ln p, in Schritten von 0,35, Basis 36).
// Damit kann der Verlauf abwaegen ("eher 36, vielleicht 38") statt nur eine Ablesung zu kennen.
const PKEY = { home: 'h', away: 'a', clock: 'c', period: 'p', foulsHome: 'fh', foulsAway: 'fa', shot: 's' };
// Hoechstkosten je Bild: Passt eine Ablesung zu gar nichts (Tafel verdeckt, Kamera verschoben, Spieler davor),
// zaehlt sie wie "nicht lesbar" – sie kann dann keinen falschen Stand erzwingen.
const OCC = 3;
const CH = '0123456789x';
const CAP = 5;
/** Vom Nutzer korrigierter Wert an diesem Sample (samples[t][6]) oder undefined. */
const anchorOf = (sample, key) => sample?.[6]?.[PKEY[key]];
export function probsOf(sample, key) {
  const s = sample?.[5]?.[PKEY[key]];
  if (!s || s.length % 11) return null;
  const n = s.length / 11, out = [];
  for (let i = 0; i < n; i++) {
    const m = {};
    for (let j = 0; j < 11; j++) m[CH[j]] = Math.min(CAP, parseInt(s[i * 11 + j], 36) * 0.35);
    out.push(m);
  }
  return out;
}
/**
 * Zweitmeinung (PaddleOCR) fuer ein Feld: samples[t][5]['o' + Kurzname] = "16|0.93".
 * Rueckgabe { txt, conf } oder null.
 */
export function secondOf(sample, key) {
  const v = sample?.[5]?.[`o${PKEY[key]}`];
  if (!v) return null;
  const i = v.lastIndexOf('|');
  return { txt: v.slice(0, i), conf: Math.max(0, Math.min(1, parseFloat(v.slice(i + 1)) || 0)) };
}
/** Kosten eines Musters (z. B. "x915", "?" = beliebige Ziffer) fuer die Platz-Wahrscheinlichkeiten. */
function patternCost(P, pat) {
  if (pat.length !== P.length) return CAP * P.length;
  let c = 0;
  for (let i = 0; i < pat.length; i++) {
    const ch = pat[i];
    if (ch === '?') { let m = CAP; for (let d = 0; d < 10; d++) m = Math.min(m, P[i][d]); c += m; }
    else c += P[i][ch];
  }
  return c;
}

// ---------- Punkte ----------

function bestValue(P) {
  if (!P) return null;
  let txt = '';
  for (const m of P) { let b = 'x'; for (const ch of CH) if (m[ch] < m[b]) b = ch; txt += b; }
  const t = txt.replace(/^x+/, '');
  return t && !t.includes('x') ? parseInt(t, 10) : null;
}

/**
 * Bester steigender Punkteverlauf fuer ein Team.
 * Regeln: Punkte werden NIE weniger. Ein Korb bringt 1, 2 oder 3 Punkte. Groessere Spruenge gibt es nur,
 * wenn zwischen zwei Ablesungen viel Zeit lag (Luecke im Scan) – je kuerzer die Luecke, desto teurer.
 * allowed: optionale Liste der Staende laut Spielbericht (dann sind nur diese moeglich).
 * expect:  optional je Sample [min, max] laut Play-by-Play an dieser Spielzeit (weiche Vorgabe).
 * Rueckgabe: { start, changes: [{ t, from, to, flag, support }], path, blocked }
 */
export function decodeScore(samples, key, { allowed = null, expect = null, trust = null } = {}) {
  const k = IDX[key], T = samples.length;
  if (!T) return { start: null, changes: [], path: [], blocked: [] };
  const hasP = samples.some((s) => probsOf(s, key));
  const rep = allowed?.length > 0;
  let values;
  if (rep) values = [...new Set([0, ...allowed])].sort((a, b) => a - b);
  else {
    const counts = new Map();
    for (const s of samples) if (Number.isFinite(s[k])) counts.set(s[k], (counts.get(s[k]) || 0) + 1);
    for (const s of samples) { const v = bestValue(probsOf(s, key)); if (v !== null) counts.set(v, (counts.get(v) || 0) + 1); }
    for (const s of samples) { const v = anchorOf(s, key); if (v !== undefined) counts.set(v, (counts.get(v) || 0) + 2); }
    let max = 0;
    for (const [v, n] of counts) if (n >= 2 && v > max) max = v;
    if (expect) for (const e of expect) if (e && e[1] > max) max = e[1];
    max = Math.min(250, max + 3);
    values = Array.from({ length: max + 1 }, (_, i) => i);
  }
  const S = values.length, strs = values.map(String);
  // Sprungkosten: 1–3 Punkte = ein Korb (normal). Mehr nur bei Luecken im Scan.
  const STEP = hasP ? 4 : 2.5;
  const up = (i, j, dt) => {
    if (rep) { const n = j - i; return n === 1 ? 2 : (dt <= 6 ? 12 : 5) + 3 * (n - 2); }
    const d = values[j] - values[i];
    if (d <= 3) return STEP;
    const gap = dt <= 4 ? 4 : dt <= 10 ? 2 : dt <= 30 ? 1.2 : 0.8;      // kurze Luecke -> grosser Sprung kaum moeglich
    return (STEP + 5 + 1.5 * (d - 3)) * gap;
  };
  const NEAR = rep ? 3 : 6;
  let D = new Float64Array(S), N = new Float64Array(S);
  const back = new Int16Array(T * S);
  const pbpCost = (t, v) => {
    const e = expect?.[t];
    if (!e) return 0;
    const dist = v < e[0] ? e[0] - v : v > e[1] ? v - e[1] : 0;
    return dist ? Math.min(5, 2.2 + 0.4 * dist) : 0;
  };
  const obsCost = (t, j) => {
    const A = anchorOf(samples[t], key);
    if (A !== undefined) return values[j] === A ? 0 : 1000;                 // vom Nutzer korrigiert
    const P = probsOf(samples[t], key);
    let c;
    if (P) { const v = strs[j]; c = v.length > P.length ? OCC : Math.min(OCC, 0.8 * patternCost(P, v.padStart(P.length, 'x'))); }
    else { const o = samples[t][k]; c = Number.isFinite(o) ? Math.min(2.6, readingCost(String(o), strs[j])) : NULL_COST; }
    const Q = secondOf(samples[t], key);
    const qt = Q ? Q.txt.replace(/\D/g, '').replace(/^0+(?=\d)/, '') : '';    // "2.16" -> "216" (Punkt = Stoerung)
    if (/^\d{1,3}$/.test(qt)) c += qt === strs[j] ? 0 : (0.6 + 1.6 * Q.conf) * (readingCost(qt, strs[j]) >= 1 ? 1 : 0.6);
    return (trust ? trust[t] : 1) * c + pbpCost(t, values[j]);
  };
  for (let j = 0; j < S; j++) D[j] = obsCost(0, j) + values[j] * 0.02; // leicht bevorzugt: Start bei kleinen Werten
  const pre = new Float64Array(S), preI = new Int16Array(S);
  for (let t = 1; t < T; t++) {
    const dt = Math.max(0.5, samples[t][0] - samples[t - 1][0]);
    for (let j = 0; j < S; j++) {
      if (j === 0 || D[j] < pre[j - 1]) { pre[j] = D[j]; preI[j] = j; } else { pre[j] = pre[j - 1]; preI[j] = preI[j - 1]; }
    }
    for (let j = 0; j < S; j++) {
      let best = D[j], bi = j;                                         // bleibt (nie zurueck!)
      for (let i = Math.max(0, j - NEAR); i < j; i++) { const c = D[i] + up(i, j, dt); if (c < best) { best = c; bi = i; } }
      if (j - NEAR - 1 >= 0) { const i = preI[j - NEAR - 1], c = D[i] + up(i, j, dt); if (c < best) { best = c; bi = i; } }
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
    for (let u = t; u < Math.min(T, t + 8) && path[u] === path[t]; u++) {
      const P = probsOf(samples[u], key), o = P ? bestValue(P) : samples[u][k];
      if (Number.isFinite(o)) { seen++; if (o === to) agree++; }
    }
    changes.push({ t: samples[t][0], from, to, flag: to - from > 3 ? 'sprung' : null, support: seen ? agree / seen : 0 });
  }
  // Bilder, zu denen der Stand gar nicht passt (verdeckt/unlesbar)
  const blocked = hasP ? path.map((p, t) => (obsCost(t, p) - pbpCost(t, values[p])) / (trust ? trust[t] || 1 : 1) >= OCC - 1e-9) : path.map((_, t) => !Number.isFinite(samples[t][k]));
  return { start: values[path[0]], changes, path: path.map((p) => values[p]), blocked };
}

const optKey = (o) => `${o.allowedHome?.length || 0}|${o.allowedAway?.length || 0}|${o.pbpHome?.length || 0}|${o.pbpAway?.length || 0}`;
const cache = new WeakMap();
/**
 * Beide Teams auf einmal.
 * allowedHome/allowedAway: Staende laut Bericht (optional).
 * pbpHome/pbpAway: Koerbe laut Play-by-Play [{ viertel, sec, stand }] (optional) – dann wird ueber die
 * gelesene Spieluhr geprueft, welcher Stand zu dieser Spielzeit ueberhaupt moeglich ist.
 */
export function scoreChanges(samples, opts = {}) {
  if (opts.pbpHome?.length || opts.pbpAway?.length) return analyse(samples, opts).score;
  const key = `${samples.length}|${optKey(opts)}`;
  const c = cache.get(samples);
  if (c && c.key === key) return c.res;
  const res = decodeBoth(samples, opts, null, null);
  cache.set(samples, { key, res });
  return res;
}

/**
 * Beide Teams, in zwei Durchgaengen: Bilder, in denen ein Team gar nicht zum Verlauf passt
 * (Tafel verdeckt, Kamera geschwenkt), zaehlen beim anderen Team nur noch wenig – sonst kann
 * eine minutenlang falsch gelesene Tafel einen Stand erzwingen, der nie wieder zurueckgeht.
 */
function decodeBoth(samples, opts, exH, exA) {
  const run = (trustH, trustA) => ({
    home: decodeScore(samples, 'home', { allowed: opts.allowedHome, expect: exH, trust: trustH }),
    away: decodeScore(samples, 'away', { allowed: opts.allowedAway, expect: exA, trust: trustA }),
  });
  const first = run(null, null);
  if (!samples.some((s) => s[5])) return first;              // alte Scans ohne Wahrscheinlichkeiten
  const bh = first.home.blocked, ba = first.away.blocked;
  const tH = samples.map((_, i) => (ba[i] ? 0.3 : 1)), tA = samples.map((_, i) => (bh[i] ? 0.3 : 1));
  if (!tH.some((v) => v < 1) && !tA.some((v) => v < 1)) return first;
  return run(tH, tA);
}

/** Gespielte Sekunden seit Spielbeginn (FIBA: 4 x 10 min, Verlaengerung 5 min). sec = Restzeit. */
export function elapsedOf(period, sec) {
  if (!period || sec === null || sec === undefined) return null;
  return period <= 4 ? (period - 1) * 600 + (600 - sec) : 2400 + (period - 5) * 300 + (300 - sec);
}

/**
 * Welcher Stand ist laut Play-by-Play zu jedem Sample moeglich? Ueber Viertel + gelesene Uhr.
 * events: [{ viertel, sec, stand }]. Rueckgabe je Sample [min, max] oder null (Uhr unbekannt / Pause).
 */
export function pbpExpect(events, period, clock, { tol = 8 } = {}) {
  const ev = events.filter((e) => Number.isFinite(e.stand) && e.sec !== null && e.sec !== undefined)
    .map((e) => [elapsedOf(e.viertel, e.sec), e.stand]).filter((e) => e[0] !== null).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  if (!ev.length) return null;
  const at = (g) => { let lo = 0, hi = ev.length; while (lo < hi) { const m = (lo + hi) >> 1; if (ev[m][0] <= g) lo = m + 1; else hi = m; } return lo ? ev[lo - 1][1] : 0; };
  const sec = (txt) => (txt ? parseInt(txt.slice(0, -2) || '0', 10) * 60 + parseInt(txt.slice(-2), 10) : null);
  return clock.text.map((txt, i) => {
    if (clock.mode[i] === 'up' || !period[i]) return null;
    const c = sec(txt);
    if (c === null || c > (period[i] <= 4 ? 600 : 300)) return null;
    const g = elapsedOf(period[i], c);
    return [at(g - tol), at(g + tol)];
  });
}

// ---------- Spieluhr ----------

const clockText = (sec) => `${Math.floor(sec / 60)}${String(sec % 60).padStart(2, '0')}`;
const pad2 = (n) => String(n).padStart(2, '0');

/**
 * Moegliche Bedeutungen einer Uhr-Ablesung in Sekunden.
 * Ablesung mit Platzangaben ("x915" = 9:15, "1000" = 10:00, "552x" = 55,2 s in der letzten Minute)
 * oder alt ohne Plaetze ("915").
 */
export function clockReadings(raw) {
  if (!raw) return [];
  const out = new Set();
  if (/^[\dx]+$/.test(raw) && raw.includes('x')) {
    // letzte Minute: Sekunden.Zehntel, linksbuendig ("552x" oder "x52x" fuer 5,2 s)
    const m = raw.match(/^x?(\d{1,2})(\d)x+$/);
    if (m) out.add(parseInt(m[1], 10));
  }
  const d = raw.replace(/x/g, '');
  if (/^\d{3,4}$/.test(d)) { const mm = parseInt(d.slice(0, -2), 10), ss = parseInt(d.slice(-2), 10); if (ss < 60) out.add(mm * 60 + ss); }
  if (/^\d{2,3}$/.test(d)) { const ss = parseInt(d.slice(0, 2), 10); if (ss < 60) out.add(ss); } // 55.2 ohne Plaetze
  if (/^\d{2,3}$/.test(d)) { const v = parseInt(`1${d.padStart(3, '0')}`.slice(-4), 10); const mm = Math.floor(v / 100), ss = v % 100; if (ss < 60) out.add(mm * 60 + ss); } // verlorene 1 vorne (10:00 -> 0:00)
  return [...out];
}

/** Text der Zweitmeinung ("9:07", "55.2", "907") -> moegliche Sekunden. */
export function paddleClock(txt) {
  if (!txt) return [];
  let m = txt.match(/^(\d{1,2})[:.](\d{2})$/);
  if (m && +m[2] < 60) return [+m[1] * 60 + +m[2]];
  m = txt.match(/^(\d{1,2})[.,](\d)$/);                   // letzte Minute: 55.2
  if (m) return [+m[1]];
  return /^\d{1,4}$/.test(txt) ? clockReadings(txt) : [];
}

/** Anzeige-Muster einer Uhrzeit fuer n Ziffernplaetze: m:ss rechtsbuendig, in der letzten Minute auch ss.z */
function clockPatterns(sec, n) {
  const pats = [];
  const mss = clockText(sec);
  if (mss.length <= n) pats.push(mss.padStart(n, 'x'));
  // 10:00: die fuehrende 1 ist oft kaum zu sehen (schmal, am Rand der Box) -> auch ohne sie gueltig
  if (sec === 600 && n >= 4) pats.push('x000');
  if (sec < 60) {
    // letzte Minute "ss.z": Sekunden links, Zehntel dahinter; bei 4 Plaetzen bleibt der rechte dunkel
    const ss = sec >= 10 ? String(sec) : `x${sec}`;          // fuehrende 0 dunkel oder als 0
    for (const s2 of new Set([ss, pad2(sec)])) {
      const p = `${s2}?`;
      if (p.length < n) pats.push(p.padEnd(n, 'x'));
      else if (p.length === n) pats.push(p);
    }
  }
  return pats;
}

/**
 * Glaettet die Spieluhr. Die Uhr kann
 * - im Takt der Videozeit rueckwaerts laufen (Spiel laeuft),
 * - stehen (Unterbrechung),
 * - vorwaerts laufen (Pausen-/Auszeit-Zaehler, z. B. nach Viertelende 0:00, 0:01, ...),
 * - springen (neues Viertel 10:00, Halbzeit, Schnitt im Video) – das kostet.
 * Flackernde Einzelbilder werden ueberstimmt; in der letzten Minute wird "55.2" als 55 s verstanden.
 * Rueckgabe: { text: ["915", ...] (wie bisher), mode: ['run'|'stop'|'up'|'jump', ...] }
 */
export function decodeClockFull(samples, { beam = 160 } = {}) {
  const k = IDX.clock, T = samples.length;
  const has = (t) => samples[t][k] || probsOf(samples[t], 'clock');
  if (!T || !samples.some((_, t) => has(t))) return { text: samples.map(() => null), mode: samples.map(() => null) };
  // Basketball (FIBA): Viertel 10:00, Verlaengerung 5:00, Pausen-Uhren bis 15:00. Groessere Werte sind fast immer Lesefehler.
  const prior = (c) => (c <= 600 ? 0 : c <= 900 ? 0.5 : c <= 1200 ? 2 : 6);
  const obsCost = (t, c) => {
    const A = anchorOf(samples[t], 'clock');
    if (A !== undefined) return clockText(c) === A ? 0 : 1000;
    const P = probsOf(samples[t], 'clock');
    const Q = secondOf(samples[t], 'clock'), qs = Q ? paddleClock(Q.txt) : null;
    const q = qs?.length ? (qs.includes(c) ? 0 : 0.5 + 1.5 * Q.conf) : 0;
    if (P) { let m = CAP * P.length; for (const p of clockPatterns(c, P.length)) m = Math.min(m, patternCost(P, p)); return Math.min(3.5, 0.6 * m) + prior(c) + q; }
    const o = samples[t][k];
    if (!o) return NULL_COST;
    if (clockReadings(o).includes(c)) return 0;
    return readingCost(o.replace(/x/g, ''), clockText(c));
  };
  const seeds = (t) => {
    const out = new Set(clockReadings(samples[t][k]));
    const P = probsOf(samples[t], 'clock');
    if (P) {
      // beste und zweitbeste Lesart je Platz
      const opts = P.map((m) => Object.keys(m).sort((a, b) => m[a] - m[b]).slice(0, 2));
      const combos = [''];
      for (const o of opts) { const nx = []; for (const c of combos) for (const ch of o) nx.push(c + ch); combos.splice(0, combos.length, ...nx.slice(0, 16)); }
      for (const c of combos) for (const v of clockReadings(c)) out.add(v);
    }
    if (out.has(0)) out.add(600);   // "0:00" kann auch 10:00 mit unsichtbarer 1 sein
    const Q = secondOf(samples[t], 'clock');
    if (Q) for (const v of paddleClock(Q.txt)) out.add(v);
    const A = anchorOf(samples[t], 'clock');
    if (A !== undefined) { const v = parseInt(A.slice(0, -2) || '0', 10) * 60 + parseInt(A.slice(-2), 10); if (Number.isFinite(v)) out.add(v); }
    return [...out].filter((v) => v <= 3600);
  };
  const steps = [];
  let cur = [];
  for (const c of new Set(seeds(0))) cur.push({ c, cost: obsCost(0, c), prev: -1, mode: 'jump' });
  if (!cur.length) cur.push({ c: 600, cost: NULL_COST + 3, prev: -1, mode: 'jump' });
  steps.push(cur);
  for (let t = 1; t < T; t++) {
    const dt = Math.max(1, Math.round(samples[t][0] - samples[t - 1][0]));
    const cand = new Set(seeds(t));
    for (const p of cur) { cand.add(p.c); for (const d of [dt - 1, dt, dt + 1]) { if (p.c - d >= 0) cand.add(p.c - d); cand.add(p.c + d); } }
    const next = [];
    for (const c of cand) {
      let best = Infinity, bi = -1, bm = 'stop';
      cur.forEach((p, i) => {
        const fall = p.c - c;
        let tr, m;
        if (Math.abs(fall - dt) <= 1 && fall > 0) { tr = p.mode === 'up' ? 1.5 : 0; m = 'run'; }      // Uhr laeuft
        else if (fall === 0) { tr = p.mode === 'stop' || p.mode === 'jump' ? 0.1 : 0.4; m = 'stop'; } // Uhr steht
        else if (Math.abs(-fall - dt) <= 1) { tr = p.mode === 'up' ? 0.2 : 4; m = 'up'; }              // zaehlt hoch (Pause)
        else if (fall > 0) { tr = c <= 1 ? 3 : 3 + 0.01 * fall; m = 'jump'; }                          // Sprung runter (Schnitt; 0:00 = Auszeit-/Pausenzaehler startet)
        else { tr = 5; m = 'jump'; }                                                                     // Sprung hoch (neues Viertel)
        const v = p.cost + tr;
        if (v < best) { best = v; bi = i; bm = m; }
      });
      next.push({ c, cost: best + obsCost(t, c), prev: bi, mode: bm });
    }
    next.sort((a, b) => a.cost - b.cost);
    cur = next.slice(0, beam);
    steps.push(cur);
  }
  const text = new Array(T), mode = new Array(T);
  let idx = 0;
  for (let t = T - 1; t >= 0; t--) { const e = steps[t][idx]; text[t] = clockText(e.c); mode[t] = e.mode; idx = e.prev; }
  let seen = false;
  for (let t = 0; t < T; t++) { if (has(t)) seen = true; if (!seen) { text[t] = null; mode[t] = null; } }
  return { text, mode };
}

/** Wie bisher: nur die Uhr-Texte ("915" fuer 9:15). */
export function decodeClock(samples, opts = {}) { return decodeClockFull(samples, opts).text; }

/**
 * Viertelgrenzen aus der Uhr: Die Uhr springt auf 10:00 (Viertel) bzw. 5:00 (Verlaengerung) hoch,
 * nachdem sie vorher (fast) abgelaufen war. Rueckgabe: Indizes der Samples, an denen ein neues Viertel beginnt.
 */
export function periodStarts(samples, clock = decodeClockFull(samples)) {
  const sec = (txt) => (txt ? parseInt(txt.slice(0, -2) || '0', 10) * 60 + parseInt(txt.slice(-2), 10) : null);
  const out = [];
  let low = false, lastStart = -Infinity;
  for (let t = 0; t < samples.length; t++) {
    const c = sec(clock.text[t]);
    if (c === null) continue;
    if (c <= 90) low = true;                                  // Uhr war (fast) abgelaufen
    if (low && (Math.abs(c - 600) <= 2 || Math.abs(c - 300) <= 2) && samples[t][0] - lastStart > 120) {
      out.push(t); low = false; lastStart = samples[t][0];
    }
  }
  return out;
}

/** Viertel: steigt nur (1, 2, 3, 4, Verlaengerung). Nutzt die Viertel-Anzeige und die Spruenge der Uhr. */
export function decodePeriod(samples, { starts = null } = {}) {
  const k = IDX.period, T = samples.length, V = 9;
  if (!T) return [];
  const hasObs = samples.some((s) => s[k] || probsOf(s, 'period'));
  const boundary = new Set(starts || []);
  if (!hasObs && !boundary.size) return samples.map(() => null);
  const obs = (t, v) => {
    const P = probsOf(samples[t], 'period');
    if (P) return Math.min(OCC, patternCost(P, String(v).padStart(P.length, 'x')));
    const o = samples[t][k];
    return o ? (+o === v ? 0 : 1.5) : 0.3;
  };
  let D = Array.from({ length: V }, (_, i) => obs(0, i + 1) + i * 0.8);
  const back = [];
  for (let t = 1; t < T; t++) {
    const N = [], B = [];
    const up1 = boundary.has(t) ? 0 : hasObs ? 4 : 1e6;          // ohne Anzeige: nur an Uhr-Spruengen
    const stay = boundary.has(t) && !hasObs ? 1e6 : boundary.has(t) ? 1.5 : 0;
    for (let j = 0; j < V; j++) {
      let best = D[j] + stay, bi = j;
      if (j > 0 && D[j - 1] + up1 < best) { best = D[j - 1] + up1; bi = j - 1; }
      for (let i = 0; i < j - 1; i++) if (D[i] + 10 < best) { best = D[i] + 10; bi = i; }
      for (let i = j + 1; i < V; i++) if (D[i] + 14 < best) { best = D[i] + 14; bi = i; }
      N.push(best + obs(t, j + 1)); B.push(bi);
    }
    D = N; back.push(B);
  }
  let j = D.indexOf(Math.min(...D));
  const out = new Array(T);
  for (let t = T - 1; t >= 0; t--) { out[t] = j + 1; if (t) j = back[t - 1][j]; }
  return out;
}

/**
 * Teamfouls: steigen im Viertel nur (meist um 1), zu Beginn eines Viertels zurueck auf 0.
 * key: 'foulsHome' | 'foulsAway'. starts: Viertelanfaenge (Sample-Indizes).
 */
export function decodeFouls(samples, key, { starts = [] } = {}) {
  const T = samples.length, V = 10;
  if (!T || !samples.some((s) => probsOf(s, key))) return samples.map(() => null);
  const boundary = new Set(starts);
  const obs = (t, v) => {
    const A = anchorOf(samples[t], key);
    if (A !== undefined) return v === A ? 0 : 1000;
    const P = probsOf(samples[t], key); return P ? Math.min(OCC, 0.8 * patternCost(P, String(v).padStart(P.length, 'x'))) : 0;
  };
  let D = Array.from({ length: V }, (_, v) => obs(0, v) + v * 0.3);
  const back = [];
  for (let t = 1; t < T; t++) {
    const N = [], B = [], reset = boundary.has(t) ? 0.5 : 12;
    for (let v = 0; v < V; v++) {
      let best = D[v], bi = v;
      if (v > 0 && D[v - 1] + 3 < best) { best = D[v - 1] + 3; bi = v - 1; }
      if (v > 1 && D[v - 2] + 7 < best) { best = D[v - 2] + 7; bi = v - 2; }
      if (v === 0) for (let i = 1; i < V; i++) if (D[i] + reset < best) { best = D[i] + reset; bi = i; }
      if (v > 0) for (let i = v + 1; i < V; i++) if (D[i] + 25 < best) { best = D[i] + 25; bi = i; }   // Korrektur
      N.push(best + obs(t, v)); B.push(bi);
    }
    D = N; back.push(B);
  }
  let j = D.indexOf(Math.min(...D));
  const out = new Array(T);
  for (let t = T - 1; t >= 0; t--) { out[t] = j; if (t) j = back[t - 1][j]; }
  return out;
}

/**
 * 24-Sekunden-Uhr: laeuft im Videotakt runter oder steht, springt auf 24 oder 14 zurueck,
 * ist aus (dunkel), wenn weniger als 24 s Spielzeit uebrig sind. Rueckgabe: Sekunden je Sample oder null (aus).
 */
export function decodeShot(samples) {
  const T = samples.length, OFF = 25;
  if (!T || !samples.some((s) => probsOf(s, 'shot'))) return samples.map(() => null);
  const obs = (t, v) => {
    const A = anchorOf(samples[t], 'shot');
    if (A !== undefined) return v === A ? 0 : 1000;
    const P = probsOf(samples[t], 'shot');
    if (!P) return 0;
    if (v === OFF) return Math.min(OCC, 0.8 * patternCost(P, 'x'.repeat(P.length)));
    const txt = String(v);
    let m = patternCost(P, txt.padStart(P.length, 'x'));
    if (v < 10 && P.length >= 2) m = Math.min(m, patternCost(P, `0${v}`.padStart(P.length, 'x')));
    return Math.min(OCC, 0.8 * m);
  };
  let D = Array.from({ length: OFF + 1 }, (_, v) => obs(0, v));
  const back = [];
  for (let t = 1; t < T; t++) {
    const dt = Math.max(1, Math.round(samples[t][0] - samples[t - 1][0]));
    const N = [], B = [];
    for (let v = 0; v <= OFF; v++) {
      let best = D[v] + (v === OFF ? 0 : 0.3), bi = v;                      // steht / bleibt aus
      for (const d of [dt - 1, dt, dt + 1]) { const u = v + d; if (d > 0 && u <= 24 && D[u] < best) { best = D[u]; bi = u; } } // laeuft
      if (v === 24 || v === 14) for (let u = 0; u <= OFF; u++) if (u !== v && D[u] + 1 < best) { best = D[u] + 1; bi = u; } // Reset
      if (v === OFF) for (let u = 0; u <= 24; u++) if (D[u] + 2 < best) { best = D[u] + 2; bi = u; } // geht aus
      for (let u = 0; u <= OFF; u++) if (D[u] + 5 < best) { best = D[u] + 5; bi = u; }            // sonstiger Sprung
      N.push(best + obs(t, v)); B.push(bi);
    }
    D = N; back.push(B);
  }
  let j = D.indexOf(Math.min(...D));
  const out = new Array(T);
  for (let t = T - 1; t >= 0; t--) { out[t] = j === OFF ? null : j; if (t) j = back[t - 1][j]; }
  return out;
}

/**
 * Unterbrechungen aus der Spieluhr: Auszeit (Uhr steht lange mitten im Viertel) und Pause
 * (Uhr bei 0:00 oder zaehlt hoch, zwischen den Vierteln). Rueckgabe: [{ from, to, kind: 'auszeit'|'pause' }]
 */
export function findBreaks(samples, clock = decodeClockFull(samples), { minUp = 55 } = {}) {
  // In der Halle zaehlt die Uhr bei Auszeiten und Pausen sichtbar hoch (0:00, 0:01, ...).
  // Auszeit/Pause nur, wenn sie dabei mindestens etwa 1 Minute hochlaeuft. Lief die Spieluhr davor ab (0:00) = Pause.
  const sec = (txt) => (txt ? parseInt(txt.slice(0, -2) || '0', 10) * 60 + parseInt(txt.slice(-2), 10) : null);
  const T = samples.length, raw = clock.text.map(sec), out = [];
  // Ausreisser glaetten (Median aus 5)
  const v = raw.map((_, i) => {
    const w = raw.slice(Math.max(0, i - 2), i + 3).filter((x) => x !== null).sort((p, q) => p - q);
    return w.length ? w[w.length >> 1] : null;
  });
  let i = 0;
  while (i < T) {
    if (v[i] === null || v[i] > 5) { i++; continue; }          // Zaehler beginnt bei 0:00
    let j = i, top = v[i], miss = 0, k = i;
    while (k + 1 < T && miss <= 3) {
      k++;
      const dt = Math.max(1, Math.round(samples[k][0] - samples[k - 1][0]));
      if (v[k] !== null && v[k] >= top && v[k] <= top + dt * 3 + 2) { if (v[k] > top) { top = v[k]; j = k; } miss = 0; } else miss++;
    }
    if (top - v[i] >= minUp) {
      // Pause, wenn danach ein neues Viertel beginnt (Uhr zeigt 10:00 bzw. 5:00), sonst Auszeit
      let next = false;
      for (let q = j + 1; q < T && samples[q][0] - samples[j][0] <= 40; q++) if (raw[q] === 600 || raw[q] === 300) { next = true; break; }
      out.push({ from: samples[i][0], to: samples[j][0], kind: next ? 'pause' : 'auszeit' });
      i = j + 1;
    } else i++;
  }
  return out;
}

const fullCache = new WeakMap();
/** Alles auf einmal (gecacht): Punkte, Uhr, Viertel, Teamfouls, 24 s, Unterbrechungen. */
export function analyse(samples, opts = {}) {
  const key = `${samples.length}|${optKey(opts)}`;
  const c = fullCache.get(samples);
  if (c && c.key === key) return c.res;
  const clock = decodeClockFull(samples), starts = periodStarts(samples, clock);
  const period = decodePeriod(samples, { starts });
  const exH = opts.pbpHome?.length ? pbpExpect(opts.pbpHome, period, clock) : null;
  const exA = opts.pbpAway?.length ? pbpExpect(opts.pbpAway, period, clock) : null;
  const score = decodeBoth(samples, opts, exH, exA);
  const res = {
    score, clock, starts, period,
    foulsHome: decodeFouls(samples, 'foulsHome', { starts }),
    foulsAway: decodeFouls(samples, 'foulsAway', { starts }),
    breaks: findBreaks(samples, clock),
  };
  fullCache.set(samples, { key, res });
  return res;
}

/**
 * Samples mit geglaetteten Werten (fuer Anzeige und Abgleich).
 * [t, heim, gast, uhr, viertel, uhr-modus, foulsHeim, foulsGast, 24s]
 */
export function smoothSamples(samples, opts = {}) {
  const a = analyse(samples, opts);
  return samples.map((s, i) => [s[0], a.score.home.path[i] ?? null, a.score.away.path[i] ?? null, a.clock.text[i], a.period[i] ?? null, a.clock.mode[i], a.foulsHome[i] ?? null, a.foulsAway[i] ?? null, null]);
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

/**
 * Videozeit zu einer Spielzeit (Viertel + Restzeit auf der Uhr, z. B. aus einem Play-by-Play).
 * smoothed: Ergebnis von smoothSamples. sec: Restzeit in Sekunden. Liefert die Videozeit oder null.
 * Die Uhr steht oft bei derselben Zeit (Freiwuerfe, Auszeit): dann der Moment, in dem sie dort ankam.
 */
export function videoTimeFor(smoothed, period, sec) {
  const s2 = (txt) => (txt ? parseInt(txt.slice(0, -2) || '0', 10) * 60 + parseInt(txt.slice(-2), 10) : null);
  let best = null, bestD = Infinity;
  for (let i = 0; i < smoothed.length; i++) {
    const r = smoothed[i];
    if (period && r[4] && r[4] !== period) continue;
    const c = s2(r[3]);
    if (c === null) continue;
    const d = Math.abs(c - sec);
    if (d < bestD || (d === bestD && best !== null && r[0] < best)) { bestD = d; best = r[0] - (c - sec); }
    if (d === 0 && best !== null) break;                     // erster Zeitpunkt mit genau dieser Uhrzeit
  }
  return bestD <= 20 ? best : null;
}

/** Bester Einzelwert einer Ablesung fuer ein Feld (aus den Wahrscheinlichkeiten, sonst Rohwert). */
export function readValue(sample, key) {
  const v = bestValue(probsOf(sample, key));
  if (v !== null) return v;
  const o = sample?.[IDX[key]];
  return Number.isFinite(o) ? o : null;
}

/**
 * Genauigkeit messen: Scan gegen Play-by-Play. Für jedes Bild mit lesbarer Uhr ist bekannt, welcher Stand
 * laut Play-by-Play möglich ist. Rückgabe { n, home, away, both, rawHome, rawAway } (Anteile 0..1) oder null.
 *  home/away/both: geglätteter Verlauf passt · rawHome/rawAway: einzelne Ablesung (ohne Verlauf) passt.
 */
export function accuracy(samples, opts = {}) {
  if (!opts.pbpHome?.length || !opts.pbpAway?.length || !samples?.length) return null;
  const a = analyse(samples, opts);
  const eh = pbpExpect(opts.pbpHome, a.period, a.clock), ea = pbpExpect(opts.pbpAway, a.period, a.clock);
  if (!eh || !ea) return null;
  const inR = (v, e) => v !== null && v !== undefined && v >= e[0] && v <= e[1];
  let n = 0, h = 0, w = 0, b = 0, rh = 0, ra = 0, nrh = 0, nra = 0;
  for (let i = 0; i < samples.length; i++) {
    if (!eh[i] || !ea[i]) continue;
    n++;
    const okH = inR(a.score.home.path[i], eh[i]), okA = inR(a.score.away.path[i], ea[i]);
    h += okH; w += okA; b += okH && okA;
    const vh = readValue(samples[i], 'home'), va = readValue(samples[i], 'away');
    if (vh !== null) { nrh++; rh += inR(vh, eh[i]); }
    if (va !== null) { nra++; ra += inR(va, ea[i]); }
  }
  if (!n) return null;
  return { n, home: h / n, away: w / n, both: b / n, rawHome: nrh ? rh / nrh : null, rawAway: nra ? ra / nra : null };
}
