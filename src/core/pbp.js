// Play-by-Play aus einer Bildschirmaufnahme der Spiel-App (Liste "PLAY BY PLAY": Aktion, Spieler, Spieluhr, Stand).
// Ohne Server: Karten im Bild finden, beim Scrollen wiedererkennen (jede Karte genau einmal), dann
// Texterkennung (OCR) je Karte. Hier steckt alles, was ohne Browser testbar ist.

// ---------- Bild: Karten und Trenner finden ----------

const lum = (d, i) => Math.min(d[i], d[i + 1], d[i + 2]);

/**
 * Eine Aufnahme-Seite zerlegen. img: ImageData (beliebige Groesse, z. B. halbe Aufloesung).
 * Rueckgabe: { list: [y0, y1], items: [{ kind: 'card'|'sep', y0, y1, team: 'orange'|'blue'|..., cut }] }
 * Karten sind weiss mit farbigem Balken links, dazwischen hellgraue Luecken; Trenner ("Start P3 / Ende P2")
 * sind grosse graue Bloecke. Der rechte Rand (98,5 %) zeigt, wo Karte und wo Luecke ist.
 */
export function segmentFrame(img) {
  const { data: d, width: W, height: H } = img;
  const xr = Math.floor(W * 0.985);
  const bright = new Uint8Array(H), white = new Uint8Array(H);
  for (let y = 0; y < H; y++) { const v = lum(d, (y * W + xr) * 4); bright[y] = v > 200 ? 1 : 0; white[y] = v >= 248 ? 1 : 0; }
  // laengster heller Bereich = die Liste
  let best = [0, 0], s = -1;
  for (let y = 0; y <= H; y++) {
    if (y < H && bright[y]) { if (s < 0) s = y; } else if (s >= 0) { if (y - s > best[1] - best[0]) best = [s, y]; s = -1; }
  }
  const [ly0, ly1] = best;
  const runs = [];
  s = -1;
  for (let y = ly0; y <= ly1; y++) {
    if (y < ly1 && white[y]) { if (s < 0) s = y; } else if (s >= 0) { if (y - s > H * 0.015) runs.push([s, y]); s = -1; }
  }
  const full = Math.max(1, ...runs.map(([a, b]) => b - a));
  const items = [];
  for (const [a, b] of runs) {
    // Teamfarbe aus dem Balken ganz links
    let r = 0, g = 0, bl = 0, n = 0;
    const x0 = Math.max(1, Math.floor(W * 0.002)), x1 = Math.max(x0 + 2, Math.floor(W * 0.013));
    for (let y = a; y < b; y++) for (let x = x0; x < x1; x++) {
      const i = (y * W + x) * 4, mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
      if (mx - mn > 80) { r += d[i]; g += d[i + 1]; bl += d[i + 2]; n++; }
    }
    const team = n > 8 ? colorName(r / n, g / n, bl / n) : null;
    const cut = a <= ly0 + 2 || b >= ly1 - 2 || b - a < 0.93 * full;
    items.push({ kind: 'card', y0: a, y1: b, team, cut });
  }
  // Trenner: grosse Luecken zwischen zwei Karten (mit Text)
  for (let k = 1; k < runs.length; k++) {
    const a = runs[k - 1][1], b = runs[k][0];
    if (b - a > full * 0.25) items.push({ kind: 'sep', y0: a, y1: b, team: null, cut: false });
  }
  items.sort((p, q) => p.y0 - q.y0);
  return { list: [ly0, ly1], items, full };
}

function colorName(r, g, b) {
  if (r > 180 && g > 100 && b < 90) return 'orange';
  if (b > r && b > g) return 'blue';
  if (r > g && r > b) return 'red';
  if (g > r && g > b) return 'green';
  return 'gray';
}

/** Fingerabdruck einer Karte (Textbereiche links und rechts, klein und normiert): zum Wiedererkennen beim Scrollen. */
export function fingerprint(img, y0, y1) {
  const { data: d, width: W } = img;
  const parts = [[0.02, 0.66, 64], [0.72, 0.99, 32]], out = [];
  const rows = 12;
  for (const [fa, fb, cols] of parts) {
    const xa = W * fa, xb = W * fb, sx = (xb - xa) / cols, sy = (y1 - y0) / rows;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      let s = 0, n = 0;
      const ya = Math.floor(y0 + r * sy), yb = Math.max(ya + 1, Math.floor(y0 + (r + 1) * sy));
      const xA = Math.floor(xa + c * sx), xB = Math.max(xA + 1, Math.floor(xa + (c + 1) * sx));
      for (let y = ya; y < yb; y += 1) for (let x = xA; x < xB; x += 1) { const i = (y * W + x) * 4; s += (d[i] + d[i + 1] + d[i + 2]) / 3; n++; }
      out.push(s / n);
    }
  }
  let m = 0;
  for (const v of out) m += v;
  m /= out.length;
  let sd = 0;
  for (const v of out) sd += (v - m) ** 2;
  sd = Math.sqrt(sd / out.length) + 1e-3;
  return Float32Array.from(out, (v) => (v - m) / sd);
}

