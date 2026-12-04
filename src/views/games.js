// Gemeinsame Bausteine für Start, Team und Einzelspieler: die Wege (Modi), Formulare „neu anlegen“ und Karten.
// Dazu der Team-Bereich (#/team): neue Spiele + alle Spiele, gruppiert nach Mannschaft.
import * as store from '../store.js';
import { h, clear, toast, fmtDate } from '../ui/dom.js';
import { shell } from './topbar.js';

/** Alle Wege. area: in welchem Bereich sie stehen. need: was man braucht. result: was am Ende herauskommt. */
export const MODES = {
  kamera: {
    area: 'team', icon: '🎥', title: 'Spiel live filmen & mitzählen',
    text: 'Handy aufs Stativ, Spiel filmen, Punkte per Knopf. Der Spielstand wird ins Video eingeblendet.',
    need: 'Handy + Stativ', result: 'Video mit Spielstand, Körbe, Statistik', tag: 'Handy', route: (id) => `#/live/${id}`,
  },
  video: {
    area: 'team', icon: '✋', title: 'Spielvideo anschauen & eintragen',
    text: 'Fertiges Spielvideo abspielen und Punkte, Fouls, Viertel selbst antippen – jede Aktion mit Videozeit.',
    need: 'Spielvideo auf dem Gerät', result: 'Körbe mit Videozeit, Statistik, Highlights', tag: 'Handy & PC', route: (id) => `#/zaehlen/${id}`,
  },
  auto: {
    area: 'team', icon: '🤖', title: 'Spielvideo automatisch auswerten',
    text: 'Die App liest die Anzeigetafel im Video. Mit Spielbericht oder Play-by-Play: wer, wann, Boxscore, Highlights.',
    need: 'Video mit Anzeigetafel, optional TeamSL-PDF', result: 'Spielverlauf, Körbe mit Namen, Boxscore', tag: 'am besten am PC', route: (id) => `#/spiel/${id}`,
  },
  wurf: {
    area: 'einzel', icon: '🏀', title: 'Wurftraining mit KI',
    text: 'Handy aufs Stativ, werfen: Die KI erkennt Ball und Korb, zählt Treffer und misst deine Wurfform (Skelett).',
    need: 'Handy + Stativ, Korb im Bild', result: 'Quote, Serien, Positionen, Wurfform', tag: 'Handy', route: (id) => `#/wurf/${id}`,
  },
};
export const MODE_BADGE = { kamera: 'Live gefilmt', video: 'Selbst gezählt', auto: 'Automatisch', wurf: 'Wurftraining' };
export const modeOf = (g) => (MODES[g.progress?.mode] ? g.progress.mode : 'auto');
export const playerKey = (name) => (name || 'Ich').trim().toLowerCase();
export const playerHref = (name) => `#/spieler/${encodeURIComponent((name || 'Ich').trim())}`;
export const pct = (m, a) => (a ? Math.round((m / a) * 100) : 0);
/** Anzeigename eines Spielers aus allen Schreibweisen: die häufigste, bei Gleichstand die mit Großbuchstaben. */
export function canonicalName(names) {
  const c = new Map();
  for (const n of names) { const t = (n || 'Ich').trim(); c.set(t, (c.get(t) || 0) + 1); }
  return [...c.entries()].sort((a, b) => b[1] - a[1] || (/[A-ZÄÖÜ]/.test(b[0]) ? 1 : 0) - (/[A-ZÄÖÜ]/.test(a[0]) ? 1 : 0))[0]?.[0] || 'Ich';
}

/** Kachel für einen Weg (Start, Team, Einzelspieler). */
export function modeTile(key, onPick) {
  const m = MODES[key];
  return h('button', { class: 'mode-tile', 'aria-pressed': 'false', onClick: (e) => onPick(key, e.currentTarget) },
    h('span', { class: 'mi' }, m.icon), h('span', { class: 'mt' }, m.title), h('span', { class: 'mx' }, m.text),
    h('span', { class: 'mneed' }, h('b', {}, 'Du brauchst: '), m.need),
    h('span', { class: 'mtag' }, m.tag));
}

