// Speichern und Login. Mit Supabase-Konfiguration: Cloud. Ohne: lokal im Browser.
// Videos werden NIE hochgeladen, gespeichert werden nur Name, Groesse und Ergebnisse.

import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';
import { cleanRoster } from './core/club.js';
import { loadLib } from './core/cdn.js';

export const remote = Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);

let sbPromise = null;
function sb() {
  if (!sbPromise) {
    sbPromise = loadLib('supabase').then(({ createClient }) =>
      createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: true, autoRefreshToken: true } }));
  }
  return sbPromise;
}

// ---- Login -------------------------------------------------------------------

export async function getSession() {
  if (!remote) return { user: { email: 'Lokal' } };
  const { data } = await (await sb()).auth.getSession();
  return data.session;
}

export async function onAuthChange(cb) {
  if (!remote) return;
  (await sb()).auth.onAuthStateChange((event, session) => {
    // Achtung: Supabase meldet SIGNED_IN auch beim Zurückkehren in den Tab – main.js prüft, ob sich der Nutzer wirklich geändert hat
    if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') cb(event, session);
  });
}

export async function signIn(email, password) {
  const { error } = await (await sb()).auth.signInWithPassword({ email, password });
  if (error) throw error;
}

export async function signUp(email, password) {
  const { data, error } = await (await sb()).auth.signUp({ email, password, options: { emailRedirectTo: location.origin } });
  if (error) throw error;
  return data;
}

export async function resetPassword(email) {
  const { error } = await (await sb()).auth.resetPasswordForEmail(email, { redirectTo: location.origin });
  if (error) throw error;
}

export async function signOut() {
  if (remote) await (await sb()).auth.signOut();
}

// ---- Fortschritt (fuer die Spieleliste) -----------------------------------

/** Bereich eines Eintrags: 'einzel' (Wurftraining) oder 'team' (Spiele). */
export function areaOf(g) { return (g.progress?.mode || (g.calibration?.wurf ? 'wurf' : 'auto')) === 'wurf' ? 'einzel' : 'team'; }

export function progressOf(g) {
  const f = g.calibration?.fields || {};
  return {
    video: Boolean(g.video_name),
    calib: Boolean(f.home && f.away),
    scan: g.scan?.samples?.length || 0,
    report: Boolean(g.report),
    events: Array.isArray(g.events) ? g.events.length : 0,
    // Wie das Spiel erfasst wird: selbst live gefilmt, Video selbst mitgezaehlt oder automatisch (Tafel-Scan)
    mode: g.calibration?.wurf ? 'wurf' : g.calibration?.live ? (g.calibration.live.source === 'video' ? 'video' : 'kamera') : (g.progress?.mode || 'auto'),
    // Wurftraining: Treffer/Würfe für die Liste
    shots: g.calibration?.wurf ? { made: (g.calibration.wurf.shots || []).filter((s) => s.made).length, att: (g.calibration.wurf.shots || []).length } : null,
    live: g.calibration?.live?.state ? { home: g.calibration.live.state.home, away: g.calibration.live.state.away, period: g.calibration.live.state.period } : null,
  };
}

// ---- Lokaler Speicher -------------------------------------------------------

const LS_GAMES = 'ps2:games', LS_PRESETS = 'ps2:presets';
const readLS = (k) => { try { return JSON.parse(localStorage.getItem(k) || '[]'); } catch { return []; } };
const writeLS = (k, v) => {
  try { localStorage.setItem(k, JSON.stringify(v)); }
  catch { throw new Error('Browser-Speicher voll. Bitte alte Spiele exportieren und loeschen oder Supabase verbinden.'); }
};
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const LIST_FIELDS = ['id', 'datum', 'heim', 'gast', 'halle', 'video_name', 'progress', 'updated_at'];

