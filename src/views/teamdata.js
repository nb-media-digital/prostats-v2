// Daten einer Mannschaft für Übersicht, Spieler, Würfe, Fünfer, Video und Export (einmal laden, überall gleich rechnen).
import * as store from '../store.js';
import { gameStats, hasStats } from '../core/gamestats.js';
import { pickTeam } from './topbar.js';

const low = (s) => (s || '').trim().toLowerCase();

/** Gehört das Spiel zur Mannschaft? (Name als Heim oder Gast, wie beim Anlegen übernommen) */
export function teamSideOf(g, team) {
  if (!team) return g.calibration?.setup?.side === 'away' ? 'away' : 'home';
  if (g.calibration?.setup?.teamId === team.id) return g.calibration.setup.side === 'away' ? 'away' : 'home';
  if (low(g.heim) === low(team.name)) return 'home';
  if (low(g.gast) === low(team.name)) return 'away';
  return null;
}

/**
 * Lädt Mannschaften, Spiele (komplett) und rechnet die Statistik je Spiel.
 * Rückgabe: { teams, team, club, profile, games (Liste), teamGames (komplett), stats (nach Datum aufsteigend, nur mit Zahlen), trainings (Liste) }
 */
export async function loadTeamData({ full = true } = {}) {
  const [teams, games, club, profile] = await Promise.all([
    store.teams.list().catch(() => []), store.db.list(), store.club.get().catch(() => null), store.profile.get().catch(() => null),
  ]);
  const team = pickTeam(teams);
  const teamList = games.filter((g) => store.areaOf(g) === 'team' && (!team || teamSideOf(g, team) || !teams.some((t) => teamSideOf(g, t))));
  const trainings = games.filter((g) => store.areaOf(g) === 'einzel');
  let teamGames = [];
  if (full && teamList.length) teamGames = await store.db.getMany(teamList.map((g) => g.id));
  const stats = [];
  for (const g of teamGames) {
    const side = teamSideOf(g, team) || (g.calibration?.setup?.side === 'away' ? 'away' : 'home');
    const st = gameStats(g, { roster: team?.players || [], side });
    st.game = g;
    if (hasStats(st)) stats.push(st);
  }
  stats.sort((a, b) => (a.datum || '').localeCompare(b.datum || '') || (a.game.updated_at || '').localeCompare(b.game.updated_at || ''));
  return { teams, team, club, profile, games, teamList, teamGames, stats, trainings };
}

export const de = (n, d = 1) => (n === null || n === undefined || !Number.isFinite(n) ? '–' : n.toFixed(d).replace('.', ','));
export const pctTxt = (m, a, dec = false) => (a ? `${dec ? de((100 * m) / a, 1) : Math.round((100 * m) / a)} %` : '–');
export const sign = (n, d = 0) => (n > 0 ? '+' : n < 0 ? '−' : '±') + de(Math.abs(n), d);
export const mmss = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;
