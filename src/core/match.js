// Legt die Spielstand-Aenderungen aus dem Video (Wann) und den Spielbericht (Wer) uebereinander.
// Zuordnung ueber den Spielstand: Tafel "Heim 12 -> 14" + Bericht "Heim erreicht 14 durch Nr. 7".

import { nearest, videoTimeFor } from './timeline.js';
import { formatClock } from './digits.js';

/**
 * Videozeit-Fenster einer Spielminute laut Bericht: [von, bis] oder null.
 * Minute = Spielminute (1–40, Verlängerung danach) oder – wenn klein – Minute im Viertel (1–10).
 * Fenster = die Zeit, in der die Uhr im Viertel von (10 − m + 1):00 auf (10 − m):00 läuft (± 5 s Spielraum).
 */
export function minuteWindow(e, samples) {
  if (!samples?.length || !e?.viertel || !Number.isFinite(e.minute)) return null;
  let mq = e.minute > 10 || e.viertel === 1 ? e.minute - (e.viertel - 1) * 10 : e.minute;
  if (e.viertel > 4) mq = e.minute - 40 - (e.viertel - 5) * 5;           // Verlängerung: 5 Minuten
  const len = e.viertel > 4 ? 300 : 600;
  mq = Math.max(1, Math.min(len / 60, mq));
  const a = videoTimeFor(samples, e.viertel, len - (mq - 1) * 60), b = videoTimeFor(samples, e.viertel, Math.max(0, len - mq * 60));
  if (a === null && b === null) return null;
  const von = a ?? b - 60, bis = b ?? a + 60;
  return [Math.min(von, bis) - 5, Math.max(von, bis) + 5];
}

/** „Auf die Minute“: jeden Korb aus dem Bericht in seine Minute legen, dort die passende Tafel-Änderung suchen. */
function matchSideMinute(side, series, events, samples) {
  const rows = [], used = new Set();
  for (const e of events) {
    if (e.missed) continue;
    const base = { side, src: 'minute', pts: e.pts, stand: e.stand, nr: e.nr, name: e.name, viertel: e.viertel, minute: e.minute };
    const w = minuteWindow(e, samples);
    if (!w) { rows.push({ ...base, t: null, status: 'pruefen', note: 'Minute nicht im Video gefunden' }); continue; }
    const inWin = series.changes.filter((c) => !used.has(c) && c.t >= w[0] && c.t <= w[1] && c.to > c.from);
    const exact = inWin.find((c) => c.to === e.stand) || inWin.find((c) => e.stand > c.from && e.stand <= c.to);
    const any = exact || inWin.sort((x, y) => Math.abs(x.to - e.stand) - Math.abs(y.to - e.stand))[0];
    if (any) {
      if (any.to === e.stand) used.add(any);
      rows.push({ ...base, t: any.t, status: exact ? 'ok' : 'pruefen', note: exact ? '' : `In Minute ${e.minute} zugeordnet, Tafel zeigt ${any.to}` });
    } else rows.push({ ...base, t: Math.round(((w[0] + w[1]) / 2) * 10) / 10, src: 'geschaetzt', status: 'geschaetzt', note: `Mitte von Minute ${e.minute} – auf der Tafel nicht gefunden` });
  }
  return rows;
}

