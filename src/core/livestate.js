// Selbst mitzählen (live mit der Handykamera oder beim Anschauen eines Videos).
// Reine Logik ohne Oberfläche: Spielstand, Teamfouls, Viertel, Spieluhr, Protokoll, Rückgängig.

export const DEFAULT_SETTINGS = {
  periodLen: 10,          // Minuten je Viertel
  periods: 4,
  otLen: 5,               // Minuten je Verlängerung
  homeName: 'Heim',
  awayName: 'Gast',
  homeColor: '#1D4ED8',
  awayColor: '#F8FAFC',
  title: '',              // Spielname (sonst "Heim – Gast")
  style: 'klassisch',     // klassisch | standard | spotlight
  position: 'tl',         // tl tc tr bl bc br
  size: 'normal',         // klein | normal | gross
  corners: 'kompakt',     // kompakt | rund
  translucent: false,
  animate: true,          // Spielstand-Animation
  burnIn: true,           // Spielstand ins Video einbrennen
  quality: '720',         // 720 | 1080
  camera: 'environment',  // environment | user
  audio: true,
  clockWithVideo: true,   // Video-Modus: Uhr hält an, wenn das Video pausiert
  askPlayer: true,        // nach +1/+2/+3 kurz nach dem Spieler fragen (wenn ein Kader da ist)
  askSpot: false,         // nach einem Wurf den Ort auf dem Halbfeld antippen (Wurfkarte)
};

/** Erweiterte Statistik: Kürzel -> Bezeichnung (wie im Play-by-Play) */
export const STAT_KINDS = {
  oreb: 'Rebound offensiv', dreb: 'Rebound defensiv', ast: 'Assist', stl: 'Ballgewinn', tov: 'Ballverlust', blk: 'Block',
};

export function newState(settings = DEFAULT_SETTINGS) {
  return { home: 0, away: 0, foulsHome: 0, foulsAway: 0, period: 1, clock: settings.periodLen * 60, running: false, onCourt: { home: [], away: [] } };
}

export const periodLabel = (p, settings = DEFAULT_SETTINGS) => (p <= settings.periods ? `Q${p}` : `OT${p - settings.periods > 1 ? p - settings.periods : ''}`);
export const periodSeconds = (p, settings = DEFAULT_SETTINGS) => (p <= settings.periods ? settings.periodLen : settings.otLen) * 60;

