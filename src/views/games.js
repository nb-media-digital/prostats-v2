// Startseite: Was willst du machen? (drei klare Wege) + deine Spiele. Fürs Handy gebaut.
import * as store from '../store.js';
import { h, clear, toast, fmtDate } from '../ui/dom.js';
import { topbar } from './topbar.js';

const MODES = {
  kamera: {
    icon: '🎥', title: 'Live filmen & mitzählen',
    text: 'Handy aufs Stativ, Spiel filmen, Punkte per Knopf. Der Spielstand wird ins Video eingeblendet.',
    tag: 'Handy', route: (id) => `#/live/${id}`,
  },
  video: {
    icon: '✋', title: 'Video anschauen & selbst eintragen',
    text: 'Fertiges Spielvideo abspielen und Punkte, Fouls, Viertel selbst antippen – mit Videozeit.',
    tag: 'Handy & PC', route: (id) => `#/zaehlen/${id}`,
  },
  auto: {
    icon: '🤖', title: 'Video automatisch auswerten',
    text: 'Die App liest die Anzeigetafel im Video (Scan). Mit Play-by-Play: wer, wann, Boxscore, Highlights.',
    tag: 'am besten am PC', route: (id) => `#/spiel/${id}`,
  },
  wurf: {
    icon: '🏀', title: 'Wurftraining mit KI',
    text: 'Handy aufs Stativ, werfen: Die KI erkennt Ball und Korb, zählt Treffer und misst deine Wurfform (Skelett).',
    tag: 'Handy · neu', route: (id) => `#/wurf/${id}`,
  },
};
const MODE_BADGE = { kamera: 'Live gefilmt', video: 'Selbst gezählt', auto: 'Automatisch', wurf: 'Wurftraining' };

