// Übersicht (#/ und #/uebersicht/<spiel-id>) – Spielanalyse wie im Design-Template:
// Spielkopf mit Viertel- und Ansichtswahl, Spielerliste, Taktikboard (Würfe/Heatmap), Spielübersicht (Kennzahlen),
// Wurfverteilung, Punkte im Spielverlauf, Punkte pro Viertel, beste Aufstellungen, letzte Aktionen, DBB-Abgleich.
import * as store from '../store.js';
import { h, clear, toast, fmtDate } from '../ui/dom.js';
import { shell } from './topbar.js';
import { loadTeamData, de, pctTxt, sign, mmss } from './teamdata.js';
import { shotCourt, courtPicker } from './court.js';
import { byQuarter, efg, distribution } from '../core/gamestats.js';
import { emptyState } from './games.js';

const SRC = { selbst: 'Selbst gezählt', 'play-by-play': 'Play-by-Play', bericht: 'Spielbericht', video: 'Video-Scan' };
const ACT = { '2Pkt getroffen': 'Zweier getroffen', '2Pkt verfehlt': 'Zweier daneben', '3Pkt getroffen': 'Dreier getroffen', '3Pkt verfehlt': 'Dreier daneben', 'Freiwurf getroffen': 'Freiwurf getroffen', 'Freiwurf verfehlt': 'Freiwurf daneben' };
const seg = (items, cur, onPick, label) => h('div', { class: 'seg', role: 'group', 'aria-label': label },
  ...items.map(([v, l]) => h('button', { type: 'button', 'aria-pressed': String(cur === v), onClick: () => onPick(v) }, l)));

/** Kleine Linie über die Viertel (wie im Design). vals: 0..1 oder null */
function sparkLine(vals, lo = 0.2, hi = 0.7) {
  const n = vals.length || 1;
  const sx = (i) => 6 + i * (108 / Math.max(1, n - 1));
  const sy = (v) => 36 - Math.max(0, Math.min(1, ((v ?? lo) - lo) / (hi - lo))) * 32;
  const pts = vals.map((v, i) => `${sx(i).toFixed(1)},${sy(v).toFixed(1)}`);
  return `<svg viewBox="0 0 120 40" class="spark-svg" aria-hidden="true"><path d="M${sx(0)},40 L${pts.join(' L')} L${sx(n - 1)},40 Z" fill="#ECEDEF" fill-opacity="0.08"/><polyline points="${pts.join(' ')}" fill="none" stroke="#ECEDEF" stroke-width="1.6"/>${vals.map((v, i) => `<circle cx="${sx(i)}" cy="${sy(v)}" r="2" fill="#ECEDEF"/>`).join('')}</svg>`;
}
const qLabels = (n) => h('div', { class: 'q-lbls' }, ...Array.from({ length: n }, (_, i) => h('span', {}, `V${i + 1}`)));

