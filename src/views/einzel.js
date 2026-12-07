// Bereich Einzelspieler – eigenes Wurftraining, klar getrennt vom Team.
//  #/einzel            Training: neues Training starten, Spieler, letzte Trainings
//  #/einzel/<name>     Entwicklung: Quote, Entfernung, Verlauf je Training, Positionen, Wurfarten, Wurfform, alle Trainings
import * as store from '../store.js';
import { h, clear, toast, fmtDate } from '../ui/dom.js';
import { shell } from './topbar.js';
import { MODES, gameCard, emptyState, playerKey, pct, canonicalName } from './games.js';
import { summarize } from '../core/shotlogic.js';

export const trainingHref = (name) => `#/einzel/${encodeURIComponent((name || 'Ich').trim())}`;
const KIND = { swish: 'Swish', ring: 'Ring rein', 'ring-raus': 'Ring raus', vorbei: 'vorbei', airball: 'Airball' };
const de1 = (v) => (typeof v === 'number' ? v.toFixed(1).replace('.', ',') : '–');
const ini = (n) => (n || '?').split(/\s+/).map((x) => x[0]).join('').slice(0, 2).toUpperCase();

/** Trainings nach Spieler gruppieren (Name ohne Groß/Klein-Unterschied). */
export function groupPlayers(trainings) {
  const map = new Map();
  for (const g of trainings) {
    const k = playerKey(g.heim);
    if (!map.has(k)) map.set(k, { name: (g.heim || 'Ich').trim(), sessions: [], made: 0, att: 0, last: '' });
    const p = map.get(k);
    p.sessions.push(g);
    p.made += g.progress?.shots?.made || 0;
    p.att += g.progress?.shots?.att || 0;
    if ((g.datum || '') > p.last) p.last = g.datum || '';
  }
  for (const p of map.values()) p.name = canonicalName(p.sessions.map((g) => g.heim));
  for (const p of map.values()) p.sessions.sort((a, b) => (a.datum || '').localeCompare(b.datum || '') || (a.updated_at || '').localeCompare(b.updated_at || ''));
  return [...map.values()].sort((a, b) => b.last.localeCompare(a.last) || a.name.localeCompare(b.name, 'de'));
}

/** Kurzinfo Wurftraining eines Spielers (für die Team-Spielerseite): { count, made, att } */
export function trainingSummary(games, name) {
  const mine = games.filter((g) => store.areaOf(g) === 'einzel' && playerKey(g.heim) === playerKey(name));
  return { count: mine.length, made: mine.reduce((t, g) => t + (g.progress?.shots?.made || 0), 0), att: mine.reduce((t, g) => t + (g.progress?.shots?.att || 0), 0) };
}

/** Neues Training: nur Spielername, ein Knopf. */
function startForm({ games, teamsList, preset = '' }) {
  const players = [...new Set([
    ...games.filter((g) => store.areaOf(g) === 'einzel').map((g) => g.heim),
    ...teamsList.flatMap((t) => (t.players || []).map((p) => p.name)),
  ].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));
  let last = '';
  try { last = localStorage.getItem('ps2:lastShooter') || ''; } catch { /* egal */ }
  const name = h('input', { type: 'text', list: 'ez-players', placeholder: 'Wer wirft?', value: preset || last, 'aria-label': 'Spieler' });
  const go = async (e) => {
    e?.preventDefault();
    const N = name.value.trim() || 'Ich';
    try { localStorage.setItem('ps2:lastShooter', N); } catch { /* egal */ }
    try {
      const g = await store.db.create({ heim: N, gast: 'Wurftraining', datum: new Date().toISOString().slice(0, 10), progress: { mode: 'wurf' }, calibration: { wurf: { shots: [] } } });
      location.hash = MODES.wurf.route(g.id);
    } catch (err) { toast(err.message, 'err'); }
  };
  return h('form', { class: 'ez-start', onSubmit: go },
    h('datalist', { id: 'ez-players' }, ...players.map((n) => h('option', { value: n }))),
    name, h('button', { class: 'btn primary big', type: 'submit' }, '🏀 Training starten'));
}

