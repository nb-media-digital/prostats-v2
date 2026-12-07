// Einheitliche Spiel-Statistik für Dashboard, Spielerseite, Würfe, Fünfer und Export.
// Egal woher die Daten kommen (selbst mitgezählt, Play-by-Play, TeamSL-Spielbericht, Körbe aus dem Video-Scan):
// Heraus kommt immer dasselbe Objekt aus Sicht der eigenen Mannschaft. Logik ohne Oberfläche, mit node testbar.
import { boxScore } from './boxscore.js';
import { LiveGame } from './livestate.js';
import { normNr, niceName, ourReportKey } from './club.js';

// ---------- Halbfeld (wie im Design: 150 × 140, 1 Einheit = 10 cm, Korb bei 75 / 15,75) ----------
export const COURT = { w: 150, h: 140, bx: 75, by: 15.75, three: 67.5, cornerY: 29.9, cornerX: 9, paintL: 50.5, paintR: 99.5, paintY: 58 };

export const ZONES = [
  { id: 'paint', name: 'Zone', t: 'in', pts: 2, lx: 75, ly: 40 },
  { id: 'midL', name: 'Mitteldistanz links', t: 'mid', pts: 2, lx: 30, ly: 32 },
  { id: 'midR', name: 'Mitteldistanz rechts', t: 'mid', pts: 2, lx: 120, ly: 32 },
  { id: 'midT', name: 'Freiwurfbereich', t: 'mid', pts: 2, lx: 75, ly: 69 },
  { id: 'cL', name: 'Ecke links', t: 'three', pts: 3, lx: 6, ly: 15 },
  { id: 'cR', name: 'Ecke rechts', t: 'three', pts: 3, lx: 144, ly: 15 },
  { id: 'wL', name: 'Flügel links', t: 'three', pts: 3, lx: 22, ly: 86 },
  { id: 'wR', name: 'Flügel rechts', t: 'three', pts: 3, lx: 128, ly: 86 },
  { id: 't3', name: 'Dreier Mitte', t: 'three', pts: 3, lx: 75, ly: 101 },
];

/** Ist die Stelle (Halbfeld-Einheiten) hinter der Dreierlinie? */
export function isThree(x, y) {
  const C = COURT;
  if (y < C.cornerY) return x < C.cornerX || x > C.w - C.cornerX;
  return Math.hypot(x - C.bx, y - C.by) > C.three;
}

/** Zone einer Wurfposition. */
export function zoneOf(x, y) {
  const C = COURT;
  if (isThree(x, y)) {
    if (y < C.cornerY) return x < C.bx ? 'cL' : 'cR';
    if (x < C.paintL) return 'wL';
    if (x > C.paintR) return 'wR';
    return 't3';
  }
  if (x >= C.paintL && x <= C.paintR && y <= C.paintY) return 'paint';
  if (x < C.paintL) return 'midL';
  if (x > C.paintR) return 'midR';
  return 'midT';
}
export const zoneType = (id) => ZONES.find((z) => z.id === id)?.t || null;

/** Abstand zum Korb in Metern. */
export const distToRim = (x, y) => Math.hypot(x - COURT.bx, y - COURT.by) / 10;

// ---------- Fünfer ----------

/**
 * Aufstellungen einer Seite: gleiche Fünf auf dem Feld → Sekunden und +/-.
 * Braucht Wechsel im Protokoll („Eingewechselt“/„Ausgewechselt“). Rückgabe sortiert nach +/-, dann Minuten.
 */
