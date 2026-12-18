// Macht aus den rohen Ablesungen der Anzeigetafel einen sauberen Spielverlauf.
// Ablesung (Sample): [t, heim, gast, uhr, viertel]  (t in Sekunden Videozeit, Werte oder null)
//
// Einzelne Bilder werden nie fuer sich allein geglaubt. Gesucht wird der Verlauf, der
// - zu moeglichst vielen Ablesungen passt (davor UND danach),
// - die Regeln des Spiels einhaelt: Punkte steigen nur (in Schritten von 1 bis 3),
//   die Uhr laeuft nur rueckwaerts (oder steht), Ausnahmen kosten viel,
// - typische Lesefehler kennt: verlorene Ziffer (14 -> 4), verwechselte Ziffern (8/0, 9/3/5).
// Technisch: Viterbi-Suche (bester Pfad durch alle moeglichen Staende).

import { findGameStart, rowsFromSamples } from './tafel.js';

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
 * Regeln: Ein Korb bringt 1, 2 oder 3 Punkte. Weniger werden Punkte nur durch eine Korrektur des Kampfgerichts
 * (1–3 Punkte zurueck, teuer: muss ueber mehrere Bilder klar zu sehen sein, Markierung 'korrektur'). Groessere Spruenge gibt es nur,
 * wenn zwischen zwei Ablesungen viel Zeit lag (Luecke im Scan) – je kuerzer die Luecke, desto teurer.
 * allowed: optionale Liste der Staende laut Spielbericht (dann sind nur diese moeglich).
 * expect:  optional je Sample [min, max] laut Play-by-Play an dieser Spielzeit (weiche Vorgabe).
 * noDown:  true = keine Korrekturen nach unten; Array = je Bild verboten (z. B. Kamera verschoben).
 * Rueckgabe: { start, changes: [{ t, from, to, flag, support }], path, blocked }
 */
// Anfang ohne bestätigten Stand (Ebene 0): Vor dem ersten bestätigten Stand darf der Stand zurückspringen
// (Aufwärmen mit dem Endstand vom Vorspiel, Testbild 88:88, einzelne falsche hohe Ablesungen) – erst danach
// gilt "Punkte sinken nie" (Ebene 1). Ebene 0 kostet je Bild etwas, damit der Verlauf so früh wie möglich in
// Ebene 1 wechselt; ein Wechsel zurück gibt es nicht. Stand-Änderungen vor dem letzten Rücksprung in Ebene 0
// zählen nicht (path dort null = "vor dem ersten bestätigten Stand").
const L0_PEN = 0.3, L0_DOWN = 4, L0_ENTER = 1;

