// Boxscore aus dem Play-by-Play: Minuten, Plus-Minus, Punkte, Würfe, Fouls je Spieler.
// Minuten und +/- gehen nur, wenn die Wechsel im Play-by-Play stehen ("Eingewechselt"/"Ausgewechselt";
// die Startfünf steht als "Eingewechselt" bei 10:00 im 1. Viertel).


const blank = (nr, name) => ({
  nr, name: name || '', start: false, sec: 0, pm: 0, pts: 0,
  p2m: 0, p2a: 0, p3m: 0, p3a: 0, ftm: 0, fta: 0, pf: 0, fd: 0,
  oreb: 0, dreb: 0, ast: 0, stl: 0, tov: 0, blk: 0, onSince: null,
});
const EXT = { 'Rebound offensiv': 'oreb', 'Rebound defensiv': 'dreb', Assist: 'ast', Ballgewinn: 'stl', Ballverlust: 'tov', Block: 'blk' };
const SUM_KEYS = ['pts', 'p2m', 'p2a', 'p3m', 'p3a', 'ftm', 'fta', 'pf', 'fd', 'sec', 'oreb', 'dreb', 'ast', 'stl', 'tov', 'blk'];

/**
 * actions: report.actions (chronologisch) mit { period, sec, action, nr, name, side: 'A'|'B', pts }.
 * Rueckgabe: { A: { players, total, hasSubs }, B: {...} } – players sortiert nach Startfuenf, dann Nummer.
 */
export function boxScore(actions = [], { periodSec = 600, otSec = 300, periods = 4, until = null } = {}) {
  const elapsedOf = (p, sec) => {
    if (!p || sec === null || sec === undefined) return null;
    return p <= periods ? (p - 1) * periodSec + (periodSec - sec) : periods * periodSec + (p - periods - 1) * otSec + (otSec - sec);
  };
  const maxP = Math.max(periods, ...actions.map((a) => a.period || 0));
  const end = until ?? (maxP <= periods ? periods * periodSec : periods * periodSec + (maxP - periods) * otSec);   // until: laufendes Spiel = jetzt
  let extended = false;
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
      if (!firstNonSub && a.period === 1 && a.sec >= periodSec - 1) p.start = true;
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
      default:
        if (/Foul$/.test(a.action) && p) p.pf++;
        else if (EXT[a.action] && p) { p[EXT[a.action]]++; extended = true; }
    }
    if (a.pts > 0) {
      if (p) p.pts += a.pts;
      for (const nr of onCourt[side]) get(side, nr).pm += a.pts;
      for (const nr of onCourt[opp]) get(opp, nr).pm -= a.pts;
    }
  }
  const out = {};
  for (const side of ['A', 'B']) {
    const players = [...teams[side].values()];
    for (const p of players) { if (p.onSince !== null) { p.sec += Math.max(0, end - p.onSince); p.onSince = null; } delete p.onSince; }
    players.sort((x, y) => (y.start - x.start) || (x.nr - y.nr));
    const total = players.reduce((t, p) => {
      for (const k of SUM_KEYS) t[k] += p[k];
      return t;
    }, Object.fromEntries(SUM_KEYS.map((k) => [k, 0])));
    out[side] = { players, total, hasSubs: hasSubs[side], extended };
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
