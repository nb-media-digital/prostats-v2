// Würfe (#/wuerfe), Fünfer (#/fuenfer), Video (#/video) und Export (#/export) – die übrigen Bereiche der Navigation aus dem Design.
import * as store from '../store.js';
import { h, clear, toast, fmtDate, download, csvCell } from '../ui/dom.js';
import { shell } from './topbar.js';
import { loadTeamData, de, pctTxt, sign, mmss } from './teamdata.js';
import { shotCourt } from './court.js';
import { ZONES, zoneCounts, seasonLineups, playerSeason, distToRim } from '../core/gamestats.js';
import { modeTile, newTrainingForm, gameCard, emptyState, playerHref, MODE_BADGE, modeOf } from './games.js';
import { groupPlayers } from './einzel.js';

const seg = (items, cur, onPick, label) => h('div', { class: 'seg', role: 'group', 'aria-label': label },
  ...items.map(([v, l]) => h('button', { type: 'button', 'aria-pressed': String(cur === v), onClick: () => onPick(v) }, l)));
const head = (eyebrow, title, right = null) => h('section', { class: 'dash-head' }, h('div', {}, h('div', { class: 'dash-eyebrow muted' }, eyebrow), h('h1', {}, title)), right);

// ---------- Würfe ----------
export async function renderWuerfe(root, session) {
  const page = shell(root, session, 'wuerfe');
  let D;
  try { D = await loadTeamData(); } catch (err) { toast(err.message, 'err'); return {}; }
  const S = { game: '', nr: '', q: 0, mode: 'shots' };
  const host = h('div', { class: 'dash' });
  const nameOf = (nr) => D.team?.players?.find((p) => p.nr === nr)?.name || '';
  function render() {
    clear(host);
    const games = S.game ? D.stats.filter((s) => s.id === S.game) : D.stats;
    let shots = games.flatMap((s) => s.shots.map((x) => ({ ...x, gid: s.id })));
    if (S.nr !== '') shots = shots.filter((s) => s.nr === Number(S.nr));
    if (S.q) shots = shots.filter((s) => s.q === S.q);
    const misses = games.some((g) => g.hasMisses);
    const placed = shots.filter((s) => s.x !== null);
    const made = shots.filter((s) => s.made).length;
    const zs = zoneCounts(placed);
    const nrs = [...new Set(D.stats.flatMap((s) => s.players.map((p) => p.nr)).filter((n) => n !== null))].sort((a, b) => a - b);
    const gameSel = h('select', { 'aria-label': 'Spiel', onChange: (e) => { S.game = e.target.value; render(); } }, h('option', { value: '' }, 'Alle Spiele'),
      ...D.stats.slice().reverse().map((s) => h('option', { value: s.id, selected: s.id === S.game }, `${fmtDate(s.datum) || '–'} · ${s.heim ? 'vs' : '@'} ${s.names.them}`)));
    const plSel = h('select', { 'aria-label': 'Spieler', onChange: (e) => { S.nr = e.target.value; render(); } }, h('option', { value: '' }, 'Alle Spieler'),
      ...nrs.map((n) => h('option', { value: String(n), selected: String(n) === S.nr }, `#${n} ${nameOf(n)}`.trim())));
    const dists = placed.map((s) => distToRim(s.x, s.y));
    const offen = D.stats.map((s) => ({ s, n: s.shots.filter((x) => x.x === null).length })).filter((x) => x.n);
    host.append(
      head(`${D.team?.name || 'Team'} · Wurfkarte aus allen Spielen`, 'Würfe',
        h('div', { class: 'row' }, gameSel, plSel, seg([[0, 'Alle'], [1, 'V1'], [2, 'V2'], [3, 'V3'], [4, 'V4']], S.q, (v) => { S.q = v; render(); }, 'Viertel'), seg([['shots', 'Würfe'], ['heat', 'Heatmap']], S.mode, (v) => { S.mode = v; render(); }, 'Ansicht'))),
      D.stats.length ? h('section', { class: 'dash-row p1' },
        h('div', { class: 'card parkett' },
          h('div', { class: 'row', style: { justifyContent: 'space-between' } },
            h('div', {}, h('h2', {}, 'Wurfkarte'), h('div', { class: 'small muted num' }, misses ? `${shots.length} Würfe · ${made} Treffer · ${pctTxt(made, shots.length)}` : `${made} Treffer · Fehlwürfe nicht in allen Spielen erfasst`)),
            S.mode === 'heat' ? h('div', { class: 'legend small muted' }, 'kalt', h('span', { class: 'heat-bar' }), 'heiß') : h('div', { class: 'legend small muted' }, h('span', {}, h('i', { class: 'lg-dot made' }), 'Treffer'), h('span', {}, h('i', { class: 'lg-dot miss' }), 'Fehlwurf'))),
          shotCourt(shots, { heat: S.mode === 'heat' }),
          h('div', { class: 'small muted' }, placed.length ? `${placed.length} Würfe mit Ort · Ø Entfernung ${de(dists.reduce((a, b) => a + b, 0) / dists.length)} m` : 'Noch keine Würfe mit Ort.')),
        h('div', { class: 'card zones-card' }, h('h2', {}, 'Zonen'), h('div', { class: 'small muted' }, 'Würfe mit Ort'),
          h('div', { class: 'zr zr-h small dim' }, h('span', { class: 'zr-n' }, 'Zone'), h('span', {}, 'Würfe'), h('span', {}, 'Quote'), h('span', {}, 'Punkte')),
          ...ZONES.map((z) => { const c = zs[z.id]; return h('div', { class: 'zr' }, h('span', { class: 'zr-n' }, z.name), h('span', { class: 'num muted' }, `${c.m}/${c.a}`), h('span', { class: 'num b' }, c.a ? `${Math.round((100 * c.m) / c.a)} %` : '–'), h('span', { class: 'num' }, String(c.m * z.pts))); }),
          offen.length ? h('div', { class: 'stack', style: { marginTop: '12px', gap: '6px' } }, h('div', { class: 'small b' }, 'Wurforte nachtragen'),
            ...offen.slice(-6).reverse().map(({ s, n }) => h('a', { class: 'small', href: `#/uebersicht/${s.id}` }, `${fmtDate(s.datum) || '–'} vs ${s.names.them}: ${n} offen ›`))) : null))
        : emptyState('🎯', 'Noch keine Würfe aus Spielen', 'Würfe kommen aus ausgewerteten Spielen. Den Ort eines Wurfs tippst du beim Mitzählen oder in der Übersicht auf dem Halbfeld an.'));
    host.append(trainingSection(D));
  }
  page.append(host);
  render();
  if (location.hash.includes('neu=wurf')) host.querySelector('.mode-tile')?.click();
  return {};
}

