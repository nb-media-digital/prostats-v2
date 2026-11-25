import * as store from '../store.js';
import { h, toast, fmtDate } from '../ui/dom.js';
import { topbar } from './topbar.js';

export async function renderGames(root, session) {
  root.append(topbar(session));
  const page = h('main', { class: 'page' });
  root.append(page);

  if (!store.remote) {
    page.append(h('div', { class: 'banner' },
      'Lokaler Modus: Supabase ist noch nicht verbunden. Alles wird nur in diesem Browser gespeichert. ',
      'Sobald die Zugangsdaten in src/config.js stehen, gibt es Login und Cloud-Speicher.'));
  }

  const heim = h('input', { type: 'text', placeholder: 'z. B. TSV Peiting U16', required: true });
  const gast = h('input', { type: 'text', placeholder: 'Gegner', required: true });
  const datum = h('input', { type: 'date', value: new Date().toISOString().slice(0, 10) });
  const halle = h('input', { type: 'text', placeholder: 'optional' });
  const form = h('form', { class: 'card stack', onSubmit: async (e) => {
    e.preventDefault();
    if (!heim.value.trim() || !gast.value.trim()) return toast('Bitte beide Mannschaften eintragen.', 'err');
    try {
      const g = await store.db.create({ heim: heim.value.trim(), gast: gast.value.trim(), datum: datum.value || null, halle: halle.value.trim() || null });
      location.hash = `#/spiel/${g.id}`;
    } catch (err) { toast(err.message, 'err'); }
  } },
  h('h2', {}, 'Neues Spiel'),
  h('div', { class: 'new-game' },
    h('label', { class: 'field' }, h('span', {}, 'Heim'), heim),
    h('label', { class: 'field' }, h('span', {}, 'Gast'), gast),
    h('label', { class: 'field' }, h('span', {}, 'Datum'), datum),
    h('label', { class: 'field' }, h('span', {}, 'Halle'), halle),
    h('button', { class: 'btn primary', type: 'submit' }, 'Spiel anlegen')));
  page.append(form);

  const list = h('div', { class: 'games' });
  page.append(h('h2', {}, 'Deine Spiele'), list);
  let games = [];
  try { games = await store.db.list(); } catch (err) { toast(err.message, 'err'); }
  if (!games.length) list.append(h('p', { class: 'muted' }, 'Noch keine Spiele. Lege oben das erste an.'));
  for (const g of games) {
    const p = g.progress || {};
    const dot = (done, label) => h('span', { class: `step-dot${done ? ' done' : ''}` }, label);
    list.append(h('a', { class: 'card game-card', href: `#/spiel/${g.id}` },
      h('div', { class: 'muted small' }, [fmtDate(g.datum), g.halle].filter(Boolean).join(' · ') || 'Ohne Datum'),
      h('div', { class: 'teams' }, `${g.heim} – ${g.gast}`),
      h('div', { class: 'steps' },
        dot(p.video, 'Video'), dot(p.calib, 'Tafel'), dot(p.scan > 0, 'Scan'), dot(p.report, 'Bericht'),
        dot(p.events > 0, p.events ? `${p.events} Körbe` : 'Körbe'))));
  }
  return {};
}
