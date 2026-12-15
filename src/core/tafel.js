// Einrichtung der Anzeigetafel prüfen, bevor gescannt wird (ohne Bildschirm, mit node testbar):
// - Abschnitte mit eigenen Feldern (Kamera hat sich bewegt), Bestätigung je Feld
// - Spielbeginn finden (Uhr läuft von der vollen Viertel-Länge herunter, Stand 0:0)
// - Tafel-Position über das Video beurteilen
// - 60-Sekunden-Probe auswerten (wie viel war lesbar, was ist einzurichten)
import { probsOf, clockReadings } from './timeline.js';
import { REGELN } from './regeln.js';

/** Felder, die vor dem Scan bestätigt sein müssen. */
export const PFLICHT = ['home', 'away', 'clock'];
const NAMEN = { home: 'Heim', away: 'Gast', clock: 'Uhr', period: 'Viertel' };

// ---------------------------------------------------------------- Abschnitte

/**
 * Felder je Abschnitt: Grundfelder (calibration.fields) ab Videobeginn, dazu calibration.abschnitte
 * [{ ab, fields, refT, bestaetigt }] (Kamera bei `ab` bewegt, ab dort eigene Felder).
 * Rückgabe sortiert: [{ ab, bis, fields, refT, bestaetigt, i }] (i = Index in abschnitte, -1 = Grundfelder).
 */
export function fieldSets(c) {
  const out = [{ ab: 0, fields: c?.fields || {}, refT: c?.refT, bestaetigt: c?.bestaetigt || null, i: -1 }];
  (c?.abschnitte || []).forEach((s, i) => out.push({ ab: s.ab, fields: s.fields || {}, refT: s.refT, bestaetigt: s.bestaetigt || null, i }));
  out.sort((a, b) => a.ab - b.ab || a.i - b.i);
  out.forEach((s, k) => { s.bis = k + 1 < out.length ? out[k + 1].ab : Infinity; });
  return out;
}
/** Index des Abschnitts, der zur Videozeit t gehört. */
export function setIndexAt(sets, t) {
  let k = 0;
  for (let i = 1; i < sets.length; i++) if (t >= sets[i].ab - 1e-9) k = i;
  return k;
}
/** Felder zur Videozeit t. */
export function fieldsAt(c, t) { const s = fieldSets(c); return s[setIndexAt(s, t)].fields; }
/** Abschnitte [[von, bis]] an den Grenzen der Feld-Abschnitte teilen: [[von, bis, k]]. */
export function splitAtSets(todo, sets) {
  const out = [];
  for (const [a, b] of todo) {
    let x = a;
    while (x < b - 1e-9) {
      const k = setIndexAt(sets, x), end = Math.min(b, sets[k].bis);
      out.push([x, end, k]);
      x = end;
    }
  }
  return out;
}

/** Kennung einer Box: ändert sie sich (neu gezogen), gilt die Bestätigung nicht mehr. */
export function fieldSig(f) { return f ? [f.x, f.y, f.w, f.h].map((v) => Math.round(v * 1000)).join(',') : ''; }

/**
 * Sind Heim, Gast und Uhr in jedem Abschnitt an mindestens einer Stelle bestätigt?
 * Rückgabe { ok, fehlt: [{ ab, keys: ['home', …], text }] }.
 */
export function confirmState(c) {
  const fehlt = [];
  for (const s of fieldSets(c)) {
    const keys = PFLICHT.filter((k) => !s.fields[k] || s.bestaetigt?.[k]?.sig !== fieldSig(s.fields[k]));
    if (keys.length) fehlt.push({ ab: s.ab, keys, text: keys.map((k) => (s.fields[k] ? NAMEN[k] : `${NAMEN[k]} (Box fehlt)`)).join(', ') });
  }
  return { ok: !fehlt.length, fehlt };
}

/** Bestätigung eines Felds eintragen (wert = gelesener oder vom Nutzer eingetragener Wert). */
export function withConfirm(bestaetigt, key, f, t, wert) {
  return { ...(bestaetigt || {}), [key]: { sig: fieldSig(f), t: Math.round(t * 10) / 10, wert: String(wert ?? '') } };
}

// ---------------------------------------------------------------- Ablesungen