export async function renderDashboard(root, session, gameId = null) {
  const page = shell(root, session, 'uebersicht');
  let D;
  try { D = await loadTeamData(); } catch (err) { toast(err.message, 'err'); D = { teams: [], stats: [], games: [], teamList: [] }; }
  if (!D.profile?.done && !D.games.length && !D.teams.length) { location.hash = '#/willkommen'; return {}; }
  const roster = D.team?.players || [];
  const posOf = (nr) => roster.find((p) => p.nr === nr)?.pos || '';

  if (!D.stats.length) {
    page.append(
      D.profile?.done ? null : h('section', { class: 'card intro' }, h('h2', {}, 'In 2 Minuten eingerichtet'),
        h('p', { class: 'muted' }, 'Sag, ob du Team oder Einzelspieler bist, leg Verein, Heimhalle und Mannschaft an – den Kader erstellt die App aus Spielbericht, Foto oder Liste.'),
        h('div', { class: 'row' }, h('a', { class: 'btn primary', href: '#/willkommen' }, 'Einrichtung starten'))),
      h('div', { class: 'dash-eyebrow muted' }, `Übersicht${D.team ? ` · ${D.team.name}` : ''}`),
      emptyState('🏀', D.teamList.length ? 'Noch keine Zahlen' : 'Noch kein Spiel', D.teamList.length
        ? 'Sobald ein Spiel ausgewertet ist (KI-Analyse, Spielbericht oder mitgezählt), erscheint hier die Spielanalyse mit Wurfkarte, Kennzahlen und Aufstellungen.'
        : 'Leg dein erstes Spiel an: Video mit KI analysieren, live filmen und mitzählen oder ein Video eintragen.',
      h('div', { class: 'row', style: { justifyContent: 'center' } },
        h('a', { class: 'btn primary', href: '#/team?neu=auto' }, '🤖 Video mit KI analysieren'), h('a', { class: 'btn', href: '#/team?neu=kamera' }, '🎥 Spiel filmen'), h('a', { class: 'btn ghost', href: '#/wuerfe' }, '🏀 Wurftraining'))));
    return {};
  }

  const byDate = D.stats.slice().reverse();
  let st = (gameId && D.stats.find((s) => s.id === gameId)) || byDate[0];
  const S = { q: 0, mode: 'shots', sel: null, tab: 'ueberblick' };
  const host = h('div', { class: 'dash' });
  page.append(host);

  function render() {
    clear(host);
    const nQ = Math.max(4, st.quarters.length);
    const qShots = S.q ? st.shots.filter((s) => s.q === S.q) : st.shots;
    const focus = S.sel !== null ? qShots.filter((s) => s.nr === S.sel) : qShots;
    const diff = st.score.us - st.score.them;
    const res = diff > 0 ? `Sieg ${sign(diff)}` : diff < 0 ? `Niederlage ${sign(diff)}` : 'Unentschieden';

    // ---------- Kopf ----------
    const picker = h('select', { class: 'dash-pick', 'aria-label': 'Spiel wählen', onChange: (e) => { st = D.stats.find((s) => s.id === e.target.value) || st; S.sel = null; S.q = 0; history.replaceState(null, '', `#/uebersicht/${st.id}`); render(); } },
      ...byDate.map((s) => h('option', { value: s.id, selected: s.id === st.id }, `${fmtDate(s.datum) || 'ohne Datum'} · ${s.heim ? 'vs' : '@'} ${s.names.them} · ${s.score.us}:${s.score.them}`)));
    const head = h('section', { class: 'dash-head' },
      h('div', { class: 'dh-l' },
        h('div', { class: 'dash-eyebrow' }, h('span', {}, `Spielanalyse · ${fmtDate(st.datum) || 'ohne Datum'} · ${st.heim ? 'Heimspiel' : 'Auswärtsspiel'}`), h('span', { class: 'badge' }, SRC[st.source] || st.source)),
        h('div', { class: 'dh-score' },
          h('h1', {}, st.names.us),
          h('span', { class: 'dh-num num' }, String(st.score.us), h('span', { class: 'dim' }, ':'), String(st.score.them)),
          h('span', { class: 'dh-opp' }, st.names.them),
          h('span', { class: `badge ${diff > 0 ? 'ok' : ''}` }, res))),
      h('div', { class: 'dh-r' },
        h('div', { class: 'row' }, picker, h('a', { class: 'btn sm ghost', href: `#/spiel/${st.id}` }, 'Spiel öffnen'))));
    const tabs = h('div', { class: 'dash-tabs', role: 'tablist' }, ...[['ueberblick', 'Überblick'], ['wuerfe', 'Würfe'], ['verlauf', 'Verlauf'], ['fuenfer', 'Fünfer']].map(([k, l]) =>
      h('button', { type: 'button', role: 'tab', 'aria-selected': String(S.tab === k), onClick: () => { S.tab = k; render(); } }, l)));
    const filters = h('div', { class: 'row' },
      seg([[0, 'Gesamt'], ...Array.from({ length: nQ }, (_, i) => [i + 1, i < 4 ? `V${i + 1}` : `OT${i - 3 || ''}`])], S.q, (v) => { S.q = v; render(); }, 'Viertel wählen'),
      seg([['shots', 'Würfe'], ['heat', 'Heatmap']], S.mode, (v) => { S.mode = v; render(); }, 'Ansicht wählen'));

    // ---------- Spielerliste ----------
    const players = st.players.slice().sort((a, b) => b.pts - a.pts || a.nr - b.nr);
    const plist = h('div', { class: 'card dash-players' },
      h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h2', {}, 'Spieler'), h('button', { type: 'button', class: 'btn sm ghost', onClick: () => { S.sel = null; render(); } }, 'Alle')),
      ...players.map((p) => h('button', { type: 'button', class: 'pl-row', 'aria-pressed': String(S.sel === p.nr), onClick: () => { S.sel = S.sel === p.nr ? null : p.nr; render(); } },
        h('span', { class: 'pl-no' }, p.nr ?? '–'),
        h('span', { class: 'pl-n' }, h('span', {}, p.name || `#${p.nr}`), h('span', { class: 'small muted' }, [posOf(p.nr), p.sec ? `${Math.round(p.sec / 60)} Min` : null].filter(Boolean).join(' · ') || ' ')),
        h('span', { class: 'pl-v' }, h('span', { class: 'num' }, String(p.pts)), h('span', { class: 'small muted num' }, p.fga !== null ? `${p.fgm}/${p.fga} FG` : `${p.fgm} FG`)))),
      players.length ? null : h('p', { class: 'small muted' }, 'Keine Spieler im Protokoll.'));

    // ---------- Taktikboard ----------
    const sp = S.sel !== null ? st.players.find((p) => p.nr === S.sel) : null;
    const fm = focus.filter((s) => s.made).length;
    const f3 = focus.filter((s) => s.pts === 3);
    const qLabel = S.q ? `${S.q}. Viertel` : 'Gesamtes Spiel';
    const noPos = st.shots.filter((s) => s.x === null);
    const card = sp ? h('div', { class: 'sel-card' },
      h('div', { class: 'row', style: { gap: '10px', flexWrap: 'nowrap' } }, h('span', { class: 'pl-no on' }, sp.nr), h('div', { style: { flex: 1, minWidth: 0 } }, h('div', { class: 'b' }, sp.name || `#${sp.nr}`), h('div', { class: 'small muted' }, [posOf(sp.nr), sp.sec ? `${Math.round(sp.sec / 60)} Min` : null].filter(Boolean).join(' · '))),
        h('button', { type: 'button', class: 'btn sm ghost icon-only', 'aria-label': 'Auswahl aufheben', onClick: () => { S.sel = null; render(); } }, '✕')),
      h('div', { class: 'sc-pts' }, h('span', { class: 'num' }, String(sp.pts)), h('span', { class: 'muted small' }, 'Punkte')),
      h('div', { class: 'sc-grid' }, ...[['FG', sp.fga !== null ? `${sp.fgm}/${sp.fga}` : String(sp.fgm)], ['Dreier', sp.p3a !== null ? `${sp.p3m}/${sp.p3a}` : String(sp.p3m)], ['Freiwürfe', `${sp.ftm}/${sp.fta}`],
        ['Rebounds', st.hasExtended ? String(sp.reb) : '–'], ['Assists', st.hasExtended ? String(sp.ast) : '–'], ['+/–', st.hasSubs ? sign(sp.pm) : '–']].map(([k, v]) => h('div', {}, h('div', { class: 'small muted' }, k), h('div', { class: 'num b' }, v)))),
      sp.name ? h('a', { class: 'small', href: `#/spieler/${encodeURIComponent(sp.name)}` }, 'Spielerprofil öffnen') : null) : null;
    const board = h('div', { class: 'card parkett dash-court' },
      h('div', { class: 'row', style: { justifyContent: 'space-between', alignItems: 'flex-start' } },
        h('div', {}, h('h2', {}, `Taktikboard · ${sp ? `#${sp.nr} ${sp.name}` : 'Team'}`),
          h('div', { class: 'small muted num' }, `${qLabel} · FG ${fm}${st.hasMisses ? `/${focus.length} (${pctTxt(fm, focus.length)})` : ' Treffer'} · Dreier ${f3.filter((s) => s.made).length}${st.hasMisses ? `/${f3.length}` : ''}`)),
        S.mode === 'heat' ? h('div', { class: 'legend small muted' }, 'kalt', h('span', { class: 'heat-bar' }), 'heiß')
          : h('div', { class: 'legend small muted' }, h('span', {}, h('i', { class: 'lg-dot made' }), 'Treffer'), h('span', {}, h('i', { class: 'lg-dot miss' }), 'Fehlwurf'))),
      h('div', { class: 'court-wrap' }, shotCourt(qShots, { heat: S.mode === 'heat', sel: S.sel }), card),
      noPos.length ? h('div', { class: 'row small muted' }, `${noPos.length} von ${st.shots.length} Würfen ohne Ort.`, h('button', { type: 'button', class: 'btn sm', onClick: () => placeShots(noPos) }, 'Wurforte eintragen')) : null);

    // ---------- Spielübersicht ----------
    const bq = byQuarter(st.shots, nQ);
    const T = st.team;
    const fgm = st.shots.filter((s) => s.made).length;
    const A3 = st.shots.filter((s) => s.pts === 3), m3 = A3.filter((s) => s.made).length;
    const tmMax = Math.max(1, ...bq.map((b) => b.m3));
    const e = st.hasMisses ? efg(st.shots) : null;
    const tovByQ = (() => {
      if (!st.actions || !st.hasExtended) return null;
      const ourKey = st.ourKey;
      return Array.from({ length: nQ }, (_, i) => st.actions.filter((a) => a.period === i + 1 && a.action === 'Ballverlust' && a.side === ourKey).length);
    })();
    const kpi = (label, value, sub, viz, q = true) => h('div', { class: 'kpi-card' }, h('div', { class: 'small muted' }, label), h('div', { class: 'kv num' }, value), h('div', { class: 'small muted num' }, sub), viz || null, viz && q ? qLabels(nQ) : null);
    const overview = h('div', { class: 'card dash-kpis' },
      h('div', {}, h('h2', {}, 'Spielübersicht'), h('div', { class: 'small muted' }, 'Gesamtes Spiel')),
      h('div', { class: 'kpi-grid' },
        kpi('Feldwurfquote', st.hasMisses ? pctTxt(fgm, st.shots.length, true) : String(fgm), st.hasMisses ? `${fgm}/${st.shots.length} Treffer` : 'Treffer · Fehlwürfe nicht erfasst',
          st.hasMisses ? h('div', { html: sparkLine(bq.map((b) => (b.a ? b.m / b.a : null))) }) : null),
        kpi('Dreier', st.hasMisses ? `${m3}/${A3.length}` : String(m3), st.hasMisses ? `${pctTxt(m3, A3.length, true)} Quote` : 'getroffen',
          h('div', { class: 'lolli' }, ...bq.map((b) => h('div', {}, h('span', { class: 'lo-dot' }), h('span', { class: 'lo-stem', style: { height: `${Math.max(6, (b.m3 / tmMax) * 30)}px` } }))))),
        kpi('Rebounds', st.hasExtended ? String(T.reb) : '–', st.hasExtended ? `Off ${T.oreb} · Def ${T.dreb}` : 'nur beim Mitzählen / Play-by-Play',
          st.hasExtended && T.reb ? h('div', { class: 'split-bar' }, h('span', { style: { width: `${Math.round((T.oreb / T.reb) * 100)}%` } }), h('span', {})) : null, false),
        kpi('Ballverluste', st.hasExtended ? String(T.tov) : '–', tovByQ ? `V${nQ} ${tovByQ[nQ - 1]}` : 'nur beim Mitzählen / Play-by-Play',
          tovByQ ? h('div', { html: sparkLine(tovByQ.map((v) => v / Math.max(5, ...tovByQ)), 0, 1) }) : null)),
      h('div', { class: 'efg' },
        h('div', { class: 'gauge' }, h('div', { html: `<svg viewBox="0 0 100 56" aria-hidden="true"><path d="M10 50 A40 40 0 0 1 90 50" fill="none" stroke="rgba(236,237,239,0.12)" stroke-width="8" stroke-linecap="round"/>${e !== null ? `<path d="M10 50 A40 40 0 0 1 90 50" fill="none" stroke="#ECEDEF" stroke-width="8" stroke-linecap="round" stroke-dasharray="${(e * 125.66).toFixed(1)} 200"/>` : ''}</svg>` }),
          h('div', { class: 'gauge-v num' }, e !== null ? `${de(e * 100, 1)} %` : '–')),
        h('div', {}, h('div', { class: 'b' }, 'Effektive Wurfquote'), h('div', { class: 'small muted' }, 'Dreier zählen 1,5-fach'), h('div', { class: 'small muted num' }, `Freiwürfe ${st.ft.m}/${st.ft.a} · ${pctTxt(st.ft.m, st.ft.a)}`))));

    // ---------- Wurfverteilung ----------
    const dist = distribution(focus);
    const groups = [['in', 'Zone', '#ECEDEF'], ['mid', 'Mitteldistanz', '#8D95A3'], ['three', 'Dreier', '#4A4E57'], ['two', 'Zweier ohne Ort', '#2C2F36']].filter(([k]) => k !== 'two' || dist.two.length);
    const C = 2 * Math.PI * 46, total = focus.length || 1;
    let off = 0;
    const segs = groups.map(([k, label, color]) => {
      const L = dist[k], share = L.length / total, len = Math.max(0, share * C - (L.length ? 4 : 0));
      const s = { dash: `${len.toFixed(2)} ${C.toFixed(2)}`, off: (-off).toFixed(2), color, label, share: `${Math.round(share * 100)} %`, fg: st.hasMisses ? pctTxt(L.filter((x) => x.made).length, L.length) : `${L.filter((x) => x.made).length} Tr.` };
      off += share * C;
      return s;
    });
    const distCard = h('div', { class: 'card' },
      h('h2', {}, 'Wurfverteilung'), h('div', { class: 'small muted' }, `${sp ? `#${sp.nr} ${sp.name}` : 'Team'} · ${qLabel}`),
      h('div', { class: 'donut-row' },
        h('div', { class: 'donut' }, h('div', { html: `<svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="46" fill="none" stroke="rgba(236,237,239,0.06)" stroke-width="14"/>${segs.map((s) => `<circle cx="60" cy="60" r="46" fill="none" stroke="${s.color}" stroke-width="14" stroke-dasharray="${s.dash}" stroke-dashoffset="${s.off}" transform="rotate(-90 60 60)"/>`).join('')}</svg>` }),
          h('div', { class: 'donut-c' }, h('span', { class: 'num' }, String(focus.length)), h('span', { class: 'small muted' }, 'Würfe'))),
        h('div', { class: 'donut-legend' }, ...segs.map((s) => h('div', {}, h('span', { class: 'sw', style: { background: s.color } }), h('span', {}, s.label), h('span', { class: 'num muted' }, s.share), h('span', { class: 'num' }, s.fg))),
          h('div', { class: 'small dim' }, st.hasMisses ? 'Anteil der Würfe · Trefferquote' : 'Anteil der Treffer · Anzahl'))));

    // ---------- Punkte im Spielverlauf ----------
    let flow;
    if (st.timeline.length) {
      const bmax = Math.max(1, ...st.timeline), peakIdx = st.timeline.indexOf(bmax);
      flow = h('div', { class: 'card' },
        h('div', { class: 'row', style: { justifyContent: 'space-between', alignItems: 'flex-start' } },
          h('div', {}, h('h2', {}, 'Punkte im Spielverlauf'), h('div', { class: 'small muted' }, 'Feldkorbpunkte je 2 Minuten')),
          h('div', { class: 'small muted', style: { textAlign: 'right' } }, 'Stärkste Phase', h('div', { class: 'b num' }, `Min. ${peakIdx * 2}–${peakIdx * 2 + 2} · ${bmax} Punkte`))),
        h('div', { class: 'flow-bars' }, ...st.timeline.map((v, i) => {
          const on = S.q ? Math.floor(i / 5) + 1 === S.q : i === peakIdx;
          return h('div', {}, on && v ? h('span', { class: 'small num' }, String(v)) : null, h('div', { class: on ? 'on' : '', style: { height: `${Math.max(4, (v / bmax) * 100).toFixed(1)}%` } }));
        })),
        h('div', { class: 'q-lbls small dim' }, ...Array.from({ length: Math.ceil(st.timeline.length / 5) }, (_, i) => h('span', {}, `V${i + 1} · ${i * 10}'`))));
    } else {
      flow = h('div', { class: 'card' }, h('h2', {}, 'Punkte im Spielverlauf'), h('p', { class: 'small muted' }, 'Braucht die Spielzeit je Korb (Play-by-Play, Spielbericht mit Körben oder selbst gezählt mit Uhr).'));
    }

    // ---------- Punkte pro Viertel ----------
    const qmax = Math.max(1, ...st.quarters.flatMap((q) => [q.us, q.them]));
    const qCard = h('div', { class: 'card' },
      h('h2', {}, 'Punkte pro Viertel'),
      h('div', { class: 'legend small muted' }, h('span', {}, h('i', { class: 'lg-sq us' }), st.names.us), h('span', {}, h('i', { class: 'lg-sq them' }), st.names.them)),
      st.quarters.length ? h('div', { class: 'q-bars' }, ...st.quarters.map((q, i) => h('div', { class: S.q === i + 1 ? 'on' : '' },
        h('div', { class: 'qb-pair' },
          h('div', {}, h('span', { class: 'small num' }, String(q.us)), h('div', { class: 'us', style: { height: `${((q.us / qmax) * 82).toFixed(1)}%` } })),
          h('div', {}, h('span', { class: 'small num' }, String(q.them)), h('div', { class: 'them', style: { height: `${((q.them / qmax) * 82).toFixed(1)}%` } }))),
        h('span', { class: 'small' }, i < 4 ? `V${i + 1}` : `OT${i - 3 || ''}`)))) : h('p', { class: 'small muted' }, 'Keine Viertel-Ergebnisse.'));

    // ---------- Aufstellungen, Aktionen, DBB ----------
    const lu = h('div', { class: 'card' },
      h('h2', {}, 'Beste Aufstellungen'), h('div', { class: 'small muted' }, 'Gleiche Fünf auf dem Feld · nach +/–'),
      st.lineups.length ? h('div', { class: 'lu-tbl' },
        h('div', { class: 'lu-h small dim' }, h('span', {}, 'Fünf'), h('span', {}, 'Minuten'), h('span', {}, '+/–')),
        ...st.lineups.slice(0, 3).map((L) => h('div', { class: 'lu-row' }, h('div', { class: 'lu-nums' }, ...L.nrs.map((n) => h('span', {}, n))), h('span', { class: 'num' }, mmss(L.sec)), h('span', { class: `num b ${L.pm > 0 ? '' : 'muted'}` }, sign(L.pm)))),
        h('a', { class: 'small', href: '#/fuenfer' }, 'Alle Fünfer der Saison ›'))
        : h('p', { class: 'small muted' }, st.source === 'selbst' ? 'Beim Mitzählen unter „Statistik → Wechsel“ eintragen, wer auf dem Feld steht – dann gibt es Fünfer mit Minuten und +/–.' : 'Fünfer gibt es, wenn Wechsel im Protokoll stehen (Play-by-Play mit Wechseln oder selbst gezählt).'));
    const acts = h('div', { class: 'card' },
      h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h2', {}, 'Letzte Aktionen'), h('a', { class: 'small', href: `#/spiel/${st.id}` }, 'Alle anzeigen')),
      st.log.length ? h('div', { class: 'act-list' }, ...st.log.slice(0, 6).map((a) => h('div', { class: 'act' },
        h('span', { class: 'small muted num' }, `${a.q ? `V${a.q}` : ''}${a.clock ? ` · ${a.clock}` : ''}`),
        h('span', { class: `act-dot ${a.made ? 'made' : 'miss'} ${a.us ? '' : 'them'}` }),
        h('span', {}, h('span', { class: 'b' }, a.who), h('span', { class: 'muted' }, ` · ${ACT[a.what] || a.what}`))))) : h('p', { class: 'small muted' }, 'Noch keine Aktionen.'));
    const dbb = st.dbb;
    const dbbCard = h('div', { class: 'card' },
      h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h2', {}, 'DBB-Abgleich'),
        h('span', { class: `badge ${dbb?.synced ? 'ok' : dbb?.report ? 'warn' : ''}` }, dbb?.synced ? 'Synchron' : dbb?.report ? (dbb.events ? 'Teilweise' : 'Bericht da') : 'Kein Bericht')),
      dbb ? h('div', { class: 'num' }, `${dbb.baskets} Körbe · ${dbb.ft.m}/${dbb.ft.a} Freiwürfe`) : null,
      h('div', { class: 'small muted' }, dbb?.report ? (dbb.synced ? 'Jeder Korb aus dem Spielbericht ist einer Videostelle zugeordnet.' : dbb.events ? `${dbb.withTime} von ${dbb.events} Körben mit Videostelle${dbb.check ? ` · ${dbb.check} prüfen` : ''}.` : 'Spielbericht gelesen – im Spiel unter „Körbe“ abgleichen, dann hat jeder Korb seine Videostelle.')
        : st.source === 'selbst' ? 'Selbst gezählt: Körbe haben die Videozeit der Aufnahme. Den DBB-Spielbericht kannst du im Spiel zusätzlich einlesen.' : 'Spielbericht (TeamSL-PDF) oder Play-by-Play im Spiel einlesen.'),
      dbb?.quarters?.length ? h('div', {}, h('div', { class: 'row small', style: { justifyContent: 'space-between' } }, h('span', {}, 'Viertel synchronisiert'), h('span', { class: 'num' }, `${dbb.quarters.filter(Boolean).length}/${dbb.quarters.length}`)),
        h('div', { class: 'sync-q' }, ...dbb.quarters.map((ok) => h('span', { class: ok ? 'on' : '' })))) : null,
      h('a', { class: 'btn', href: `#/spiel/${st.id}` }, 'Szenen im Video ansehen'));

    host.append(head, tabs);
    if (S.tab === 'ueberblick') {
      // Wenige große Zahlen, Viertel, beste Werfer, Stand des DBB-Abgleichs
      const tile = (l, v, s) => h('div', { class: 'card kpi-tile' }, h('div', { class: 'small muted' }, l), h('div', { class: 'kv num' }, v), h('div', { class: 'small muted num' }, s));
      const top = players.slice(0, 5), pmax = Math.max(1, ...top.map((p) => p.pts));
      host.append(
        h('section', { class: 'kpi-row' },
          tile('Feldwurfquote', st.hasMisses ? pctTxt(fgm, st.shots.length) : String(fgm), st.hasMisses ? `${fgm}/${st.shots.length}` : 'Treffer'),
          tile('Dreier', st.hasMisses ? `${m3}/${A3.length}` : String(m3), st.hasMisses ? pctTxt(m3, A3.length) : 'getroffen'),
          tile('Freiwürfe', `${st.ft.m}/${st.ft.a}`, pctTxt(st.ft.m, st.ft.a)),
          tile('Rebounds', st.hasExtended ? String(T.reb) : '–', st.hasExtended ? `Off ${T.oreb} · Def ${T.dreb}` : 'nicht erfasst'),
          tile('Ballverluste', st.hasExtended ? String(T.tov) : '–', st.hasExtended ? '' : 'nicht erfasst')),
        h('section', { class: 'dash-row r2' }, qCard,
          h('div', { class: 'card' }, h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h2', {}, 'Beste Werfer'), h('button', { type: 'button', class: 'btn sm ghost', onClick: () => { S.tab = 'wuerfe'; render(); } }, 'Alle ›')),
            h('div', { class: 'src-list', style: { marginTop: '12px' } }, ...top.map((p) => h('div', {},
              h('span', { class: 'pl-no' }, p.nr ?? '–'), h('span', { style: { flex: 1, minWidth: 0 } }, p.name || `#${p.nr}`),
              h('div', { class: 'min-bar', style: { flex: 1.2 } }, h('span', { style: { width: `${(p.pts / pmax) * 100}%` } })), h('span', { class: 'num b', style: { width: '32px', textAlign: 'right' } }, String(p.pts))))))),
        dbbLine());
    } else if (S.tab === 'wuerfe') {
      host.append(filters, h('section', { class: 'dash-row r1' }, plist, board), h('section', { class: 'dash-row r2' }, distCard, overview));
    } else if (S.tab === 'verlauf') {
      host.append(h('section', { class: 'dash-row r2' }, flow, acts));
    } else {
      host.append(h('section', { class: 'dash-row r2' }, lu, dbbCard));
    }
    function dbbLine() {
      const d = st.dbb;
      if (!d) return h('a', { class: 'card ez-link', href: `#/spiel/${st.id}` }, h('span', { class: 'pl-big' }, '📄'), h('div', { style: { flex: 1 } }, h('div', { class: 'b' }, 'DBB-Spielbericht'), h('div', { class: 'small muted' }, 'Noch nicht eingelesen – im Spiel unter „Spielbericht“.')), h('span', { class: 'small muted' }, 'Öffnen ›'));
      return h('a', { class: 'card ez-link', href: `#/spiel/${st.id}` }, h('span', { class: 'pl-big' }, d.synced ? '✓' : '📄'),
        h('div', { style: { flex: 1 } }, h('div', { class: 'b' }, `DBB-Abgleich · ${d.synced ? 'synchron' : d.report ? 'teilweise' : 'selbst gezählt'}`), h('div', { class: 'small muted' }, d.report ? `${d.baskets} Körbe${d.events ? ` · ${d.withTime} mit Videostelle` : ''}` : `${d.baskets} Körbe · ${d.withTime} Würfe mit Videostelle`)),
        h('span', { class: 'small muted' }, 'Szenen ›'));
    }
  }

  // Wurforte nachtragen (Halbfeld antippen)
  function placeShots(list) {
    const game = st.game;
    let i = 0;
    const wrap = h('div', { class: 'modal-wrap' });
    const box = h('div', { class: 'modal card' });
    wrap.append(box);
    const cal = () => (game.calibration ||= {});
    const save = async () => {
      try { await store.db.update(game.id, { calibration: game.calibration }, game); } catch (err) { toast(`Nicht gespeichert: ${err.message}`, 'err'); }
    };
    const step = () => {
      if (i >= list.length) { close(); return; }
      const s = list[i];
      const pk = courtPicker(async (v) => {
        cal().wurforte = { ...(cal().wurforte || {}), [s.key]: v };
        s.x = v.x; s.y = v.y;
        const sh = st.shots.find((x) => x.key === s.key); if (sh) { sh.x = v.x; sh.y = v.y; }
        await save();
        i++; setTimeout(step, 180);
      });
      clear(box).append(
        h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h2', {}, 'Wurfort antippen'), h('span', { class: 'small muted num' }, `${i + 1} / ${list.length}`)),
        h('div', { class: 'b' }, `${s.name || (s.nr !== null ? `#${s.nr}` : 'Team')} · ${s.pts === 3 ? 'Dreier' : 'Zweier'} ${s.made ? 'getroffen' : 'daneben'}`),
        h('div', { class: 'small muted' }, [s.q ? `V${s.q}` : null, s.clock].filter(Boolean).join(' · ') || ' '),
        pk.el,
        h('div', { class: 'row', style: { justifyContent: 'space-between' } },
          h('button', { type: 'button', class: 'btn ghost', onClick: () => { i++; step(); } }, 'Überspringen'),
          h('button', { type: 'button', class: 'btn primary', onClick: close }, 'Fertig')));
    };
    function close() { wrap.remove(); render(); }
    wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
    document.body.append(wrap);
    step();
  }

  render();
  return { destroy() { document.querySelector('.modal-wrap')?.remove(); } };
}
