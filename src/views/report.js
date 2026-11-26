// Schritt 3: Wer hat gepunktet? Entweder DBB-Spielbericht (TeamSL-PDF) oder Play-by-Play aus der Spiel-App
// (Bildschirmaufnahme der Liste, wird im Browser gelesen).
import { h, clear, toast, fmtTime } from '../ui/dom.js';
import { readPbpVideo } from './pbp-reader.js';
import { smoothSamples, videoTimeFor } from '../core/timeline.js';
import { pdfWords } from '../core/pdf-words.js';
import { parseReport } from '../core/report-parse.js';

export function reportPanel(ctx) {
  const { game } = ctx;
  const input = h('input', { type: 'file', accept: 'application/pdf,.pdf', style: { display: 'none' } });
  const body = h('div', { class: 'stack' });
  const vinput = h('input', { type: 'file', id: 'pbp-file', accept: 'video/*,.mp4,.mov', style: { display: 'none' } });
  const preview = h('div', { class: 'row', style: { alignItems: 'flex-start', gap: '12px' } });
  const progress = h('div', { class: 'small muted' });
  let reading = false;
  const stopper = {};
  const el = h('div', { class: 'panel' },
    h('h2', {}, 'Spielbericht / Play-by-Play'),
    h('div', { class: 'card stack', style: { background: 'var(--panel2)' } },
      h('h3', {}, 'Play-by-Play aus der App (Bildschirmaufnahme)'),
      h('p', { class: 'hint' }, 'In der Spiel-App „Play by Play“ öffnen, Bildschirmaufnahme starten und gleichmäßig von ganz oben bis „Spielbeginn“ scrollen. Die Aufnahme hier laden: Die App liest jede Aktion (Körbe, Freiwürfe, Fouls, Wechsel, Auszeiten) mit Spieluhr und Stand. Alles bleibt auf deinem Rechner.'),
      h('div', { class: 'row' }, h('button', { class: 'btn primary', onClick: () => vinput.click() }, 'Aufnahme auswählen'), vinput),
      preview, progress),
    h('details', {}, h('summary', { class: 'small muted' }, 'Oder: Spielbericht als PDF (TeamSL)'),
      h('p', { class: 'hint' }, 'Aus dem laufenden Ergebnis im PDF wird jeder Korb mit Trikotnummer gelesen.'),
      h('div', { class: 'row' }, h('button', { class: 'btn', onClick: () => input.click() }, 'PDF auswählen'), input)),
    body);

  vinput.addEventListener('change', async () => {
    const file = vinput.files[0];
    vinput.value = '';
    if (!file || reading) return;
    reading = true; stopper.stop = false;
    clear(preview); progress.textContent = 'Starte …';
    const stopBtn = h('button', { class: 'btn ghost', onClick: () => { stopper.stop = true; } }, 'Abbrechen');
    preview.append(stopBtn);
    try {
      const r = await readPbpVideo(file, {
        preview, signal: stopper,
        onProgress: (p) => {
          progress.textContent = [p.phase, p.dur ? `${Math.round((100 * p.t) / p.dur)} % der Aufnahme` : null, p.cards ? `${p.cards} Karten gefunden` : null, p.total ? `${p.done}/${p.total} gelesen` : null].filter(Boolean).join(' · ');
        },
      });
      const report = {
        quelle: 'play-by-play', datei: r.datei,
        kopf: { team_a: game.heim || 'Heim', team_b: game.gast || 'Gast' },
        teams: r.teams, actions: r.actions, probleme: r.probleme, endstand: r.endstand,
      };
      ctx.save({ report }, true);
      ctx.refreshTabs();
      progress.textContent = `Fertig: ${r.actions.length} Aktionen, Endstand ${r.endstand}.`;
      toast(r.probleme.length ? `${r.actions.length} Aktionen gelesen, ${r.probleme.length} Hinweise.` : `${r.actions.length} Aktionen gelesen, Stand passt durchgehend.`, r.probleme.length ? 'info' : 'ok');
      render();
    } catch (err) {
      console.error(err);
      progress.textContent = '';
      toast(`Aufnahme konnte nicht gelesen werden: ${err.message}`, 'err');
    } finally {
      reading = false; stopBtn.remove();
    }
  });

  input.addEventListener('change', async () => {
    const file = input.files[0];
    if (!file) return;
    clear(body).append(h('p', { class: 'muted' }, 'Lese Bericht …'));
    try {
      const { words } = await pdfWords(file);
      const report = parseReport(words);
      report.datei = file.name;
      ctx.save({ report }, true);
      ctx.refreshTabs();
      render();
      toast(report.probleme.length ? 'Bericht gelesen, aber mit Hinweisen.' : 'Bericht gelesen, Prüfung ok.', report.probleme.length ? 'info' : 'ok');
    } catch (err) {
      console.error(err);
      clear(body).append(h('div', { class: 'msg err' },
        `Der Bericht konnte nicht gelesen werden: ${err.message}. `,
        'Ohne Bericht funktioniert der Abgleich trotzdem: Dann siehst du jeden Korb mit Punkten und Zeit und trägst die Trikotnummer selbst ein.'));
    }
  });

  function teamTable(t, name) {
    return h('div', { class: 'stack', style: { gap: '6px' } },
      h('h3', {}, `${name} · ${t.endstand} Punkte`, h('span', { class: 'muted small' }, `  Viertel ${Object.values(t.viertel).join(' – ')}`)),
      h('div', { class: 'table-wrap', style: { maxHeight: 'none' } }, h('table', {},
        h('thead', {}, h('tr', {}, ...['Nr', 'Name', 'Pkt', '2er', '3er', 'FW', 'Fouls'].map((x) => h('th', {}, x)))),
        h('tbody', {}, ...t.spieler.map((s) => h('tr', { style: { cursor: 'default' } },
          h('td', { class: 'num' }, s.nr), h('td', {}, s.name), h('td', { class: 'num' }, h('b', {}, s.pkt)),
          h('td', { class: 'num' }, s.zweier), h('td', { class: 'num' }, s.dreier), h('td', { class: 'num' }, `${s.fw_t}/${s.fw_v}`), h('td', { class: 'num' }, s.fouls)))))));
  }

  function render() {
    clear(body);
    const r = game.report;
    if (!r) { body.append(h('p', { class: 'muted' }, 'Noch kein Bericht geladen.')); return; }
    const swap = !!game.report_swap;
    const nameA = r.kopf?.team_a || 'Team A', nameB = r.kopf?.team_b || 'Team B';
    body.append(
      h('div', { class: 'row' },
        h('span', { class: `badge ${r.probleme.length ? 'warn' : 'ok'}` }, r.probleme.length ? `${r.probleme.length} Hinweise` : 'Prüfung ok'),
        h('span', { class: 'muted small' }, [r.quelle === 'play-by-play' ? 'Play-by-Play' : null, r.datei, r.kopf?.spiel_nr ? `Spiel-Nr. ${r.kopf.spiel_nr}` : null].filter(Boolean).join(' · '))),
      r.probleme.length ? h('ul', { class: 'hint', style: { margin: 0 } }, ...r.probleme.map((p) => h('li', {}, p))) : null,
      h('label', { class: 'row', style: { gap: '8px' } },
        h('input', { type: 'checkbox', checked: swap, onChange: (e) => { ctx.save({ report_swap: e.target.checked }); render(); } }),
        r.quelle === 'play-by-play' ? `Im Play-by-Play steht der Gast links (linke Zahl im Stand = ${game.gast || 'Gast'})` : `Im Bericht ist Team A der Gast (${game.heim} = ${swap ? nameB : nameA})`),
      teamTable(r.teams.A, `${nameA} (A)`),
      teamTable(r.teams.B, `${nameB} (B)`),
      r.actions ? actionsTable(r, nameA, nameB, swap) : null);
  }

  // Alle Aktionen aus dem Play-by-Play, mit Sprung ins Video (Spielzeit -> Videozeit ueber die gescannte Spieluhr)
  function actionsTable(r, nameA, nameB, swap) {
    const sm = game.scan?.samples?.length ? smoothSamples(game.scan.samples) : null;
    const filter = h('select', { 'aria-label': 'Aktionen filtern', onChange: () => fill() },
      ...['Alle', 'Körbe', 'Freiwürfe', 'Fouls', 'Wechsel', 'Auszeiten'].map((x) => h('option', { value: x }, x)));
    const tbody = h('tbody');
    const match = (a, f) => f === 'Alle' || (f === 'Körbe' && a.pts > 1) || (f === 'Freiwürfe' && /Freiwurf/.test(a.action))
      || (f === 'Fouls' && /Foul|Gefoult/.test(a.action)) || (f === 'Wechsel' && /gewechselt/.test(a.action)) || (f === 'Auszeiten' && a.action === 'Auszeit');
    function fill() {
      clear(tbody);
      for (const a of r.actions) {
        if (!match(a, filter.value)) continue;
        const t = sm && a.sec !== null ? videoTimeFor(sm, a.period, a.sec) : null;
        const team = a.side === 'A' ? nameA : a.side === 'B' ? nameB : '?';
        tbody.append(h('tr', { style: { cursor: 'default' } },
          h('td', {}, h('button', { class: 'play', disabled: t === null, title: t === null ? 'Erst das Video scannen' : `Videozeit ${fmtTime(t)}`, onClick: () => ctx.playScene(t) }, '▶')),
          h('td', { class: 'num' }, `V${a.period} · ${a.clock ?? '–'}`, t !== null ? h('div', { class: 'dim small' }, fmtTime(t)) : null),
          h('td', { class: (a.side === 'A') !== swap ? 'team-home' : 'team-away' }, team),
          h('td', {}, a.action, a.nr !== null ? h('div', { class: 'dim small' }, `#${a.nr} ${a.name}`) : null),
          h('td', { class: 'num' }, a.score)));
      }
    }
    fill();
    return h('div', { class: 'stack', style: { gap: '6px' } },
      h('h3', {}, `Alle Aktionen (${r.actions.length})`),
      h('div', { class: 'row' }, filter, h('span', { class: 'small muted' }, sm ? '▶ springt zur Szene im Video.' : 'Nach dem Scan springt ▶ zur Szene im Video.')),
      h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, ...['', 'Zeit', 'Team', 'Aktion', 'Stand'].map((x) => h('th', {}, x)))), tbody)));
  }

  render();
  return { el };
}