export function decodeScore(samples, key, { allowed = null, expect = null, pbpW = 1, trust = null, noDown = true, beginn = null, frei = null, layer1From = null } = {}) {
  const k = IDX[key], T = samples.length;
  if (!T) return { start: null, changes: [], path: [], blocked: [], confirmedAt: null };
  const PP = samples.map((s) => probsOf(s, key)), AA = samples.map((s) => anchorOf(s, key)), QQ = samples.map((s) => secondOf(s, key));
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
  const DOWN = rep ? 12 : hasP ? 9 : 7;                                 // Korrektur nach unten: selten
  const DN = rep ? 1 : 3;
  const pbpCost = (t, v) => {
    const e = expect?.[t];
    if (!e) return 0;
    const dist = v < e[0] ? e[0] - v : v > e[1] ? v - e[1] : 0;
    return dist ? pbpW * Math.min(5, 2.2 + 0.4 * dist) : 0;
  };
  const obsCost = (t, j) => {
    const A = AA[t];
    if (A !== undefined) return values[j] === A ? 0 : 1000;                 // vom Nutzer korrigiert
    const P = PP[t];
    let c;
    if (P) { const v = strs[j]; c = v.length > P.length ? OCC : Math.min(OCC, 0.8 * patternCost(P, v.padStart(P.length, 'x'))); }
    else { const o = samples[t][k]; c = Number.isFinite(o) ? Math.min(2.6, readingCost(String(o), strs[j])) : NULL_COST; }
    const Q = QQ[t];
    const qt = Q ? Q.txt.replace(/\D/g, '').replace(/^0+(?=\d)/, '') : '';    // "2.16" -> "216" (Punkt = Stoerung)
    if (/^\d{1,3}$/.test(qt)) c += qt === strs[j] ? 0 : (0.6 + 1.6 * Q.conf) * (readingCost(qt, strs[j]) >= 1 ? 1 : 0.6);
    return (trust ? trust[t] : 1) * c + pbpCost(t, values[j]);
  };
  // Spielbeginn bekannt (Uhr laeuft von der vollen Viertel-Laenge an, 0:0): dort ist der Stand bestaetigt
  const b0 = Number.isFinite(beginn) ? samples.findIndex((s) => s[0] >= beginn - 0.5) : -1;
  // Ebene 0 (noch kein bestaetigter Stand) nur am Anfang: bis kurz nach dem Spielbeginn bzw. bis `frei`
  const limit0 = Number.isFinite(frei) ? frei : Number.isFinite(beginn) ? beginn + 30 : Infinity;
  const layer0Ok = (t) => samples[t][0] <= limit0;
  const beginCost = (t, j) => (t === b0 && values[j] !== 0 ? 3 : 0);
  // Ebene 1 erst ab layer1From (aus dem 1. Durchgang ohne Korrekturen: dort begann der bestaetigte Verlauf)
  const layer1Ok = (t) => !(Number.isFinite(layer1From) && samples[t][0] < layer1From - 1e-6);
  // D1/N1: Ebene 1 (bestaetigt), D0/N0: Ebene 0 (noch kein bestaetigter Stand)
  let D1 = new Float64Array(S), N1 = new Float64Array(S), D0 = new Float64Array(S), N0 = new Float64Array(S);
  const back = new Int32Array(T * S * 2);                              // Vorgaenger: Ebene * S + Wert
  const at = (t, layer, j) => (t * 2 + layer) * S + j;
  for (let j = 0; j < S; j++) {
    const o = obsCost(0, j) + values[j] * 0.02 + beginCost(0, j);      // leicht bevorzugt: Start bei kleinen Werten
    D1[j] = layer1Ok(0) ? o + L0_ENTER : Infinity;
    D0[j] = layer0Ok(0) || !layer1Ok(0) ? o + L0_PEN : Infinity;
  }
  const pre1 = new Float64Array(S), preI1 = new Int32Array(S), pre0 = new Float64Array(S), preI0 = new Int32Array(S);
  const suf0 = new Float64Array(S + 1), sufI0 = new Int32Array(S + 1);
  for (let t = 1; t < T; t++) {
    const dt = Math.max(0.5, samples[t][0] - samples[t - 1][0]);
    for (let j = 0; j < S; j++) {
      if (j === 0 || D1[j] < pre1[j - 1]) { pre1[j] = D1[j]; preI1[j] = j; } else { pre1[j] = pre1[j - 1]; preI1[j] = preI1[j - 1]; }
      if (j === 0 || D0[j] < pre0[j - 1]) { pre0[j] = D0[j]; preI0[j] = j; } else { pre0[j] = pre0[j - 1]; preI0[j] = preI0[j - 1]; }
    }
    suf0[S] = Infinity; sufI0[S] = -1;
    for (let j = S - 1; j >= 0; j--) { if (D0[j] < suf0[j + 1]) { suf0[j] = D0[j]; sufI0[j] = j; } else { suf0[j] = suf0[j + 1]; sufI0[j] = sufI0[j + 1]; } }
    const ok0 = layer0Ok(t) || !layer1Ok(t), ok1 = layer1Ok(t);
    for (let j = 0; j < S; j++) {
      const o = obsCost(t, j) + beginCost(t, j);
      // Ebene 1: bleibt, Korrektur nach unten (selten), Korb
      let best = D1[j], bi = S + j;
      if (noDown !== true && !noDown?.[t]) for (let i = j + 1; i <= Math.min(S - 1, j + DN); i++) { const c = D1[i] + DOWN; if (c < best) { best = c; bi = S + i; } }
      for (let i = Math.max(0, j - NEAR); i < j; i++) { const c = D1[i] + up(i, j, dt); if (c < best) { best = c; bi = S + i; } }
      if (j - NEAR - 1 >= 0) { const i = preI1[j - NEAR - 1], c = D1[i] + up(i, j, dt); if (c < best) { best = c; bi = S + i; } }
      if (D0[j] + L0_ENTER < best) { best = D0[j] + L0_ENTER; bi = j; }   // ab hier bestaetigt
      N1[j] = ok1 ? best + o : Infinity;
      back[at(t, 1, j)] = bi;
      // Ebene 0: bleibt, steigt, springt beliebig zurueck
      if (!ok0) { N0[j] = Infinity; continue; }
      let b0c = D0[j], b0i = j;
      for (let i = Math.max(0, j - NEAR); i < j; i++) { const c = D0[i] + up(i, j, dt); if (c < b0c) { b0c = c; b0i = i; } }
      if (j - NEAR - 1 >= 0) { const i = preI0[j - NEAR - 1], c = D0[i] + up(i, j, dt); if (c < b0c) { b0c = c; b0i = i; } }
      if (j + 1 < S && suf0[j + 1] + L0_DOWN < b0c) { b0c = suf0[j + 1] + L0_DOWN; b0i = sufI0[j + 1]; }
      N0[j] = b0c + o + L0_PEN;
      back[at(t, 0, j)] = b0i;
    }
    [D1, N1] = [N1, D1]; [D0, N0] = [N0, D0];
  }
  // Rueckverfolgen (Ebene, Wert)
  let st = S;
  for (let i = 0; i < S; i++) { if (D1[i] < (st >= S ? D1[st - S] : D0[st])) st = S + i; if (D0[i] < (st >= S ? D1[st - S] : D0[st])) st = i; }
  const path = new Array(T), layer = new Uint8Array(T);
  for (let t = T - 1; t >= 0; t--) {
    layer[t] = st >= S ? 1 : 0; path[t] = st % S;
    if (t) st = back[at(t, layer[t], path[t])];
  }
  // Ab wann zaehlt der Verlauf? Ab dem letzten Ruecksprung in Ebene 0 (davor: Aufwaermen/Unsinn)
  let firstConf = layer.indexOf(1);
  if (firstConf < 0) firstConf = T;
  let keep = 0;
  for (let t = 1; t < firstConf; t++) if (values[path[t]] < values[path[t - 1]]) keep = t;
  const changes = [];
  for (let t = keep + 1; t < T; t++) {
    if (path[t] === path[t - 1]) continue;
    const from = values[path[t - 1]], to = values[path[t]];
    // Wie viele der naechsten Ablesungen bestaetigen den neuen Stand?
    let agree = 0, seen = 0;
    for (let u = t; u < Math.min(T, t + 8) && path[u] === path[t]; u++) {
      const P = probsOf(samples[u], key), o = P ? bestValue(P) : samples[u][k];
      if (Number.isFinite(o)) { seen++; if (o === to) agree++; }
    }
    changes.push({ t: samples[t][0], from, to, flag: to < from ? 'korrektur' : to - from > 3 ? 'sprung' : null, support: seen ? agree / seen : 0 });
  }
  // Bilder, zu denen der Stand gar nicht passt (verdeckt/unlesbar)
  const blocked = hasP ? path.map((p, t) => (obsCost(t, p) - pbpCost(t, values[p])) / (trust ? trust[t] || 1 : 1) >= OCC - 1e-9) : path.map((_, t) => !Number.isFinite(samples[t][k]));
  return {
    start: values[path[keep]], changes, path: path.map((p, t) => (t < keep ? null : values[p])), blocked,
    ab: samples[keep][0], confirmedAt: firstConf < T ? samples[firstConf][0] : null,
  };
}

