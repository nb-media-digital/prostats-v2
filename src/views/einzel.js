// Einzelspieler: eigenes Training (Wurftraining mit KI) und Spielerprofile mit allen Trainings und der Entwicklung.
//  #/einzel            Neues Training + alle Spieler + letzte Trainings
//  #/spieler/<name>    Profil: Quote gesamt, Verlauf je Training, Positionen, Wurfform, alle Trainings
import * as store from '../store.js';
import { h, clear, toast, fmtDate } from '../ui/dom.js';
import { shell } from './topbar.js';
import { MODES, modeTile, newTrainingForm, gameCard, emptyState, playerKey, playerHref, pct, canonicalName } from './games.js';
import { summarize } from '../core/shotlogic.js';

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

/** Kleine Balken: Quote der letzten Trainings. */
function spark(sessions, n = 8) {
  const last = sessions.filter((g) => g.progress?.shots?.att).slice(-n);
  if (!last.length) return h('div', { class: 'spark empty small muted' }, 'noch keine Würfe');
  return h('div', { class: 'spark', 'aria-label': 'Quote der letzten Trainings' },
    ...last.map((g) => { const q = pct(g.progress.shots.made, g.progress.shots.att); return h('span', { style: { height: `${Math.max(6, q)}%` }, title: `${fmtDate(g.datum)}: ${q} %` }); }));
}

export async function renderEinzel(root, session) {
  const page = shell(root, session, 'einzel');
  let games = [], teamsList = [];
  try { [games, teamsList] = await Promise.all([store.db.list(), store.teams.list().catch(() => [])]); } catch (err) { toast(err.message, 'err'); }
  const trainings = games.filter((g) => store.areaOf(g) === 'einzel');
  const players = groupPlayers(trainings);

  const formHost = h('div');
  const tiles = h('div', { class: 'mode-tiles three' });
  const pick = (key, btn) => {
    [...tiles.children].forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
    clear(formHost).append(newTrainingForm({ teamsList, games, onCancel: () => { [...tiles.children].forEach((b) => b.setAttribute('aria-pressed', 'false')); clear(formHost); } }));
  };
  tiles.append(modeTile('wurf', pick));
  tiles.append(h('div', { class: 'mode-tile soon', 'aria-disabled': 'true' },
    h('span', { class: 'mi' }, '📈'), h('span', { class: 'mt' }, 'Wurfkarte & Zonen'),
    h('span', { class: 'mx' }, 'Wo triffst du am besten? Wurfposition aus dem Skelett auf dem Halbfeld.'), h('span', { class: 'mtag' }, 'kommt bald')));

  const playerGrid = h('div', { class: 'games' }, ...players.map((p) => h('a', { class: 'card game-card player-card', href: playerHref(p.name) },
    h('div', { class: 'row', style: { gap: '12px' } },
      h('span', { class: 'avatar' }, p.name.split(/\s+/).map((x) => x[0]).join('').slice(0, 2).toUpperCase()),
      h('div', { style: { flex: 1, minWidth: 0 } }, h('div', { class: 'teams' }, p.name), h('div', { class: 'muted small' }, `${p.sessions.length} ${p.sessions.length === 1 ? 'Training' : 'Trainings'} · zuletzt ${fmtDate(p.last) || '–'}`)),
      h('div', { class: 'num pc-q' }, p.att ? `${pct(p.made, p.att)} %` : '–')),
    spark(p.sessions),
    h('div', { class: 'muted small' }, p.att ? `${p.made}/${p.att} Treffer gesamt` : 'Noch keine Würfe'))));

  const recent = trainings.slice().sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || '')).slice(0, 6);

  page.append(
    h('div', { class: 'area-head' }, h('div', { class: 'area-ico' }, '👤'), h('div', {}, h('h1', { class: 'home-h' }, 'Einzelspieler'), h('p', { class: 'muted' }, 'Dein eigenes Training. Jedes Training wird beim Spieler gespeichert – im Profil siehst du deine Entwicklung.'))),
    h('h2', {}, 'Neues Training'), tiles, formHost,
    h('h2', {}, `Spieler${players.length ? ` (${players.length})` : ''}`),
    players.length ? playerGrid : emptyState('👤', 'Noch keine Spieler', 'Starte oben ein Wurftraining. Der Spieler wird dabei automatisch angelegt.'));
  if (recent.length) {
    page.append(h('h2', {}, 'Letzte Trainings'), h('div', { class: 'games' }, ...recent.map((g) => gameCard(g, { onRemoved: () => location.reload() }))));
  }
  if (location.hash.includes('neu=')) pick('wurf', tiles.children[0]);
  return {};
}