const tips = () => h('details', { class: 'ez-tips' }, h('summary', {}, 'So stellst du das Handy auf'),
  h('ol', {},
    h('li', {}, 'Handy auf ca. 1–1,5 m Höhe aufs Stativ, seitlich oder schräg hinter dir.'),
    h('li', {}, 'Ring im oberen Drittel, darüber etwas Platz. Du von Kopf bis Fuß im Bild.'),
    h('li', {}, 'Ring setzen: linken, dann rechten Ringrand antippen (halten = Lupe).'),
    h('li', {}, 'Körpergröße in den Einstellungen eintragen – dann stimmt die Entfernung.')));

// ---------- Training ----------
export async function renderEinzel(root, session) {
  const page = shell(root, session, 'training');
  let games = [], teamsList = [];
  try { [games, teamsList] = await Promise.all([store.db.list(), store.teams.list().catch(() => [])]); } catch (err) { toast(err.message, 'err'); }
  const trainings = games.filter((g) => store.areaOf(g) === 'einzel');
  const players = groupPlayers(trainings);
  const recent = trainings.slice().sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || '')).slice(0, 4);
  page.append(
    h('section', { class: 'dash-head' }, h('div', {}, h('div', { class: 'dash-eyebrow muted' }, 'Einzelspieler · eigenes Training'), h('h1', {}, 'Wurftraining'))),
    h('section', { class: 'ez-hero' },
      h('div', { class: 'ez-hero-t' }, h('h2', {}, 'Neues Training'), h('p', { class: 'muted small' }, 'Die KI zählt Treffer und Fehlwürfe, schätzt die Entfernung und misst deine Wurfform. Alles bleibt auf dem Handy.')),
      startForm({ games, teamsList }), tips()));
  if (players.length) {
    page.append(h('h2', { class: 'sec-h' }, players.length === 1 ? 'Dein Stand' : 'Spieler'),
      h('div', { class: 'pl-grid' }, ...players.map((p) => h('a', { class: 'card pl-card', href: trainingHref(p.name) },
        h('span', { class: 'pl-big' }, ini(p.name)),
        h('div', { style: { flex: 1, minWidth: 0 } }, h('div', { class: 'b' }, p.name), h('div', { class: 'small muted' }, `${p.sessions.length} ${p.sessions.length === 1 ? 'Training' : 'Trainings'} · zuletzt ${fmtDate(p.last) || '–'}`)),
        h('div', { class: 'pl-card-v' }, h('div', { class: 'num b' }, p.att ? `${pct(p.made, p.att)} %` : '–'), h('div', { class: 'small muted' }, 'Entwicklung ›'))))));
  }
  if (recent.length) page.append(h('h2', { class: 'sec-h' }, 'Letzte Trainings'), h('div', { class: 'games' }, ...recent.map((g) => gameCard(g, { onRemoved: () => location.reload() }))));
  else page.append(emptyState('🏀', 'Noch kein Training', 'Oben deinen Namen eintragen und „Training starten“ – nach dem ersten Training siehst du hier deine Entwicklung.'));
  return {};
}

