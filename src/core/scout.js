// Gegneranalyse – Logik ohne Oberfläche (mit node testbar). Keine KI-Schlüssel: Die Daten werden gelesen
// (Spielbericht, Ergebnisliste, Tabelle, Spielerstatistik) und mit festen Regeln ausgewertet.
//
// Datenmodell je Gegner (opp.scout):
//   games:     [{ id, datum, gegner, heim (true/false/null), pf (eigene Punkte), pa (kassiert), viertel: { pf: [..], pa: [..] },
//                 players: [{ nr, name, pkt, zweier, dreier, fw_t, fw_v, fouls }], quelle }]
//   season:    [{ nr, name, sp, pkt, dreier, fw_t, fw_v, fouls }]   Saison-Summen aus einer Statistik-Tabelle (ohne Einzelspiele)
//   standings: [{ rank, team, sp, s, n }]                           Tabelle
import { niceName, normNr, sameName } from './club.js';

const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss');
const STOP = new Set(['tsv', 'tsg', 'tus', 'mtv', 'vfl', 'vfb', 'djk', 'bc', 'sc', 'sv', 'tv', 'fc', 'ev', 'basketball', 'baskets', 'u8', 'u10', 'u12', 'u14', 'u16', 'u18', 'u20', 'herren', 'damen']);
const keyTok = (s) => norm(s).split(/[^a-z0-9]+/).filter((t) => t.length >= 3 && !STOP.has(t));
/** Meint der Name dieses Team? ("SC Beispiel" ~ "SC Beispiel 2"? → ja, gleiches Kernwort) */
export function sameTeam(a, b) {
  const A = keyTok(a), B = keyTok(b);
  if (!A.length || !B.length) return norm(a).replace(/\s+/g, '') === norm(b).replace(/\s+/g, '');
  return A.some((t) => B.includes(t));
}
const num = (v) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : null; };
const uid = () => Math.random().toString(36).slice(2, 10);
const r1 = (x) => Math.round(x * 10) / 10;
const pct = (a, b) => (b > 0 ? Math.round((100 * a) / b) : null);

// ---------- Einlesen ----------

/** Ein gelesener Spielbericht → Spiel aus Sicht des Gegners. key = 'A'|'B' (welches Team der Gegner ist). */
export function gameFromReport(report, key, { id = uid(), quelle = 'bericht' } = {}) {
  const other = key === 'A' ? 'B' : 'A';
  const T = report.teams?.[key], O = report.teams?.[other];
  if (!T) return null;
  const q = (t) => ['1', '2', '3', '4'].map((k) => num(t?.viertel?.[k] ?? t?.viertel?.[`Q${k}`])).filter((v) => v !== null);
  const sum = (t) => t?.endstand ?? (t?.spieler || []).reduce((a, s) => a + (s.pkt || 0), 0);
  return {
    id, quelle, datum: report.kopf?.datum || '', gegner: report.kopf?.[`team_${other.toLowerCase()}`] || 'Gegner',
    heim: key === 'A', pf: sum(T), pa: sum(O),
    viertel: { pf: q(T), pa: q(O) },
    players: (T.spieler || []).filter((s) => normNr(s.nr) !== null).map((s) => ({
      nr: normNr(s.nr), name: s.name && s.name !== '?' ? niceName(s.name) : '',
      pkt: s.pkt || 0, zweier: s.zweier || 0, dreier: s.dreier || 0, fw_t: s.fw_t || 0, fw_v: s.fw_v || 0, fouls: s.fouls || 0,
    })),
  };
}

/** Welches Team im Bericht ist der Gegner (nach Name)? 'A' | 'B' | null */
export function reportKeyFor(report, name) {
  const a = sameTeam(report.kopf?.team_a, name), b = sameTeam(report.kopf?.team_b, name);
  return a && !b ? 'A' : b && !a ? 'B' : null;
}

const SCORE = /(\d{1,3})\s*[:\-–]\s*(\d{1,3})(?!\s*[:.]\s*\d)/;
const DATE = /(\d{1,2})\.(\d{1,2})\.(\d{2,4})?/;
/**
 * Ergebnisliste (kopiert von basketball-bund.net, aus der DBB-App abgelesen, Excel …) → Spiele des Gegners.
 * Zeilen wie "12.10.2026 18:00  SC Beispiel - TV Test  78 : 65" oder Spalten mit Tab/;.
 */