export async function renderPlayer(root, session, rawName) {
  const page = shell(root, session, 'einzel');
  let name = decodeURIComponent(rawName || '').trim() || 'Ich';
  let games = [], teamsList = [];
  try { [games, teamsList] = await Promise.all([store.db.list(), store.teams.list().catch(() => [])]); } catch (err) { toast(err.message, 'err'); }
  const mine = games.filter((g) => store.areaOf(g) === 'einzel' && playerKey(g.heim) === playerKey(name));
  if (mine.length) name = canonicalName(mine.map((g) => g.heim));
  const back = h('a', { class: 'small muted', href: '#/einzel' }, '‹ Einzelspieler');
  if (!mine.length) {
    page.append(back, emptyState('👤', name, 'Für diesen Spieler gibt es noch kein Training.',
      h('a', { class: 'btn primary', href: '#/einzel?neu=wurf' }, '🏀 Wurftraining starten')));
    return {};
  }
  // Würfe aller Trainings laden (die Liste enthält nur die Kurzinfo)
  let full = [];
  try { full = await store.db.getMany(mine.map((g) => g.id)); } catch (err) { toast(err.message, 'err'); }
  const byId = new Map(full.map((g) => [g.id, g]));
  const sessions = mine.slice().sort((a, b) => (a.datum || '').localeCompare(b.datum || '') || (a.updated_at || '').localeCompare(b.updated_at || ''));
  const allShots = sessions.flatMap((g) => byId.get(g.id)?.calibration?.wurf?.shots || []);
  const sm = summarize(allShots);
  const team = teamsList.find((t) => (t.players || []).some((p) => playerKey(p.name) === playerKey(name)));
  const trikot = team?.players.find((p) => playerKey(p.name) === playerKey(name))?.nr;

  const kpi = (v, l) => h('div', { class: 'kpi' }, h('div', { class: 'num kpi-v' }, v), h('div', { class: 'small muted' }, l));
  const head = h('section', { class: 'card player-head' },
    h('div', { class: 'row', style: { gap: '14px' } },
      h('span', { class: 'avatar big' }, name.split(/\s+/).map((x) => x[0]).join('').slice(0, 2).toUpperCase()),
      h('div', {}, h('h1', { class: 'home-h' }, name), h('div', { class: 'muted small' }, [team ? `${team.name}${trikot !== undefined ? ` · #${trikot}` : ''}` : null, `${sessions.length} ${sessions.length === 1 ? 'Training' : 'Trainings'}`].filter(Boolean).join(' · ')))),
    h('div', { class: 'kpis' }, kpi(`${sm.pct} %`, 'Quote gesamt'), kpi(`${sm.made}/${sm.att}`, 'Treffer'), kpi(String(sm.best), 'beste Serie'), kpi(String(sessions.length), 'Trainings')));

  // Verlauf: Quote je Training
  const withShots = sessions.filter((g) => (byId.get(g.id)?.calibration?.wurf?.shots || []).length);
  const chart = h('div', { class: 'card' }, h('h3', {}, 'Entwicklung'),
    withShots.length ? h('div', { class: 'bars', role: 'img', 'aria-label': 'Quote je Training' },
      ...withShots.slice(-16).map((g) => {
        const s = summarize(byId.get(g.id).calibration.wurf.shots);
        return h('a', { class: 'bar', href: MODES.wurf.route(g.id), title: `${fmtDate(g.datum)}: ${s.made}/${s.att}` },
          h('span', { class: 'bar-v num' }, `${s.pct}%`), h('span', { class: 'bar-f', style: { height: `${Math.max(4, s.pct)}%` } }), h('span', { class: 'bar-l small muted' }, fmtDate(g.datum)?.slice(0, 5) || '–'));
      })) : h('p', { class: 'muted small' }, 'Noch keine Würfe gespeichert.'));

  // Positionen
  const zones = Object.entries(sm.zones).sort((a, b) => b[1].att - a[1].att);
  const zoneTbl = h('div', { class: 'card' }, h('h3', {}, 'Nach Position'),
    zones.length ? h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, h('th', {}, 'Position'), h('th', {}, 'Treffer'), h('th', {}, 'Quote'))),
      h('tbody', {}, ...zones.map(([z, v]) => h('tr', {}, h('td', {}, z), h('td', { class: 'num' }, `${v.made}/${v.att}`), h('td', { class: 'num' }, `${pct(v.made, v.att)} %`))))) : h('p', { class: 'muted small' }, '–'));

  // Wurfform
  const f = (v) => (typeof v === 'number' ? `${v}°` : '–');
  const formTbl = h('div', { class: 'card' }, h('h3', {}, 'Wurfform (KI-Skelett)'),
    h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'Treffer'), h('th', {}, 'Fehlwürfe'))),
      h('tbody', {},
        h('tr', {}, h('td', {}, 'Ellbogen beim Abwurf'), h('td', { class: 'num' }, f(sm.form.elbow.treffer)), h('td', { class: 'num' }, f(sm.form.elbow.fehl))),
        h('tr', {}, h('td', {}, 'Tiefste Kniebeuge'), h('td', { class: 'num' }, f(sm.form.knee.treffer)), h('td', { class: 'num' }, f(sm.form.knee.fehl))),
        h('tr', {}, h('td', {}, 'Abwurfwinkel'), h('td', { class: 'num' }, f(sm.form.angle.treffer)), h('td', { class: 'num' }, f(sm.form.angle.fehl))))),
    h('p', { class: 'small muted' }, 'Wichtig ist der Unterschied zwischen Treffern und Fehlwürfen. Werte sind Schätzungen aus dem Handyvideo.'));

  const formHost = h('div');
  const newBtn = h('button', { class: 'btn primary', onClick: () => { clear(formHost).append(newTrainingForm({ teamsList, games, presetName: name, onCancel: () => clear(formHost) })); } }, `🏀 Neues Training für ${name}`);

  page.append(back, head, h('div', { class: 'row' }, newBtn), formHost,
    h('div', { class: 'profile-grid' }, chart, zoneTbl, formTbl),
    h('h2', {}, 'Alle Trainings'),
    h('div', { class: 'games' }, ...sessions.slice().reverse().map((g) => gameCard(g, { inProfile: true, onRemoved: () => location.reload() }))));
  return {};
}