export function lineups(actions = [], { periodSec = 600, otSec = 300, periods = 4, until = null } = {}, side = 'A') {
  const el = (p, sec) => (p <= periods ? (p - 1) * periodSec + (periodSec - sec) : periods * periodSec + (p - periods - 1) * otSec + (otSec - sec));
  const on = new Set();
  const map = new Map();
  let segStart = 0, lastG = 0, any = false;
  const key = () => (on.size === 5 ? [...on].sort((a, b) => a - b).join('-') : null);
  const close = (g) => {
    const k = key();
    if (k) { const L = map.get(k) || { nrs: k.split('-').map(Number), sec: 0, pm: 0, pts: 0, opp: 0 }; L.sec += Math.max(0, g - segStart); map.set(k, L); }
    segStart = g;
  };
  for (const a of actions) {
    if (a.side !== 'A' && a.side !== 'B') continue;
    const g = a.period && a.sec !== null && a.sec !== undefined ? el(a.period, a.sec) : lastG;
    lastG = Math.max(lastG, g);
    if (a.side === side && (a.action === 'Eingewechselt' || a.action === 'Ausgewechselt') && a.nr !== null && a.nr !== undefined) {
      any = true;
      close(g);
      if (a.action === 'Eingewechselt') on.add(a.nr); else on.delete(a.nr);
      continue;
    }
    if (a.pts > 0) {
      const k = key();
      if (!k) continue;
      const L = map.get(k) || { nrs: k.split('-').map(Number), sec: 0, pm: 0, pts: 0, opp: 0 };
      if (a.side === side) { L.pm += a.pts; L.pts += a.pts; } else { L.pm -= a.pts; L.opp += a.pts; }
      map.set(k, L);
    }
  }
  if (!any) return [];
  const maxP = Math.max(periods, ...actions.map((a) => a.period || 0));
  const end = until ?? (maxP <= periods ? periods * periodSec : periods * periodSec + (maxP - periods) * otSec);
  close(end);
  return [...map.values()].filter((L) => L.sec > 0 || L.pm).sort((a, b) => b.pm - a.pm || b.sec - a.sec);
}

// ---------- Ein Spiel ----------

const SHOT = { '2Pkt getroffen': [2, true], '2Pkt verfehlt': [2, false], '3Pkt getroffen': [3, true], '3Pkt verfehlt': [3, false] };
const FT = { 'Freiwurf getroffen': true, 'Freiwurf verfehlt': false };
const blankP = (nr, name) => ({ nr, name: name || '', pts: 0, p2m: 0, p2a: 0, p3m: 0, p3a: 0, ftm: 0, fta: 0, oreb: 0, dreb: 0, reb: 0, ast: 0, stl: 0, tov: 0, blk: 0, pf: 0, sec: 0, pm: 0, start: false });
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

/** Schlüssel eines Wurfs (für gespeicherte Wurforte in calibration.wurforte). */
export function shotKey(a, i) { return a.id ? String(a.id) : `${a.period ?? ''}|${a.sec ?? ''}|${a.side ?? ''}|${a.nr ?? ''}|${a.action ?? a.pts ?? ''}|${i}`; }

/** Auf welcher Seite steht die eigene Mannschaft im Spiel? ('home' | 'away') */
export const weSide = (game) => (game?.calibration?.setup?.side === 'away' ? 'away' : 'home');

/**
 * Statistik eines Spiels aus Sicht der eigenen Mannschaft.
 * Rückgabe: { source, us, them, score:{us,them}, quarters:[{us,them}], players:[…], team:{…}, shots:[…], ft, hasMisses,
 *             hasExtended, hasSubs, lineups, timeline (Punkte je 2 Min), log, dbb, actions }
 */
