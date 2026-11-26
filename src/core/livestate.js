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
};

export function newState(settings = DEFAULT_SETTINGS) {
  return { home: 0, away: 0, foulsHome: 0, foulsAway: 0, period: 1, clock: settings.periodLen * 60, running: false };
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
  }

  toJSON() { return { settings: this.settings, state: { ...this.state, running: false }, log: this.log }; }

  #push(type, side, value, t) {
    const s = this.state;
    const e = { id: uid(), at: Date.now(), t: Number.isFinite(t) ? Math.round(t * 100) / 100 : null, type, side, value,
      period: s.period, clock: Math.round(s.clock * 10) / 10, home: s.home, away: s.away, foulsHome: s.foulsHome, foulsAway: s.foulsAway };
    this.log.push(e);
    return e;
  }

  /** Punkte (+1/+2/+3) für 'home' oder 'away'. t = Videozeit in Sekunden (falls es eine gibt). */
  score(side, pts, t = null) {
    this.state[side] = Math.max(0, this.state[side] + pts);
    return this.#push('pts', side, pts, t);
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

  /** Körbe im Format der Spielansicht (Tab „Körbe“, Highlights). */
  events() {
    let n = 0;
    return this.log.filter((e) => e.type === 'pts').map((e) => ({
      id: `l${e.id}`, side: e.side, t: e.t, src: 'selbst', pts: e.value, stand: e[e.side], nr: null, name: '',
      viertel: e.period, spieluhr: clockText(e.clock), minute: null, status: 'ok', note: 'Selbst eingetragen', nrIndex: n++,
    }));
  }

  /** Kurze Zusammenfassung für die Spieleliste. */
  summary() {
    const s = this.state;
    return { home: s.home, away: s.away, period: s.period, actions: this.log.filter((e) => e.type === 'pts').length };
  }
}