export function parseResults(text, team) {
  const out = [];
  for (const raw of (text || '').split(/\r?\n/)) {
    let line = raw.replace(/ /g, ' ').trim();
    if (!line) continue;
    const dm = line.match(DATE);
    let datum = '';
    if (dm) { const y = dm[3] ? (dm[3].length === 2 ? `20${dm[3]}` : dm[3]) : ''; datum = `${y ? `${y}-` : ''}${dm[2].padStart(2, '0')}-${dm[1].padStart(2, '0')}`; line = line.replace(dm[0], ' '); }
    line = line.replace(/\b\d{1,2}:\d{2}\s*(uhr)?\b(?=.*\d{1,3}\s*[:\-–]\s*\d{1,3})/i, ' ');   // Anwurfzeit vor dem Ergebnis
    const sm = line.match(new RegExp(`${SCORE.source}\\s*$`)) || line.match(SCORE);
    if (!sm) continue;
    const hs = Number(sm[1]), as = Number(sm[2]);
    if (hs + as < 20 || hs > 250 || as > 250) continue;
    const names = line.slice(0, sm.index).replace(/[\t;|]+/g, ' – ').replace(/\s+/g, ' ').trim().replace(/^[\d.\s–-]+/, '');
    const parts = names.split(/\s+(?:[-–—]|vs\.?|gegen)\s+/i).map((x) => x.replace(/^[–\s]+|[–\s]+$/g, '').trim()).filter(Boolean);
    if (parts.length < 2) continue;
    const home = parts[0], away = parts[parts.length - 1];
    const isHome = sameTeam(home, team), isAway = sameTeam(away, team);
    if (isHome === isAway) continue;   // Spiel ohne diesen Gegner (oder unklar)
    out.push({ id: uid(), quelle: 'liste', datum, gegner: isHome ? away : home, heim: isHome, pf: isHome ? hs : as, pa: isHome ? as : hs, viertel: { pf: [], pa: [] }, players: [] });
  }
  return out;
}

/** Tabelle: "1. SC Beispiel 10 9 1 ..." bzw. Spalten → [{ rank, team, sp, s, n }] */
export function parseStandings(text) {
  const out = [];
  for (const raw of (text || '').split(/\r?\n/)) {
    const cells = raw.replace(/ /g, ' ').split(/\t|;|\|/).map((c) => c.trim()).filter(Boolean);
    const line = cells.join(' ');
    const m = line.match(/^(\d{1,2})[.)]?\s+(.+?)\s+(\d{1,2})\s+(\d{1,2})\s+(\d{1,2})(?:\s|$)/);
    if (!m || SCORE.test(m[2]) || !/[A-Za-zÄÖÜäöü]{2,}/.test(m[2])) continue;
    if (Number(m[1]) !== out.length + 1) continue;   // Ränge müssen der Reihe nach kommen (sonst ist es z. B. eine Spielerzeile)
    const [sp, a, b] = [Number(m[3]), Number(m[4]), Number(m[5])];
    out.push({ rank: Number(m[1]), team: m[2].replace(/\s+/g, ' ').trim(), sp, s: a + b === sp ? a : null, n: a + b === sp ? b : null });
  }
  // nur plausible Tabellen: Ränge 1..n aufsteigend
  return out.length >= 3 && out[0].rank === 1 ? out : [];
}

