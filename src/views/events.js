// Schritt 4: Koerbe aus Video und Bericht zusammenfuehren, durchklicken, korrigieren, exportieren.
import { h, clear, toast, fmtTime, download } from '../ui/dom.js';
import { scoreChanges, smoothSamples } from '../core/timeline.js';
import { correctionCard, exportTraining } from './correct.js';
import { matchEvents, pointsByPlayer } from '../core/match.js';
import { scoreOpts } from '../core/gameopts.js';

const STATUS = { ok: ['ok', 'ok'], pruefen: ['prüfen', 'warn'], geschaetzt: ['geschätzt', ''] };

export function eventsPanel(ctx) {
  const { game } = ctx;
  let teamFilter = 'all', statusFilter = 'all', playerFilter = '', selected = null;

  const head = h('div', { class: 'stack' });
  const tableHost = h('div');
  const editor = h('div');
  const summary = h('div', { class: 'stack' });
  const el = h('div', { class: 'panel' }, h('h2', {}, 'Körbe'), head, tableHost, editor, summary);

  const sideName = (side) => (side === 'home' ? game.heim : game.gast);
  const roster = (side) => {
    const r = game.report;
    if (!r) return [];
    const tk = (side === 'home') !== !!game.report_swap ? 'A' : 'B';
    return r.teams[tk].spieler;
  };

  function runMatch() {
    if (!game.scan?.samples?.length) return toast('Bitte zuerst das Video scannen.', 'err');
    if (game.events?.some((e) => e.edited) && !confirm('Neu abgleichen überschreibt deine Korrekturen. Fortfahren?')) return;
    // Mit Spielbericht: nur Staende, die es laut Bericht wirklich gab, sind moeglich
    const opts = scoreOpts(game);
    const changes = scoreChanges(game.scan.samples, opts);
    const rows = matchEvents({ changes, report: game.report || null, swap: !!game.report_swap, samples: smoothSamples(game.scan.samples, opts) });
    ctx.save({ events: rows }, true);
    ctx.refreshTabs();
    selected = null;
    render();
    const check = rows.filter((r) => r.status === 'pruefen').length;
    toast(`${rows.filter((r) => r.pts > 0).length} Körbe zugeordnet${check ? `, ${check} zum Prüfen` : ''}.`, 'ok');
  }

  function updateRow(id, patch) {
    const rows = game.events.map((r) => (r.id === id ? { ...r, ...patch, edited: true } : r));
    ctx.save({ events: rows });
    render();
  }

  function filtered() {
    return (game.events || []).filter((r) => (teamFilter === 'all' || r.side === teamFilter)
      && (statusFilter === 'all' || r.status !== 'ok')
      && (!playerFilter || `${r.side}|${r.nr}` === playerFilter));
  }

  function seg(options, value, set) {
    return h('div', { class: 'seg' }, ...options.map(([v, label]) => h('button', { 'aria-pressed': String(v === value), onClick: () => { set(v); render(); } }, label)));
  }

  function renderHead() {
    clear(head);
    const hasScan = !!game.scan?.samples?.length;
    if (game.calibration?.live) {
      head.append(h('p', { class: 'hint' }, 'Selbst gezählt: jeder Korb mit Videozeit, Spieluhr und Stand. Boxscore, erweiterte Statistik und Highlights stehen unter „Spielbericht“. Weiter zählen über „✋ Selbst mitzählen“.'),
        h('div', { class: 'row' }, game.events?.length ? h('button', { class: 'btn', onClick: exportCsv }, 'Export CSV') : null, game.events?.length ? h('button', { class: 'btn', onClick: exportJson }, 'Export JSON') : null));
    } else {
    head.append(h('p', { class: 'hint' }, game.report
      ? 'Jede Spielstand-Änderung aus dem Video wird über den Stand mit dem Spielbericht verknüpft: Wann aus dem Video, wer aus dem Bericht.'
      : 'Ohne Spielbericht siehst du jeden Korb mit Punkten und Zeit. Lade unter „Spielbericht“ das PDF, dann stehen die Schützen automatisch dabei.'));
    head.append(h('div', { class: 'row' },
      h('button', { class: 'btn primary', disabled: !hasScan, onClick: runMatch }, game.events?.length ? 'Neu abgleichen' : 'Abgleichen'),
      game.events?.length ? h('button', { class: 'btn', onClick: exportJson }, 'Export JSON') : null,
      game.events?.length ? h('button', { class: 'btn', onClick: exportCsv }, 'Export CSV') : null,
      game.calibration?.training?.length ? h('button', { class: 'btn ghost', title: 'Deine Korrekturen als Datei – schick sie, dann lernt das nächste Update daraus', onClick: () => toast(`${exportTraining(game)} Korrekturen exportiert.`, 'ok') }, `Korrekturen exportieren (${game.calibration.training.length})`) : null));
    }
    if (!game.events?.length) return;
    const players = new Map();
    for (const r of game.events) if (r.nr) players.set(`${r.side}|${r.nr}`, `${r.side === 'home' ? 'H' : 'G'} #${r.nr} ${r.name || ''}`);
    const psel = h('select', { 'aria-label': 'Spieler filtern', onChange: () => { playerFilter = psel.value; render(); } },
      h('option', { value: '' }, 'Alle Spieler'),
      ...[...players.entries()].sort().map(([k, v]) => h('option', { value: k, selected: k === playerFilter }, v)));
    head.append(h('div', { class: 'row' },
      seg([['all', 'Beide'], ['home', game.heim], ['away', game.gast]], teamFilter, (v) => { teamFilter = v; }),
      seg([['all', 'Alle'], ['check', 'Zu prüfen']], statusFilter, (v) => { statusFilter = v; }),
      psel));
  }

  function renderTable() {
    clear(tableHost);
    const rows = filtered();
    if (!game.events?.length) return;
    if (!rows.length) { tableHost.append(h('p', { class: 'muted' }, 'Keine Einträge für diesen Filter.')); return; }
    const tbody = h('tbody');
    for (const r of rows) {
      const [label, kind] = STATUS[r.status] || [r.status, ''];
      const when = [r.viertel ? `V${r.viertel}` : '', r.clock || (r.minute ? `Min ${r.minute}` : ''), r.fouls ? `Teamfouls ${r.fouls}` : ''].filter(Boolean).join(' · ');
      const tr = h('tr', { class: `${r.id === selected ? 'sel' : ''} ${r.ignored ? 'ignored' : ''}`, onClick: () => { selected = r.id; render(); } },
        h('td', {}, h('button', { class: 'play', 'aria-label': 'Szene abspielen', disabled: r.t === null, onClick: (e) => { e.stopPropagation(); ctx.playScene(r.t); } }, '▶')),
        h('td', { class: 'num' }, fmtTime(r.t), when ? h('div', { class: 'dim small' }, when) : null),
        h('td', { class: `team-${r.side}` }, r.nr ? `#${r.nr} ${r.name || ''}` : sideName(r.side), r.nr ? h('div', { class: 'dim small' }, sideName(r.side)) : null),
        h('td', { class: 'num' }, r.missed ? 'FW –' : r.pts < 0 ? `${r.pts} (Korr.)` : `+${r.pts}`),
        h('td', { class: 'num' }, r.score || ''),
        h('td', {}, h('span', { class: `badge ${kind}`, title: r.note || '' }, r.ignored ? 'ignoriert' : label)));
      tbody.append(tr);
    }
    tableHost.append(h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, ...['', 'Zeit', 'Spieler', 'Pkt', 'Stand', 'Status'].map((x) => h('th', {}, x)))),
      tbody)));
  }

  function renderEditor() {
    clear(editor);
    const r = (game.events || []).find((x) => x.id === selected);
    if (!r) return;
    const list = roster(r.side);
    const playerInput = list.length
      ? h('select', { onChange: (e) => {
        const p = list.find((x) => x.nr === e.target.value);
        updateRow(r.id, { nr: e.target.value || null, name: p?.name || '', status: r.status === 'pruefen' ? 'ok' : r.status });
      } }, h('option', { value: '' }, '– unbekannt –'), ...list.map((p) => h('option', { value: p.nr, selected: p.nr === r.nr }, `#${p.nr} ${p.name}`)))
      : h('input', { type: 'number', min: 0, max: 99, value: r.nr ?? '', placeholder: 'Trikotnummer', style: { width: '130px' },
        onChange: (e) => updateRow(r.id, { nr: e.target.value || null, status: 'ok' }) });
    editor.append(h('div', { class: 'card stack', style: { background: 'var(--panel2)' } },
      h('div', { class: 'row', style: { justifyContent: 'space-between' } },
        h('h3', {}, `${sideName(r.side)} · ${r.missed ? 'Freiwurf daneben' : r.pts < 0 ? `Korrektur ${r.pts}` : `+${r.pts}`} · ${r.score || ''}`),
        h('span', { class: 'muted small' }, r.note || '')),
      h('div', { class: 'row' }, h('span', { class: 'small muted' }, 'Spieler'), playerInput),
      h('div', { class: 'row' },
        h('button', { class: 'btn', disabled: r.t === null, onClick: () => ctx.playScene(r.t) }, '▶ Szene abspielen'),
        h('button', { class: 'btn', title: 'Zeit des Korbs auf die aktuelle Videoposition setzen', onClick: () => updateRow(r.id, { t: Math.round(ctx.video.currentTime * 10) / 10, src: 'manuell', status: 'ok' }) }, 'Zeit = Videoposition'),
        r.status !== 'ok' ? h('button', { class: 'btn', onClick: () => updateRow(r.id, { status: 'ok' }) }, 'Passt') : null,
        h('button', { class: 'btn ghost', onClick: () => updateRow(r.id, { ignored: !r.ignored }) }, r.ignored ? 'Wieder aufnehmen' : 'Ignorieren'),
        h('button', { class: 'btn ghost', title: 'Stand an der aktuellen Videostelle korrigieren – die App lernt daraus', onClick: () => {
          const host = h('div');
          editor.append(host);
          host.append(correctionCard(ctx, { onDone: () => { host.remove(); if (!game.events?.some((x) => x.edited)) runMatch(); else toast('Verlauf korrigiert. „Neu abgleichen“ übernimmt es in die Körbe.', 'info'); } }));
        } }, 'Stand hier falsch?'))));
  }

  function renderSummary() {
    clear(summary);
    if (!game.events?.length) return;
    const pts = pointsByPlayer(game.events);
    for (const side of ['home', 'away']) {
      const list = roster(side);
      const keys = Object.keys(pts).filter((k) => k.startsWith(`${side}|`));
      if (!keys.length && !list.length) continue;
      const rows = list.length
        ? list.map((p) => [p.nr, p.name, pts[`${side}|${p.nr}`] || 0, p.pkt])
        : keys.map((k) => [k.split('|')[1], '', pts[k], null]);
      const unknown = pts[`${side}|?`];
      summary.append(h('h3', {}, `Punkte ${sideName(side)}`),
        h('div', { class: 'table-wrap', style: { maxHeight: 'none' } }, h('table', {},
          h('thead', {}, h('tr', {}, h('th', {}, 'Nr'), h('th', {}, 'Name'), h('th', {}, 'aus Video'), list.length ? h('th', {}, 'laut Bericht') : null)),
          h('tbody', {}, ...rows.filter((x) => x[2] || x[3]).map(([nr, name, v, rep]) => h('tr', { style: { cursor: 'default' } },
            h('td', { class: 'num' }, nr), h('td', {}, name), h('td', { class: 'num' }, h('b', {}, v)),
            rep !== null ? h('td', { class: 'num', style: { color: v === rep ? 'var(--accent)' : 'var(--warn)' } }, rep) : null))))),
        ...(unknown ? [h('p', { class: 'hint small' }, `${unknown} Punkte noch ohne Spieler.`)] : []));
    }
  }

  function exportRows() {
    return (game.events || []).filter((r) => !r.ignored).map((r) => ({
      team: r.side === 'home' ? 'heim' : 'gast', mannschaft: sideName(r.side), videozeit_s: r.t, viertel: r.viertel ?? null,
      spieluhr: r.clock ?? null, spielminute: r.minute ?? null, teamfouls: r.fouls ?? null, trikot: r.nr ?? null, name: r.name || null,
      punkte: r.missed ? 0 : r.pts, freiwurf_daneben: !!r.missed, stand: r.score, status: r.status,
    }));
  }
  const fileBase = () => `prostats-${game.datum || 'spiel'}-${game.heim}-${game.gast}`.replace(/[^\w.-]+/g, '_');
  function exportJson() {
    download(`${fileBase()}.json`, JSON.stringify({
      format: 'prostats-v2/koerbe', version: 1, spiel: { datum: game.datum, heim: game.heim, gast: game.gast, halle: game.halle, video: game.video_name },
      koerbe: exportRows(),
    }, null, 2));
  }
  function exportCsv() {
    const rows = exportRows();
    const cols = Object.keys(rows[0] || { team: '' });
    const esc = (v) => (v === null || v === undefined ? '' : /[;"\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    download(`${fileBase()}.csv`, [cols.join(';'), ...rows.map((r) => cols.map((c) => esc(r[c])).join(';'))].join('\n'), 'text/csv;charset=utf-8');
  }

  function render() { renderHead(); renderTable(); renderEditor(); renderSummary(); }
  render();
  return { el };
}
