// Boxscore aus dem Play-by-Play: Minuten, Plus-Minus, Punkte, Würfe, Fouls je Spieler.
// Minuten und +/- gehen nur, wenn die Wechsel im Play-by-Play stehen ("Eingewechselt"/"Ausgewechselt";
// die Startfünf steht als "Eingewechselt" bei 10:00 im 1. Viertel).

import { elapsedOf } from './timeline.js';

const blank = (nr, name) => ({
  nr, name: name || '', start: false, sec: 0, pm: 0, pts: 0,
  p2m: 0, p2a: 0, p3m: 0, p3a: 0, ftm: 0, fta: 0, pf: 0, fd: 0, onSince: null,
});

/** Spielende in gespielten Sekunden (4 Viertel, ggf. Verlaengerungen). */
function endOf(actions) {
  const maxP = Math.max(4, ...actions.map((a) => a.period || 0));
  return maxP <= 4 ? 2400 : 2400 + (maxP - 4) * 300;
}

/**
 * actions: report.actions (chronologisch) mit { period, sec, action, nr, name, side: 'A'|'B', pts }.
 * Rueckgabe: { A: { players, total, hasSubs }, B: {...} } – players sortiert nach Startfuenf, dann Nummer.
 */
export function boxScore(actions = []) {
  const teams = { A: new Map(), B: new Map() };
  const onCourt = { A: new Set(), B: new Set() };
  const hasSubs = { A: false, B: false };
  const get = (side, nr, name) => {
    const m = teams[side];
    if (!m.has(nr)) m.set(nr, blank(nr, name));
    const p = m.get(nr);
    if (!p.name && name) p.name = name;
    return p;
  };
  let lastG = 0;
  let firstNonSub = false;
  for (const a of actions) {
    const side = a.side;
    if (side !== 'A' && side !== 'B') continue;
    const g = elapsedOf(a.period, a.sec) ?? lastG;
    lastG = Math.max(lastG, g);
    const opp = side === 'A' ? 'B' : 'A';
    if (a.action === 'Eingewechselt' && a.nr !== null) {
      hasSubs[side] = true;
      const p = get(side, a.nr, a.name);
      if (!firstNonSub && a.period === 1 && a.sec === 600) p.start = true;
      if (p.onSince === null) { p.onSince = g; onCourt[side].add(a.nr); }
      continue;
    }
    if (a.action === 'Ausgewechselt' && a.nr !== null) {
      hasSubs[side] = true;
      const p = get(side, a.nr, a.name);
      if (p.onSince !== null) { p.sec += Math.max(0, g - p.onSince); p.onSince = null; }
      else if (!p.start && !p.sec) { p.start = true; p.sec += g; }        // war schon drin, Einwechslung fehlt in der Liste
      onCourt[side].delete(a.nr);
      continue;
    }
    if (a.action !== 'Auszeit') firstNonSub = true;
    const p = a.nr !== null ? get(side, a.nr, a.name) : null;
    switch (a.action) {
      case '2Pkt getroffen': if (p) { p.p2m++; p.p2a++; } break;
      case '2Pkt verfehlt': if (p) p.p2a++; break;
      case '3Pkt getroffen': if (p) { p.p3m++; p.p3a++; } break;
      case '3Pkt verfehlt': if (p) p.p3a++; break;
      case 'Freiwurf getroffen': if (p) { p.ftm++; p.fta++; } break;
      case 'Freiwurf verfehlt': if (p) p.fta++; break;
      case 'Gefoult worden': if (p) p.fd++; break;
      default: if (/Foul$/.test(a.action) && p) p.pf++;
    }
    if (a.pts > 0) {
      if (p) p.pts += a.pts;
      for (const nr of onCourt[side]) get(side, nr).pm += a.pts;
      for (const nr of onCourt[opp]) get(opp, nr).pm -= a.pts;
    }
  }
  const end = endOf(actions);
  const out = {};
  for (const side of ['A', 'B']) {
    const players = [...teams[side].values()];
    for (const p of players) { if (p.onSince !== null) { p.sec += Math.max(0, end - p.onSince); p.onSince = null; } delete p.onSince; }
    players.sort((x, y) => (y.start - x.start) || (x.nr - y.nr));
    const total = players.reduce((t, p) => {
      for (const k of ['pts', 'p2m', 'p2a', 'p3m', 'p3a', 'ftm', 'fta', 'pf', 'fd', 'sec']) t[k] += p[k];
      return t;
    }, { pts: 0, p2m: 0, p2a: 0, p3m: 0, p3a: 0, ftm: 0, fta: 0, pf: 0, fd: 0, sec: 0 });
    out[side] = { players, total, hasSubs: hasSubs[side] };
  }
  return out;
}

/** Minuten:Sekunden */
export const fmtMin = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;

/** Prozent (Treffer/Versuche) oder '–' */
export const pct = (m, a) => (a ? `${Math.round((100 * m) / a)} %` : '–');

/**
 * Szenen fuer Highlights: Aktionen nach Filter.
 * kinds: Set aus 'korb' (2er/3er getroffen), 'dreier', 'fw' (Freiwurf getroffen), 'foul', 'alles'.
 */
export function highlightActions(actions = [], { side = null, nr = null, kinds = new Set(['korb']) } = {}) {
  return actions.filter((a) => {
    if (side && a.side !== side) return false;
    if (nr !== null && nr !== undefined && a.nr !== nr) return false;
    if (kinds.has('alles')) return !/gewechselt/.test(a.action);
    if (kinds.has('korb') && (a.action === '2Pkt getroffen' || a.action === '3Pkt getroffen')) return true;
    if (kinds.has('dreier') && a.action === '3Pkt getroffen') return true;
    if (kinds.has('fw') && a.action === 'Freiwurf getroffen') return true;
    if (kinds.has('foul') && /Foul$/.test(a.action)) return true;
    return false;
  });
}