const local = {
  async list() {
    return readLS(LS_GAMES).map((g) => Object.fromEntries(LIST_FIELDS.map((k) => [k, g[k]])))
      .sort((a, b) => (b.datum || '').localeCompare(a.datum || ''));
  },
  async get(id) { return readLS(LS_GAMES).find((g) => g.id === id) || null; },
  async getMany(ids) { const set = new Set(ids); return readLS(LS_GAMES).filter((g) => set.has(g.id)); },
  async create(data) {
    const g = { id: uid(), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...data };
    g.progress = progressOf(g);
    writeLS(LS_GAMES, [...readLS(LS_GAMES), g]);
    return g;
  },
  async update(id, patch) {
    const all = readLS(LS_GAMES);
    const i = all.findIndex((g) => g.id === id);
    if (i < 0) throw new Error('Spiel nicht gefunden');
    all[i] = { ...all[i], ...patch, updated_at: new Date().toISOString() };
    all[i].progress = progressOf(all[i]);
    writeLS(LS_GAMES, all);
    return all[i];
  },
  async remove(id) { writeLS(LS_GAMES, readLS(LS_GAMES).filter((g) => g.id !== id)); },
  async listPresets() { return readLS(LS_PRESETS); },
  async savePreset(name, calibration) {
    const p = { id: uid(), name, calibration, created_at: new Date().toISOString() };
    writeLS(LS_PRESETS, [...readLS(LS_PRESETS).filter((x) => x.name !== name), p]);
    return p;
  },
  async removePreset(id) { writeLS(LS_PRESETS, readLS(LS_PRESETS).filter((p) => p.id !== id)); },
};

// ---- Supabase -----------------------------------------------------------------

async function q(promise) {
  const { data, error } = await promise;
  if (error) throw new Error(error.message);
  return data;
}

const cloud = {
  async list() {
    return q((await sb()).from('games').select(LIST_FIELDS.join(',')).order('datum', { ascending: false }));
  },
  async get(id) { return q((await sb()).from('games').select('*').eq('id', id).maybeSingle()); },
  /** Mehrere Einträge komplett (z. B. alle Wurftrainings eines Spielers fürs Profil). */
  async getMany(ids) { return ids.length ? q((await sb()).from('games').select('*').in('id', ids)) : []; },
  async create(data) {
    const g = { ...data };
    if (!g.datum) g.datum = null;
    g.progress = progressOf(g);
    return q((await sb()).from('games').insert(g).select('*').single());
  },
  async update(id, patch, full) {
    const body = { ...patch, updated_at: new Date().toISOString() };
    if (full) body.progress = progressOf({ ...full, ...patch });
    const rows = await q((await sb()).from('games').update(body).eq('id', id).select('id,updated_at'));
    if (!rows?.length) { const e = new Error('Dieses Spiel gibt es nicht mehr (gelöscht oder abgemeldet). Bitte neu laden.'); e.missing = true; throw e; }
    return rows[0];
  },
  async remove(id) { return q((await sb()).from('games').delete().eq('id', id)); },
  // Einträge mit "§" vorne sind Verein/Mannschaften/Hallen/Gegner (siehe unten), keine Tafel-Vorlagen
  async listPresets() { return (await q((await sb()).from('hall_presets').select('*').order('name'))).filter((p) => !p.name.startsWith('§')); },
  async savePreset(name, calibration) {
    const c = await sb();
    await q(c.from('hall_presets').delete().eq('name', name));
    return q(c.from('hall_presets').insert({ name, calibration }).select('*').single());
  },
  async removePreset(id) { return q((await sb()).from('hall_presets').delete().eq('id', id)); },
};

export const db = remote ? cloud : local;

// ---- Mannschaften mit Kader ---------------------------------------------------
// Team = { id, name (voller Name, z. B. "TSV Peiting U16"), color, players: [{ nr, name, pos?, jahrgang?, spiele? }],
//          short ("U16"), jahrgang ("2010/11"), liga, saison, coach }.
// Cloud: eigene Tabelle "teams" (supabase/teams.sql). Gibt es die noch nicht, liegen die Teams in
// "hall_presets" (Name mit Praefix, Daten in calibration) – funktioniert sofort, ohne Datenbank-Änderung.
const TEAM_PREFIX = '§team:';
const LS_TEAMS = 'ps2:teams';
const TEAM_META = ['short', 'jahrgang', 'liga', 'saison', 'coach'];
let teamTable = null;   // true = Tabelle "teams" vorhanden, false = Ausweichen auf hall_presets
let teamMetaCol = true; // Spalte "meta" in der Tabelle teams (neuere teams.sql)

