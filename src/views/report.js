// Schritt 3: DBB-Spielbericht (TeamSL-PDF) einlesen. Liefert, wer wann gepunktet hat.
import { h, clear, toast } from '../ui/dom.js';
import { pdfWords } from '../core/pdf-words.js';
import { parseReport } from '../core/report-parse.js';

export function reportPanel(ctx) {
  const { game } = ctx;
  const input = h('input', { type: 'file', accept: 'application/pdf,.pdf', style: { display: 'none' } });
  const body = h('div', { class: 'stack' });
  const el = h('div', { class: 'panel' },
    h('h2', {}, 'Spielbericht'),
    h('p', { class: 'hint' }, 'Lade den Spielbericht als PDF von TeamSL (Datei meist „Report-…pdf“). Aus dem laufenden Ergebnis wird jeder Korb mit Trikotnummer gelesen. Das PDF bleibt auf deinem Rechner, gespeichert wird nur das Ergebnis.'),
    h('div', { class: 'row' }, h('button', { class: 'btn primary', onClick: () => input.click() }, game.report ? 'Anderen Bericht laden' : 'PDF auswählen'), input),
    body);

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
        h('span', { class: 'muted small' }, [r.datei, r.kopf?.spiel_nr ? `Spiel-Nr. ${r.kopf.spiel_nr}` : null].filter(Boolean).join(' · '))),
      r.probleme.length ? h('ul', { class: 'hint', style: { margin: 0 } }, ...r.probleme.map((p) => h('li', {}, p))) : null,
      h('label', { class: 'row', style: { gap: '8px' } },
        h('input', { type: 'checkbox', checked: swap, onChange: (e) => { ctx.save({ report_swap: e.target.checked }); render(); } }),
        `Im Bericht ist Team A der Gast (${game.heim} = ${swap ? nameB : nameA})`),
      teamTable(r.teams.A, `${nameA} (A)`),
      teamTable(r.teams.B, `${nameB} (B)`));
  }

  render();
  return { el };
}