/** Formular „neues Spiel“ (Team). ctx: { teamsList, games, onCancel } */
export function newGameForm(mode, ctx) {
  const m = MODES[mode];
  const { teamsList = [], games = [] } = ctx;
  const teamNames = [...new Set([...teamsList.map((t) => t.name), ...games.flatMap((g) => (store.areaOf(g) === 'team' ? [g.heim, g.gast] : []))].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));
  const teamByName = (n) => teamsList.find((t) => t.name.toLowerCase() === n.toLowerCase());
  const datalist = h('datalist', { id: 'team-names' }, ...teamNames.map((n) => h('option', { value: n })));
  const heim = h('input', { type: 'text', list: 'team-names', placeholder: 'z. B. TSV Peiting U16', value: ctx.presetTeam || localStorage.getItem('ps2:lastHome') || '' });
  const gast = h('input', { type: 'text', list: 'team-names', placeholder: 'Gegner' });
  const datum = h('input', { type: 'date', value: new Date().toISOString().slice(0, 10) });
  const halle = h('input', { type: 'text', placeholder: 'optional' });
  const form = h('form', { class: 'card stack new-form', onSubmit: async (e) => {
    e.preventDefault();
    const H = heim.value.trim() || 'Heim', G = gast.value.trim() || 'Gast';
    try { localStorage.setItem('ps2:lastHome', H); } catch { /* egal */ }
    try {
      const data = { heim: H, gast: G, datum: datum.value || null, halle: halle.value.trim() || null, progress: { mode } };
      if (mode !== 'auto') {
        // Kader und Farben aus „Mannschaften“ übernehmen (falls angelegt)
        const th = teamByName(H), tg = teamByName(G);
        const settings = { homeName: H, awayName: G, ...(th ? { homeColor: th.color } : {}), ...(tg ? { awayColor: tg.color } : {}) };
        const rosters = { home: th ? th.players.map((p) => ({ ...p })) : [], away: tg ? tg.players.map((p) => ({ ...p })) : [] };
        data.calibration = { live: { source: mode, settings, rosters } };
      }
      const g = await store.db.create(data);
      location.hash = m.route(g.id);
    } catch (err) { toast(err.message, 'err'); }
  } },
  datalist,
  h('h2', {}, `${m.icon} ${m.title}`),
  h('p', { class: 'hint small' }, `Ergebnis: ${m.result}.`),
  h('div', { class: 'new-game' },
    h('label', { class: 'field' }, h('span', {}, 'Heim (deine Mannschaft oder links auf der Tafel)'), heim),
    h('label', { class: 'field' }, h('span', {}, 'Gast'), gast),
    h('label', { class: 'field' }, h('span', {}, 'Datum'), datum),
    h('label', { class: 'field' }, h('span', {}, 'Halle'), halle)),
  h('div', { class: 'row' },
    h('button', { class: 'btn primary', type: 'submit' }, mode === 'kamera' ? 'Kamera starten' : mode === 'video' ? 'Video wählen & los' : 'Spiel anlegen'),
    h('button', { class: 'btn ghost', type: 'button', onClick: () => ctx.onCancel?.() }, 'Abbrechen')),
  teamsList.length ? null : h('p', { class: 'hint small' }, 'Tipp: Unter „Mannschaften“ den Kader anlegen – dann kannst du beim Zählen den Spieler antippen.'),
  mode === 'kamera' ? h('p', { class: 'hint small' }, 'Tipp: Handy quer aufs Stativ, Bildschirm bleibt an. Die Aufnahme bleibt auf dem Handy – am Ende in Fotos sichern.') : null);
  setTimeout(() => heim.focus(), 0);
  return form;
}

/** Formular „neues Wurftraining“ (Einzelspieler). ctx: { teamsList, games, presetName, onCancel } */
export function newTrainingForm(ctx) {
  const m = MODES.wurf;
  const { teamsList = [], games = [] } = ctx;
  const players = [...new Set([
    ...games.filter((g) => store.areaOf(g) === 'einzel').map((g) => g.heim),
    ...teamsList.flatMap((t) => (t.players || []).map((p) => p.name)),
  ].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));
  const plist = h('datalist', { id: 'wurf-players' }, ...players.map((n) => h('option', { value: n })));
  const name = h('input', { type: 'text', list: 'wurf-players', placeholder: 'z. B. Max', value: ctx.presetName || localStorage.getItem('ps2:lastShooter') || '' });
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
  h('p', { class: 'hint small' }, 'Jedes Training wird beim Spieler gespeichert – im Spielerprofil siehst du alle Trainings und deine Entwicklung.'),
  h('div', { class: 'new-game' },
    h('label', { class: 'field' }, h('span', {}, 'Spieler'), name),
    h('label', { class: 'field' }, h('span', {}, 'Datum'), datum),
    h('label', { class: 'field' }, h('span', {}, 'Halle'), halle)),
  h('div', { class: 'row' },
    h('button', { class: 'btn primary', type: 'submit' }, 'Training starten'),
    h('button', { class: 'btn ghost', type: 'button', onClick: () => ctx.onCancel?.() }, 'Abbrechen')),
  h('p', { class: 'hint small' }, 'Tipp: Handy aufs Stativ, seitlich oder schräg hinter dir, Korb und du im Bild. Die KI läuft auf dem Handy – nichts wird hochgeladen.'));
  setTimeout(() => name.focus(), 0);
  return form;
}

