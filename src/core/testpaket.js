// Tafel-Testpaket: echte Tafel-Ausschnitte aus einem Spielvideo, damit die Erkennung an echten Daten gemessen werden kann.
// Inhalt (eine ZIP-Datei): paket.json + Blätter mit Ausschnitten (JPEG, je Feld 120 Kacheln untereinander = 1 min bei 2 Bildern/s)
// + Flimmer-Serien (10 Stellen × 8 aufeinanderfolgende Bilder). Nur Tafel-Ausschnitte, keine Personen, keine Namen.
// Hier nur die Rechenteile ohne Oberfläche (mit node testbar); das Ausschneiden steht in src/views/testpaket.js.

export const FORMAT = 'prostats-v2/tafel-testpaket';
export const VERSION = 1;
export const SCHRITT = 0.5;          // 2 Bilder pro Sekunde
export const KACHELN = 120;          // Kacheln je Blatt
export const FLIMMER_STELLEN = 10;
export const FLIMMER_BILDER = 8;
export const PAKET_FELDER = ['home', 'away', 'clock', 'period', 'foulsHome', 'foulsAway'];

const r3 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 1000) / 1000);

/** Zeiten im Bereich [von, bis] im Abstand schritt (auf das Raster gerundet). */
export function rasterZeiten(von, bis, schritt = SCHRITT) {
  const out = [];
  for (let t = Math.ceil(von / schritt - 1e-9) * schritt; t <= bis + 1e-9; t += schritt) out.push(Math.round(t * 1000) / 1000 + 0);
  return out;
}

/** n Startzeiten für Flimmer-Serien, gleichmäßig im Bereich (nicht am Rand). */
export function flimmerStarts(von, bis, n = FLIMMER_STELLEN) {
  const len = bis - von;
  if (!(len > 2)) return [];
  return Array.from({ length: n }, (_, i) => Math.round((von + ((i + 0.5) / n) * len) * 1000) / 1000);
}

/** Für jede Startzeit die nächsten `anz` Bildzeiten aus der Bildliste (sortierte Sekunden). */
export function flimmerBilder(bildZeiten, starts, anz = FLIMMER_BILDER) {
  const ts = [...bildZeiten].sort((a, b) => a - b);
  return starts.map((s) => {
    let lo = 0, hi = ts.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (ts[m] < s - 1e-6) lo = m + 1; else hi = m; }
    return ts.slice(lo, lo + anz);
  }).filter((x) => x.length);
}

/**
 * Bericht ohne Namen: nur Viertel, Minute/Spieluhr, Trikotnummer, Punkte, Stand. Für TeamSL (teams.A/B.events) und
 * Play-by-Play (actions). swap = Team A ist der Gast.
 */
export function anonBericht(report, swap = false) {
  if (!report?.teams) return null;
  const team = (tk) => {
    const T = report.teams[tk] || {};
    return {
      endstand: T.endstand ?? null,
      ereignisse: (T.events || []).map((e) => ({ viertel: e.viertel ?? null, minute: e.minute ?? null, uhr: e.clock ?? e.uhr ?? null, sec: e.sec ?? null, nr: e.nr != null ? String(e.nr) : null, pts: e.pts ?? null, stand: e.stand ?? null, daneben: !!e.missed })),
    };
  };
  const aktionen = (report.actions || []).map((a) => ({ viertel: a.period ?? null, sec: a.sec ?? null, uhr: a.clock ?? null, aktion: a.action ?? null, nr: a.nr != null ? String(a.nr) : null, seite: a.side ?? null, stand: a.score ?? null, pts: a.pts ?? null }));
  return { quelle: report.actions?.length ? 'play-by-play' : 'teamsl', team_a_ist_gast: !!swap, teams: { A: team('A'), B: team('B') }, aktionen };
}

/** Feld-Box ohne gelernte Ziffernbilder (bleiben auf dem Gerät), mit Ziffernplätzen/Einstellungen. */
export function boxOhneBilder(f) {
  if (!f) return null;
  const { samples, ...rest } = f;
  return { ...rest, gelernte_ziffern: Array.isArray(samples) ? samples.length : 0 };
}

/**
 * Sammelt Kacheln und ordnet sie Blättern zu. zeiten = alle gewünschten Zeiten (sortiert). Kachel i liegt auf Blatt
 * floor(i / KACHELN) an Position i % KACHELN (y = Position * Höhe). Bilder, die nie kommen, bleiben leer (breite null).
 */