const PCOLS = [
  [/^(nr|#|trikot|no)$/, 'nr'], [/^(nachname|name|spieler|spielerin)$/, 'name'], [/^vorname$/, 'vor'],
  [/^(sp|spiele|einsatze|eins|gp)$/, 'sp'], [/^(pkt|punkte|pts|gesamt|ges)$/, 'pkt'], [/^(schnitt|ppg|pps|avg|ø)$/, 'avg'],
  [/^(3er|dreier|3p|3pm|3pkt)$/, 'dreier'], [/^(2er|zweier|2p|fg)$/, 'zweier'],
  [/^(fw|freiwurfe|freiwurf|ft)$/, 'fw'], [/^(fwt|ftm|fwtreffer)$/, 'fw_t'], [/^(fwv|fta|fwversuche)$/, 'fw_v'], [/^(fwq|ftq|fwquote|quote|ft%)$/, 'x'],
  [/^(fouls|fo|pf|f)$/, 'fouls'],
];
/**
 * Spielerstatistik mit Kopfzeile (Name, Spiele, Punkte, 3er, FW 12/20, Fouls …) → Saison-Summen je Spieler.
 * Spalten per Tab/;/| oder – ohne Trenner – durch Leerzeichen (Name = alles vor der ersten Zahl).
 */
export function parsePlayerTable(text) {
  const lines = (text || '').split(/\r?\n/).map((l) => l.replace(/ /g, ' ').trim()).filter(Boolean);
  let roles = null;
  const out = [];
  const split = (l) => (/[\t;|]/.test(l) ? l.split(/\t|;|\|/).map((c) => c.trim()) : null);
  for (const l of lines) {
    const cells = split(l) || l.split(/\s+/);
    const rs = cells.map((c) => PCOLS.find(([re]) => re.test(norm(c).replace(/[^a-z0-9#%ø]/g, '')))?.[1] || null);
    if (rs.filter(Boolean).length >= 2 && rs.includes('pkt') && rs.filter(Boolean).length >= cells.filter(Boolean).length * 0.6) { roles = rs; continue; }
    if (!roles) continue;
    let vals;
    if (split(l)) vals = cells;
    else {
      // ohne Trenner: Zahlen von hinten den Zahlen-Spalten zuordnen, Rest vorne = Nummer + Name
      const tok = l.split(/\s+/);
      const numRoles = roles.filter((r) => r && !['name', 'vor', 'nr'].includes(r));
      const tail = tok.slice(-numRoles.length), head = tok.slice(0, tok.length - numRoles.length);
      if (tail.length < numRoles.length || !head.length) continue;
      vals = [];
      let hi = 0, ti = 0;
      const nameParts = roles.includes('nr') && /^#?\d{1,2}$/.test(head[0]) ? head.slice(1) : head;
      for (const r of roles) {
        if (r === 'nr') vals.push(/^#?\d{1,2}$/.test(head[0]) ? head[hi++] : '');
        else if (r === 'name') vals.push(roles.includes('vor') ? nameParts[0] || '' : nameParts.join(' '));
        else if (r === 'vor') vals.push(nameParts.slice(1).join(' '));
        else if (r) vals.push(tail[ti++]);
        else vals.push('');
      }
    }
    const get = (r) => { const i = roles.indexOf(r); return i >= 0 ? (vals[i] || '').trim() : ''; };
    let name = get('name');
    if (get('vor')) name = `${get('vor')} ${name}`.trim();
    name = niceName(name);
    if (!/[A-Za-zÄÖÜäöü]{2,}/.test(name) || /^(summe|gesamt|team|mannschaft|total)/i.test(name)) continue;
    const p = { nr: normNr(get('nr')), name, sp: num(get('sp')), pkt: num(get('pkt')) };
    const avg = num(get('avg'));
    if (p.pkt === null && avg !== null && p.sp) p.pkt = Math.round(avg * p.sp);
    if (p.pkt === null) continue;
    for (const k of ['dreier', 'zweier', 'fouls', 'fw_t', 'fw_v']) { const v = num(get(k)); if (v !== null) p[k] = v; }
    const fw = get('fw').match(/(\d+)\s*[/:von]+\s*(\d+)/);
    if (fw) { p.fw_t = Number(fw[1]); p.fw_v = Number(fw[2]); }
    out.push(p);
  }
  return out;
}

/** Beliebigen Text einordnen: was steckt drin? → { games, season, standings } (alles, was erkannt wurde). */
export function readScoutText(text, team) {
  const standings = parseStandings(text);
  const season = parsePlayerTable(text);
  const games = parseResults(text, team);
  return { games, season, standings };
}

/** Neue Daten zu den vorhandenen dazu (Spiele nicht doppelt: gleiches Datum/Gegner/Ergebnis). */
export function mergeScout(scout, add) {
  const s = { games: [...(scout?.games || [])], season: [...(scout?.season || [])], standings: [...(scout?.standings || [])], notiz: scout?.notiz || '' };
  for (const g of add.games || []) {
    const i = s.games.findIndex((x) => x.pf === g.pf && x.pa === g.pa && sameTeam(x.gegner, g.gegner) && (!x.datum || !g.datum || x.datum === g.datum));
    if (i < 0) s.games.push(g);
    else {
      // das Spiel mit mehr Details gewinnt (Bericht mit Spielern schlägt Ergebniszeile), Datum ergänzen
      const keep = (g.players?.length || 0) > (s.games[i].players?.length || 0) ? { ...g, id: s.games[i].id } : s.games[i];
      s.games[i] = { ...keep, datum: keep.datum || g.datum || s.games[i].datum };
    }
  }
  if (add.season?.length) s.season = add.season;
  if (add.standings?.length) s.standings = add.standings;
  return s;
}

// ---------- Auswerten ----------

const byDate = (a, b) => (a.datum || '').localeCompare(b.datum || '');

/** Spieler-Summen: aus Einzelspielen (bevorzugt), sonst aus der Saison-Tabelle. */
export function playerTotals(scout) {
  const withPlayers = (scout.games || []).filter((g) => g.players?.length);
  if (!withPlayers.length) {
    return (scout.season || []).map((p) => ({ ...p, sp: p.sp || 1, quelle: 'saison' }));
  }
  const map = new Map();
  for (const g of withPlayers) {
    for (const p of g.players) {
      const key = p.nr;
      const t = map.get(key) || { nr: p.nr, name: p.name, sp: 0, pkt: 0, zweier: 0, dreier: 0, fw_t: 0, fw_v: 0, fouls: 0, spiele: [] };
      if (!t.name && p.name) t.name = p.name;
      t.sp++; t.pkt += p.pkt; t.zweier += p.zweier; t.dreier += p.dreier; t.fw_t += p.fw_t; t.fw_v += p.fw_v; t.fouls += p.fouls;
      t.spiele.push({ datum: g.datum, pkt: p.pkt });
      map.set(key, t);
    }
  }
  return [...map.values()].map((t) => ({ ...t, quelle: 'spiele' }));
}

/**
 * Die Auswertung. opts.own = Name der eigenen Mannschaft (für "Teams, die ähnlich stehen wie wir").
 * Rückgabe: { bilanz, schnitt, form, spieler, wurf, viertel, tabelle, hoch, insights: [{ icon, titel, text }] }
 */
export function analyseOpponent(name, scout, opts = {}) {
  const games = [...(scout?.games || [])].sort(byDate);
  const n = games.length;
  const wins = games.filter((g) => g.pf > g.pa).length;
  const sum = (arr, f) => arr.reduce((a, x) => a + f(x), 0);
  const avg = (arr, f) => (arr.length ? sum(arr, f) / arr.length : null);
  const res = { name, spiele: n, insights: [] };
  const ins = (icon, titel, text) => res.insights.push({ icon, titel, text });

  // ---- Bilanz, Schnitt, hohe Siege/Niederlagen ----
  if (n) {
    res.bilanz = { siege: wins, niederlagen: n - wins };
    res.schnitt = { pf: r1(avg(games, (g) => g.pf)), pa: r1(avg(games, (g) => g.pa)), diff: r1(avg(games, (g) => g.pf - g.pa)) };
    const H = games.filter((g) => g.heim === true), A = games.filter((g) => g.heim === false);
    res.heim = H.length ? { spiele: H.length, siege: H.filter((g) => g.pf > g.pa).length, pf: r1(avg(H, (g) => g.pf)), pa: r1(avg(H, (g) => g.pa)) } : null;
    res.auswaerts = A.length ? { spiele: A.length, siege: A.filter((g) => g.pf > g.pa).length, pf: r1(avg(A, (g) => g.pf)), pa: r1(avg(A, (g) => g.pa)) } : null;
    const line = (g) => `${g.pf}:${g.pa} ${g.heim === false ? 'bei' : 'gegen'} ${g.gegner}`;
    const BIG = 15;
    res.hoch = {
      siege: games.filter((g) => g.pf - g.pa >= BIG).sort((a, b) => (b.pf - b.pa) - (a.pf - a.pa)).map((g) => ({ ...g, text: line(g) })),
      niederlagen: games.filter((g) => g.pa - g.pf >= BIG).sort((a, b) => (b.pa - b.pf) - (a.pa - a.pf)).map((g) => ({ ...g, text: line(g) })),
      eng: games.filter((g) => Math.abs(g.pf - g.pa) <= 5),
    };
    const last = games.slice(-Math.min(5, n));
    res.form = { spiele: last.map((g) => ({ ...g, sieg: g.pf > g.pa, text: line(g) })), siege: last.filter((g) => g.pf > g.pa).length, pf: r1(avg(last, (g) => g.pf)), pa: r1(avg(last, (g) => g.pa)) };
    ins('📊', 'Bilanz', `${wins} Siege, ${n - wins} Niederlagen in ${n} ${n === 1 ? 'Spiel' : 'Spielen'}. Im Schnitt ${res.schnitt.pf} Punkte erzielt und ${res.schnitt.pa} kassiert (${res.schnitt.diff >= 0 ? '+' : ''}${res.schnitt.diff}).`);
    if (res.heim && res.auswaerts && res.heim.spiele >= 2 && res.auswaerts.spiele >= 2) {
      const d = res.heim.pf - res.heim.pa - (res.auswaerts.pf - res.auswaerts.pa);
      if (Math.abs(d) >= 8) ins('🏟️', d > 0 ? 'Heimstark' : 'Auswärts stärker', `Zuhause ${res.heim.siege}/${res.heim.spiele} Siege (${res.heim.pf}:${res.heim.pa}), auswärts ${res.auswaerts.siege}/${res.auswaerts.spiele} (${res.auswaerts.pf}:${res.auswaerts.pa}).`);
    }
    if (res.hoch.siege.length) ins('🚀', 'Hohe Siege', `${res.hoch.siege.length}× mit ${BIG}+ Punkten gewonnen: ${res.hoch.siege.slice(0, 3).map((g) => g.text).join(', ')}.`);
    if (res.hoch.niederlagen.length) ins('🧱', 'Hohe Niederlagen', `${res.hoch.niederlagen.length}× mit ${BIG}+ Punkten verloren: ${res.hoch.niederlagen.slice(0, 3).map((g) => g.text).join(', ')}.`);
    if (res.hoch.eng.length >= 2) { const w = res.hoch.eng.filter((g) => g.pf > g.pa).length; ins('⚖️', 'Enge Spiele', `${res.hoch.eng.length} Spiele mit höchstens 5 Punkten Unterschied, davon ${w} gewonnen.`); }
    if (n >= 4 && last.length >= 3) {
      const d = res.form.pf - res.form.pa - res.schnitt.diff;
      ins(res.form.siege >= last.length * 0.6 ? '📈' : '📉', 'Form', `Letzte ${last.length} Spiele: ${res.form.siege} Siege (${last.map((g) => (g.pf > g.pa ? 'S' : 'N')).join(' ')}), im Schnitt ${res.form.pf}:${res.form.pa}${Math.abs(d) >= 5 ? (d > 0 ? ' – besser als im Saisonschnitt' : ' – schwächer als im Saisonschnitt') : ''}.`);
    }
  }

  // ---- Tabelle: gegen oben / Mitte / unten, gegen Teams auf unserer Höhe ----
  const tab = scout?.standings || [];
  if (tab.length >= 3 && n) {
    const rankOf = (team) => tab.find((t) => sameTeam(t.team, team))?.rank ?? null;
    const own = opts.own ? rankOf(opts.own) : null, their = rankOf(name);
    const third = Math.ceil(tab.length / 3);
    const groups = { oben: [], mitte: [], unten: [], aehnlich: [] };
    for (const g of games) {
      const r = rankOf(g.gegner);
      if (r === null) continue;
      (r <= third ? groups.oben : r > tab.length - third ? groups.unten : groups.mitte).push(g);
      if (own !== null && Math.abs(r - own) <= 2 && !sameTeam(g.gegner, opts.own)) groups.aehnlich.push(g);
    }
    const sumUp = (arr) => (arr.length ? { spiele: arr.length, siege: arr.filter((g) => g.pf > g.pa).length, pf: r1(avg(arr, (g) => g.pf)), pa: r1(avg(arr, (g) => g.pa)) } : null);
    res.tabelle = { platz: their, eigenerPlatz: own, teams: tab.length, oben: sumUp(groups.oben), mitte: sumUp(groups.mitte), unten: sumUp(groups.unten), aehnlich: sumUp(groups.aehnlich) };
    if (their) ins('🏆', 'Tabelle', `Platz ${their} von ${tab.length}${own ? ` (ihr: Platz ${own})` : ''}.`);
    const t = res.tabelle;
    const part = (label, x) => (x ? `${label} ${x.siege}/${x.spiele} Siege (${x.pf}:${x.pa})` : null);
    const parts = [part('gegen das obere Drittel', t.oben), part('Mittelfeld', t.mitte), part('unteres Drittel', t.unten)].filter(Boolean);
    if (parts.length) ins('🪜', 'Je nach Tabellenregion', `${parts.join(' · ')}.`);
    if (t.aehnlich) ins('🎯', 'Gegen Teams auf eurer Höhe', `Gegen Teams, die ähnlich stehen wie ihr (±2 Plätze): ${t.aehnlich.siege}/${t.aehnlich.spiele} Siege, im Schnitt ${t.aehnlich.pf}:${t.aehnlich.pa}.`);
  }

  // ---- Spieler ----
  const P = playerTotals(scout || {}).map((p) => ({ ...p, ppg: r1(p.pkt / Math.max(1, p.sp)), dreierPs: p.dreier !== undefined ? r1(p.dreier / Math.max(1, p.sp)) : null, fwq: pct(p.fw_t ?? 0, p.fw_v ?? 0), foulsPs: p.fouls !== undefined ? r1(p.fouls / Math.max(1, p.sp)) : null }))
    .sort((a, b) => b.ppg - a.ppg);
  res.spieler = P;
  const label = (p) => `${p.nr !== null && p.nr !== undefined ? `#${p.nr} ` : ''}${p.name || 'ohne Namen'}`;
  if (P.length) {
    const teamPpg = sum(P, (p) => p.pkt) / Math.max(1, Math.max(...P.map((p) => p.sp)));
    const top = P[0];
    const share = teamPpg > 0 ? Math.round((100 * top.ppg) / teamPpg) : null;
    ins('⭐', 'Bester Spieler', `${label(top)} mit ${top.ppg} Punkten pro Spiel${share ? ` (${share} % der Team-Punkte)` : ''}${P[1] ? `, dahinter ${label(P[1])} (${P[1].ppg})${P[2] ? ` und ${label(P[2])} (${P[2].ppg})` : ''}` : ''}.`);
    const top3 = sum(P.slice(0, 3), (p) => p.ppg);
    if (teamPpg > 0 && P.length >= 5) {
      const s3 = Math.round((100 * top3) / teamPpg);
      if (s3 >= 65) ins('🎯', 'Abhängig von wenigen', `Die drei besten Werfer machen ${s3} % der Punkte – nimmt man sie aus dem Spiel, fehlt viel.`);
      else if (s3 <= 45) ins('🧩', 'Breit aufgestellt', `Die drei besten Werfer machen nur ${s3} % der Punkte – die Punkte verteilen sich auf viele.`);
    }
    // Wurfprofil (nur wenn 3er/FW bekannt)
    const has3 = P.some((p) => p.dreier !== undefined && p.dreier !== null), hasFw = P.some((p) => (p.fw_v ?? 0) > 0);
    const G = Math.max(1, Math.max(...P.map((p) => p.sp)));
    const d3 = sum(P, (p) => p.dreier || 0), z2 = sum(P, (p) => p.zweier || 0), ft = sum(P, (p) => p.fw_t || 0), fv = sum(P, (p) => p.fw_v || 0), tot = sum(P, (p) => p.pkt);
    res.wurf = { dreierPs: has3 ? r1(d3 / G) : null, zweierPs: z2 ? r1(z2 / G) : null, fwq: pct(ft, fv), fwPs: hasFw ? r1(fv / G) : null, anteil3: has3 && tot ? Math.round((300 * d3) / tot) : null, anteil2: z2 && tot ? Math.round((200 * z2) / tot) : null, anteilFw: hasFw && tot ? Math.round((100 * ft) / tot) : null };
    if (has3) {
      const sh = P.filter((p) => (p.dreier || 0) > 0).sort((a, b) => b.dreierPs - a.dreierPs).slice(0, 3);
      const lvl = res.wurf.dreierPs >= 6 ? 'Starkes Dreier-Team' : res.wurf.dreierPs >= 3 ? 'Dreier gehören dazu' : 'Kaum Dreier';
      ins('🏹', lvl, `${res.wurf.dreierPs} Dreier pro Spiel${res.wurf.anteil3 !== null ? ` (${res.wurf.anteil3} % der Punkte)` : ''}${sh.length ? `. Schützen: ${sh.map((p) => `${label(p)} (${p.dreierPs}/Spiel)`).join(', ')}` : ''}.`);
    }
    if (res.wurf.anteil2 !== null) ins('🏀', res.wurf.anteil2 >= 60 ? 'Punkte vor allem aus dem Zweierbereich' : 'Zweier', `${res.wurf.zweierPs} Zweier pro Spiel = ${res.wurf.anteil2} % der Punkte${res.wurf.anteil2 >= 60 ? ' – sie suchen den Weg zum Korb, Zone eng machen' : ''}.`);
    if (hasFw && fv >= 8) {
      const bad = P.filter((p) => (p.fw_v || 0) >= 6 && p.fwq !== null && p.fwq < 50).slice(0, 3), good = P.filter((p) => (p.fw_v || 0) >= 6 && p.fwq >= 75).slice(0, 3);
      ins('🎯', res.wurf.fwq >= 70 ? 'Sicher an der Freiwurflinie' : res.wurf.fwq < 55 ? 'Schwach an der Freiwurflinie' : 'Freiwürfe', `${res.wurf.fwq} % Freiwurfquote (${ft}/${fv}), ${res.wurf.fwPs} Versuche pro Spiel${bad.length ? `. Schwach: ${bad.map((p) => `${label(p)} ${p.fwq} %`).join(', ')}` : ''}${good.length ? `. Sicher: ${good.map((p) => `${label(p)} ${p.fwq} %`).join(', ')}` : ''}.`);
    }
    const foul = P.filter((p) => p.foulsPs !== null && p.foulsPs >= 3.5 && p.sp >= 2).slice(0, 3);
    if (foul.length) ins('🟨', 'Foulgefährdet', `${foul.map((p) => `${label(p)} (${p.foulsPs} Fouls/Spiel)`).join(', ')} – attackieren lohnt sich.`);
    // Wer war zuletzt stark? (letzte 2–3 Spiele gegen den eigenen Schnitt)
    const hot = P.filter((p) => p.spiele?.length >= 3).map((p) => {
      const sp = [...p.spiele].sort(byDate), k = Math.min(3, Math.max(2, Math.floor(sp.length / 2)));
      const lastAvg = sum(sp.slice(-k), (x) => x.pkt) / k;
      return { p, k, lastAvg: r1(lastAvg), delta: r1(lastAvg - p.ppg) };
    }).filter((x) => x.delta >= 3).sort((a, b) => b.delta - a.delta).slice(0, 3);
    res.formSpieler = hot;
    if (hot.length) ins('🔥', 'Zuletzt stark', hot.map((x) => `${label(x.p)}: ${x.lastAvg} Punkte in den letzten ${x.k} Spielen (Schnitt ${x.p.ppg})`).join(' · ') + '.');
  }

  // ---- Viertel ----
  const Q = games.filter((g) => g.viertel?.pf?.length === 4 && g.viertel?.pa?.length === 4);
  if (Q.length) {
    const pf = [0, 1, 2, 3].map((i) => r1(avg(Q, (g) => g.viertel.pf[i]))), pa = [0, 1, 2, 3].map((i) => r1(avg(Q, (g) => g.viertel.pa[i])));
    const diff = pf.map((v, i) => r1(v - pa[i]));
    res.viertel = { spiele: Q.length, pf, pa, diff };
    const best = diff.indexOf(Math.max(...diff)), worst = diff.indexOf(Math.min(...diff));
    if (diff[best] - diff[worst] >= 3) ins('⏱️', 'Viertel', `Stärkstes Viertel: das ${best + 1}. (${pf[best]}:${pa[best]}), schwächstes: das ${worst + 1}. (${pf[worst]}:${pa[worst]}).${worst === 0 ? ' Sie starten langsam – früh Druck machen.' : worst === 3 ? ' Am Ende bauen sie ab – Tempo hochhalten.' : ''}`);
  }

  if (!res.insights.length) ins('ℹ️', 'Noch keine Daten', 'Füge Spielberichte, eine Ergebnisliste, die Tabelle oder eine Spielerstatistik hinzu.');
  res.datenlage = { spiele: n, mitSpielern: games.filter((g) => g.players?.length).length, saisonTabelle: (scout?.season || []).length, tabelle: tab.length };
  return res;
}

export { sameName };