const CH = '0123456789x';
/** Bester Text je Ziffernplatz aus den Wahrscheinlichkeiten ("x915") und die Sicherheit (0..1, schwächster Platz). */
export function bestText(sample, key) {
  const P = probsOf(sample, key);
  if (!P) {
    const i = { home: 1, away: 2, clock: 3, period: 4 }[key];
    const v = sample?.[i];
    return v === null || v === undefined ? { text: null, conf: 0 } : { text: String(v), conf: 1 };
  }
  let text = '', conf = 1;
  for (const m of P) { let b = 'x'; for (const ch of CH) if (m[ch] < m[b]) b = ch; text += b; conf = Math.min(conf, Math.exp(-m[b])); }
  return { text, conf };
}
/** Punkte aus einer Ablesung (Zahl oder null) mit Sicherheit. */
export function scoreRead(sample, key) {
  const { text, conf } = bestText(sample, key);
  if (!text) return { v: null, conf: 0 };
  const t = text.replace(/^x+/, '');
  return t && /^\d+$/.test(t) ? { v: parseInt(t, 10), conf } : { v: null, conf };
}
/**
 * Uhr aus einer Ablesung: { sec, kann: [mögliche Sekunden], conf }. "x000" kann auch 10:00 sein (die 1 ist oft dunkel).
 * In der letzten Minute zeigt die Tafel "55.2" → 55 s.
 */
export function clockRead(sample) {
  const { text, conf } = bestText(sample, 'clock');
  if (!text) return { sec: null, kann: [], conf: 0 };
  const m = text.match(/^x?(\d{1,2})(\d)x+$/);
  if (m) return { sec: parseInt(m[1], 10), kann: [parseInt(m[1], 10)], conf };
  const d = text.replace(/x/g, '');
  if (!/^\d{3,4}$/.test(d) || /\d/.test(text.slice(0, text.length - d.length).replace(/x/g, ''))) return { sec: null, kann: clockReadings(text), conf };
  const ss = parseInt(d.slice(-2), 10), mm = parseInt(d.slice(0, -2), 10);
  if (ss >= 60) return { sec: null, kann: [], conf };
  const sec = mm * 60 + ss;
  return { sec, kann: d === '000' ? [0, 600] : [sec], conf };
}
/** Zeilen für die Spielbeginn-Suche aus Scan-Ablesungen: { t, h, a, c, kann, conf }. */
export function rowsFromSamples(samples) {
  return samples.map((s) => {
    const h = scoreRead(s, 'home'), a = scoreRead(s, 'away'), c = clockRead(s);
    return { t: s[0], h: h.conf >= 0.5 ? h.v : null, a: a.conf >= 0.5 ? a.v : null, c: c.conf >= 0.5 ? c.sec : null, kann: c.conf >= 0.5 ? c.kann : [] };
  });
}

// ---------------------------------------------------------------- Spielbeginn

/**
 * Spielbeginn finden: erstes Bild, in dem die Uhr von der vollen Viertel-Länge (10:00, siehe regeln.js;
 * andere Längen über `lens`) herunterläuft und der Stand 0:0 ist. Aufwärm-Uhren, die ohne Halt herunterlaufen und bei 0:0 bleiben,
 * zählen nicht. rows: [{ t, h, a, c, kann }] (beliebiger Abstand, sortiert).
 * Rückgabe { t, len, sicher } – sicher = false: nur geschätzt (keine Ablesung der vollen Länge davor, z. B. bei
 * grobem Abstand), dann mit dichteren Ablesungen um t verfeinern – oder null.
 */