async function hasTeamTable() {
  if (teamTable !== null) return teamTable;
  const { error } = await (await sb()).from('teams').select('id').limit(1);
  teamTable = !error;
  return teamTable;
}
const metaOf = (t) => ({
  ...Object.fromEntries(TEAM_META.filter((k) => t[k] !== undefined && t[k] !== null && String(t[k]).trim() !== '').map((k) => [k, String(t[k]).trim()])),
  ...(Array.isArray(t.ohneNr) && t.ohneNr.length ? { ohneNr: t.ohneNr } : {}),   // Spieler ohne Nummer (aus Verbandsliste)
});
const fromPreset = (p) => ({ ...(p.calibration?.meta || {}), id: p.id, name: p.name.slice(TEAM_PREFIX.length), color: p.calibration?.color || '#1D4ED8', players: p.calibration?.players || [] });
const fromRow = (r) => ({ ...(r.meta || {}), id: r.id, name: r.name, color: r.color, players: r.players || [] });

export const teams = {
  async list() {
    if (!remote) return readLS(LS_TEAMS).sort((a, b) => a.name.localeCompare(b.name, 'de'));
    const c = await sb();
    if (await hasTeamTable()) return (await q(c.from('teams').select('*').order('name'))).map(fromRow);
    const rows = await q(c.from('hall_presets').select('*').like('name', `${TEAM_PREFIX}%`).order('name'));
    return rows.map(fromPreset);
  },
  async save(team) {
    const meta = metaOf(team);
    const t = { name: team.name.trim(), color: team.color || '#1D4ED8', players: cleanRoster(team.players) };
    if (!remote) {
      const all = readLS(LS_TEAMS);
      const id = team.id || uid();
      const v = { id, ...meta, ...t };
      writeLS(LS_TEAMS, [...all.filter((x) => x.id !== id), v]);
      return v;
    }
    const c = await sb();
    if (await hasTeamTable()) {
      const run = (body) => (team.id ? c.from('teams').update(body).eq('id', team.id) : c.from('teams').insert(body)).select('*').single();
      if (teamMetaCol) {
        const { data, error } = await run({ ...t, meta });
        if (!error) return fromRow(data);
        if (!/meta/i.test(error.message)) throw new Error(error.message);
        teamMetaCol = false;   // alte teams.sql ohne Spalte "meta": ohne Zusatzangaben speichern
      }
      return fromRow(await q(run(t)));
    }
    const row = { name: TEAM_PREFIX + t.name, calibration: { kind: 'team', color: t.color, players: t.players, meta } };
    if (team.id) return fromPreset(await q(c.from('hall_presets').update(row).eq('id', team.id).select('*').single()));
    return fromPreset(await q(c.from('hall_presets').insert(row).select('*').single()));
  },
  async remove(id) {
    if (!remote) { writeLS(LS_TEAMS, readLS(LS_TEAMS).filter((x) => x.id !== id)); return; }
    const c = await sb();
    if (await hasTeamTable()) return q(c.from('teams').delete().eq('id', id));
    return q(c.from('hall_presets').delete().eq('id', id));
  },
};