export function gameStats(game, { roster = null, side: forceSide = null } = {}) {
  const side = forceSide || weSide(game);
  const names = { us: side === 'home' ? (game.heim || 'Heim') : (game.gast || 'Gast'), them: side === 'home' ? (game.gast || 'Gast') : (game.heim || 'Heim') };
  const pos = game.calibration?.wurforte || {};
  const out = { id: game.id, datum: game.datum || '', heim: side === 'home', names, source: 'leer', score: { us: 0, them: 0 }, quarters: [], players: [], team: blankP(null, names.us),
    shots: [], ft: { m: 0, a: 0 }, hasMisses: false, hasExtended: false, hasSubs: false, lineups: [], timeline: [], log: [], dbb: null, actions: null, oppTeam: blankP(null, names.them) };
  const rosterName = (nr) => (roster || []).find((p) => normNr(p.nr) === nr)?.name || '';

  // 1) Aktionen: selbst gezählt oder Play-by-Play
  let actions = null, timing = { periodSec: 600, otSec: 300, periods: 4 }, ourKey = 'A';
  const live = game.calibration?.live;
  if (live?.log?.some((e) => e.type === 'pts' || e.type === 'miss' || e.type === 'stat')) {
    const lg = new LiveGame(live);
    actions = lg.toActions(); timing = lg.timing(); ourKey = side === 'home' ? 'A' : 'B'; out.source = 'selbst';
  } else if (game.report?.actions?.length) {
    actions = game.report.actions; timing = game.report.timing || timing; ourKey = ourReportKey(side, game.report_swap); out.source = 'play-by-play';
  }
  const theirKey = ourKey === 'A' ? 'B' : 'A';

  if (actions) {
    out.actions = actions;
    const box = boxScore(actions, timing);
    const mine = box[ourKey], theirs = box[theirKey];
    out.hasSubs = mine.hasSubs; out.hasExtended = !!mine.extended;
    out.players = mine.players.map((p) => ({ ...blankP(p.nr, p.name || rosterName(p.nr)), ...p, name: niceName(p.name || rosterName(p.nr)), reb: p.oreb + p.dreb }));
    const T = (b) => ({ ...blankP(null, ''), ...b.total, reb: b.total.oreb + b.total.dreb });
    out.team = { ...T(mine), name: names.us }; out.oppTeam = { ...T(theirs), name: names.them };
    const el = (p, sec) => (p <= timing.periods ? (p - 1) * timing.periodSec + (timing.periodSec - sec) : timing.periods * timing.periodSec + (p - timing.periods - 1) * timing.otSec + (timing.otSec - sec));
    const qs = [];
    actions.forEach((a, i) => {
      if (!a.period) return;
      const q = (qs[a.period - 1] ||= { us: 0, them: 0 });
      if (a.pts > 0) { if (a.side === ourKey) q.us += a.pts; else if (a.side === theirKey) q.them += a.pts; }
      if (a.side !== ourKey) return;
      const s = SHOT[a.action];
      if (s) {
        const k = shotKey(a, i), p = pos[k];
        const g = a.sec !== null && a.sec !== undefined ? el(a.period, a.sec) : null;
        out.shots.push({ key: k, nr: a.nr ?? null, name: niceName(a.name || rosterName(a.nr)), pts: s[0], made: s[1], q: a.period, minute: g !== null ? g / 60 : null, clock: a.clock || null, t: a.t ?? null, x: p?.x ?? null, y: p?.y ?? null });
        if (!s[1]) out.hasMisses = true;
      } else if (a.action in FT) { out.ft.a++; if (FT[a.action]) out.ft.m++; }
    });
    for (let i = 0; i < qs.length; i++) qs[i] ||= { us: 0, them: 0 };
    out.quarters = qs;
    // Stand aus allen Punkten (auch ohne Spieler-Nummer, die der Boxscore nicht zählt)
    out.score = { us: qs.reduce((s, q) => s + q.us, 0), them: qs.reduce((s, q) => s + q.them, 0) };
    out.team.pts = out.score.us; out.oppTeam.pts = out.score.them;
    out.lineups = lineups(actions, timing, ourKey);
    // Letzte Aktionen (beide Teams, Würfe/Freiwürfe/Statistik)
    out.log = actions.map((a, i) => ({ a, i })).filter(({ a }) => a.side && !/gewechselt|Auszeit/.test(a.action || '')).slice(-40).reverse().map(({ a }) => ({
      q: a.period, clock: a.clock || '', us: a.side === ourKey, nr: a.nr ?? null, who: a.nr !== null && a.nr !== undefined ? `#${a.nr}${a.name ? ` ${niceName(a.name)}` : (a.side === ourKey && rosterName(a.nr) ? ` ${rosterName(a.nr)}` : '')}` : (a.side === ourKey ? names.us : names.them),
      what: a.action, made: a.pts > 0, pts: a.pts || 0, t: a.t ?? null,
    }));
  } else if (game.report?.teams) {
    // 2) TeamSL-Spielbericht: Summen je Spieler, Viertel, Körbe in Reihenfolge (ohne Fehlwürfe)
    const r = game.report;
    ourKey = ourReportKey(side, game.report_swap);
    const U = r.teams[ourKey] || {}, O = r.teams[ourKey === 'A' ? 'B' : 'A'] || {};
    out.source = 'bericht';
    out.players = (U.spieler || []).filter((s) => normNr(s.nr) !== null).map((s) => {
      const nr = normNr(s.nr);
      return { ...blankP(nr, niceName(s.name && s.name !== '?' ? s.name : rosterName(nr))), pts: num(s.pkt), p2m: num(s.zweier), p3m: num(s.dreier), ftm: num(s.fw_t), fta: num(s.fw_v), pf: num(s.fouls), p2a: null, p3a: null };
    }).sort((a, b) => a.nr - b.nr);
    const sum = (k) => out.players.reduce((t, p) => t + (p[k] || 0), 0);
    out.team = { ...blankP(null, names.us), pts: U.endstand ?? sum('pts'), p2m: sum('p2m'), p3m: sum('p3m'), ftm: sum('ftm'), fta: sum('fta'), pf: sum('pf'), p2a: null, p3a: null };
    const oSum = (k) => (O.spieler || []).reduce((t, s) => t + num(s[k]), 0);
    out.oppTeam = { ...blankP(null, names.them), pts: O.endstand ?? oSum('pkt') };
    out.score = { us: out.team.pts, them: out.oppTeam.pts };
    out.ft = { m: out.team.ftm, a: out.team.fta };
    const qv = (t) => ['1', '2', '3', '4', '5', '6'].map((k) => t?.viertel?.[k]).filter((v) => v !== undefined && v !== null).map(num);
    const qu = qv(U), qt = qv(O);
    out.quarters = qu.map((v, i) => ({ us: v, them: qt[i] ?? 0 }));
    // Körbe: aus dem Video-Abgleich (mit Videozeit) oder direkt aus dem Bericht
    const ev = (game.events || []).filter((e) => e.side === side && e.pts >= 2);
    const src = ev.length ? ev : (U.events || []).filter((e) => e.pts >= 2);
    src.forEach((e, i) => {
      const k = e.id ? String(e.id) : `b|${e.viertel ?? ''}|${e.stand ?? ''}|${i}`, p = pos[k];
      const nr = normNr(e.nr);
      out.shots.push({ key: k, nr, name: niceName(e.name || rosterName(nr)), pts: e.pts, made: true, q: e.viertel ?? null, minute: typeof e.minute === 'number' ? e.minute : null, clock: e.spieluhr || null, t: e.t ?? null, x: p?.x ?? null, y: p?.y ?? null });
    });
    out.log = src.slice().reverse().slice(0, 40).map((e) => ({ q: e.viertel ?? null, clock: e.spieluhr || '', us: true, nr: normNr(e.nr), who: normNr(e.nr) !== null ? `#${normNr(e.nr)} ${niceName(e.name || rosterName(normNr(e.nr)))}`.trim() : names.us, what: e.pts === 3 ? '3Pkt getroffen' : '2Pkt getroffen', made: true, pts: e.pts, t: e.t ?? null }));
  } else if (game.events?.length) {
    // 3) Nur Körbe aus dem Video-Scan (ohne Bericht)
    out.source = 'video';
    const ev = game.events.filter((e) => e.side === side && e.pts > 0);
    for (const e of game.events) { if (e.side === side) out.score.us += e.pts || 0; else out.score.them += e.pts || 0; }
    ev.filter((e) => e.pts >= 2).forEach((e, i) => { const k = e.id ? String(e.id) : `v|${i}`, p = pos[k]; out.shots.push({ key: k, nr: normNr(e.nr), name: niceName(e.name || ''), pts: e.pts, made: true, q: e.viertel ?? null, minute: typeof e.minute === 'number' ? e.minute : null, clock: e.spieluhr || null, t: e.t ?? null, x: p?.x ?? null, y: p?.y ?? null }); });
    out.team.pts = out.score.us; out.oppTeam.pts = out.score.them;
  }

  out.ourKey = ourKey;
  // Zonen der Würfe mit Ort
  for (const s of out.shots) s.zone = s.x !== null && s.y !== null ? zoneOf(s.x, s.y) : null;
  // Team-Summen für Feldwürfe (Versuche nur, wenn Fehlwürfe bekannt sind)
  const fgm = out.shots.filter((s) => s.made).length;
  out.team.fgm = out.team.p2m + out.team.p3m || fgm;
  out.team.fga = out.hasMisses ? out.shots.length : null;
  out.team.p3a = out.hasMisses ? out.shots.filter((s) => s.pts === 3).length : null;
  for (const p of out.players) {
    p.fgm = (p.p2m || 0) + (p.p3m || 0);
    p.fga = out.hasMisses && p.p2a !== null ? (p.p2a || 0) + (p.p3a || 0) : null;
    if (!out.hasMisses) { p.p2a = null; p.p3a = null; }
  }
  // Punkte je 2 Minuten (Feldkörbe)
  const totalMin = Math.max(40, ...out.shots.map((s) => s.minute ?? 0));
  const bins = new Array(Math.ceil(totalMin / 2)).fill(0);
  let anyMin = false;
  for (const s of out.shots) if (s.made && s.minute !== null) { anyMin = true; bins[Math.min(bins.length - 1, Math.floor(s.minute / 2))] += s.pts; }
  out.timeline = anyMin ? bins : [];
  // DBB-Abgleich: Bericht da? Körbe mit Videozeit?
  if (game.report) {
    const evs = game.events || [];
    const withT = evs.filter((e) => e.t !== null && e.t !== undefined && e.pts > 0);
    const qn = Math.max(4, out.quarters.length);
    const qOk = [];
    for (let q = 1; q <= qn; q++) { const L = evs.filter((e) => e.viertel === q && e.pts > 0); qOk.push(L.length > 0 && L.every((e) => e.t !== null && e.t !== undefined)); }
    out.dbb = { report: true, quelle: game.report.quelle || 'bericht', baskets: out.shots.filter((s) => s.made).length, ft: out.ft, events: evs.length, withTime: withT.length, check: evs.filter((e) => e.status && e.status !== 'ok').length, quarters: qOk, synced: evs.length > 0 && withT.length === evs.filter((e) => e.pts > 0).length };
  } else if (out.source === 'selbst') {
    const withT = out.shots.filter((s) => s.t !== null).length;
    out.dbb = { report: false, quelle: 'selbst', baskets: out.shots.filter((s) => s.made).length, ft: out.ft, events: out.shots.length, withTime: withT, check: 0, quarters: [], synced: false };
  }
  return out;
}