export function findGameStart(rows, { lens = [REGELN.viertelSek] } = {}) {
  const isL = (r, L) => r.kann?.includes(L) || r.c === L;
  for (const L of lens) {
    for (let k = 0; k < rows.length; k++) {
      const r = rows[k];
      if (r.c === null || r.c >= L || r.c < L - 150) continue;           // erste 2,5 Minuten eines Viertels
      if (!lowScore(rows, k, r.t - 15, r.t + 15, 6)) continue;
      // letzte Ablesung der vollen Länge davor (Uhr stand vor dem Sprungball), dazwischen nur Werte darunter
      let j = -1;
      for (let i = k - 1; i >= 0 && rows[i].t >= r.t - (L - r.c) - 420; i--) {
        if (isL(rows[i], L)) { j = i; break; }
        if (rows[i].c !== null && rows[i].c > L && i > 0 && rows[i - 1].c !== null && rows[i - 1].c > L) break;   // Aufwärm-Uhr über der Viertel-Länge
      }
      const est = r.t - (L - r.c);                                         // spätester möglicher Beginn (ohne Halt)
      const t0 = j >= 0 ? rows[j].t : est;
      if (j >= 0 && t0 < est - 420) continue;
      // Stand 0:0 zum Beginn. Bei grobem Abstand (Suche über das ganze Video) nur "niedrig" – genau prüft die Verfeinerung.
      const dense = k > 0 && rows[k].t - rows[k - 1].t <= 3;
      if (dense ? !zeroNear(rows, j >= 0 ? j : k, t0 - 5, t0 + 25) : !medianLow(rows, t0 - 5, t0 + 90, 3)) continue;   // Tafel wird oft erst kurz vor dem Sprungball auf 0:0 gestellt
      // Aufwärm-Uhr? Ab dem ersten Bild, in dem die Uhr die volle Länge verlässt
      let kr = k;
      if (j >= 0) for (let i = j + 1; i <= k; i++) if (rows[i].c !== null && rows[i].c < L) { kr = i; break; }
      if (countdown(rows, kr, L)) continue;
      return { t: t0, len: L, sicher: j >= 0 && rows[k].t - rows[j].t <= 10 };
    }
  }
  return null;
}
/** Im Fenster höchstens ein Viertel der Ablesungen mit mehr als `max` Punkten (einzelne Lesefehler zählen nicht). */
function lowScore(rows, k, a, b, max) {
  let n = 0, high = 0;
  for (let i = k; i >= 0 && rows[i].t >= a; i--) { if (rows[i].h === null && rows[i].a === null) continue; n++; if ((rows[i].h ?? 0) > max || (rows[i].a ?? 0) > max) high++; }
  for (let i = k + 1; i < rows.length && rows[i].t <= b; i++) { if (rows[i].h === null && rows[i].a === null) continue; n++; if ((rows[i].h ?? 0) > max || (rows[i].a ?? 0) > max) high++; }
  return high <= n * 0.25;
}
/** Median der Punkte im Fenster höchstens max (grober Abstand: einzelne Lesefehler fallen so heraus). */
function medianLow(rows, a, b, max) {
  const H = [], A = [];
  for (const r of rows) { if (r.t < a || r.t > b) continue; if (r.h !== null) H.push(r.h); if (r.a !== null) A.push(r.a); }
  const med = (x) => (x.length ? x.sort((p, q) => p - q)[(x.length - 1) >> 1] : 0);
  return med(H) <= max && med(A) <= max;
}
/** Mindestens eine Ablesung 0:0 im Fenster, kleine Stände (≤ 3) deutlich häufiger als hohe (> 6, Lesefehler). */
function zeroNear(rows, k, a, b) {
  let zero = 0, small = 0, high = 0, i0 = k, n = 0;
  while (i0 > 0 && rows[i0 - 1].t >= a) i0--;
  for (let i = i0; i < rows.length && (rows[i].t <= b || (n < 5 && rows[i].t <= b + 90)); i++) {      // grober Abstand: Fenster bis 5 Ablesungen
    n++;
    const r = rows[i];
    if (r.t < a || r.h === null || r.a === null) continue;
    if (r.h === 0 && r.a === 0) zero++;
    if (r.h <= 3 && r.a <= 3) small++;
    else if (r.h > 6 || r.a > 6) high++;
  }
  return zero > 0 && small >= 2 * high;
}
/**
 * Aufwärm-Uhr statt Spiel? Die Uhr läuft in den nächsten 4 Minuten ohne jeden Halt im Takt der Videozeit herunter
 * und der Stand bleibt 0:0. Ein Spiel hat in dieser Zeit fast immer einen Halt (Foul, Aus) oder einen Korb.
 */