const dist = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2; return s / a.length; };

/**
 * Fuegt die Karten aufeinanderfolgender Bilder zu einer Liste zusammen (jede Karte genau einmal).
 * add(items, frameIndex) mit items = [{ kind, fp, team, y0, y1 }] (nur voll sichtbare Karten, oben -> unten).
 * Gibt fuer neue Eintraege { neu: [index, ...] } zurueck, damit sie sofort gelesen werden koennen.
 */
export class Stitcher {
  constructor() { this.list = []; this.prev = 0; this.bad = 0; }
  /** Beste Lage der Karten in der bisherigen Liste ({ s: Abstand, o: Versatz }) oder null (keine Ueberlappung). */
  _best(items) {
    const L = this.list;
    let best = null;
    for (let o = -6; o <= 14; o++) {
      let sum = 0, n = 0;
      items.forEach((it, j) => {
        const gi = this.prev + o + j;
        if (gi >= 0 && gi < L.length) { sum += L[gi].kind === it.kind ? dist(L[gi].fp, it.fp) : 4; n++; }
      });
      if (n >= Math.min(2, items.length) && (!best || sum / n < best.s)) best = { s: sum / n, o };
    }
    return best;
  }
  /** Vorab pruefen, ohne etwas zu aendern: passt das Bild an die Liste (ok) und wie viele Karten waeren neu?
   *  Wenig Ueberlappung = es wurde schnell gescrollt -> der Leser nimmt dann ein frueheres Bild. */
  probe(items) {
    if (!this.list.length || !items.length) return { ok: true, neu: this.list.length ? 0 : items.length, overlap: 0 };
    const b = this._best(items);
    if (!b) return { ok: false, neu: items.length, overlap: 0 };
    const neu = Math.max(0, this.prev + b.o + items.length - this.list.length);
    return { ok: b.s <= 0.6, neu, overlap: items.length - neu };
  }
  add(items) {
    const L = this.list, neu = [];
    if (!items.length) return neu;
    if (!L.length) {
      items.forEach((it) => { L.push({ kind: it.kind, fp: it.fp, team: it.team, seen: 1 }); neu.push({ index: L.length - 1, item: it }); });
      this.prev = 0;
      return neu;
    }
    let best = this._best(items);
    if (!best) best = { s: 9, o: L.length - this.prev };    // keine Ueberlappung: hinten anhaengen
    if (best.s > 0.6) this.bad++;
    const start = this.prev + best.o;
    items.forEach((it, j) => {
      const gi = start + j;
      if (gi < 0) return;
      if (gi < L.length) L[gi].seen++;
      else { L.push({ kind: it.kind, fp: it.fp, team: it.team, seen: 1 }); neu.push({ index: L.length - 1, item: it }); }
    });
    this.prev = Math.max(0, start);
    return neu;
  }
}

// ---------- Text: Karten auswerten ----------

export const ACTIONS = ['2Pkt getroffen', '2Pkt verfehlt', '3Pkt getroffen', '3Pkt verfehlt', 'Freiwurf getroffen', 'Freiwurf verfehlt',
  'Foul', 'Gefoult worden', 'Technisches Foul', 'Unsportliches Foul', 'Disqualifizierendes Foul', 'Eingewechselt', 'Ausgewechselt',
  'Auszeit', 'Rebound', 'Offensiv-Rebound', 'Defensiv-Rebound', 'Assist', 'Ballverlust', 'Ballgewinn', 'Block', 'Sprungball'];

function lev(a, b) {
  const m = a.length, n = b.length, D = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) D[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return D[m][n];
}
/** OCR-Text einer Aktion auf die bekannte Schreibweise ziehen (kleine Lesefehler verzeihen). */
export function normAction(txt) {
  const t = (txt || '').replace(/[|_]/g, '').replace(/\s+/g, ' ').trim();
  let best = null;
  for (const a of ACTIONS) { const d = lev(t.toLowerCase(), a.toLowerCase()); if (!best || d < best.d) best = { a, d }; }
  return best && best.d <= Math.max(2, Math.round(best.a.length * 0.25)) ? best.a : t;
}