export async function renderGames(root, session) {
  root.append(topbar(session));
  const page = h('main', { class: 'page home' });
  root.append(page);

  if (!store.remote) {
    page.append(h('div', { class: 'banner' },
      'Lokaler Modus: Supabase ist noch nicht verbunden. Alles wird nur in diesem Browser gespeichert.'));
  }

  let games = [], teamsList = [];
  try { [games, teamsList] = await Promise.all([store.db.list(), store.teams.list().catch(() => [])]); } catch (err) { toast(err.message, 'err'); }
  // Vorschläge für Mannschaftsnamen aus früheren Spielen
  const teamNames = [...new Set([...teamsList.map((t) => t.name), ...games.flatMap((g) => [g.heim, g.gast])].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));
  const teamByName = (n) => teamsList.find((t) => t.name.toLowerCase() === n.toLowerCase());
  const datalist = h('datalist', { id: 'team-names' }, ...teamNames.map((n) => h('option', { value: n })));

  // ---------- Was willst du machen? ----------
  let picked = null;
  const formHost = h('div');
  const tiles = h('div', { class: 'mode-tiles' }, ...Object.entries(MODES).map(([key, m]) => h('button', {
    class: 'mode-tile', 'aria-pressed': 'false',
    onClick: (e) => {
      picked = key;
      [...tiles.children].forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget)));
      renderForm();
    },
  }, h('span', { class: 'mi' }, m.icon), h('span', { class: 'mt' }, m.title), h('span', { class: 'mx' }, m.text), h('span', { class: 'mtag' }, m.tag))));

  function renderForm() {
    clear(formHost);
    if (!picked) return;
    const m = MODES[picked];
    if (picked === 'wurf') return renderWurfForm(m);
    const lastHome = localStorage.getItem('ps2:lastHome') || '';
    const heim = h('input', { type: 'text', list: 'team-names', placeholder: 'z. B. TSV Peiting U16', value: lastHome });
    const gast = h('input', { type: 'text', list: 'team-names', placeholder: 'Gegner' });
    const datum = h('input', { type: 'date', value: new Date().toISOString().slice(0, 10) });
    const halle = h('input', { type: 'text', placeholder: 'optional' });
    const form = h('form', { class: 'card stack new-form', onSubmit: async (e) => {
      e.preventDefault();
      const H = heim.value.trim() || 'Heim', G = gast.value.trim() || 'Gast';
      try { localStorage.setItem('ps2:lastHome', H); } catch { /* egal */ }
      try {
        const data = { heim: H, gast: G, datum: datum.value || null, halle: halle.value.trim() || null, progress: { mode: picked } };
        if (picked !== 'auto') {
          // Kader und Farben aus "Mannschaften" übernehmen (falls angelegt)
          const th = teamByName(H), tg = teamByName(G);
          const settings = { homeName: H, awayName: G, ...(th ? { homeColor: th.color } : {}), ...(tg ? { awayColor: tg.color } : {}) };
          const rosters = { home: th ? th.players.map((p) => ({ ...p })) : [], away: tg ? tg.players.map((p) => ({ ...p })) : [] };
          data.calibration = { live: { source: picked, settings, rosters } };
        }
        const g = await store.db.create(data);
        location.hash = m.route(g.id);
      } catch (err) { toast(err.message, 'err'); }
    } },
    h('h2', {}, `${m.icon} ${m.title}`),
    h('div', { class: 'new-game' },
      h('label', { class: 'field' }, h('span', {}, 'Heim'), heim),
      h('label', { class: 'field' }, h('span', {}, 'Gast'), gast),
      h('label', { class: 'field' }, h('span', {}, 'Datum'), datum),
      h('label', { class: 'field' }, h('span', {}, 'Halle'), halle)),
    h('div', { class: 'row' },
      h('button', { class: 'btn primary', type: 'submit' }, picked === 'kamera' ? 'Kamera starten' : picked === 'video' ? 'Video wählen & los' : 'Spiel anlegen'),
      h('button', { class: 'btn ghost', type: 'button', onClick: () => { picked = null; [...tiles.children].forEach((b) => b.setAttribute('aria-pressed', 'false')); clear(formHost); } }, 'Abbrechen')),
    teamsList.length ? null : h('p', { class: 'hint small' }, 'Tipp: Unter „Mannschaften“ Kader anlegen – dann kannst du beim Zählen den Spieler antippen.'),
    picked === 'kamera' ? h('p', { class: 'hint small' }, 'Tipp: Handy quer aufs Stativ, Bildschirm bleibt an. Die Aufnahme bleibt auf dem Handy – am Ende in Fotos sichern.') : null);
    formHost.append(form);
    heim.focus();
  }

  // Wurftraining: nur Spieler + Datum
  function renderWurfForm(m) {
    const players = [...new Set(teamsList.flatMap((t) => (t.players || []).map((p) => p.name)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));
    const plist = h('datalist', { id: 'wurf-players' }, ...players.map((n) => h('option', { value: n })));
    const name = h('input', { type: 'text', list: 'wurf-players', placeholder: 'z. B. Max', value: localStorage.getItem('ps2:lastShooter') || '' });
    const datum = h('input', { type: 'date', value: new Date().toISOString().slice(0, 10) });
    const halle = h('input', { type: 'text', placeholder: 'optional' });
    const form = h('form', { class: 'card stack new-form', onSubmit: async (e) => {
      e.preventDefault();
      const N = name.value.trim() || 'Ich';
      try { localStorage.setItem('ps2:lastShooter', N); } catch { /* egal */ }
      try {
        const g = await store.db.create({ heim: N, gast: 'Wurftraining', datum: datum.value || null, halle: halle.value.trim() || null, progress: { mode: 'wurf' }, calibration: { wurf: { shots: [] } } });
        location.hash = m.route(g.id);
      } catch (err) { toast(err.message, 'err'); }
    } },
    plist,
    h('h2', {}, `${m.icon} ${m.title}`),
    h('div', { class: 'new-game' },
      h('label', { class: 'field' }, h('span', {}, 'Spieler'), name),
      h('label', { class: 'field' }, h('span', {}, 'Datum'), datum),
      h('label', { class: 'field' }, h('span', {}, 'Halle'), halle)),
    h('div', { class: 'row' },
      h('button', { class: 'btn primary', type: 'submit' }, 'Training starten'),
      h('button', { class: 'btn ghost', type: 'button', onClick: () => { picked = null; [...tiles.children].forEach((b) => b.setAttribute('aria-pressed', 'false')); clear(formHost); } }, 'Abbrechen')),
    h('p', { class: 'hint small' }, 'Tipp: Handy aufs Stativ, seitlich oder schräg hinter dir, Korb und du im Bild. Die KI läuft auf dem Handy – nichts wird hochgeladen.'));
    formHost.append(form);
    name.focus();
  }

  page.append(datalist, h('h1', { class: 'home-h' }, 'Was willst du machen?'), tiles, formHost);

  // ---------- Deine Spiele ----------
  const filterSel = h('div', { class: 'seg', role: 'tablist' });
  const list = h('div', { class: 'games' });
  let filter = 'all';
  const counts = { all: games.length };
  for (const g of games) { const md = g.progress?.mode || 'auto'; counts[md] = (counts[md] || 0) + 1; }
  function renderFilter() {
    clear(filterSel);
    for (const [k, label] of [['all', 'Alle'], ['kamera', 'Live'], ['video', 'Selbst gezählt'], ['auto', 'Automatisch'], ['wurf', 'Wurftraining']]) {
      if (k !== 'all' && !counts[k]) continue;
      filterSel.append(h('button', { 'aria-pressed': String(filter === k), onClick: () => { filter = k; renderFilter(); renderList(); } }, `${label}${counts[k] ? ` (${counts[k]})` : ''}`));
    }
  }
  function renderList() {
    clear(list);
    const shown = games.filter((g) => filter === 'all' || (g.progress?.mode || 'auto') === filter);
    if (!shown.length) { list.append(h('p', { class: 'muted' }, games.length ? 'Keine Spiele in dieser Auswahl.' : 'Noch keine Spiele. Oben einen Weg wählen.')); return; }
    for (const g of shown) list.append(card(g));
  }
  function card(g) {
    const p = g.progress || {};
    const md = MODES[p.mode] ? p.mode : 'auto';
    const open = MODES[md].route(g.id);
    const dot = (done, label) => h('span', { class: `step-dot${done ? ' done' : ''}` }, label);
    const del = h('button', { class: 'btn sm ghost danger', 'aria-label': `Spiel ${g.heim} – ${g.gast} löschen`, onClick: async (e) => {
      e.preventDefault(); e.stopPropagation();
      if (!confirm(`Spiel „${g.heim} – ${g.gast}“ wirklich löschen? Videos auf deinem Gerät bleiben.`)) return;
      try { await store.db.remove(g.id); games = games.filter((x) => x.id !== g.id); counts.all--; counts[md]--; renderFilter(); renderList(); toast('Gelöscht.', 'ok'); }
      catch (err) { toast(err.message, 'err'); }
    } }, 'Löschen');
    const score = p.live ? h('div', { class: 'card-score num' }, `${p.live.home} : ${p.live.away}`) : null;
    const steps = md === 'wurf'
      ? h('div', { class: 'steps' }, h('span', { class: `step-dot${p.shots?.att ? ' done' : ''}` }, p.shots?.att ? `${p.shots.made}/${p.shots.att} Treffer · ${Math.round((p.shots.made / p.shots.att) * 100)} %` : 'noch keine Würfe'))
      : md === 'auto'
      ? h('div', { class: 'steps' }, dot(p.video, 'Video'), dot(p.calib, 'Tafel'), dot(p.scan > 0, 'Scan'), dot(p.report, 'Bericht'), dot(p.events > 0, p.events ? `${p.events} Körbe` : 'Körbe'))
      : h('div', { class: 'steps' }, dot(p.events > 0, p.events ? `${p.events} Körbe` : 'noch keine Körbe'), dot(p.video, p.video ? 'Video' : 'kein Video'), dot(p.report, 'Bericht'));
    return h('div', { class: 'card game-card' },
      h('a', { class: 'gc-main', href: open },
        h('div', { class: 'row', style: { justifyContent: 'space-between' } },
          h('span', { class: 'muted small' }, [fmtDate(g.datum), g.halle].filter(Boolean).join(' · ') || 'Ohne Datum'),
          h('span', { class: `badge mode-${md}` }, MODE_BADGE[md])),
        h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('div', { class: 'teams' }, md === 'wurf' ? `🏀 ${g.heim}` : `${g.heim} – ${g.gast}`), score),
        steps),
      h('div', { class: 'gc-actions' },
        md === 'wurf' ? h('a', { class: 'btn sm', href: open }, '🏀 Weiter werfen') : null,
        md === 'wurf' ? null : md !== 'auto' ? h('a', { class: 'btn sm', href: open }, md === 'kamera' ? '🎥 Weiter filmen' : '✋ Weiter zählen') : h('a', { class: 'btn sm', href: open }, 'Öffnen'),
        md === 'wurf' ? null : h('a', { class: 'btn sm ghost', href: `#/spiel/${g.id}` }, 'Auswertung'),
        md === 'auto' ? h('a', { class: 'btn sm ghost', href: `#/zaehlen/${g.id}` }, '✋ Selbst zählen') : null,
        h('span', { class: 'spacer', style: { flex: 1 } }), del));
  }
  page.append(h('div', { class: 'row', style: { justifyContent: 'space-between', marginTop: '8px' } }, h('h2', {}, 'Deine Spiele'), filterSel), list);
  renderFilter(); renderList();
  return {};
}