function countdown(rows, k, L) {
  const r0 = rows[k];
  let n = 0, stops = 0, prev = r0, run = null, late = 0, lateScored = 0;
  for (let i = k + 1; i < rows.length && rows[i].t <= r0.t + 240; i++) {
    const r = rows[i];
    // Stand im letzten Drittel: überwiegend nicht mehr 0:0 → es wurde gespielt
    if (r.t > r0.t + 160 && r.h !== null && r.a !== null) { late++; if ((r.h > 0 || r.a > 0) && r.h <= 20 && r.a <= 20) lateScored++; }
    if (r.c === null) continue;
    // Uhr steht: mindestens 3 Ablesungen hintereinander derselbe Wert über >= 3 s
    if (run && run.c === r.c) { run.n++; if (run.n >= 3 && r.t - run.t >= 3) { stops++; run = { c: null, t: r.t, n: 0 }; } } else run = { c: r.c, t: r.t, n: 1 };
    if (prev.c !== null) {
      const dt = r.t - prev.t, dc = prev.c - r.c;
      if (dt >= 6 && dc >= 0 && dc < dt - 4) stops++;                   // grober Abstand: Uhr hat Zeit verloren
      if (dc >= 0 && dc <= dt + 3) n++;
    }
    prev = r;
  }
  const scored = late >= 2 && lateScored >= late / 2;
  return n >= 3 && stops < 2 && !scored;
}

// ---------------------------------------------------------------- Tafel-Position

/**
 * Lage der Tafel an einer Stelle beurteilen. m = Ergebnis von matchOffset (Pixel im Suchbild), geo = stabGeometry.
 * Der Kamera-Ausgleich schafft Verschiebungen bis zum Rand seines Suchbereichs; danach (oder ohne eindeutigen
 * Treffer) muss die Tafel dort neu markiert werden. Rückgabe { ok, art: 'ok'|'verschoben'|'rand'|'weg', dx, dy }.
 */
export function judgePosition(m, geo) {
  if (!m || !geo) return { ok: true, art: 'ok', dx: 0, dy: 0 };
  const mx = (geo.SW - geo.RW) / 2, my = (geo.SH - geo.RH) / 2;
  const dx = (m.dx / geo.RW) * geo.box.w, dy = (m.dy / geo.RH) * geo.box.h;
  if (m.ratio > 0.75) return { ok: false, art: 'weg', dx, dy };
  if (Math.abs(m.dx) >= mx - 2 || Math.abs(m.dy) >= my - 2) return { ok: false, art: 'rand', dx, dy };
  return { ok: true, art: Math.abs(dx) > 0.003 || Math.abs(dy) > 0.003 ? 'verschoben' : 'ok', dx, dy };
}

/**
 * Prüfpunkte über das Video (sortiert, je { t, ok }) → Stellen, an denen die Tafel nicht mehr zu finden ist:
 * [{ von: letzte gute Stelle, bis: erste schlechte Stelle }]. Eine einzelne schlechte Stelle zwischen guten
 * (Spieler vor der Kamera) zählt nur, wenn sie sich bestätigt hat (ok wurde vom Aufrufer mit Nachbarbildern geprüft).
 */
export function findMoves(points) {
  const out = [];
  let lastGood = null, inBad = false;
  for (const p of points) {
    if (p.ok) { lastGood = p; inBad = false; continue; }
    if (!inBad) out.push({ von: lastGood ? lastGood.t : null, bis: p.t, art: p.art || 'weg' });
    inBad = true;
  }
  return out;
}

/** Zeit als m:ss bzw. h:mm:ss. */
export function mmss(s) {
  if (s === null || s === undefined || !Number.isFinite(s)) return '–';
  s = Math.max(0, Math.round(s));
  const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
  return hh ? `${hh}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${mm}:${String(ss).padStart(2, '0')}`;
}
/** Meldung für eine Kamera-Bewegung. */
export function moveText(mv) { return `Kamera bei ${mmss(mv.bis)} bewegt – Tafel dort neu markieren`; }

// ---------------------------------------------------------------- 60-Sekunden-Probe

/**
 * Probe auswerten: Anteil sicher gelesener Bilder je Feld (Heim, Gast, Uhr) und gesamt (alle drei sicher),
 * dazu Hinweise, was einzurichten ist (unter `ziel`, Standard 90 %).
 * samples: Scan-Ablesungen der Probe. shifts (optional): gemessene Kamera-Verschiebung je Bild ({ dx, dy } normiert).
 */