function trainingSection(D) {
  const formHost = h('div');
  const tiles = h('div', { class: 'mode-tiles three' });
  tiles.append(modeTile('wurf', (key, btn) => { [...tiles.children].forEach((b) => b.setAttribute('aria-pressed', String(b === btn))); clear(formHost).append(newTrainingForm({ teamsList: D.teams, games: D.games, onCancel: () => clear(formHost) })); }));
  const players = groupPlayers(D.trainings);
  const recent = D.trainings.slice().sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || '')).slice(0, 6);
  return h('section', { class: 'stack' },
    h('h2', { class: 'sec-h' }, 'Wurftraining mit KI'),
    h('p', { class: 'muted small' }, 'Handy aufs Stativ: Die KI findet Ring und Netz, erkennt jeden Wurf, Treffer oder Fehlwurf, die Entfernung und misst die Wurfform mit dem Skelett.'),
    tiles, formHost,
    players.length ? h('div', { class: 'pl-grid' }, ...players.map((p) => h('a', { class: 'card pl-card', href: playerHref(p.name) },
      h('span', { class: 'pl-big' }, p.name.split(/\s+/).map((x) => x[0]).join('').slice(0, 2).toUpperCase()),
      h('div', { style: { flex: 1, minWidth: 0 } }, h('div', { class: 'b' }, p.name), h('div', { class: 'small muted' }, `${p.sessions.length} ${p.sessions.length === 1 ? 'Training' : 'Trainings'} · zuletzt ${fmtDate(p.last) || '–'}`)),
      h('div', { class: 'pl-card-v' }, h('div', { class: 'num b' }, p.att ? `${Math.round((100 * p.made) / p.att)} %` : '–'), h('div', { class: 'small muted' }, `${p.made}/${p.att}`))))) : null,
    recent.length ? h('div', { class: 'games' }, ...recent.map((g) => gameCard(g, { onRemoved: () => location.reload() }))) : null);
}

