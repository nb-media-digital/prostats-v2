// Mannschaften mit Kader: Name, Farbe, Spieler (Nummer + Name). Fürs Handy gebaut.
import * as store from '../store.js';
import { h, clear, toast } from '../ui/dom.js';
import { topbar } from './topbar.js';

export async function renderTeams(root, session) {
  root.append(topbar(session));
  const page = h('main', { class: 'page' });
  root.append(page);
  const list = h('div', { class: 'games' });
  const editorHost = h('div');
  let teams = [];

  async function load() {
    try { teams = await store.teams.list(); } catch (err) { toast(err.message, 'err'); teams = []; }
    renderList();
  }

  function renderList() {
    clear(list);
    if (!teams.length) list.append(h('p', { class: 'muted' }, 'Noch keine Mannschaft. Lege oben deine erste an – mit Kader kannst du beim Mitzählen auch den Spieler antippen.'));
    for (const t of teams) {
      list.append(h('button', { class: 'card game-card team-card', onClick: () => edit(t) },
        h('div', { class: 'row', style: { gap: '10px' } }, h('span', { class: 'team-dot', style: { background: t.color } }), h('span', { class: 'teams' }, t.name)),
        h('div', { class: 'muted small' }, t.players.length ? t.players.slice().sort((a, b) => a.nr - b.nr).map((p) => `#${p.nr}${p.name ? ` ${p.name.split(' ').slice(-1)[0]}` : ''}`).join(' · ') : 'Noch kein Kader')));
    }
  }

  function edit(team) {
    const t = structuredClone(team || { name: '', color: '#1D4ED8', players: [] });
    clear(editorHost);
    const name = h('input', { type: 'text', value: t.name, placeholder: 'z. B. TSV Peiting U16' });
    const color = h('input', { type: 'color', value: t.color });
    const rows = h('div', { class: 'roster' });
    function addRow(p = { nr: '', name: '' }) {
      const nr = h('input', { type: 'number', inputmode: 'numeric', min: 0, max: 99, value: p.nr, placeholder: 'Nr', class: 'nr' });
      const nm = h('input', { type: 'text', value: p.name, placeholder: 'Name' });
      const row = h('div', { class: 'roster-row' }, nr, nm, h('button', { class: 'btn sm ghost danger', type: 'button', 'aria-label': 'Spieler entfernen', onClick: () => row.remove() }, '✕'));
      rows.append(row);
      return nr;
    }
    t.players.slice().sort((a, b) => a.nr - b.nr).forEach((p) => addRow(p));
    if (!t.players.length) for (let i = 0; i < 5; i++) addRow();
    const paste = h('textarea', { rows: 3, placeholder: 'Schnell einfügen: je Zeile „Nummer Name“, z. B.\n7 Thomas Neft\n13 Niclas Bleichner' });
    const form = h('form', { class: 'card stack', onSubmit: async (e) => {
      e.preventDefault();
      if (!name.value.trim()) return toast('Bitte einen Namen eintragen.', 'err');
      const players = [...rows.children].map((r) => {
        const [nr, nm] = r.querySelectorAll('input');
        return { nr: nr.value === '' ? null : Number(nr.value), name: nm.value.trim() };
      }).filter((p) => p.nr !== null && !Number.isNaN(p.nr));
      for (const line of paste.value.split('\n')) {
        const m = line.trim().match(/^#?(\d{1,2})[\s.,:-]+(.+)$/);
        if (m) players.push({ nr: Number(m[1]), name: m[2].trim() });
      }
      const seen = new Set();
      const uniq = players.filter((p) => (seen.has(p.nr) ? false : seen.add(p.nr)));
      try {
        await store.teams.save({ id: t.id, name: name.value, color: color.value, players: uniq });
        toast('Gespeichert.', 'ok'); clear(editorHost); await load();
      } catch (err) { toast(err.message, 'err'); }
    } },
    h('h2', {}, t.id ? 'Mannschaft bearbeiten' : 'Neue Mannschaft'),
    h('div', { class: 'row' }, h('label', { class: 'field', style: { flex: 1 } }, h('span', {}, 'Name'), name), h('label', { class: 'field' }, h('span', {}, 'Farbe'), color)),
    h('div', { class: 'small muted' }, 'Kader'),
    rows,
    h('button', { class: 'btn sm', type: 'button', onClick: () => addRow().focus() }, '+ Spieler'),
    paste,
    h('div', { class: 'row' },
      h('button', { class: 'btn primary', type: 'submit' }, 'Speichern'),
      h('button', { class: 'btn ghost', type: 'button', onClick: () => clear(editorHost) }, 'Abbrechen'),
      t.id ? h('button', { class: 'btn ghost danger', type: 'button', onClick: async () => {
        if (!confirm(`Mannschaft „${t.name}“ löschen? Gespeicherte Spiele behalten ihren Kader.`)) return;
        try { await store.teams.remove(t.id); clear(editorHost); await load(); } catch (err) { toast(err.message, 'err'); }
      } }, 'Löschen') : null));
    editorHost.append(form);
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (!t.id) name.focus();
  }

  page.append(
    h('div', { class: 'row', style: { justifyContent: 'space-between' } },
      h('div', {}, h('a', { href: '#/', class: 'small muted' }, '‹ Übersicht'), h('h1', { class: 'home-h' }, 'Mannschaften')),
      h('button', { class: 'btn primary', onClick: () => edit(null) }, '+ Mannschaft')),
    h('p', { class: 'hint' }, 'Mit Kader kannst du beim Mitzählen nach jedem Korb die Nummer antippen und erweiterte Statistik (Rebounds, Assists, Ballverluste …) sammeln. Beim neuen Spiel wird der Kader übernommen.'),
    editorHost, list);
  await load();
  return {};
}
