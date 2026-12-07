// Gemeinsame Bausteine für Start, Team und Einzelspieler: die Wege (Modi), Formulare „neu anlegen“ und Karten.
// Dazu der Team-Bereich (#/team): neue Spiele + alle Spiele, gruppiert nach Mannschaft.
import * as store from '../store.js';
import { h, clear, toast, fmtDate } from '../ui/dom.js';
import { shell } from './topbar.js';
import { gameSetup, withBoard } from '../core/club.js';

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
    area: 'team', icon: '🤖', title: 'Spielvideo mit KI analysieren',
    text: 'Die KI liest die Anzeigetafel im Video – Stand, Uhr, Viertel, Fouls. Mit Spielbericht synchronisiert: wer, wann, Boxscore, Highlights.',
    need: 'Video mit Anzeigetafel, optional TeamSL-PDF', result: 'Spielverlauf, Körbe mit Namen, Boxscore', tag: 'am besten am PC', route: (id) => `#/spiel/${id}`,
  },
  wurf: {
    area: 'einzel', icon: '🏀', title: 'Wurftraining mit KI',
    text: 'Handy aufs Stativ, Ring setzen, werfen: Die KI erkennt Abwurf, Ball, Ring und Netz, zählt Treffer, schätzt die Entfernung und misst die Wurfform (Skelett).',
    need: 'Handy + Stativ, Korb und Werfer im Bild', result: 'Quote, Wurfart, Entfernung, Positionen, Wurfform', tag: 'Handy', route: (id) => `#/wurf/${id}`,
  },
};
export const MODE_BADGE = { kamera: 'Live gefilmt', video: 'Selbst gezählt', auto: 'KI-Analyse', wurf: 'Wurftraining' };
export const modeOf = (g) => (MODES[g.progress?.mode] ? g.progress.mode : 'auto');
export const playerKey = (name) => (name || 'Ich').trim().toLowerCase();
export const playerHref = (name) => `#/spieler/${encodeURIComponent((name || 'Ich').trim())}`;
export const trainingHref = (name) => `#/einzel/${encodeURIComponent((name || 'Ich').trim())}`;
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

/** Formular „neues Spiel“ (Team). ctx: { verein: { club, teams, halls, opps }, teamsList, games, onCancel }
 *  Mannschaft, Gegner und Halle kommen aus „Verein“: Kader, Farben und die Anzeigetafel der Halle werden übernommen. */