export class KachelBuch {
  constructor(zeiten, felder, { hoehe = 64, kacheln = KACHELN } = {}) {
    this.zeiten = zeiten; this.felder = felder; this.hoehe = hoehe; this.kacheln = kacheln;
    this.index = new Map(zeiten.map((t, i) => [Math.round(t * 1000), i]));
    this.breiten = Object.fromEntries(felder.map((k) => [k, new Array(zeiten.length).fill(null)]));
    this.zeilen = new Array(zeiten.length).fill(null);
    this.offen = new Map();          // blatt -> Anzahl noch fehlender Kacheln
    for (let b = 0; b * kacheln < zeiten.length; b++) this.offen.set(b, Math.min(kacheln, zeiten.length - b * kacheln));
  }
  /** Position einer Zeit (oder -1). */
  pos(t) { return this.index.get(Math.round(t * 1000)) ?? -1; }
  blattVon(i) { return Math.floor(i / this.kacheln); }
  /** Kachel eingetragen (zeile = [Bildzeit, …Ablesung]): gibt die Blattnummer zurück, wenn das Blatt damit voll ist, sonst -1. */
  eintragen(i, breiten, zeile) {
    if (i < 0 || this.zeilen[i]) return -1;
    this.zeilen[i] = zeile || [];
    for (const k of this.felder) this.breiten[k][i] = breiten[k] ?? null;
    const b = this.blattVon(i), rest = this.offen.get(b) - 1;
    this.offen.set(b, rest);
    return rest === 0 ? b : -1;
  }
  blaetter() { return [...this.offen.keys()]; }
}

/** Dateiname eines Blatts. */
export const blattName = (feld, b) => `felder/${feld}/${String(b).padStart(3, '0')}.jpg`;
export const flimmerName = (feld, k) => `flimmern/${feld}/${String(k).padStart(2, '0')}.jpg`;

/** paket.json zusammenstellen. */
export function manifest({ appVersion, video, weg, von, bis, calibration, buch, flimmer = [], bericht = null, dauerMs = null, geraet = null, scan = null }) {
  const c = calibration || {};
  const felder = {};
  for (const k of buch.felder) {
    const anz = Math.ceil(buch.zeiten.length / buch.kacheln);
    felder[k] = { blaetter: Array.from({ length: anz }, (_, b) => blattName(k, b)), breiten: buch.breiten[k] };
  }
  return {
    format: FORMAT, version: VERSION, app_version: appVersion, erstellt: new Date().toISOString(), weg,
    geraet, dauer_ms: dauerMs != null ? Math.round(dauerMs) : null,
    video: video || null,
    bereich: { von: r3(von), bis: r3(bis) },
    schritt: SCHRITT, kachel_hoehe: buch.hoehe, kacheln_pro_blatt: buch.kacheln,
    einrichtung: {
      felder: Object.fromEntries(Object.entries(c.fields || {}).map(([k, f]) => [k, boxOhneBilder(f)])),
      abschnitte: (c.abschnitte || []).map((a) => ({ ab: a.ab, refT: a.refT ?? null, felder: Object.fromEntries(Object.entries(a.fields || {}).map(([k, f]) => [k, boxOhneBilder(f)])), bestaetigt: a.bestaetigt || null })),
      refT: c.refT ?? null, spielbeginn: c.spielbeginn || null, bestaetigt: c.bestaetigt || null, kamera_ausgleich: c.stab !== false,
    },
    zeiten: buch.zeiten,
    felder,
    // Ablesung der App je Rasterzeit, wie der Scan sie macht: [Bildzeit, heim, gast, uhr, viertel, P?] (null = Bild fehlt)
    zeilen: buch.zeilen.map((z) => z || null),
    flimmern: flimmer,
    bericht,
    // der zuletzt gelaufene Scan dieses Spiels (Ablesungen wie gespeichert), damit genau dieser Lauf gemessen werden kann
    scan: scan?.samples?.length ? { weg: scan.weg || null, von: scan.from ?? null, bis: scan.to ?? null, schritt: scan.step ?? null, fertig: !!scan.finished, samples: scan.samples, runs: scan.runs || [], stats: scan.stats || null } : null,
  };
}

/** Kurze Lies-mich-Datei im Paket. */
export const LIESMICH = `ProStats V2 – Tafel-Testpaket
Enthält nur Ausschnitte der Anzeigetafel (keine Personen, keine Namen), die Feld-Boxen und – falls geladen –
den Spielbericht ohne Namen (nur Trikotnummern, Stände, Spieluhr/Minute).
felder/<feld>/NNN.jpg: je Blatt bis zu 120 Ausschnitte untereinander (Höhe je 64 px), Zeiten in paket.json.
flimmern/<feld>/NN.jpg: 8 aufeinanderfolgende Bilder je Stelle.
Messen: tests/tools/paket_roh.py + tests/tools/echtmessung.mjs (siehe README 6.6).
`;