/** Karte für einen Eintrag (Spiel oder Training). onRemoved(g) nach dem Löschen. */
export function gameCard(g, { onRemoved, compact = false, inProfile = false } = {}) {
  const p = g.progress || {};
  const md = modeOf(g);
  const open = MODES[md].route(g.id);
  const isWurf = md === 'wurf';
  const dot = (done, label) => h('span', { class: `step-dot${done ? ' done' : ''}` }, label);
  const title = isWurf ? `🏀 ${g.heim}` : `${g.heim} – ${g.gast}`;
  const del = h('button', { class: 'btn sm ghost danger', 'aria-label': `${isWurf ? 'Training' : 'Spiel'} ${title} löschen`, onClick: async (e) => {
    e.preventDefault(); e.stopPropagation();
    if (!confirm(`${isWurf ? 'Training' : 'Spiel'} „${title.replace('🏀 ', '')}“ (${fmtDate(g.datum) || 'ohne Datum'}) wirklich löschen? Videos auf deinem Gerät bleiben.`)) return;
    try { await store.db.remove(g.id); toast('Gelöscht.', 'ok'); onRemoved?.(g); }
    catch (err) { toast(err.message, 'err'); }
  } }, 'Löschen');
  const score = p.live ? h('div', { class: 'card-score num' }, `${p.live.home} : ${p.live.away}`) : null;
  const steps = isWurf
    ? h('div', { class: 'steps' }, dot(p.shots?.att, p.shots?.att ? `${p.shots.made}/${p.shots.att} Treffer · ${pct(p.shots.made, p.shots.att)} %` : 'noch keine Würfe'))
    : md === 'auto'
      ? h('div', { class: 'steps' }, dot(p.video, 'Video'), dot(p.calib, 'Tafel'), dot(p.scan > 0, 'Scan'), dot(p.report, 'Bericht'), dot(p.events > 0, p.events ? `${p.events} Körbe` : 'Körbe'))
      : h('div', { class: 'steps' }, dot(p.events > 0, p.events ? `${p.events} Körbe` : 'noch keine Körbe'), dot(p.video, p.video ? 'Video' : 'kein Video'), dot(p.report, 'Bericht'));
  const card = h('div', { class: `card game-card${compact ? ' compact' : ''}` },
    h('a', { class: 'gc-main', href: open },
      h('div', { class: 'row', style: { justifyContent: 'space-between' } },
        h('span', { class: 'muted small' }, [fmtDate(g.datum), g.halle].filter(Boolean).join(' · ') || 'Ohne Datum'),
        h('span', { class: `badge mode-${md}` }, MODE_BADGE[md])),
      h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('div', { class: 'teams' }, title), score),
      steps),
    compact ? null : h('div', { class: 'gc-actions' },
      isWurf ? h('a', { class: 'btn sm', href: open }, '🏀 Weiter werfen') : md !== 'auto' ? h('a', { class: 'btn sm', href: open }, md === 'kamera' ? '🎥 Weiter filmen' : '✋ Weiter zählen') : h('a', { class: 'btn sm', href: open }, 'Öffnen'),
      isWurf ? (inProfile ? null : h('a', { class: 'btn sm ghost', href: playerHref(g.heim) }, 'Spielerprofil')) : h('a', { class: 'btn sm ghost', href: `#/spiel/${g.id}` }, 'Auswertung'),
      md === 'auto' ? h('a', { class: 'btn sm ghost', href: `#/zaehlen/${g.id}` }, '✋ Selbst zählen') : null,
      h('span', { class: 'spacer', style: { flex: 1 } }), del));
  return card;
}

