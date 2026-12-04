// Start: zwei Bereiche (Team / Einzelspieler), zuletzt bearbeitet, beim ersten Besuch eine kurze Einführung.
import * as store from '../store.js';
import { h, toast } from '../ui/dom.js';
import { shell } from './topbar.js';
import { gameCard, emptyState, pct } from './games.js';

const INTRO_KEY = 'ps2:intro-done';

export async function renderHome(root, session) {
  const page = shell(root, session, 'start');
  let games = [], teamsList = [];
  try { [games, teamsList] = await Promise.all([store.db.list(), store.teams.list().catch(() => [])]); } catch (err) { toast(err.message, 'err'); }
  const team = games.filter((g) => store.areaOf(g) === 'team');
  const einzel = games.filter((g) => store.areaOf(g) === 'einzel');
  const players = new Set(einzel.map((g) => (g.heim || 'Ich').trim().toLowerCase()));
  const shots = einzel.reduce((a, g) => ({ m: a.m + (g.progress?.shots?.made || 0), a: a.a + (g.progress?.shots?.att || 0) }), { m: 0, a: 0 });

  // ---------- Einführung (nur beim ersten Besuch, später über „Hilfe“) ----------
  let introDone = false;
  try { introDone = localStorage.getItem(INTRO_KEY) === '1'; } catch { /* egal */ }
  const intro = h('section', { class: 'card intro' },
    h('h2', {}, 'Willkommen bei ProStats 👋'),
    h('p', { class: 'muted' }, 'Basketball-Statistik aus deinen Videos – ohne Stat-Crew, ohne Kosten. So funktioniert’s:'),
    h('ol', { class: 'intro-steps' },
      h('li', {}, h('b', {}, 'Bereich wählen: '), 'Team für Spiele deiner Mannschaft, Einzelspieler für dein eigenes Training.'),
      h('li', {}, h('b', {}, 'Filmen oder Video wählen: '), 'Handy aufs Stativ oder ein fertiges Video. Videos bleiben immer auf deinem Gerät.'),
      h('li', {}, h('b', {}, 'Auswerten: '), 'Statistik, Körbe mit Videozeit, Highlights, Wurfquote. Gespeichert wird alles in deinem Konto, sortiert nach Mannschaft bzw. Spieler.')),
    h('div', { class: 'row' },
      h('button', { class: 'btn primary', onClick: () => { try { localStorage.setItem(INTRO_KEY, '1'); } catch { /* egal */ } intro.remove(); } }, 'Verstanden'),
      h('a', { class: 'btn ghost', href: '#/hilfe' }, 'Mehr in der Hilfe')));

  // ---------- Zwei Bereiche ----------
  const areaCard = (href, icon, title, text, stats, actions) => h('section', { class: 'card area-card' },
    h('a', { class: 'area-main', href },
      h('div', { class: 'area-ico' }, icon),
      h('div', {}, h('h2', {}, title), h('p', { class: 'muted' }, text)),
      h('span', { class: 'area-go', 'aria-hidden': 'true' }, '›')),
    h('div', { class: 'area-stats' }, ...stats.map(([v, l]) => h('div', {}, h('div', { class: 'num as-v' }, v), h('div', { class: 'small muted' }, l)))),
    h('div', { class: 'row' }, ...actions));

  const areas = h('div', { class: 'areas' },
    areaCard('#/team', '👥', 'Team', 'Spiele deiner Mannschaft: live filmen und mitzählen, Video eintragen oder automatisch über die Anzeigetafel auswerten.',
      [[String(team.length), team.length === 1 ? 'Spiel' : 'Spiele'], [String(teamsList.length), teamsList.length === 1 ? 'Mannschaft' : 'Mannschaften']],
      [h('a', { class: 'btn primary sm', href: '#/team?neu=kamera' }, '🎥 Spiel filmen'), h('a', { class: 'btn sm', href: '#/team' }, 'Alle Spiele'), h('a', { class: 'btn sm ghost', href: '#/teams' }, 'Kader')]),
    areaCard('#/einzel', '👤', 'Einzelspieler', 'Dein eigenes Training: Wurftraining mit KI, Quote, Wurfform und deine Entwicklung im Spielerprofil.',
      [[String(einzel.length), einzel.length === 1 ? 'Training' : 'Trainings'], [String(players.size), players.size === 1 ? 'Spieler' : 'Spieler'], [shots.a ? `${pct(shots.m, shots.a)} %` : '–', 'Quote gesamt']],
      [h('a', { class: 'btn primary sm', href: '#/einzel?neu=wurf' }, '🏀 Wurftraining'), h('a', { class: 'btn sm', href: '#/einzel' }, 'Spieler & Trainings')]));

  // ---------- Zuletzt ----------
  const recent = games.slice().sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || '')).slice(0, 4);
  const recentHost = h('div', { class: 'games' }, ...recent.map((g) => gameCard(g, { compact: true })));

  page.append(introDone ? null : intro, h('h1', { class: 'home-h' }, 'Was willst du machen?'), areas);
  if (recent.length) page.append(h('h2', {}, 'Zuletzt bearbeitet'), recentHost);
  else page.append(emptyState('🏀', 'Noch nichts gespeichert', 'Wähle oben Team oder Einzelspieler. Alles, was du anlegst, findest du danach hier und im jeweiligen Bereich.'));
  page.append(h('section', { class: 'card storage-note' },
    h('h3', {}, 'Wo liegt was?'),
    h('div', { class: 'storage-grid' },
      h('div', {}, h('b', {}, '☁️ In deinem Konto'), h('p', { class: 'small muted' }, 'Spiele, Trainings, Statistiken, Mannschaften – auf jedem Gerät nach dem Anmelden da.')),
      h('div', {}, h('b', {}, '📱 Nur auf dem Gerät'), h('p', { class: 'small muted' }, 'Videos und Aufnahmen. Aufnahmen nach dem Filmen in Fotos sichern.'))),
    h('a', { class: 'small', href: '#/hilfe' }, 'Mehr dazu in der Hilfe ›')));
  return {};
}