/** Spieluhr wie auf der Tafel: m:ss, in der letzten Minute ss.t */
export function clockText(sec) {
  const s = Math.max(0, sec);
  if (s < 60) return `${Math.floor(s)}.${Math.floor((s * 10) % 10)}`;
  const t = Math.ceil(s - 1e-9);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

const uid = () => Math.random().toString(36).slice(2, 10);

/**
 * Ein Spiel zum Mitzählen. live = { settings, state, log } (so wird es gespeichert).
 * Jede Aktion landet im Protokoll – mit Uhrzeit, Videozeit (t), Viertel, Spieluhr und Stand danach.
 */
export class LiveGame {
  constructor(live = {}) {
    this.settings = { ...DEFAULT_SETTINGS, ...(live.settings || {}) };
    this.state = { ...newState(this.settings), ...(live.state || {}), running: false };
    this.log = Array.isArray(live.log) ? live.log.slice() : [];
    this.rosters = { home: [], away: [], ...(live.rosters || {}) };
    if (!this.state.onCourt) this.state.onCourt = { home: [], away: [] };
  }

  toJSON() { return { settings: this.settings, state: { ...this.state, running: false }, log: this.log, rosters: this.rosters }; }

  #push(type, side, value, t, nr = null) {
    const s = this.state;
    const e = { id: uid(), at: Date.now(), t: Number.isFinite(t) ? Math.round(t * 100) / 100 : null, type, side, value, nr,
      period: s.period, clock: Math.round(s.clock * 10) / 10, home: s.home, away: s.away, foulsHome: s.foulsHome, foulsAway: s.foulsAway };
    this.log.push(e);
    return e;
  }

  /** Punkte (+1/+2/+3) für 'home' oder 'away'. t = Videozeit in Sekunden (falls es eine gibt). */
  score(side, pts, t = null, nr = null) {
    this.state[side] = Math.max(0, this.state[side] + pts);
    return this.#push('pts', side, pts, t, nr);
  }

  /** Spieler nachträglich zuordnen (Nummer antippen nach +2). */
  assign(id, nr) {
    const e = this.log.find((x) => x.id === id);
    if (e) e.nr = nr;
    return e || null;
  }

  /** Daneben geworfen (1 = Freiwurf, 2, 3). */
  miss(side, value, nr = null, t = null) { return this.#push('miss', side, value, t, nr); }

  /** Erweiterte Statistik: oreb, dreb, ast, stl, tov, blk. */
  stat(side, kind, nr = null, t = null) { return STAT_KINDS[kind] ? this.#push('stat', side, kind, t, nr) : null; }

  /** Spieler-Foul (zählt auch als Teamfoul). */
  playerFoul(side, nr, t = null) {
    const k = side === 'home' ? 'foulsHome' : 'foulsAway';
    this.state[k] = Math.min(9, this.state[k] + 1);
    return this.#push('foul', side, 1, t, nr);
  }

  /** Wechsel: Spieler aufs Feld / runter. */
  sub(side, nr, on, t = null) {
    const list = this.state.onCourt[side];
    const i = list.indexOf(nr);
    if (on && i < 0) list.push(nr); else if (!on && i >= 0) list.splice(i, 1); else return null;
    return this.#push('sub', side, on ? 'in' : 'out', t, nr);
  }

  /** Eintrag löschen (Protokoll). Punkte werden dabei zurückgerechnet. */
  remove(id) {
    const i = this.log.findIndex((x) => x.id === id);
    if (i < 0) return null;
    const e = this.log[i];
    if (e.type === 'pts') {
      this.log.splice(i, 1);
      this.state[e.side] = Math.max(0, this.state[e.side] - e.value);
      for (let j = i; j < this.log.length; j++) this.log[j][e.side] = Math.max(0, this.log[j][e.side] - e.value);
      return e;
    }
    this.log.splice(i, 1);
    return e;
  }

  playerName(side, nr) { return this.rosters[side]?.find((p) => p.nr === nr)?.name || ''; }

  /**
   * Protokoll als Aktionen im Play-by-Play-Format (für Boxscore, Highlights): Team A = Heim.
   * sec = Restzeit der Spieluhr, t = Videozeit.
   */
  toActions() {
    const side = (s) => (s === 'home' ? 'A' : 'B');
    const out = [];
    for (const e of this.log) {
      const base = { period: e.period, sec: Math.round(e.clock), clock: clockText(e.clock), side: e.side ? side(e.side) : null, nr: e.nr ?? null,
        name: e.side && e.nr !== null && e.nr !== undefined ? this.playerName(e.side, e.nr) : '', score: `${e.home}-${e.away}`, pts: 0, t: e.t, id: e.id };
      if (e.type === 'pts') out.push({ ...base, action: e.value === 1 ? 'Freiwurf getroffen' : e.value === 3 ? '3Pkt getroffen' : '2Pkt getroffen', pts: e.value });
      else if (e.type === 'miss') out.push({ ...base, action: e.value === 1 ? 'Freiwurf verfehlt' : e.value === 3 ? '3Pkt verfehlt' : '2Pkt verfehlt' });
      else if (e.type === 'stat') out.push({ ...base, action: STAT_KINDS[e.value] });
      else if (e.type === 'foul' && e.value > 0) out.push({ ...base, action: 'Foul' });
      else if (e.type === 'sub') out.push({ ...base, action: e.value === 'in' ? 'Eingewechselt' : 'Ausgewechselt' });
    }
    return out;
  }

  /** Letzte Punkte dieses Teams zurücknehmen. */
  undo(side) {
    for (let i = this.log.length - 1; i >= 0; i--) {
      const e = this.log[i];
      if (e.type === 'pts' && e.side === side) {
        this.log.splice(i, 1);
        this.state[side] = Math.max(0, this.state[side] - e.value);
        // Stände späterer Einträge nachziehen
        for (let j = i; j < this.log.length; j++) this.log[j][side] = Math.max(0, this.log[j][side] - e.value);
        return e;
      }
    }
    return null;
  }

  foul(side, delta, t = null) {
    const k = side === 'home' ? 'foulsHome' : 'foulsAway';
    const v = Math.max(0, Math.min(9, this.state[k] + delta));
    if (v === this.state[k]) return null;
    this.state[k] = v;
    return this.#push('foul', side, delta, t);
  }

  /** Nächstes/vorheriges Viertel. Teamfouls starten je Viertel neu (Verlängerung zählt zum letzten Viertel). */
  setPeriod(p, t = null) {
    const max = this.settings.periods + 9;
    p = Math.max(1, Math.min(max, p));
    if (p === this.state.period) return null;
    const s = this.state;
    if (p <= this.settings.periods || s.period < this.settings.periods) { s.foulsHome = 0; s.foulsAway = 0; }
    s.period = p;
    s.clock = periodSeconds(p, this.settings);
    s.running = false;
    return this.#push('period', null, p, t);
  }

  setClock(sec) { this.state.clock = Math.max(0, Math.min(99 * 60, sec)); }

  /** Uhr laufen lassen. dt in Sekunden. Rückgabe true, wenn das Viertel gerade zu Ende ging. */
  tick(dt) {
    const s = this.state;
    if (!s.running || dt <= 0) return false;
    s.clock = Math.max(0, s.clock - dt);
    if (s.clock === 0) { s.running = false; return true; }
    return false;
  }

  start(t = null) { if (this.state.clock > 0 && !this.state.running) { this.state.running = true; this.#push('clock', null, 'start', t); } }
  stop(t = null) { if (this.state.running) { this.state.running = false; this.#push('clock', null, 'stop', t); } }

  /** Neues Spiel: alles zurück auf Anfang (Einstellungen bleiben). */
  reset() { this.state = newState(this.settings); this.log = []; }

  /** Spiellänge für Minuten: Sekunden je Viertel / Verlängerung. */
  timing() {
    const S = this.settings, s = this.state, ps = S.periodLen * 60, os = S.otLen * 60;
    const until = s.period <= S.periods ? (s.period - 1) * ps + (ps - s.clock) : S.periods * ps + (s.period - S.periods - 1) * os + (os - s.clock);
    return { periodSec: ps, otSec: os, periods: S.periods, until: Math.max(0, until) };
  }

  /** Körbe im Format der Spielansicht (Tab „Körbe“, Highlights). */
  events() {
    let n = 0;
    return this.log.filter((e) => e.type === 'pts').map((e) => ({
      id: `l${e.id}`, side: e.side, t: e.t, src: 'selbst', pts: e.value, stand: e[e.side], nr: e.nr ?? null, name: e.nr !== null && e.nr !== undefined ? this.playerName(e.side, e.nr) : '',
      viertel: e.period, spieluhr: clockText(e.clock), clock: clockText(e.clock), score: `${e.home}:${e.away}`, minute: null, status: 'ok', note: 'Selbst eingetragen', nrIndex: n++,
    }));
  }

  /** Kurze Zusammenfassung für die Spieleliste. */
  summary() {
    const s = this.state;
    return { home: s.home, away: s.away, period: s.period, actions: this.log.filter((e) => e.type === 'pts').length };
  }
}