// ===================== Team-Bereich =====================
export async function renderTeamArea(root, session) {
  const page = shell(root, session, 'team');
  let games = [], teamsList = [];
  try { [games, teamsList] = await Promise.all([store.db.list(), store.teams.list().catch(() => [])]); } catch (err) { toast(err.message, 'err'); }
  games = games.filter((g) => store.areaOf(g) === 'team');
  const teamByName = (n) => teamsList.find((t) => t.name.toLowerCase() === (n || '').toLowerCase());

  // ---------- Neues Spiel ----------
  const formHost = h('div');
  const tiles = h('div', { class: 'mode-tiles three' });
  const pick = (key, btn) => {
    [...tiles.children].forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
    clear(formHost).append(newGameForm(key, { teamsList, games, onCancel: () => { [...tiles.children].forEach((b) => b.setAttribute('aria-pressed', 'false')); clear(formHost); } }));
    formHost.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };
  for (const k of ['kamera', 'video', 'auto']) tiles.append(modeTile(k, pick));

  // ---------- Mannschaften (Kurzübersicht) ----------
  const teamsRow = h('div', { class: 'team-chips' },
    ...teamsList.map((t) => h('a', { class: 'team-chip', href: '#/teams' }, h('span', { class: 'team-dot', style: { background: t.color } }), t.name, h('span', { class: 'muted small' }, ` · ${t.players.length} Spieler`))),
    h('a', { class: 'team-chip add', href: '#/teams' }, teamsList.length ? 'Mannschaften bearbeiten ›' : '+ Erste Mannschaft mit Kader anlegen'));

  // ---------- Spiele, gruppiert nach Mannschaft ----------
  const search = h('input', { type: 'search', placeholder: 'Suchen: Gegner, Halle …', 'aria-label': 'Spiele durchsuchen' });
  const filterSel = h('div', { class: 'seg', role: 'tablist', 'aria-label': 'Art' });
  const list = h('div', { class: 'groups' });
  let filter = 'all';
  // Eigene Mannschaft eines Spiels: die Seite, die unter „Mannschaften“ angelegt ist, sonst Heim
  const ownTeam = (g) => (teamByName(g.heim) ? g.heim : teamByName(g.gast) ? g.gast : g.heim || 'Ohne Mannschaft');
  function renderFilter() {
    clear(filterSel);
    const counts = { all: games.length };
    for (const g of games) counts[modeOf(g)] = (counts[modeOf(g)] || 0) + 1;
    for (const [k, label] of [['all', 'Alle'], ['kamera', 'Live gefilmt'], ['video', 'Selbst gezählt'], ['auto', 'Automatisch']]) {
      if (k !== 'all' && !counts[k]) continue;
      filterSel.append(h('button', { 'aria-pressed': String(filter === k), onClick: () => { filter = k; renderFilter(); renderList(); } }, `${label} (${counts[k] || 0})`));
    }
  }
  function renderList() {
    clear(list);
    const s = search.value.trim().toLowerCase();
    const shown = games.filter((g) => (filter === 'all' || modeOf(g) === filter)
      && (!s || [g.heim, g.gast, g.halle, fmtDate(g.datum)].some((x) => (x || '').toLowerCase().includes(s))));
    if (!games.length) { list.append(emptyState('👥', 'Noch keine Spiele', 'Wähle oben einen Weg und leg dein erstes Spiel an. Alles wird hier nach Mannschaft sortiert gespeichert.')); return; }
    if (!shown.length) { list.append(h('p', { class: 'muted' }, 'Keine Spiele zu dieser Auswahl.')); return; }
    const groups = new Map();
    for (const g of shown) { const k = ownTeam(g); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(g); }
    const sorted = [...groups.entries()].sort((a, b) => (b[1][0].datum || '').localeCompare(a[1][0].datum || ''));
    for (const [name, gs] of sorted) {
      const t = teamByName(name);
      list.append(h('section', { class: 'group' },
        h('div', { class: 'group-head' }, t ? h('span', { class: 'team-dot', style: { background: t.color } }) : null, h('h3', {}, name), h('span', { class: 'muted small' }, `${gs.length} ${gs.length === 1 ? 'Spiel' : 'Spiele'}`)),
        h('div', { class: 'games' }, ...gs.map((g) => gameCard(g, { onRemoved: (x) => { games = games.filter((y) => y.id !== x.id); renderFilter(); renderList(); } })))));
    }
  }
  search.addEventListener('input', renderList);

  page.append(
    h('div', { class: 'area-head' }, h('div', { class: 'area-ico' }, '👥'), h('div', {}, h('h1', { class: 'home-h' }, 'Team'), h('p', { class: 'muted' }, 'Spiele erfassen und auswerten – live, am Video oder automatisch über die Anzeigetafel.'))),
    h('h2', {}, 'Neues Spiel'), tiles, formHost,
    h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h2', {}, 'Mannschaften'), h('a', { class: 'btn sm ghost', href: '#/teams' }, 'Verwalten')),
    teamsRow,
    h('div', { class: 'row list-head' }, h('h2', {}, 'Deine Spiele'), h('span', { class: 'spacer' }), search),
    filterSel, list);
  renderFilter(); renderList();
  if (location.hash.includes('neu=')) { const k = location.hash.split('neu=')[1]; const btn = [...tiles.children][['kamera', 'video', 'auto'].indexOf(k)]; if (btn) pick(k, btn); }
  return {};
}

export function emptyState(icon, title, text, action = null) {
  return h('div', { class: 'empty-state' }, h('div', { class: 'es-ico' }, icon), h('h3', {}, title), h('p', { class: 'muted' }, text), action);
}
