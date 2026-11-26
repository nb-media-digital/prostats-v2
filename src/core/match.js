// Legt die Spielstand-Aenderungen aus dem Video (Wann) und den Spielbericht (Wer) uebereinander.
// Zuordnung ueber den Spielstand: Tafel "Heim 12 -> 14" + Bericht "Heim erreicht 14 durch Nr. 7".

import { nearest, videoTimeFor } from './timeline.js';
import { formatClock } from './digits.js';

function matchSide(side, series, events, samples = []) {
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
export function matchEvents({ changes, report = null, swap = false, samples = [] }) {
  const evA = report ? report.teams.A.events : [];
  const evB = report ? report.teams.B.events : [];
  const [evHome, evAway] = swap ? [evB, evA] : [evA, evB];
  const rows = [...matchSide('home', changes.home, evHome, samples), ...matchSide('away', changes.away, evAway, samples)];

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
      const sh = nearest(samples, r.t, 'shot'), fh = nearest(samples, r.t, 'foulsHome'), fa = nearest(samples, r.t, 'foulsAway');
      r.shot = sh ?? null;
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