export function probeSummary(samples, { ziel = 0.9, shifts = null } = {}) {
  const n = samples.length;
  const out = { n, felder: {}, gesamt: 0, ok: false, hinweise: [] };
  if (!n) { out.hinweise.push('Keine Bilder gelesen – Video und Bereich prüfen.'); return out; }
  const per = { home: [], away: [], clock: [] };
  let all = 0;
  for (const s of samples) {
    const h = scoreRead(s, 'home'), a = scoreRead(s, 'away'), c = clockRead(s);
    const ok = { home: h.v !== null && h.conf >= 0.6, away: a.v !== null && a.conf >= 0.6, clock: (c.sec !== null || c.kann.length > 0) && c.conf >= 0.6 };
    per.home.push({ ok: ok.home, leer: bestText(s, 'home').text?.replace(/x/g, '') === '', conf: h.conf, v: h.v });
    per.away.push({ ok: ok.away, leer: bestText(s, 'away').text?.replace(/x/g, '') === '', conf: a.conf, v: a.v });
    per.clock.push({ ok: ok.clock, leer: bestText(s, 'clock').text?.replace(/x/g, '') === '', conf: c.conf, v: c.sec });
    if (ok.home && ok.away && ok.clock) all++;
  }
  out.gesamt = all / n;
  for (const k of ['home', 'away', 'clock']) {
    const L = per[k], good = L.filter((x) => x.ok).length / n, leer = L.filter((x) => x.leer).length / n;
    // springt der Wert hin und her? (Punkte: Werte, die gleich danach wieder verschwinden)
    let wechsel = 0;
    for (let i = 1; i + 1 < L.length; i++) if (L[i].ok && L[i - 1].ok && L[i + 1].ok && L[i].v !== L[i - 1].v && L[i + 1].v === L[i - 1].v) wechsel++;
    out.felder[k] = { lesbar: good, leer, wechsel };
    if (good >= ziel && wechsel <= n * 0.05) continue;
    const name = NAMEN[k];
    if (leer >= 0.4) out.hinweise.push(`${name}: In der Box ist oft keine Ziffer zu sehen (${Math.round(leer * 100)} %). Unter „Anzeigetafel“ → „Ansehen / korrigieren“ den Rahmen über die Ziffern legen${k === 'clock' ? ' – bei 10:00 auch die 1 einschließen' : ''}.`);
    else if (wechsel > n * 0.05) out.hinweise.push(`${name}: Der Wert springt hin und her (Ziffern werden verwechselt). Unter „Anzeigetafel“ → „Ansehen / korrigieren“ das Feld wählen und bei „Liest falsch?“ den echten Wert merken.`);
    else out.hinweise.push(`${name}: nur ${Math.round(good * 100)} % sicher gelesen. Unter „Anzeigetafel“ → „Ansehen / korrigieren“ den Rahmen enger um die Ziffern setzen oder bei „Liest falsch?“ den echten Wert merken.`);
  }
  if (shifts?.length) {
    const big = shifts.filter((d) => d && (Math.abs(d.dx) > 0.01 || Math.abs(d.dy) > 0.01)).length / shifts.length;
    if (big > 0.3) out.hinweise.push('Die Kamera bewegt sich in der ersten Minute. Kamera-Ausgleich an lassen; wackelt sie stark, die Tafel an einer ruhigen Stelle neu einrichten.');
  }
  out.ok = out.gesamt >= ziel;
  if (!out.ok && !out.hinweise.length) out.hinweise.push(`Nur ${Math.round(out.gesamt * 100)} % der Bilder mit Heim, Gast und Uhr sicher gelesen. Im 20-Stellen-Check falsch gelesene Stellen korrigieren.`);
  return out;
}

/**
 * Wie plausibel ist eine Reihe von Ablesungen eines Feldes (zeitlich sortiert)? Für die Gegenprobe beim Einmessen:
 * Ziffernplätze nur übernehmen, wenn sie besser lesen als ohne. Punkte/Viertel/Fouls: jede sichere Zahl +1,
 * jeder Rücksprung −2 (Punkte sinken im Spiel nicht). Uhr: jede gültige Zeit (Sekunden < 60, höchstens 12:00) +1.
 * Dazu +1 je verschiedenem Wert: das Feld ändert sich im Spiel – wer überall dasselbe liest, liest falsch.
 * texts: gelesener Text je Bild oder null (unsicher).
 */
export function plausibility(texts, { clock = false } = {}) {
  let score = 0, prev = null;
  const seen = new Set();
  for (const t of texts) {
    if (t == null || t === '') continue;
    if (clock) {
      const { sec } = clockRead([0, null, null, t]);
      if (sec != null && sec <= 720) { score++; seen.add(sec); }
      continue;
    }
    if (!/^\d+$/.test(t)) continue;
    const v = parseInt(t, 10);
    score++; seen.add(v);
    if (prev != null && v < prev) score -= 2;
    prev = v;
  }
  return score + seen.size;
}