export function newGameForm(mode, ctx) {
  const m = MODES[mode];
  const { games = [] } = ctx;
  const V = ctx.verein || { club: null, teams: ctx.teamsList || [], halls: [], opps: [] };
  const OTHER = '__andere';
  // ---- Deine Mannschaft ----
  const lastTeam = localStorage.getItem('ps2:lastTeam');
  const teamSel = h('select', { 'aria-label': 'Deine Mannschaft' },
    ...V.teams.map((t) => h('option', { value: t.id, selected: t.id === lastTeam || (ctx.presetTeam && t.name === ctx.presetTeam) }, `${t.name}${t.jahrgang ? ` · Jg. ${t.jahrgang}` : ''}`)),
    h('option', { value: OTHER, selected: !V.teams.length }, V.teams.length ? 'Andere Mannschaft (eintippen)' : 'Mannschaft eintippen'));
  const teamText = h('input', { type: 'text', placeholder: 'z. B. TSV Peiting U16', value: ctx.presetTeam || localStorage.getItem('ps2:lastHome') || '' });
  // ---- Heim / Auswärts ----
  let side = 'home';
  const sideSeg = h('div', { class: 'seg side-seg', role: 'group', 'aria-label': 'Heim oder Auswärts' });
  // ---- Gegner ----
  const oppNames = [...new Set([...V.opps.map((o) => o.name), ...games.flatMap((g) => (store.areaOf(g) === 'team' ? [g.heim, g.gast] : []))].filter(Boolean))]
    .filter((n) => !V.teams.some((t) => t.name.toLowerCase() === n.toLowerCase())).sort((a, b) => a.localeCompare(b, 'de'));
  const oppList = h('datalist', { id: 'opp-names' }, ...oppNames.map((n) => h('option', { value: n })));
  const oppText = h('input', { type: 'text', list: 'opp-names', placeholder: 'Gegner, z. B. SC Beispiel' });
  const saveOpp = h('input', { type: 'checkbox' });
  const saveOppLbl = h('label', { class: 'row small muted', style: { gap: '6px' } }, saveOpp, 'Als Gegner im Verein speichern');
  // ---- Halle ----
  const hallSel = h('select', { 'aria-label': 'Halle' },
    h('option', { value: '' }, 'Ohne Halle'),
    ...V.halls.map((x) => h('option', { value: x.id }, `${x.name}${x.heim ? ' (Heim)' : ''}${x.board?.fields ? ' · Tafel ✓' : ''}`)),
    h('option', { value: OTHER }, 'Andere Halle (eintippen)'));
  const hallText = h('input', { type: 'text', placeholder: 'Halle' });
  const datum = h('input', { type: 'date', value: new Date().toISOString().slice(0, 10) });
  const note = h('div', { class: 'setup-note' });

  const findOpp = () => V.opps.find((o) => o.name.toLowerCase() === oppText.value.trim().toLowerCase()) || null;
  const curTeam = () => V.teams.find((t) => t.id === teamSel.value) || null;
  const curHall = () => V.halls.find((x) => x.id === hallSel.value) || null;
  function renderSide() {
    clear(sideSeg).append(...[['home', 'Heimspiel'], ['away', 'Auswärtsspiel']].map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(side === k), onClick: () => { side = k; pickHall(); renderSide(); update(); } }, l)));
  }
  function pickHall() {
    // Heimspiel → Heimhalle vorschlagen; auswärts → nichts vorschlagen (außer schon gewählt)
    const home = V.halls.find((x) => x.heim);
    if (side === 'home' && home && (!hallSel.value || hallSel.value === '')) hallSel.value = home.id;
    if (side === 'away' && home && hallSel.value === home.id) hallSel.value = '';
  }
  function update() {
    teamText.parentElement.style.display = teamSel.value === OTHER ? '' : 'none';
    hallText.parentElement.style.display = hallSel.value === OTHER ? '' : 'none';
    const o = findOpp();
    saveOppLbl.style.display = !o && oppText.value.trim() ? '' : 'none';
    const t = curTeam(), x = curHall();
    const bits = [];
    if (t) bits.push(t.players?.length ? `Kader ${t.name} (${t.players.length} Spieler) wird übernommen` : `${t.name} hat noch keinen Kader`);
    if (o) bits.push(o.mode === 'kader' ? `Gegner-Kader (${(o.players || []).length}) wird übernommen` : 'Gegner ohne gemerkten Kader');
    if (x) bits.push(mode === 'auto' ? (x.board?.fields ? `Anzeigetafel aus „${x.name}“ wird geladen` : `„${x.name}“ hat noch keine Tafel – nach dem Einrichten „In Halle speichern“`) : `Halle: ${x.name}`);
    note.textContent = bits.join(' · ');
  }
  teamSel.addEventListener('change', update); hallSel.addEventListener('change', update); oppText.addEventListener('input', update);

  const form = h('form', { class: 'card stack new-form', onSubmit: async (e) => {
    e.preventDefault();
    try {
      let team = curTeam();
      if (!team) team = { id: null, name: teamText.value.trim() || 'Heim', players: [] };
      let opp = findOpp();
      if (!opp && saveOpp.checked && oppText.value.trim()) opp = await store.opponents.save({ name: oppText.value.trim(), mode: 'frei', players: [] });
      const hall = curHall();
      const S = gameSetup({ club: V.club, team, opp, hall, side, oppName: oppText.value });
      if (!hall && hallSel.value === OTHER && hallText.value.trim()) S.halle = hallText.value.trim();
      try { localStorage.setItem('ps2:lastHome', team.name); if (team.id) localStorage.setItem('ps2:lastTeam', team.id); } catch { /* egal */ }
      const data = { heim: S.heim, gast: S.gast, datum: datum.value || null, halle: S.halle, progress: { mode } };
      let calibration = { setup: S.setup };
      if (mode === 'auto') calibration = withBoard(calibration, hall?.board || null);
      else {
        const settings = { homeName: S.heim, awayName: S.gast, ...(S.colors.home ? { homeColor: S.colors.home } : {}), ...(S.colors.away ? { awayColor: S.colors.away } : {}) };
        calibration.live = { source: mode, settings, rosters: S.rosters };
      }
      data.calibration = calibration;
      const g = await store.db.create(data);
      location.hash = m.route(g.id);
    } catch (err) { toast(err.message, 'err'); }
  } },
  oppList,
  h('h2', {}, `${m.icon} ${m.title}`),
  h('p', { class: 'hint small' }, `Ergebnis: ${m.result}.`),
  h('div', { class: 'new-game' },
    h('label', { class: 'field' }, h('span', {}, 'Deine Mannschaft'), teamSel),
    h('label', { class: 'field' }, h('span', {}, 'Mannschaft'), teamText),
    h('label', { class: 'field' }, h('span', {}, 'Gegner'), oppText, saveOppLbl),
    h('label', { class: 'field' }, h('span', {}, 'Datum'), datum),
    h('label', { class: 'field' }, h('span', {}, 'Halle'), hallSel),
    h('label', { class: 'field' }, h('span', {}, 'Name der Halle'), hallText)),
  sideSeg,
  note,
  h('div', { class: 'row' },
    h('button', { class: 'btn primary', type: 'submit' }, mode === 'kamera' ? 'Kamera starten' : mode === 'video' ? 'Video wählen & los' : 'Spiel anlegen'),
    h('button', { class: 'btn ghost', type: 'button', onClick: () => ctx.onCancel?.() }, 'Abbrechen')),
  V.teams.length ? null : h('p', { class: 'hint small' }, 'Tipp: Unter „Verein“ Mannschaften mit Kader, Hallen und Gegner anlegen – dann ist beim nächsten Spiel alles vorausgefüllt.'),
  mode === 'kamera' ? h('p', { class: 'hint small' }, 'Tipp: Handy quer aufs Stativ, Bildschirm bleibt an. Die Aufnahme bleibt auf dem Handy – am Ende in Fotos sichern.') : null);
  renderSide(); pickHall(); update();
  setTimeout(() => oppText.focus(), 0);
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
      isWurf ? (inProfile ? null : h('a', { class: 'btn sm ghost', href: trainingHref(g.heim) }, 'Entwicklung')) : h('a', { class: 'btn sm ghost', href: `#/spiel/${g.id}` }, 'Auswertung'),
      md === 'auto' ? h('a', { class: 'btn sm ghost', href: `#/zaehlen/${g.id}` }, '✋ Selbst zählen') : null,
      h('span', { class: 'spacer', style: { flex: 1 } }), del));
  return card;
}