// ---------- Fünfer ----------
export async function renderFuenfer(root, session) {
  const page = shell(root, session, 'fuenfer');
  let D;
  try { D = await loadTeamData(); } catch (err) { toast(err.message, 'err'); return {}; }
  const nameOf = (nr) => D.team?.players?.find((p) => p.nr === nr)?.name || '';
  const S = { game: '' };
  const host = h('div', { class: 'dash' });
  page.append(host);
  function render() {
    clear(host);
    const stats = S.game ? D.stats.filter((s) => s.id === S.game) : D.stats;
    const L = seasonLineups(stats);
    const withSubs = stats.filter((s) => s.hasSubs);
    const sel = h('select', { 'aria-label': 'Spiel', onChange: (e) => { S.game = e.target.value; render(); } }, h('option', { value: '' }, 'Ganze Saison'),
      ...D.stats.slice().reverse().map((s) => h('option', { value: s.id, selected: s.id === S.game }, `${fmtDate(s.datum) || '–'} · ${s.heim ? 'vs' : '@'} ${s.names.them}${s.hasSubs ? '' : ' (ohne Wechsel)'}`)));
    host.append(head(`${D.team?.name || 'Team'} · gleiche Fünf auf dem Feld`, 'Fünfer', h('div', { class: 'row' }, sel)));
    if (!L.length) {
      host.append(emptyState('👥', 'Noch keine Fünfer', 'Fünfer brauchen Wechsel im Protokoll: beim Mitzählen unter „Statistik → Wechsel“ antippen, wer aufs Feld geht, oder ein Play-by-Play mit Wechseln einlesen.'));
      return;
    }
    const maxSec = Math.max(...L.map((x) => x.sec));
    host.append(h('section', { class: 'card' },
      h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('div', {}, h('h2', {}, 'Beste Aufstellungen'), h('div', { class: 'small muted' }, `${withSubs.length} ${withSubs.length === 1 ? 'Spiel' : 'Spiele'} mit Wechseln · sortiert nach +/–`))),
      h('div', { class: 'table-wrap' }, h('table', { class: 'tbl lu-big' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Fünf'), h('th', {}, 'Minuten'), h('th', {}, ''), h('th', {}, 'Punkte'), h('th', {}, 'Gegner'), h('th', {}, '+/–'), h('th', {}, 'pro 10 Min'))),
        h('tbody', {}, ...L.slice(0, 20).map((x) => h('tr', {},
          h('td', {}, h('div', { class: 'lu-nums' }, ...x.nrs.map((n) => h('span', { title: nameOf(n) }, n))), h('div', { class: 'small muted' }, x.nrs.map((n) => nameOf(n).split(' ').pop() || `#${n}`).join(' · '))),
          h('td', { class: 'num' }, mmss(x.sec)),
          h('td', { style: { width: '22%' } }, h('div', { class: 'min-bar' }, h('span', { style: { width: `${(x.sec / maxSec) * 100}%` } }))),
          h('td', { class: 'num' }, String(x.pts)), h('td', { class: 'num' }, String(x.opp)),
          h('td', { class: 'num b' }, sign(x.pm)),
          h('td', { class: 'num muted' }, x.sec >= 60 ? sign((x.pm / x.sec) * 600, 1) : '–'))))))));
    // Spieler-Einfluss: +/- pro 40 Minuten (nur Spiele mit Wechseln)
    const nrs = [...new Set(withSubs.flatMap((s) => s.players.map((p) => p.nr)))];
    const rows = nrs.map((nr) => { const s = playerSeason(withSubs, nr, nameOf(nr)); return { nr, name: nameOf(nr), sec: s.tot.sec, pm: s.tot.pm, pts: s.tot.pts }; }).filter((r) => r.sec > 0).sort((a, b) => b.pm / b.sec - a.pm / a.sec);
    if (rows.length) host.append(h('section', { class: 'card' }, h('h2', {}, 'Spieler-Einfluss'), h('div', { class: 'small muted' }, '+/– auf 40 Minuten gerechnet · wie das Team spielt, wenn der Spieler auf dem Feld steht'),
      h('div', { class: 'table-wrap' }, h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, h('th', {}, 'Spieler'), h('th', {}, 'Minuten'), h('th', {}, 'Punkte'), h('th', {}, '+/–'), h('th', {}, '+/– pro 40'))),
        h('tbody', {}, ...rows.map((r) => h('tr', {}, h('td', {}, h('a', { href: playerHref(r.name || `#${r.nr}`) }, `#${r.nr} ${r.name}`)), h('td', { class: 'num' }, mmss(r.sec)), h('td', { class: 'num' }, String(r.pts)), h('td', { class: 'num' }, sign(r.pm)), h('td', { class: 'num b' }, sign((r.pm / r.sec) * 2400, 1)))))))));
  }
  render();
  return {};
}