/** Hat das Spiel überhaupt Zahlen? */
export const hasStats = (st) => st && st.source !== 'leer' && (st.score.us + st.score.them > 0 || st.shots.length > 0);

// ---------- Kennzahlen ----------

export const pctOf = (m, a) => (a ? m / a : null);
/** Effektive Feldwurfquote (Dreier zählen 1,5-fach). */
export function efg(shots) {
  if (!shots.length) return null;
  const m = shots.filter((s) => s.made), m3 = m.filter((s) => s.pts === 3).length;
  return (m.length + 0.5 * m3) / shots.length;
}

/** Würfe je Viertel: [{m, a, m3, a3, pts}] */
export function byQuarter(shots, n = 4) {
  const out = [];
  for (let q = 1; q <= n; q++) {
    const L = shots.filter((s) => s.q === q), T = L.filter((s) => s.pts === 3);
    out.push({ m: L.filter((s) => s.made).length, a: L.length, m3: T.filter((s) => s.made).length, a3: T.length, pts: L.filter((s) => s.made).reduce((t, s) => t + s.pts, 0) });
  }
  return out;
}

/** Verteilung Zone / Mitteldistanz / Dreier (Würfe ohne Ort: 2er „ohne Ort“). */
export function distribution(shots) {
  const g = { in: [], mid: [], three: [], two: [] };
  for (const s of shots) {
    if (s.zone) g[zoneType(s.zone)].push(s);
    else if (s.pts === 3) g.three.push(s);
    else g.two.push(s);
  }
  return g;
}

