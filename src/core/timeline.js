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
 * allowed: optionale Liste der Staende laut Spielbericht (dann sind nur diese moeglich).
 * Rueckgabe: { start, changes: [{ t, from, to, flag, support }], path }
 */
export function decodeScore(samples, key, { allowed = null } = {}) {
  const k = IDX[key], T = samples.length;
  if (!T) return { start: null, changes: [], path: [] };
  const hasP = samples.some((s) => probsOf(s, key));
  let values;
  if (allowed?.length) values = [...new Set([0, ...allowed])].sort((a, b) => a - b);
  else {
    const counts = new Map();
    for (const s of samples) if (Number.isFinite(s[k])) counts.set(s[k], (counts.get(s[k]) || 0) + 1);
    for (const s of samples) { const v = bestValue(probsOf(s, key)); if (v !== null) counts.set(v, (counts.get(v) || 0) + 1); }
    for (const s of samples) { const v = anchorOf(s, key); if (v !== undefined) counts.set(v, (counts.get(v) || 0) + 2); }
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
    if (hasP) return d <= 3 ? 4 : d <= 6 ? 9 : 12;
    return d <= 3 ? 2.5 : d <= 6 ? 5.5 : 8;
  };
  // Punkte werden im Spiel nie weniger. Eine echte Korrektur am Kampfgericht ist selten -> sehr teuer.
  const DOWN = hasP ? 400 : 14, NEAR = allowed?.length ? 3 : 6;
  let D = new Float64Array(S), N = new Float64Array(S);
  const back = new Int16Array(T * S);
  const obsCost = (t, j) => {
    const A = anchorOf(samples[t], key);
    if (A !== undefined) return values[j] === A ? 0 : 1000;                 // vom Nutzer korrigiert
    const P = probsOf(samples[t], key);
    if (P) { const v = strs[j]; return v.length > P.length ? OCC : Math.min(OCC, 0.8 * patternCost(P, v.padStart(P.length, 'x'))); }
    const o = samples[t][k]; return Number.isFinite(o) ? readingCost(String(o), strs[j]) : NULL_COST;
  };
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
      if (j - NEAR - 1 >= 0) { const i = preI[j - NEAR - 1], c = D[i] + (allowed?.length ? up(i, j) : (hasP ? 12 : 8) + 0.15 * (values[j] - values[i])); if (c < best) { best = c; bi = i; } }
      if (hasP && !allowed?.length) {
        // Korrektur am Kampfgericht: hoechstens 3 Punkte zurueck und nur, wenn es minutenlang so bleibt
        // (verdeckte Tafel oder verschobene Kamera erzeugen sonst falsche Rueckspruenge)
        for (let i = j + 1; i <= Math.min(S - 1, j + 3); i++) { const c = D[i] + DOWN; if (c < best) { best = c; bi = i; } }
      } else if (j + 1 < S) { const i = sufI[j + 1], c = D[i] + DOWN; if (c < best) { best = c; bi = i; } }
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
  // Bilder, zu denen der Stand gar nicht passt (verdeckt/unlesbar)
  const blocked = hasP ? path.map((p, t) => obsCost(t, p) >= OCC - 1e-9) : path.map((_, t) => !Number.isFinite(samples[t][k]));
  return { start: values[path[0]], changes, path: path.map((p) => values[p]), blocked };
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
    if (P) { let m = CAP * P.length; for (const p of clockPatterns(c, P.length)) m = Math.min(m, patternCost(P, p)); return Math.min(3.5, 0.6 * m) + prior(c); }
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
  const key = `${samples.length}|${opts.allowedHome?.length || 0}|${opts.allowedAway?.length || 0}`;
  const c = fullCache.get(samples);
  if (c && c.key === key) return c.res;
  const sc = scoreChanges(samples, opts), clock = decodeClockFull(samples), starts = periodStarts(samples, clock);
  const res = {
    score: sc, clock, starts,
    period: decodePeriod(samples, { starts }),
    foulsHome: decodeFouls(samples, 'foulsHome', { starts }),
    foulsAway: decodeFouls(samples, 'foulsAway', { starts }),
    shot: decodeShot(samples),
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
  return samples.map((s, i) => [s[0], a.score.home.path[i] ?? null, a.score.away.path[i] ?? null, a.clock.text[i], a.period[i] ?? null, a.clock.mode[i], a.foulsHome[i] ?? null, a.foulsAway[i] ?? null, a.shot[i] ?? null]);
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