// ---------- Video ----------
export async function renderVideo(root, session) {
  const page = shell(root, session, 'video');
  let D;
  try { D = await loadTeamData(); } catch (err) { toast(err.message, 'err'); return {}; }
  const rows = D.teamGames.map((g) => {
    const st = D.stats.find((s) => s.id === g.id);
    const scenes = (g.events || []).filter((e) => e.t !== null && e.t !== undefined).length + (g.calibration?.live?.log || []).filter((e) => e.t !== null && e.t !== undefined && (e.type === 'pts' || e.type === 'miss')).length;
    return { g, st, scenes };
  }).sort((a, b) => (b.g.datum || '').localeCompare(a.g.datum || ''));
  page.append(head('Szenen und Highlights · Videos bleiben auf deinem Gerät', 'Video'),
    h('section', { class: 'card small muted' }, 'Die App speichert nur die Videostelle jeder Aktion, nie das Video selbst. Zum Ansehen öffnest du das Spiel und wählst dieselbe Videodatei vom Gerät – dann springt jeder Klick auf einen Korb an die richtige Stelle. Unter „Spielbericht → Highlights“ gibt es Clip-Folgen nach Spieler und Art.'),
    rows.length ? h('div', { class: 'video-list' }, ...rows.map(({ g, st, scenes }) => h('a', { class: 'card video-row', href: `#/spiel/${g.id}` },
      h('span', { class: 'vr-ico', html: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9.5v5l4.5-2.5z"/></svg>' }),
      h('div', { style: { flex: 1, minWidth: 0 } }, h('div', { class: 'b' }, `${g.heim || 'Heim'} – ${g.gast || 'Gast'}`), h('div', { class: 'small muted' }, [fmtDate(g.datum) || 'ohne Datum', g.video_name || 'kein Video gewählt', MODE_BADGE[modeOf(g)]].join(' · '))),
      h('div', { class: 'pl-card-v' }, h('div', { class: 'num b' }, String(scenes)), h('div', { class: 'small muted' }, 'Szenen')),
      st ? h('span', { class: 'badge num' }, `${st.score.us}:${st.score.them}`) : null)))
      : emptyState('🎬', 'Noch keine Spiele', 'Leg ein Spiel an und analysiere das Video – dann findest du hier alle Szenen.', h('a', { class: 'btn primary', href: '#/team?neu=auto' }, '🤖 Video mit KI analysieren')));
  return {};
}

// ---------- Export ----------
export async function renderExport(root, session) {
  const page = shell(root, session, 'export');
  let D;
  try { D = await loadTeamData(); } catch (err) { toast(err.message, 'err'); return {}; }
  const team = D.team?.name || 'Team';
  const stamp = new Date().toISOString().slice(0, 10);
  const file = (n) => `ProStats ${team} ${n} ${stamp}`.replace(/[^\p{L}\p{N} ._-]/gu, '');
  const csv = (rows) => rows.map((r) => r.map(csvCell).join(';')).join('\n');
  const nameOf = (nr) => D.team?.players?.find((p) => p.nr === nr)?.name || '';

  const seasonCsv = () => {
    const nrs = [...new Set(D.stats.flatMap((s) => s.players.map((p) => p.nr)).filter((n) => n !== null))].sort((a, b) => a - b);
    const rows = [['Nr', 'Name', 'Spiele', 'Punkte', 'Punkte pro Spiel', 'Feldkoerbe', 'Feldwurf-Versuche', 'Dreier', 'Dreier-Versuche', 'Freiwuerfe', 'Freiwurf-Versuche', 'Rebounds', 'Assists', 'Ballverluste', 'Minuten', 'Plus-Minus']];
    for (const nr of nrs) { const s = playerSeason(D.stats, nr, nameOf(nr)).tot; rows.push([nr, nameOf(nr), s.n, s.pts, s.n ? de(s.pts / s.n) : '', s.fgm, s.fga ?? '', s.p3m, s.p3a ?? '', s.ftm, s.fta, s.reb, s.ast, s.tov, s.sec ? Math.round(s.sec / 60) : '', s.pm]); }
    download(`${file('Saison')}.csv`, `﻿${csv(rows)}`, 'text/csv');
  };
  const gamesCsv = () => {
    const rows = [['Datum', 'Heim/Auswaerts', 'Gegner', 'Eigene Punkte', 'Gegner Punkte', 'Quelle', ...[1, 2, 3, 4].map((q) => `V${q}`)]];
    for (const s of D.stats) rows.push([s.datum, s.heim ? 'Heim' : 'Auswaerts', s.names.them, s.score.us, s.score.them, s.source, ...[0, 1, 2, 3].map((i) => (s.quarters[i] ? `${s.quarters[i].us}:${s.quarters[i].them}` : ''))]);
    download(`${file('Spiele')}.csv`, `﻿${csv(rows)}`, 'text/csv');
  };
  const shotsCsv = () => {
    const rows = [['Datum', 'Gegner', 'Viertel', 'Spieluhr', 'Nr', 'Name', 'Punkte', 'Getroffen', 'Zone', 'X (dm)', 'Y (dm)', 'Entfernung (m)', 'Videozeit (s)']];
    for (const s of D.stats) for (const x of s.shots) rows.push([s.datum, s.names.them, x.q ?? '', x.clock ?? '', x.nr ?? '', x.name || nameOf(x.nr), x.pts, x.made ? 'ja' : 'nein', ZONES.find((z) => z.id === x.zone)?.name || '', x.x ?? '', x.y ?? '', x.x !== null ? de(distToRim(x.x, x.y)) : '', x.t ?? '']);
    download(`${file('Wuerfe')}.csv`, `﻿${csv(rows)}`, 'text/csv');
  };
  const backup = async () => {
    try {
      const all = await store.db.getMany(D.games.map((g) => g.id));
      const verein = await store.loadVerein();
      download(`${file('Sicherung')}.json`, JSON.stringify({ format: 'prostats-v2/sicherung', version: 1, erstellt: new Date().toISOString(), verein, spiele: all }, null, 1));
    } catch (err) { toast(err.message, 'err'); }
  };
  const tile = (title, text, btn, fn, disabled = false) => h('div', { class: 'card exp-tile' }, h('h2', {}, title), h('p', { class: 'small muted' }, text), h('button', { type: 'button', class: 'btn', disabled, onClick: fn }, btn));
  page.append(head(`${team} · ${D.stats.length} ausgewertete Spiele`, 'Export'),
    h('section', { class: 'exp-grid' },
      tile('Saison-Statistik', 'Je Spieler: Spiele, Punkte, Würfe, Freiwürfe, Rebounds, Assists, Minuten, +/–. Öffnet in Excel und Google Sheets.', 'CSV herunterladen', seasonCsv, !D.stats.length),
      tile('Spiele', 'Jedes Spiel mit Ergebnis und Vierteln.', 'CSV herunterladen', gamesCsv, !D.stats.length),
      tile('Alle Würfe', 'Jeder Wurf mit Spieler, Zone, Ort, Entfernung und Videostelle – für eigene Auswertungen.', 'CSV herunterladen', shotsCsv, !D.stats.length),
      tile('Sicherung', 'Alle Spiele, Trainings und der Verein als eine Datei (JSON). Videos sind nicht dabei – die bleiben auf dem Gerät.', 'JSON herunterladen', backup, !D.games.length)),
    h('p', { class: 'small muted' }, 'Je Spiel gibt es weitere Exporte direkt im Spiel: Körbe (JSON/CSV, auch für ProStats V1), Verlauf der Anzeigetafel und das Protokoll beim Mitzählen.'));
  return {};
}