// ---------- Entwicklung ----------
export async function renderEinzelPlayer(root, session, rawName) {
  const page = shell(root, session, 'entwicklung');
  let games = [], teamsList = [];
  try { [games, teamsList] = await Promise.all([store.db.list(), store.teams.list().catch(() => [])]); } catch (err) { toast(err.message, 'err'); }
  const trainings = games.filter((g) => store.areaOf(g) === 'einzel');
  const players = groupPlayers(trainings);
  let name = decodeURIComponent(rawName || '').trim();
  let p = players.find((x) => playerKey(x.name) === playerKey(name));
  if (!p && players.length) p = players[0];
  if (!p) {
    page.append(h('section', { class: 'dash-head' }, h('div', {}, h('div', { class: 'dash-eyebrow muted' }, 'Einzelspieler'), h('h1', {}, 'Entwicklung'))),
      emptyState('📈', 'Noch keine Trainings', 'Nach dem ersten Wurftraining siehst du hier Quote, Entfernung, Wurfform und deine Entwicklung.', h('a', { class: 'btn primary', href: '#/einzel' }, '🏀 Training starten')));
    return {};
  }
  name = p.name;
  try { localStorage.setItem('ps2:lastShooter', name); } catch { /* egal */ }
  let full = [];
  try { full = await store.db.getMany(p.sessions.map((g) => g.id)); } catch (err) { toast(err.message, 'err'); }
  const byId = new Map(full.map((g) => [g.id, g]));
  const sessions = p.sessions;
  const shotsOf = (g) => byId.get(g.id)?.calibration?.wurf?.shots || [];
  const all = sessions.flatMap(shotsOf);
  const sm = summarize(all);
  const dists = all.map((s) => s.dist).filter((d) => typeof d === 'number');
  const team = teamsList.find((t) => (t.players || []).some((x) => playerKey(x.name) === playerKey(name)));
  const sel = players.length > 1 ? h('select', { 'aria-label': 'Spieler wählen', onChange: (e) => { location.hash = trainingHref(e.target.value); } },
    ...players.map((x) => h('option', { value: x.name, selected: x === p }, x.name))) : null;

  const host = h('div', { class: 'dash' });
  host.append(
    h('section', { class: 'dash-head' },
      h('div', { class: 'row', style: { gap: '16px', flexWrap: 'nowrap', minWidth: 0 } },
        h('span', { class: 'pl-hero' }, ini(name)),
        h('div', { style: { minWidth: 0 } }, h('div', { class: 'dash-eyebrow muted' }, 'Einzelspieler · Entwicklung'), h('h1', {}, name),
          h('div', { class: 'row', style: { gap: '8px', marginTop: '6px' } }, h('span', { class: 'chip' }, `${sessions.length} ${sessions.length === 1 ? 'Training' : 'Trainings'}`),
            team ? h('a', { class: 'chip', href: `#/spieler/${encodeURIComponent(name)}` }, `Team: ${team.name} ›`) : null))),
      h('div', { class: 'row' }, sel, h('a', { class: 'btn primary', href: '#/einzel', onClick: () => { try { localStorage.setItem('ps2:lastShooter', name); } catch { /* egal */ } } }, '🏀 Neues Training'))));

  if (!all.length) {
    host.append(emptyState('🏀', 'Noch keine Würfe', 'Die Trainings haben noch keine Würfe. Starte ein Training oder öffne eins unten.'));
  } else {
    const kpi = (l, v, s) => h('div', { class: 'card kpi-tile' }, h('div', { class: 'small muted' }, l), h('div', { class: 'kv num' }, v), h('div', { class: 'small muted num' }, s));
    host.append(h('section', { class: 'kpi-row' },
      kpi('Quote', `${sm.pct} %`, `${sm.made}/${sm.att} Treffer`),
      kpi('Beste Serie', String(sm.best), 'Treffer in Folge'),
      kpi('Entfernung Ø', dists.length ? `${de1(dists.reduce((a, b) => a + b, 0) / dists.length)} m` : '–', dists.length ? `${de1(Math.min(...dists))}–${de1(Math.max(...dists))} m` : 'Körpergröße eintragen'),
      kpi('Swish', sm.kinds?.swish ? String(sm.kinds.swish) : '–', sm.kinds?.swish ? `${Math.round((100 * sm.kinds.swish) / Math.max(1, sm.made))} % der Treffer` : 'Treffer ohne Ring')));

    // Entwicklung je Training
    const withShots = sessions.filter((g) => shotsOf(g).length);
    const chart = h('div', { class: 'card' }, h('h2', {}, 'Quote je Training'), h('div', { class: 'small muted' }, `${withShots.length} Trainings mit Würfen`),
      h('div', { class: 'ppg-bars' }, ...withShots.slice(-12).map((g, i, arr) => {
        const s = summarize(shotsOf(g));
        return h('a', { href: MODES.wurf.route(g.id), title: `${fmtDate(g.datum)}: ${s.made}/${s.att}` }, h('span', { class: 'small num b' }, `${s.pct}%`), h('div', { class: i === arr.length - 1 ? 'on' : '', style: { height: `${Math.max(4, s.pct * 0.8)}%` } }));
      })),
      h('div', { class: 'ppg-lbls small dim' }, ...withShots.slice(-12).map((g) => h('span', {}, fmtDate(g.datum)?.slice(0, 5) || '–'))));
    // Wurfform
    const f = (v) => (typeof v === 'number' ? `${v}°` : '–');
    const row = (l, k, tip) => (sm.form[k] ? h('div', { class: 'zr ez-zr' }, h('span', { class: 'zr-n' }, h('span', {}, l, tip ? h('div', { class: 'small dim' }, tip) : null)), h('span', { class: 'num b' }, f(sm.form[k].treffer)), h('span', { class: 'num muted' }, f(sm.form[k].fehl))) : null);
    const form = h('div', { class: 'card zones-card' }, h('h2', {}, 'Wurfform'), h('div', { class: 'small muted' }, 'Treffer gegenüber Fehlwürfen – der Unterschied zeigt den Fehler'),
      h('div', { class: 'zr ez-zr zr-h small dim' }, h('span', { class: 'zr-n' }, ''), h('span', {}, 'Treffer'), h('span', {}, 'daneben')),
      row('Ellbogen beim Abwurf', 'elbow', '180° = gestreckt'), row('Tiefste Kniebeuge', 'knee', 'kleiner = tiefer'), row('Abwurfwinkel', 'angle', 'Richtwert 45–55°'), row('Eintrittswinkel am Ring', 'entry', 'steiler = mehr Platz'),
      h('div', { class: 'small dim', style: { marginTop: 'auto', paddingTop: '10px' } }, 'Schätzungen aus dem Handyvideo (Skelett).'));
    host.append(h('section', { class: 'dash-row ez-r1' }, chart, form));

    // Positionen und Wurfarten
    const zones = Object.entries(sm.zones).sort((a, b) => b[1].att - a[1].att);
    const zoneCard = h('div', { class: 'card zones-card' }, h('h2', {}, 'Nach Position'), h('div', { class: 'small muted' }, 'Position „Auto“ = aus der Entfernung'),
      h('div', { class: 'zr ez-zr zr-h small dim' }, h('span', { class: 'zr-n' }, 'Position'), h('span', {}, 'Treffer'), h('span', {}, 'Quote')),
      ...zones.map(([z, v]) => h('div', { class: 'zr ez-zr' }, h('span', { class: 'zr-n' }, z), h('span', { class: 'num muted' }, `${v.made}/${v.att}`), h('span', { class: 'num b' }, `${pct(v.made, v.att)} %`))));
    const kinds = Object.entries(sm.kinds || {}).sort((a, b) => b[1] - a[1]);
    const kTotal = kinds.reduce((t, [, n]) => t + n, 0);
    const kindCard = h('div', { class: 'card' }, h('h2', {}, 'Wie die Würfe enden'), h('div', { class: 'small muted' }, 'von der KI erkannt'),
      kinds.length ? h('div', { class: 'src-list', style: { marginTop: '14px' } }, ...kinds.map(([k, n]) => h('div', {},
        h('span', { style: { flex: 1 } }, KIND[k] || k), h('div', { class: 'min-bar', style: { flex: 2 } }, h('span', { style: { width: `${(n / kTotal) * 100}%` } })), h('span', { class: 'num b', style: { width: '36px', textAlign: 'right' } }, String(n)))))
        : h('p', { class: 'small muted' }, 'Kommt mit den nächsten Trainings (neue Erkennung).'));
    host.append(h('section', { class: 'dash-row ez-r2' }, zoneCard, kindCard));
  }

  // Alle Trainings (erst 4, dann alle)
  const list = sessions.slice().reverse();
  const grid = h('div', { class: 'games' });
  const showAll = (n) => { clear(grid).append(...list.slice(0, n).map((g) => gameCard(g, { inProfile: true, onRemoved: () => location.reload() }))); };
  showAll(4);
  host.append(h('h2', { class: 'sec-h' }, `Alle Trainings (${list.length})`), grid,
    list.length > 4 ? h('button', { class: 'btn ghost', onClick: (e) => { showAll(list.length); e.target.remove(); } }, `Alle ${list.length} zeigen`) : null);
  page.append(host);
  return {};
}