function matchSide(side, series, events, samples = [], modus = 'auto') {
  const rows = [];
  const made = events.filter((e) => !e.missed);
  const used = new Set();
  const hasReport = events.length > 0;
  const final = made.length ? made[made.length - 1].stand : Infinity;

  for (const c of series.changes) {
    const base = { side, t: c.t, src: 'video' };
    // Werte ueber dem Endstand laut Bericht koennen nur Lesefehler sein
    if (hasReport && (c.to > final || (c.flag === 'korrektur' && c.from > final))) continue;
    if (c.flag === 'korrektur') {
      rows.push({ ...base, pts: c.to - c.from, stand: c.to, nr: null, name: '', status: 'pruefen', note: 'Korrektur auf der Tafel' });
      continue;
    }
    if (!hasReport) {
      const pts = c.to - c.from;
      rows.push({ ...base, pts, stand: c.to, nr: null, name: '', status: pts > 3 ? 'pruefen' : 'ok', note: pts > 3 ? 'Grosser Sprung, evtl. mehrere Koerbe' : '' });
      continue;
    }
    const hits = made.filter((e) => !used.has(e) && e.stand > c.from && e.stand <= c.to);
    if (!hits.length) {
      rows.push({ ...base, pts: c.to - c.from, stand: c.to, nr: null, name: '', status: 'pruefen', note: 'Nicht im Spielbericht' });
      continue;
    }
    const exact = hits.length === 1 && hits[0].stand === c.to;
    for (const e of hits) {
      used.add(e);
      // Automatisch: mehrere Körbe in einem Sprung – frühere Körbe über ihre Minute ins Video legen, wenn die nicht passt
      const w = modus === 'auto' && !exact && e.stand !== c.to ? minuteWindow(e, samples) : null;
      if (w && (c.t < w[0] || c.t > w[1])) {
        rows.push({ ...base, t: Math.round(Math.min((w[0] + w[1]) / 2, c.t - 2) * 10) / 10, src: 'minute', pts: e.pts, stand: e.stand, nr: e.nr, name: e.name, viertel: e.viertel, minute: e.minute,
          status: 'geschaetzt', note: `Auf der Tafel übersprungen – über Minute ${e.minute} ins Video gelegt` });
        continue;
      }
      rows.push({
        ...base, pts: e.pts, stand: e.stand, nr: e.nr, name: e.name, viertel: e.viertel, minute: e.minute,
        status: exact ? 'ok' : 'pruefen', note: exact ? '' : 'Mehrere Koerbe zwischen zwei Ablesungen',
      });
    }
  }

  // Koerbe aus dem Bericht, die im Video nicht gefunden wurden: Zeit schaetzen
  const timed = () => rows.filter((r) => r.t !== null && r.pts > 0).sort((a, b) => a.stand - b.stand);
  for (const e of made) {
    if (used.has(e)) continue;
    const list = timed();
    const prev = [...list].reverse().find((r) => r.stand < e.stand);
    const next = list.find((r) => r.stand > e.stand);
    let t = null;
    // Play-by-Play kennt die Spieluhr: dann genau ueber die gescannte Uhr ins Video
    if (e.sec !== undefined && e.sec !== null && samples.length) t = videoTimeFor(samples, e.viertel, e.sec);
    if (t !== null) { rows.push({ side, t, src: 'spieluhr', pts: e.pts, stand: e.stand, nr: e.nr, name: e.name, viertel: e.viertel, minute: e.minute, status: 'pruefen', note: 'Über die Spieluhr ins Video gelegt' }); continue; }
    // Automatisch: über die Minute aus dem Bericht ins Video legen (statt nur zwischen zwei Körbe schätzen)
    const w = modus === 'auto' ? minuteWindow(e, samples) : null;
    if (w) {
      const lo = list.filter((r) => r.stand < e.stand).at(-1), hi = list.find((r) => r.stand > e.stand);
      let tm = (w[0] + w[1]) / 2;
      if (lo && lo.t > w[0] && lo.t < w[1]) tm = Math.max(tm, lo.t + 2);
      if (hi && hi.t > w[0] && hi.t < w[1]) tm = Math.min(tm, hi.t - 2);
      rows.push({ side, t: Math.round(tm * 10) / 10, src: 'minute', pts: e.pts, stand: e.stand, nr: e.nr, name: e.name, viertel: e.viertel, minute: e.minute, status: 'geschaetzt', note: `Über Minute ${e.minute} ins Video gelegt` });
      continue;
    }
    if (prev && next) t = prev.t + ((next.t - prev.t) * (e.stand - prev.stand)) / (next.stand - prev.stand);
    else if (prev) t = prev.t + 3;
    else if (next) t = Math.max(0, next.t - 3);
    rows.push({ side, t, src: 'geschaetzt', pts: e.pts, stand: e.stand, nr: e.nr, name: e.name, viertel: e.viertel, minute: e.minute, status: 'geschaetzt', note: 'Im Video nicht erkannt, Zeit geschaetzt' });
  }

  // Verworfene Freiwuerfe: neben den Freiwurf derselben Serie legen
  events.forEach((e, i) => {
    if (!e.missed) return;
    const neighbour = [...events.slice(i + 1), ...events.slice(0, i).reverse()].find((x) => !x.missed && x.nr === e.nr && x.pts === 1)
      || events.slice(i + 1).find((x) => !x.missed) || events.slice(0, i).reverse().find((x) => !x.missed);
    const row = neighbour && rows.find((r) => r.stand === neighbour.stand && r.nr === neighbour.nr && r.pts > 0);
    const tc = e.sec !== undefined && e.sec !== null && samples.length ? videoTimeFor(samples, e.viertel, e.sec) : null;
    rows.push({
      side, t: row ? row.t : tc, src: 'geschaetzt', pts: 0, stand: e.stand, nr: e.nr, name: e.name, viertel: e.viertel,
      minute: e.minute, missed: true, status: 'geschaetzt', note: 'Freiwurf daneben',
    });
  });
  return rows;
}