// ---- Verein, Hallen, Gegner ---------------------------------------------------
// Wie die Mannschaften ohne eigene Tabelle: in "hall_presets" mit Praefix im Namen, Daten in calibration.data
// (lokal im Browser unter eigenem Schlüssel). Jeder sieht nur seine eigenen Einträge (RLS).
//   Verein  = { id, name, short, color, saison }
//   Halle   = { id, name, ort, heim (eigene Halle), board (Tafel-Vorlage = Kalibrierung), court: { laenge, breite, dreier }, kamera, notiz }
//   Gegner  = { id, name, short, color, mode: 'frei' | 'kader', players: [{ nr, name }] }
const ENTITY = { profile: { prefix: '§profile:', ls: 'ps2:profile' }, club: { prefix: '§club:', ls: 'ps2:club' }, hall: { prefix: '§hall:', ls: 'ps2:halls' }, opp: { prefix: '§opp:', ls: 'ps2:opps' } };

function entityStore(kind) {
  const { prefix, ls } = ENTITY[kind];
  const from = (p) => ({ ...(p.calibration?.data || {}), id: p.id, name: p.name.slice(prefix.length) });
  const byName = (a, b) => (a.name || '').localeCompare(b.name || '', 'de');
  return {
    async list() {
      if (!remote) return readLS(ls).sort(byName);
      const rows = await q((await sb()).from('hall_presets').select('*').like('name', `${prefix}%`));
      return rows.map(from).sort(byName);
    },
    async save(obj) {
      const { id, ...data } = obj;
      data.name = (data.name || '').trim();
      if (!data.name) throw new Error('Bitte einen Namen eintragen.');
      if (data.players) data.players = cleanRoster(data.players);
      if (!remote) {
        const all = readLS(ls);
        const v = { ...data, id: id || uid() };
        writeLS(ls, [...all.filter((x) => x.id !== v.id), v]);
        return v;
      }
      const c = await sb();
      const row = { name: prefix + data.name, calibration: { kind, data } };
      if (id) return from(await q(c.from('hall_presets').update(row).eq('id', id).select('*').single()));
      return from(await q(c.from('hall_presets').insert(row).select('*').single()));
    },
    async remove(id) {
      if (!remote) { writeLS(ls, readLS(ls).filter((x) => x.id !== id)); return; }
      return q((await sb()).from('hall_presets').delete().eq('id', id));
    },
  };
}

const clubStore = entityStore('club');
export const club = {
  /** Der eigene Verein (es gibt einen) oder null. */
  async get() { return (await clubStore.list())[0] || null; },
  save: (c) => clubStore.save(c),
};
export const halls = entityStore('hall');

// Profil = { name: 'Profil', rolle: 'team' | 'einzel' | 'beide', spieler, jahrgang, done } – vom Onboarding
const profileStore = entityStore('profile');
export const profile = {
  async get() { try { return (await profileStore.list())[0] || null; } catch { return null; } },
  async save(p) { const cur = await profile.get(); return profileStore.save({ ...(cur || {}), ...p, name: 'Profil' }); },
};
export const opponents = entityStore('opp');

/** Alles für den Verein auf einmal (Fehler einzelner Teile → leer). */
export async function loadVerein() {
  const safe = (p, d) => p.catch(() => d);
  const [c, t, hs, os] = await Promise.all([safe(club.get(), null), safe(teams.list(), []), safe(halls.list(), []), safe(opponents.list(), [])]);
  return { club: c, teams: t, halls: hs, opps: os };
}

// ---- Fernbedienung (Supabase Realtime, Broadcast – ohne Tabelle) ---------------
/** Kanal fuer ein Spiel. key = zufaelliger Code aus dem QR-Code. onMsg({ event, payload }). */
export async function remoteChannel(gameId, key, onMsg) {
  if (!remote) return null;
  const c = await sb();
  const ch = c.channel(`ps2-remote-${gameId}-${key}`, { config: { broadcast: { self: false, ack: false } } });
  for (const ev of ['cmd', 'state', 'hello']) ch.on('broadcast', { event: ev }, (m) => onMsg({ event: ev, payload: m.payload }));
  await new Promise((resolve) => ch.subscribe((status) => { if (status === 'SUBSCRIBED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') resolve(status); }));
  return {
    send: (event, payload) => ch.send({ type: 'broadcast', event, payload }),
    close: () => c.removeChannel(ch),
  };
}