/** Zonen-Werte: { [zoneId]: { a, m } } */
export function zoneCounts(shots) {
  const z = Object.fromEntries(ZONES.map((x) => [x.id, { a: 0, m: 0 }]));
  for (const s of shots) if (s.zone) { z[s.zone].a++; if (s.made) z[s.zone].m++; }
  return z;
}

// ---------- Saison ----------

/**
 * Saison eines Spielers (über die feste Nummer). games: Liste aus gameStats (eigene Mannschaft).
 * Rückgabe: { games: [{id, datum, gegner, pts, reb, ast, pm, sec, fgm, fga, p3m, p3a, ftm, fta, shots}], tot }
 */
export function playerSeason(stats, nr, name = '') {
  const games = [];
  for (const st of stats) {
    const p = st.players.find((x) => x.nr === nr) || (name ? st.players.find((x) => x.name && x.name.toLowerCase() === name.toLowerCase()) : null);
    if (!p) continue;
    const shots = st.shots.filter((s) => s.nr === p.nr);
    games.push({ id: st.id, datum: st.datum, gegner: st.names.them, heim: st.heim, pts: p.pts || 0, reb: p.reb || 0, ast: p.ast || 0, tov: p.tov || 0, pm: p.pm || 0, sec: p.sec || 0,
      fgm: p.fgm || 0, fga: p.fga, p3m: p.p3m || 0, p3a: p.p3a, ftm: p.ftm || 0, fta: p.fta || 0, shots, extended: st.hasExtended, subs: st.hasSubs, misses: st.hasMisses });
  }
  games.sort((a, b) => (a.datum || '').localeCompare(b.datum || ''));
  const sum = (k) => games.reduce((t, g) => t + (g[k] || 0), 0);
  const known = (k) => games.filter((g) => g[k] !== null && g[k] !== undefined);
  const tot = { n: games.length, pts: sum('pts'), reb: sum('reb'), ast: sum('ast'), tov: sum('tov'), pm: sum('pm'), sec: sum('sec'), fgm: sum('fgm'), p3m: sum('p3m'), ftm: sum('ftm'), fta: sum('fta'),
    fga: known('fga').length ? known('fga').reduce((t, g) => t + g.fga, 0) : null, fgmKnown: known('fga').reduce((t, g) => t + g.fgm, 0),
    p3a: known('p3a').length ? known('p3a').reduce((t, g) => t + g.p3a, 0) : null, p3mKnown: known('p3a').reduce((t, g) => t + g.p3m, 0),
    extGames: games.filter((g) => g.extended).length, subGames: games.filter((g) => g.subs).length };
  return { games, tot };
}

/** Fünfer über mehrere Spiele zusammenzählen. */
export function seasonLineups(stats) {
  const map = new Map();
  for (const st of stats) for (const L of st.lineups) {
    const k = L.nrs.join('-');
    const T = map.get(k) || { nrs: L.nrs, sec: 0, pm: 0, pts: 0, opp: 0, games: 0 };
    T.sec += L.sec; T.pm += L.pm; T.pts += L.pts; T.opp += L.opp; T.games++;
    map.set(k, T);
  }
  return [...map.values()].sort((a, b) => b.pm - a.pm || b.sec - a.sec);
}