const optKey = (o) => `${o.allowedHome?.length || 0}|${o.allowedAway?.length || 0}|${o.pbpHome?.length || 0}|${o.pbpAway?.length || 0}|${o.beginn ?? ''}|${o.von ?? ''}|${o.bis ?? ''}`;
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
  // Spielbeginn: vom Nutzer/aus der Einrichtung (opts.beginn) oder aus der Uhr der Ablesungen selbst.
  // Bis kurz danach darf der Stand noch zurueckspringen (Aufwaermen), sonst nur in den ersten 90 s.
  let beginn = Number.isFinite(opts.beginn) ? opts.beginn : null;
  if (beginn === null && opts.autoBeginn !== false && samples.length) { const g = findGameStart(rowsFromSamples(samples)); if (g) beginn = g.t; }
  const frei = beginn !== null ? beginn + 30 : (samples[0]?.[0] ?? 0) + 90;
  // Play-by-Play-Erwartung je Ablesung: bei vielen Ablesungen pro Sekunde (KI-Scan 4/s) entsprechend schwächer,
  // sonst zieht eine falsch gelesene Uhr/Viertel den Stand hin und her (Spiel 05.12.: 60 Rücksprünge je Team)
  const pbpW = Math.min(1, Math.max(0.2, opts.schritt || 1));
  // noDown: true (keine Korrekturen) oder je Team ein Array { home, away }
  let l1 = { home: null, away: null };
  const run = (trustH, trustA, noDown) => ({
    home: decodeScore(samples, 'home', { allowed: opts.allowedHome, expect: exH, pbpW, trust: trustH, noDown: noDown === true ? true : noDown.home, beginn, frei, layer1From: l1.home }),
    away: decodeScore(samples, 'away', { allowed: opts.allowedAway, expect: exA, pbpW, trust: trustA, noDown: noDown === true ? true : noDown.away, beginn, frei, layer1From: l1.away }),
  });
  // 1. Durchgang ohne Korrekturen: findet unlesbare Bilder
  const first = run(null, null, true);
  first.beginn = beginn;
  if (!samples.some((s) => s[5])) return first;              // alte Scans ohne Wahrscheinlichkeiten
  const bh = first.home.blocked, ba = first.away.blocked;

  // Korrektur (Punkte zurueck) nur, wo die Tafel sonst lesbar ist: passt bei BEIDEN Teams nichts,
  // ist eher die Kamera verschoben als das Kampfgericht am Werk (+/- 3 Bilder Abstand).
  const both = runsAtLeast(samples.map((_, i) => bh[i] && ba[i]), 5);   // echte unlesbare Strecke, kein Einzelrauschen
  // Passt ein Team nicht, zaehlt das Bild beim anderen nur wenig; ist die Tafel laenger ganz unlesbar, gar nicht
  const tH = samples.map((_, i) => (both[i] ? 0 : ba[i] ? 0.3 : 1)), tA = samples.map((_, i) => (both[i] ? 0 : bh[i] ? 0.3 : 1));
  const nd = both.map((_, i) => { for (let k = Math.max(0, i - 3); k <= Math.min(both.length - 1, i + 3); k++) if (both[k]) return true; return false; });
  // Korrekturen erst ab einer Minute nach dem ersten bestaetigten Stand: davor ist ein Ruecksprung ein Neuanfang
  // (Ebene 0 in decodeScore), keine Kette von Korrekturen (30 -> 27 -> 24 ...)
  const fromConf = (side) => { const c = first[side].confirmedAt; return nd.map((v, i) => v || c === null || samples[i][0] < c + 60); };
  const noDown = { home: fromConf('home'), away: fromConf('away') };
  l1 = { home: first.home.confirmedAt, away: first.away.confirmedAt };
  let res = run(tH, tA, noDown);
  // Eine Korrektur ist EIN Schritt (1–3 Punkte). Mehrere Rueckschritte kurz hintereinander (oder zusammen
  // mehr als 3 Punkte innerhalb einer Minute) sind Lesefehler: dort Korrekturen verbieten und neu rechnen.
  for (let round = 0; round < 3; round++) {
    let bad = false;
    for (const side of ['home', 'away']) {
      const downs = res[side].changes.filter((c) => c.to < c.from);
      for (let i = 0; i < downs.length; i++) {
        let sum = 0, j = i;
        while (j < downs.length && downs[j].t - downs[i].t <= 60) { sum += downs[j].from - downs[j].to; j++; }
        if (j - i < 2 && sum <= 3) continue;
        bad = true;
        for (let k = 0; k < samples.length; k++) if (samples[k][0] >= downs[i].t - 5 && samples[k][0] <= downs[j - 1].t + 5) { noDown.home[k] = true; noDown.away[k] = true; }
        i = j - 1;
      }
    }
    if (!bad) break;
    res = run(tH, tA, noDown);
  }
  // "blocked" bleibt das aus dem 1. Durchgang (wo die Tafel gar nicht zum Verlauf passt)
  res.home.blocked = bh; res.away.blocked = ba;
  res.beginn = beginn;
  return res;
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
  return (clock.game || clock.text).map((txt, i) => {
    if (!period[i]) return null;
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
 * Glaettet die Spieluhr – mit Gedaechtnis fuer die echte Spielzeit.
 * Die Anzeige kann
 * - im Takt der Videozeit rueckwaerts laufen (Spiel laeuft),
 * - stehen (Unterbrechung, Freiwuerfe),
 * - kurz von den Kampfrichtern korrigiert werden (ein paar Sekunden hoch oder runter, kostet etwas),
 * - einen Auszeit-/Pausen-Zaehler zeigen: von 0:00 hoch (wie in der Halle) oder von 1:00/0:30/2:00 runter.
 *   Waehrenddessen merkt sich die Suche die Spielzeit (g) und erwartet danach die Rueckkehr genau dorthin;
 *   die Zaehler-Sekunden zaehlen nicht als Spielzeit,
 * - springen (neues Viertel 10:00/5:00 nach Ablauf, Schnitt im Video) – das kostet.
 * Bilder, in denen die Tafel unlesbar ist (blocked[t], z. B. Kamera verschoben), zaehlen nicht: Die Uhr laeuft
 * dort nach den Regeln weiter, statt dem Unsinn zu folgen.
 * Flackernde Einzelbilder werden ueberstimmt; in der letzten Minute wird "55.2" als 55 s verstanden.
 * Rueckgabe: { text: angezeigte Uhr ["915", ...], game: echte Spielzeit (bei Auszeit-Zaehler die gemerkte),
 *   mode: ['run'|'stop'|'korr'|'jump'|'aus-up'|'aus-down'|'aus-stop', ...], detour: [true, wenn Zaehler statt Spielzeit] }
 */
const TIMEOUT_STARTS = [30, 60];                 // Auszeit-Zaehler (FIBA: 60 s), bei stehender Uhr
const PAUSE_STARTS = [60, 90, 100, 120, 900];    // Pausen-Zaehler (2:00 Viertelpause, 15:00 Halbzeit), nur nach 0:00
const isDetour = (m) => typeof m === 'string' && m.startsWith('aus');
export function decodeClockFull(samples, { beam = 120, blocked = null } = {}) {
  const k = IDX.clock, T = samples.length;
  const PP = samples.map((s) => probsOf(s, 'clock'));             // einmal auslesen statt je Kandidat
  const has = (t) => samples[t][k] || PP[t];
  // Tafel dunkel (alle Stellen am ehesten leer, z. B. waehrend einer Auszeit): keine Aussage ueber die Zeit,
  // aber die Spieluhr laeuft dann so gut wie nie -> "steht" ist billiger als "laeuft"
  const dark = PP.map((P) => !!P && P.every((m) => { let b = 'x'; for (const ch in m) if (m[ch] < m[b]) b = ch; return b === 'x'; }));
  const empty = { text: samples.map(() => null), game: samples.map(() => null), mode: samples.map(() => null), detour: samples.map(() => false) };
  if (!T || !samples.some((_, t) => has(t))) return empty;
  // Basketball (FIBA): Viertel 10:00, Verlaengerung 5:00, Pausen-Uhren bis 15:00. Groessere Werte sind fast immer Lesefehler.
  const prior = (c) => (c <= 600 ? 0 : c <= 900 ? 0.5 : c <= 1200 ? 2 : 6);
  const obsCost = (t, c) => {
    const A = anchorOf(samples[t], 'clock');
    if (A !== undefined) return clockText(c) === A ? 0 : 1000;
    if (blocked?.[t] || dark[t]) return NULL_COST + prior(c);    // Tafel unlesbar/dunkel: keine Aussage
    const P = PP[t];
    const Q = secondOf(samples[t], 'clock'), qs = Q ? paddleClock(Q.txt) : null;
    const q = qs?.length ? (qs.includes(c) ? 0 : 0.5 + 1.5 * Q.conf) : 0;
    if (P) { let m = CAP * P.length; for (const p of clockPatterns(c, P.length)) m = Math.min(m, patternCost(P, p)); return Math.min(3.5, 0.6 * m) + prior(c) + q; }
    const o = samples[t][k];
    if (!o) return NULL_COST;
    if (clockReadings(o).includes(c)) return 0;
    return readingCost(o.replace(/x/g, ''), clockText(c));
  };
  const seeds = (t) => {
    if (blocked?.[t] || dark[t]) return [];
    const out = new Set(clockReadings(samples[t][k]));
    const P = PP[t];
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
  // Uebergang p -> (c, g). Rueckgabe [Kosten, Modus, neues g] oder null.
  let darkNow = false, blockedNow = false, gapEnd = false;
  const step = (p, c, dt) => {
    const fall = p.c - c, near = (x) => Math.abs(x - dt) <= 1;
    if (p.g < 0) {
      // Tafel unlesbar: die Uhr kann gelaufen sein oder gestanden haben – beides gleich teuer
      if (blockedNow && fall === 0) return [0, 'stop', -1];
      if (blockedNow && fall > 0 && near(fall)) return [0, 'run', -1];
      // Erstes lesbares Bild nach der Luecke zeigt einen Zaehler (Auszeit lief schon): Einstieg mitten im Zaehler
      if (gapEnd && c < p.c - dt - 1 && c <= 120) return [2.5, 'aus-stop', p.c];
      // Spielzeit wird angezeigt
      if (fall > 0 && near(fall)) return [(fall === dt ? 0 : 0.3) + (darkNow ? 0.4 : 0), 'run', -1];
      if (fall === 0) return [p.mode === 'stop' || p.mode === 'jump' || p.mode === 'korr' ? 0.1 : 0.4, 'stop', -1];
      // Zaehler startet: von 0:00 hoch (Auszeit, oder Pause wenn die Uhr abgelaufen war) bzw. 1:00/0:30 … runter
      // Auszeit gibt es nur bei stehender Uhr: Zaehler direkt aus laufender Uhr ist unwahrscheinlich
      const fromRun = p.mode === 'run' && p.c > 2 ? 2.5 : 0;
      if (c <= 2 && p.c > 2) return [1.6 + fromRun, c === 0 ? 'aus-stop' : 'aus-up', p.c];
      if (c <= 2 && p.c <= 2 && fall < 0) return [0.6, 'aus-up', p.c];        // abgelaufen (0:00) -> Pausen-Zaehler
      if (p.c <= 1 && PAUSE_STARTS.some((v) => Math.abs(v - c) <= 1)) return [1.2, 'aus-down', p.c];
      // Zaehler startet bei genau 1:00/0:30 (oder 1 s spaeter abgelesen) – nicht bei 1:01
      if (TIMEOUT_STARTS.some((v) => v - c >= 0 && v - c <= 1) && Math.abs(fall) > dt + 1) return [2.2 + fromRun, 'aus-down', p.c];
      // neues Viertel / Verlaengerung nach Ablauf
      if (p.c <= 1 && (c === 600 || c === 300)) return [0.8, 'jump', -1];
      // Korrektur der Kampfrichter (Uhr stand, ein paar Sekunden anders)
      if (-fall >= 1 && -fall <= 15 && p.mode !== 'run') return [2.2 + 0.05 * -fall, 'korr', -1];
      if (fall > dt + 1 && fall - dt <= 15 && p.mode !== 'run') return [2.6 + 0.05 * (fall - dt), 'korr', -1];
      if (fall > 0) return [6 + 0.01 * fall, 'jump', -1];                    // Sprung runter (Schnitt im Video, selten)
      return [7, 'jump', -1];                                                // Sprung hoch
    }
    // Zaehler wird angezeigt, Spielzeit p.g gemerkt
    if (c === p.g) return [0.3, 'stop', -1];                                 // zurueck zur Spielzeit
    if (p.g <= 1 && (c === 600 || c === 300)) return [0.5, 'jump', -1];       // nach der Pause: neues Viertel
    // Zaehler laeuft: fast so billig wie die Spielzeit (kleiner Aufschlag, damit sehr lange Umwege verlieren)
    if (-fall > 0 && near(-fall)) return [p.mode === 'aus-down' ? 1.5 : -fall === dt ? 0.02 : 0.3, 'aus-up', p.g];
    if (fall > 0 && near(fall)) return [p.mode === 'aus-up' ? 1.5 : fall === dt ? 0.02 : 0.3, 'aus-down', p.g];
    if (fall === 0) return [p.mode === 'aus-stop' || p.mode === 'aus-dunkel' ? 0.12 : 0.45, 'aus-stop', p.g]; // nie billiger als Spielzeit steht
    if (Math.abs(p.g - c) <= 3) return [3, 'korr', -1];                      // zurueck, Uhr leicht korrigiert
    return [7, 'jump', -1];                                                  // Zaehler abgebrochen, woanders weiter (selten)
  };
  const steps = [];
  let cur = [];
  for (const c of new Set(seeds(0))) cur.push({ c, g: -1, cost: obsCost(0, c), prev: -1, mode: 'jump' });
  if (!cur.length) cur.push({ c: 600, g: -1, cost: NULL_COST + 3, prev: -1, mode: 'jump' });
  steps.push(cur);
  for (let t = 1; t < T; t++) {
    const dt = Math.max(1, Math.round(samples[t][0] - samples[t - 1][0]));
    // Schnell: jeder Zustand prueft nur seine naheliegenden Nachfolger (laeuft, steht, Zaehler, Rueckkehr,
    // Viertelwechsel); Spruenge/Korrekturen nur zu Werten, die in diesem Bild auch gelesen wurden (seeds).
    const sd = [...new Set(seeds(t))];
    darkNow = dark[t];
    blockedNow = !!blocked?.[t];
    gapEnd = !!blocked?.[t - 1] && !blockedNow;
    const ocCache = new Map();
    const oc = (c) => { let v = ocCache.get(c); if (v === undefined) { v = obsCost(t, c); ocCache.set(c, v); } return v; };
    const best = new Map();
    const tryStep = (p, i, c) => {
      if (c < 0) return;
      const r = step(p, c, dt);
      if (!r) return;
      const v = p.cost + r[0] + oc(c), key = c * 8192 + r[2] + 1;
      const e = best.get(key);
      if (!e || v < e.cost) best.set(key, { c, g: r[2], cost: v, prev: i, mode: r[1] });
    };
    const local = [];
    for (let i = 0; i < cur.length; i++) {
      const p = cur[i];
      local.length = 0;
      local.push(p.c, 0, 1, 2);
      for (let d = dt - 1; d <= dt + 1; d++) local.push(p.c - d, p.c + d);
      if (p.g >= 0) local.push(p.g);
      if (p.c <= 1 || p.g <= 1 && p.g >= 0) local.push(600, 300);
      if (p.g < 0) for (const v of p.c <= 1 ? PAUSE_STARTS : TIMEOUT_STARTS) local.push(v);
      for (const c of local) tryStep(p, i, c);
      for (const c of sd) tryStep(p, i, c);
    }
    cur = [...best.values()].sort((a, b) => a.cost - b.cost).slice(0, beam);
    steps.push(cur);
  }
  const text = new Array(T), game = new Array(T), mode = new Array(T), detour = new Array(T);
  let idx = 0;
  for (let t = T - 1; t >= 0; t--) {
    const e = steps[t][idx];
    text[t] = clockText(e.c); mode[t] = e.mode; detour[t] = e.g >= 0; game[t] = clockText(e.g >= 0 ? e.g : e.c); idx = e.prev;
  }
  for (let i = 0; i < T;) {
    if (!dark[i]) { i++; continue; }
    let j = i;
    while (j < T && dark[j]) j++;
    if (j - i >= 10) for (let u = i; u < j; u++) if (!detour[u] && (mode[u] === 'stop' || mode[u] === 'run' && u > i && text[u] === text[u - 1])) { mode[u] = 'aus-dunkel'; detour[u] = true; }
    i = j;
  }
  let seen = false;
  for (let t = 0; t < T; t++) { if (has(t)) seen = true; if (!seen) { text[t] = null; game[t] = null; mode[t] = null; detour[t] = false; } }
  return { text, game, mode, detour };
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
  const G = clock.game || clock.text;
  for (let t = 0; t < samples.length; t++) {
    const c = sec(G[t]);
    if (c === null) continue;
    if (c <= 90) low = true;                                  // Uhr war (fast) abgelaufen
    if (low && (Math.abs(c - 600) <= 2 || Math.abs(c - 300) <= 2) && samples[t][0] - lastStart > 120) {
      // Ein Viertel beginnt erst, wenn seine Uhr auch laeuft (nach dem Schlusspfiff steht 0:00 – das kann
      // wie 10:00 ohne sichtbare 1 aussehen): spaeter muss die Uhr mind. 15 s unter den Startwert fallen
      const top = Math.abs(c - 600) <= 2 ? 600 : 300;
      let runs = false;
      for (let u = t + 1; u < samples.length; u++) { const v = sec(G[u]); if (v !== null && v <= top - 15 && v > 90) { runs = true; break; } if (v !== null && v <= 1 && clock.mode?.[u] !== 'aus-up') { const w = sec(G[u - 1]); if (w !== null && w <= 1) break; } }
      if (!runs) continue;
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
 * Unterbrechungen aus der Spieluhr: Solange die Tafel einen Zaehler statt der Spielzeit zeigt (Auszeit-/Pausen-Zaehler,
 * hoch oder runter), ist Unterbrechung. War die Spielzeit dabei abgelaufen (0:00) = Pause, sonst Auszeit.
 * Rueckgabe: [{ from, to, kind: 'auszeit'|'pause', clock: gemerkte Spielzeit "523" }]
 */
export function findBreaks(samples, clock = decodeClockFull(samples), { minLen = 20 } = {}) {
  const out = [], T = samples.length, det = clock.detour || [];
  const sec = (txt) => (txt ? parseInt(txt.slice(0, -2) || '0', 10) * 60 + parseInt(txt.slice(-2), 10) : null);
  let i = 0;
  while (i < T) {
    if (!det[i]) { i++; continue; }
    let j = i;
    while (j + 1 < T && det[j + 1]) j++;
    if (samples[j][0] - samples[i][0] >= minLen) {
      const g = sec(clock.game[i]);
      out.push({ from: samples[i][0], to: samples[j][0], kind: g !== null && g <= 1 ? 'pause' : 'auszeit', clock: clock.game[i] });
    }
    i = j + 1;
  }
  return out;
}

/** Nur Abschnitte von mindestens n aufeinanderfolgenden true behalten. */
function runsAtLeast(mask, n) {
  const out = mask.map(() => false);
  for (let i = 0; i < mask.length;) {
    if (!mask[i]) { i++; continue; }
    let j = i;
    while (j < mask.length && mask[j]) j++;
    if (j - i >= n) for (let k = i; k < j; k++) out[k] = true;
    i = j;
  }
  return out;
}

const fullCache = new WeakMap();
/** Alles auf einmal (gecacht): Punkte, Uhr, Viertel, Teamfouls, 24 s, Unterbrechungen. */
export function analyse(samples, opts = {}) {
  const key = `${samples.length}|${optKey(opts)}`;
  const c = fullCache.get(samples);
  if (c && c.key === key) return c.res;
  // 1) Punkte ohne Play-by-Play: zeigt auch, wo die Tafel unlesbar ist (beide Staende passen gar nicht)
  const first = decodeBoth(samples, opts, null, null);
  // Einzelne Bilder sind oft nur Rauschen; unlesbar heisst: mindestens 3 Bilder am Stueck passt bei beiden nichts
  const raw = samples.map((_, i) => !!(first.home.blocked?.[i] && first.away.blocked?.[i]));
  const blocked = runsAtLeast(raw, 3);
  // 2) Uhr (unlesbare Bilder zaehlen nicht), Viertel
  const clock = decodeClockFull(samples, { blocked });
  // Laenger unlesbar (ab 5 Bildern): keine Uhrzeit erfinden – "unlesbar" melden
  const longGap = runsAtLeast(raw, 5);
  for (let i = 0; i < samples.length; i++) if (longGap[i]) { clock.text[i] = null; clock.game[i] = null; clock.mode[i] = 'unlesbar'; clock.detour[i] = false; }
  const starts = periodStarts(samples, clock);
  // Steht nach Ablauf "10:00"/"5:00", ohne dass dort ein Viertel beginnt (Uhr laeuft nie), war es 0:00
  // (z. B. nach dem Schlusspfiff: die dunkle 1 ist nicht von 10:00 zu unterscheiden)
  {
    const S = new Set(starts);
    for (let i = 1; i < samples.length; i++) {
      if ((clock.game[i] !== '1000' && clock.game[i] !== '500') || clock.detour[i]) continue;
      let p = i - 1;
      while (p >= 0 && clock.game[p] === null) p--;
      if (p < 0 || !['000', '001'].includes(clock.game[p])) continue;
      let j = i, hit = false;
      while (j < samples.length && clock.game[j] === clock.game[i]) { if (S.has(j)) hit = true; j++; }
      if (hit) { i = j; continue; }
      const v = clock.game[i];
      for (let u = i; u < samples.length && (clock.game[u] === v || clock.detour[u]); u++) {
        if (clock.game[u] === v) clock.game[u] = '000';
        if (clock.text[u] === v) { clock.text[u] = '000'; clock.mode[u] = 'stop'; }
      }
    }
  }
  // Viertel und Teamfouls: unlesbare Strecken nicht mitlesen (sonst z. B. "Viertel 8" bei verschobener Kamera)
  const ms = longGap.some(Boolean) ? samples.map((x, i) => (longGap[i] ? [x[0], null, null, null, null, null] : x)) : samples;
  const period = decodePeriod(ms, { starts });
  // 3) Mit Play-by-Play: Stand muss zur Spielzeit passen
  const exH = opts.pbpHome?.length ? pbpExpect(opts.pbpHome, period, clock) : null;
  const exA = opts.pbpAway?.length ? pbpExpect(opts.pbpAway, period, clock) : null;
  const score = exH || exA ? decodeBoth(samples, opts, exH, exA) : first;
  const res = {
    score, clock, starts, period,
    foulsHome: decodeFouls(ms, 'foulsHome', { starts }),
    foulsAway: decodeFouls(ms, 'foulsAway', { starts }),
    breaks: findBreaks(samples, clock),
    blocked, unreadable: longGap,
  };
  res.beginn = score.beginn ?? first.beginn ?? null;                 // Spielbeginn (Einrichtung oder aus der Uhr)
  res.luecken = luecken(samples, res, { ...opts, beginn: res.beginn });
  fullCache.set(samples, { key, res });
  return res;
}

/**
 * Abschnitte ohne sichere Ablesungen – ein Scan soll nie still etwas verlieren:
 * - 'unlesbar': die Tafel passt dort zu keinem Stand (verdeckt, Kamera verschoben, falsche Box) oder der Verlauf
 *   hat dort noch keinen bestaetigten Stand (vor dem Spielbeginn zaehlt das nicht, das ist Aufwaermen),
 * - 'nicht-gescannt': dort gibt es keine Ablesungen (Scan pausiert, Bilder fehlen).
 * Rueckgabe [{ von, bis, art, viertel, text }] (Videozeit in s), sortiert. Kurze Stuecke (< minLen s) zaehlen nicht.
 */
export function luecken(samples, a, { von = null, bis = null, schritt = 1, beginn = null, minLen = 20 } = {}) {
  const T = samples.length, out = [];
  const step = schritt || 1;
  const H = a.score.home.path, A = a.score.away.path;
  // 1) unlesbare Strecken
  let i = 0;
  while (i < T) {
    const bad = (k) => (a.unreadable?.[k] || H[k] === null || A[k] === null) && !(Number.isFinite(beginn) && samples[k][0] < beginn);
    if (!bad(i)) { i++; continue; }
    let j = i;
    while (j + 1 < T && bad(j + 1)) j++;
    out.push({ von: samples[i][0], bis: (j + 1 < T ? samples[j + 1][0] : samples[j][0] + step), art: 'unlesbar', i0: i, i1: j });
    i = j + 1;
  }
  // 2) Stellen ohne Ablesungen
  const hole = Math.max(10, 4 * step);
  const v0 = Number.isFinite(von) ? von : T ? samples[0][0] : 0, v1 = Number.isFinite(bis) ? bis : T ? samples[T - 1][0] : 0;
  if (!T) { if (v1 - v0 >= hole) out.push({ von: v0, bis: v1, art: 'nicht-gescannt', i0: -1, i1: -1 }); }
  else {
    if (samples[0][0] - v0 >= hole) out.push({ von: v0, bis: samples[0][0], art: 'nicht-gescannt', i0: 0, i1: 0 });
    for (let k = 1; k < T; k++) if (samples[k][0] - samples[k - 1][0] > hole) out.push({ von: samples[k - 1][0] + step, bis: samples[k][0], art: 'nicht-gescannt', i0: k - 1, i1: k });
    if (v1 - samples[T - 1][0] >= hole) out.push({ von: samples[T - 1][0] + step, bis: v1, art: 'nicht-gescannt', i0: T - 1, i1: T - 1 });
  }
  // 3) gleiche Art, nah beieinander: zusammenfassen; kurze weglassen
  out.sort((p, q) => p.von - q.von);
  const merged = [];
  for (const g of out) {
    const last = merged[merged.length - 1];
    if (last && last.art === g.art && g.von - last.bis < 10) { last.bis = Math.max(last.bis, g.bis); last.i1 = Math.max(last.i1, g.i1); continue; }
    merged.push({ ...g });
  }
  const mm = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  return merged.filter((g) => g.bis - g.von >= (g.art === 'nicht-gescannt' ? 15 : minLen)).map((g) => {
    // Viertel: in der Mitte der Luecke, sonst das naechste bekannte (davor, danach)
    let q = null;
    if (T && g.i0 >= 0) {
      const mid = Math.min(T - 1, Math.max(0, Math.round((g.i0 + g.i1) / 2)));
      q = a.period?.[mid] ?? null;
      for (let d = 1; q === null && d < T; d++) q = a.period?.[mid - d] ?? a.period?.[mid + d] ?? null;
    }
    const was = g.art === 'unlesbar' ? 'Tafel nicht lesbar' : 'nicht gescannt';
    return { von: Math.round(g.von * 10) / 10, bis: Math.round(g.bis * 10) / 10, art: g.art, viertel: q, text: `${q ? `Viertel ${q}: ` : ''}${was} von ${mm(g.von)} bis ${mm(g.bis)}` };
  });
}

/**
 * Samples mit geglaetteten Werten (fuer Anzeige und Abgleich).
 * [t, heim, gast, uhr, viertel, uhr-modus, foulsHeim, foulsGast, 24s]
 */
export function smoothSamples(samples, opts = {}) {
  const a = analyse(samples, opts);
  // Uhr = echte Spielzeit (waehrend Auszeit-Zaehler die gemerkte), damit Play-by-Play und Video zusammenpassen
  return samples.map((s, i) => [s[0], a.score.home.path[i] ?? null, a.score.away.path[i] ?? null, a.clock.game[i], a.period[i] ?? null, a.clock.mode[i], a.foulsHome[i] ?? null, a.foulsAway[i] ?? null, null]);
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

/**
 * Verlaufs-Liste zum Synchronisieren mit anderen Daten (Play-by-Play, Statistik, Video-Schnitt):
 * eine Zeile je Ereignis – Start, Korb, Korrektur, Auszeit/Pause (Beginn+Ende), Viertelbeginn,
 * Uhr-Korrektur, Tafel unlesbar, jede volle Spielminute, Ende.
 * Jede Zeile: Videozeit, Viertel, Spieluhr (echte Restzeit, auch waehrend Auszeit-Zaehler), gespielte Zeit
 * seit Spielbeginn, Stand, Teamfouls und was passiert ist.
 * Rueckgabe: [{ videozeit_s, videozeit, viertel, spieluhr, spielzeit_s, spielzeit, heim, gast,
 *              fouls_heim, fouls_gast, ereignis, team, punkte, info }]
 */
export function verlauf(samples, opts = {}) {
  const T = samples.length;
  if (!T) return [];
  const a = analyse(samples, opts);
  const sec = (txt) => (txt ? parseInt(txt.slice(0, -2) || '0', 10) * 60 + parseInt(txt.slice(-2), 10) : null);
  const mmss = (s) => (s === null || s === undefined ? null : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`);
  const H = a.score.home.path, A = a.score.away.path;
  const rows = [];
  const row = (i, ereignis, extra = {}) => {
    const g = sec(a.clock.game[i]), q = a.period[i] ?? null;
    const el = q && g !== null ? elapsedOf(q, g) : null;
    rows.push({
      videozeit_s: Math.round(samples[i][0] * 10) / 10, videozeit: mmss(samples[i][0]),
      viertel: q, spieluhr: mmss(g), spielzeit_s: el, spielzeit: mmss(el),
      heim: H[i] ?? null, gast: A[i] ?? null, fouls_heim: a.foulsHome[i] ?? null, fouls_gast: a.foulsAway[i] ?? null,
      ereignis, team: null, punkte: null, info: null, ...extra,
    });
  };
  // erstes Bild mit Spielzeit = Start
  let first = a.clock.game.findIndex((v) => v !== null);
  if (first < 0) first = 0;
  row(first, 'start');
  const startSet = new Set(a.starts);
  let gapFrom = -1;
  const brk = a.breaks.map((b) => ({ ...b, i0: samples.findIndex((s) => s[0] >= b.from), i1: samples.findIndex((s) => s[0] >= b.to) }));
  for (let i = first + 1; i < T; i++) {
    if (startSet.has(i)) row(i, 'viertel', { info: `Viertel ${a.period[i] ?? ''} beginnt` });
    for (const b of brk) {
      if (b.i0 === i) row(i, b.kind, { info: `${b.kind === 'pause' ? 'Pause' : 'Auszeit'} beginnt (Spieluhr ${mmss(sec(b.clock))})` });
      if (b.i1 === i) row(i, `${b.kind}-ende`, { info: `${b.kind === 'pause' ? 'Pause' : 'Auszeit'} vorbei (${Math.round(b.to - b.from)} s)` });
    }
    const gap = a.unreadable?.[i];
    if (gap && !a.unreadable[i - 1]) gapFrom = i - 1;                       // Stand vor der Luecke merken
    if (!gap && a.unreadable?.[i - 1] && gapFrom >= 0) {
      for (const [P, team] of [[H, 'heim'], [A, 'gast']]) {
        const d = (P[i] ?? 0) - (P[gapFrom] ?? 0);
        if (d) row(i, d > 0 ? 'korb' : 'korrektur', { team, punkte: d, info: 'waehrend die Tafel unlesbar war (genaue Zeit unbekannt)' });
      }
      gapFrom = -1;
    }
    for (const [side, P, team] of [['home', H, 'heim'], ['away', A, 'gast']]) {
      if (gap || a.unreadable?.[i - 1]) continue;
      if (P[i] === null || P[i - 1] === null || P[i] === P[i - 1]) continue;
      const d = P[i] - P[i - 1];
      row(i, d > 0 ? 'korb' : 'korrektur', { team, punkte: d, info: d > 0 ? (d > 3 ? 'mehrere Koerbe (Luecke im Scan)' : null) : 'Kampfgericht nimmt Punkte zurueck' });
    }
    if (a.clock.mode[i] === 'korr') {
      const d = sec(a.clock.game[i]) - sec(a.clock.game[i - 1]);
      if (Math.abs(d) >= 2) row(i, 'uhr-korrektur', { info: `Uhr ${d > 0 ? '+' : ''}${d} s korrigiert auf ${mmss(sec(a.clock.game[i]))}` });
    }
    if (a.clock.mode[i] === 'unlesbar' && a.clock.mode[i - 1] !== 'unlesbar') row(i, 'unlesbar', { heim: H[i - 1] ?? null, gast: A[i - 1] ?? null, info: 'Tafel nicht lesbar (Kamera verschoben/verdeckt)' });
    if (a.clock.mode[i] !== 'unlesbar' && a.clock.mode[i - 1] === 'unlesbar') row(i, 'lesbar', { info: 'Tafel wieder lesbar' });
    // volle Spielminute: echte Spieluhr laeuft ueber x:00 (nicht waehrend Auszeit-Zaehler)
    const g0 = sec(a.clock.game[i - 1]), g1 = sec(a.clock.game[i]);
    if (g0 !== null && g1 !== null && g1 < g0 && g0 - g1 <= 3 && !a.clock.detour[i] && Math.floor((g0 - 1) / 60) !== Math.floor((g1 - 1) / 60) && g1 > 0) {
      row(i, 'minute', { info: `noch ${Math.ceil(g1 / 60)} min im Viertel` });
    }
  }
  let last = T - 1;
  while (last > 0 && a.clock.game[last] === null) last--;
  row(last, 'ende');
  // Abschnitte ohne sichere Ablesungen ausdruecklich in der Liste (nicht still weglassen)
  const at = (tt) => { let k = 0; while (k + 1 < T && samples[k + 1][0] <= tt) k++; return k; };
  for (const g of a.luecken || []) {
    const n0 = rows.length;
    row(at(g.von), g.art === 'unlesbar' ? 'luecke-unlesbar' : 'luecke-nicht-gescannt', { info: g.text, heim: null, gast: null });
    Object.assign(rows[n0], { videozeit_s: g.von, videozeit: mmss(g.von) });
  }
  rows.sort((p, q) => p.videozeit_s - q.videozeit_s);
  return rows;
}