// ===================== Team-Bereich =====================
export async function renderTeamArea(root, session) {
  const page = shell(root, session, 'team');
  let games = [], teamsList = [], verein = { club: null, teams: [], halls: [], opps: [] };
  try { [games, verein] = await Promise.all([store.db.list(), store.loadVerein()]); } catch (err) { toast(err.message, 'err'); }
  teamsList = verein.teams;
  games = games.filter((g) => store.areaOf(g) === 'team');
  const teamByName = (n) => teamsList.find((t) => t.name.toLowerCase() === (n || '').toLowerCase());

  // ---------- Neues Spiel ----------
  const formHost = h('div');
  const tiles = h('div', { class: 'mode-tiles three' });
  const pick = (key, btn) => {
    [...tiles.children].forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
    clear(formHost).append(newGameForm(key, { verein, teamsList, games, onCancel: () => { [...tiles.children].forEach((b) => b.setAttribute('aria-pressed', 'false')); clear(formHost); } }));
    formHost.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };
  const ORDER = ['auto', 'kamera', 'video'];   // KI zuerst
  for (const k of ORDER) tiles.append(modeTile(k, pick));

  // ---------- Mannschaften (Kurzübersicht) ----------
  const teamsRow = h('div', { class: 'team-chips' },
    ...teamsList.map((t) => h('a', { class: 'team-chip', href: '#/verein?tab=teams' }, h('span', { class: 'team-dot', style: { background: t.color } }), t.name, h('span', { class: 'muted small' }, ` · ${t.players.length} Spieler`))),
    h('a', { class: 'team-chip add', href: '#/verein?tab=teams' }, teamsList.length ? 'Verein & Mannschaften ›' : '+ Verein und erste Mannschaft anlegen'));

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
    for (const [k, label] of [['all', 'Alle'], ['kamera', 'Live gefilmt'], ['video', 'Selbst gezählt'], ['auto', 'KI-Analyse']]) {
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
    h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h2', {}, 'Mannschaften'), h('a', { class: 'btn sm ghost', href: '#/verein' }, 'Verein verwalten')),
    teamsRow,
    h('div', { class: 'row list-head' }, h('h2', {}, 'Deine Spiele'), h('span', { class: 'spacer' }), search),
    filterSel, list);
  renderFilter(); renderList();
  if (location.hash.includes('neu=')) { const k = location.hash.split('neu=')[1]; const btn = [...tiles.children][ORDER.indexOf(k)]; if (btn) pick(k, btn); }
  return {};
}

export function emptyState(icon, title, text, action = null) {
  return h('div', { class: 'empty-state' }, h('div', { class: 'es-ico' }, icon), h('h3', {}, title), h('p', { class: 'muted' }, text), action);
}