/** Eine Karte aus den OCR-Zeilen: links Aktion + Spieler, rechts Spieluhr + Stand. */
export function parseCard(leftLines, rightLines) {
  const L = leftLines.map((s) => s.trim()).filter(Boolean), R = rightLines.join(' ');
  const action = normAction(L[0] || '');
  const pl = (L[1] || '').match(/#\s*(\d{1,2})\s+(.+)/);
  const tm = R.match(/(\d{1,2})\s*[:.,]?\s*(\d{2})(?!\d)/);
  const sc = R.replace(tm ? tm[0] : '', ' ').match(/(\d{1,3})\s*[-–—]\s*(\d{1,3})/);
  const sec = tm ? Math.min(59, +tm[1]) * 60 + Math.min(59, +tm[2]) : null;
  return {
    action, nr: pl ? +pl[1] : null, name: pl ? pl[2].trim() : '',
    sec, clock: sec === null ? null : `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`,
    score: sc ? [+sc[1], +sc[2]] : null,
  };
}

const PTS = { 'Freiwurf getroffen': 1, '2Pkt getroffen': 2, '3Pkt getroffen': 3 };

/**
 * Aus der Liste (oben = neueste Aktion) den Spielverlauf bauen.
 * entries: [{ kind: 'card', team, card: parseCard(...) } | { kind: 'sep', text }] in Listen-Reihenfolge.
 * Rueckgabe: { actions (chronologisch), teams (wie parseReport: A = linke Zahl im Stand), probleme, endstand }
 */
export function buildPbp(entries) {
  const chrono = [...entries].reverse();
  let period = 1;
  const actions = [], probleme = [];
  let prev = [0, 0];
  const colorSide = {};                                    // Balkenfarbe -> 'A' (linke Zahl) / 'B'
  // 1) Viertel und Stand
  for (const e of chrono) {
    if (e.kind === 'sep') {
      const m = (e.text || '').match(/Start\s*P\s*(\d)/i);
      if (m) period = +m[1];
      else { const m2 = (e.text || '').match(/Ende\s*P\s*(\d)/i); if (m2) period = +m2[1] + 1; }
      continue;
    }
    const c = e.card;
    const score = c.score || prev;
    const d = [score[0] - prev[0], score[1] - prev[1]];
    const pts = PTS[c.action] || 0;
    let side = null;
    if (pts && d[0] === pts && d[1] === 0) side = 'A';
    else if (pts && d[1] === pts && d[0] === 0) side = 'B';
    if (side && e.team) colorSide[e.team] = colorSide[e.team] || {}, colorSide[e.team][side] = (colorSide[e.team][side] || 0) + 1;
    if (pts && !side) probleme.push(`${c.clock ?? '?'} P${period}: ${c.action} #${c.nr ?? '?'} passt nicht zum Stand ${prev.join('-')} → ${score.join('-')}`);
    else if (!pts && (d[0] || d[1])) probleme.push(`${c.clock ?? '?'} P${period}: Stand ändert sich ohne Korb (${prev.join('-')} → ${score.join('-')}) – fehlt eine Karte?`);
    actions.push({ period, sec: c.sec, clock: c.clock, action: c.action, nr: c.nr, name: c.name, color: e.team, side, score: score.join('-'), pts });
    prev = score;
  }
  // 2) Farbe -> Team (Mehrheit der Koerbe), dann alle Aktionen zuordnen
  const sideOf = (color) => { const v = colorSide[color]; if (!v) return null; return (v.A || 0) >= (v.B || 0) ? 'A' : 'B'; };
  for (const a of actions) if (!a.side) a.side = sideOf(a.color);
  // 3) Wie parseReport: Spieler, Viertel, Koerbe je Team
  const teams = {};
  for (const T of ['A', 'B']) {
    const spieler = new Map(), viertel = {};
    const events = [];
    let stand = 0;
    for (const a of actions) {
      if (a.side !== T) continue;
      if (a.nr !== null && !spieler.has(a.nr)) spieler.set(a.nr, { nr: a.nr, name: a.name, pkt: 0, fw_v: 0, fw_t: 0, zweier: 0, dreier: 0, fouls: 0 });
      const s = a.nr !== null ? spieler.get(a.nr) : null;
      const minute = a.sec === null ? null : (a.period - 1) * 10 + Math.min(10, 10 - Math.floor(a.sec / 60));
      if (a.pts) {
        stand += a.pts;
        viertel[a.period] = (viertel[a.period] || 0) + a.pts;
        if (s) { s.pkt += a.pts; if (a.pts === 1) { s.fw_v++; s.fw_t++; } else if (a.pts === 2) s.zweier++; else s.dreier++; }
        events.push({ nr: a.nr, name: a.name, viertel: a.period, minute, pts: a.pts, stand, missed: false, sec: a.sec });
      } else if (a.action === 'Freiwurf verfehlt') {
        if (s) s.fw_v++;
        events.push({ nr: a.nr, name: a.name, viertel: a.period, minute, pts: 0, stand, missed: true, sec: a.sec });
      } else if (/Foul$/.test(a.action) && a.action !== 'Gefoult worden' && s) s.fouls++;
    }
    teams[T] = { spieler: [...spieler.values()].sort((p, q) => p.nr - q.nr), viertel, endstand: stand, events };
  }
  return { actions, teams, probleme, endstand: prev.join('-') };
}