/**
 * changes: Ergebnis von scoreChanges(samples)
 * report:  Ergebnis von parseReport() oder null
 * swap:    true, wenn im Bericht Team A der Gast ist
 */
export function matchEvents({ changes, report = null, swap = false, samples = [], modus = 'auto' }) {
  const evA = report ? report.teams.A.events : [];
  const evB = report ? report.teams.B.events : [];
  const [evHome, evAway] = swap ? [evB, evA] : [evA, evB];
  // modus: 'auto' = über den Stand, fehlende Körbe über die Minute · 'punkt' = nur über den Stand · 'minute' = nur über die Minute
  const byMinute = modus === 'minute' && report && samples.length;
  const rows = byMinute
    ? [...matchSideMinute('home', changes.home, evHome, samples), ...matchSideMinute('away', changes.away, evAway, samples)]
    : [...matchSide('home', changes.home, evHome, samples, modus), ...matchSide('away', changes.away, evAway, samples, modus)];

  rows.sort((a, b) => (a.t ?? Infinity) - (b.t ?? Infinity) || (a.missed ? 1 : 0) - (b.missed ? 1 : 0));
  let home = changes.home.start ?? 0, away = changes.away.start ?? 0;
  rows.forEach((r, i) => {
    if (r.pts > 0 || r.note === 'Korrektur auf der Tafel') {
      if (r.side === 'home') home = r.stand; else away = r.stand;
    }
    r.score = `${home}:${away}`;
    r.id = `${r.side}-${r.stand}-${i}`;
    if (r.t !== null && samples.length) {
      r.clock = formatClock(nearest(samples, r.t, 'clock') ?? '');
      const p = nearest(samples, r.t, 'period');
      if (!r.viertel && p) r.viertel = p;
      const fh = nearest(samples, r.t, 'foulsHome'), fa = nearest(samples, r.t, 'foulsAway');
      r.fouls = fh !== null || fa !== null ? `${fh ?? '–'}:${fa ?? '–'}` : null;
    }
  });
  return rows;
}

/** Punkte je Spieler aus der Korbliste (zum Gegenpruefen mit dem Bericht). */
export function pointsByPlayer(rows) {
  const out = {};
  for (const r of rows) {
    if (r.ignored || !(r.pts > 0)) continue;
    const key = `${r.side}|${r.nr ?? '?'}`;
    out[key] = (out[key] || 0) + r.pts;
  }
  return out;
}
