// Prüfbericht je Spiel: misst, ob die Kette Anzeigetafel → Spielbericht/Play-by-Play → Körbe → Clips
// an einem ganzen echten Spiel trägt. Reine Rechenlogik (ohne Oberfläche), mit node testbar.
//
// Eingaben kommen aus dem Spiel: scan.samples (Ablesungen), report (TeamSL oder Play-by-Play),
// events (Körbe nach dem Abgleich, je Korb optional r.pruefung = Ergebnis der Schnellprüfung).

import { scoreChanges, analyse, smoothSamples, videoTimeFor, elapsedOf, nearest } from './timeline.js';
import { scoreOpts } from './gameopts.js';
import { confirmState, fieldSets } from './tafel.js';

/** Warum ein Korb nicht automatisch zugeordnet wurde. */
export const GRUENDE = {
  tafel_unlesbar: 'Im Bericht, Tafel an der Stelle unlesbar',
  tafel_nicht_erkannt: 'Im Bericht, auf der Tafel nicht erkannt',
  nicht_im_bericht: 'Auf der Tafel, im Bericht nicht vorhanden',
  ueber_endstand: 'Tafel-Wert über dem Endstand laut Bericht (verworfen)',
  korrektur: 'Korrektur auf der Tafel',
  kein_bericht: 'Kein Spielbericht – Schütze unbekannt',
};

/** Warum ein Korb in der Schnellprüfung nach vorne kommt. */
export const UNSICHER = {
  sicherheit: 'geringe Sicherheit',
  abweichung: 'große Zeitabweichung',
  luecke: 'Lücke in der Tafel',
  geschaetzt: 'Zeit nur geschätzt',
};

/** Fehlerarten bei „Falsch“. */
export const FEHLER = {
  kein_korb: 'Kein Korb im Clip',
  zeit: 'Zeit daneben',
  team: 'Falsches Team',
  punkte: 'Falsche Punkte',
};

/** Clip je Korb: 8 s davor bis 2 s danach. */
export const CLIP = { vor: 8, nach: 2 };
/** Grenzen für „unsicher“. */
export const GRENZE = { abweichung: 5, sicherheit: 0.6 };

const SIDES = ['home', 'away'];
const s2 = (txt) => (txt ? parseInt(String(txt).slice(0, -2) || '0', 10) * 60 + parseInt(String(txt).slice(-2), 10) : null);
const round = (v, d = 1) => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d);
const isKorrektur = (r) => r.note === 'Korrektur auf der Tafel';

/** Zeilen der Korbliste, die geprüft werden: Körbe und Tafel-Korrekturen (keine verworfenen Freiwürfe, nichts Ignoriertes). */
export function checkRows(events) {
  return (events || []).filter((r) => !r.ignored && !r.missed && (r.pts > 0 || isKorrektur(r)));
}

/** Fester Schlüssel eines Korbs (bleibt beim Neu-Abgleichen gleich). */
export function rowKey(r) {
  return `${r.side}|${r.stand}|${isKorrektur(r) ? 'k' : 'b'}`;
}

/** Report-Ereignisse je Seite (Heim/Gast), berücksichtigt report_swap. */
function reportSides(report, swap) {
  if (!report?.teams) return null;
  const [h, a] = swap ? ['B', 'A'] : ['A', 'B'];
  return { home: report.teams[h]?.events || [], away: report.teams[a]?.events || [], endHome: report.teams[h]?.endstand, endAway: report.teams[a]?.endstand };
}

/** Quelle des Berichts: Play-by-Play (mit Spieluhr) oder TeamSL-PDF (nur Spielminute). */
export function reportSource(report) {
  if (!report?.teams) return null;
  return report.actions?.length ? 'play-by-play' : 'teamsl';
}

/** Sekunden je Ablesung: Abstand zur nächsten, höchstens 2 Schritte (Lücken im Scan zählen nicht). */
function sampleSpans(samples, step) {
  return samples.map((s, i) => {
    const next = samples[i + 1];
    const d = next ? next[0] - s[0] : step;
    return Math.max(0, Math.min(d, step * 2));
  });
}

/** Ist die Tafel im Fenster [t-vor, t+nach] irgendwo unlesbar oder fehlen dort Ablesungen? */
export function gapNear(samples, unreadable, step, t, { vor = CLIP.vor, nach = CLIP.nach } = {}) {
  if (t === null || t === undefined || !samples?.length) return true;
  const a = t - vor, b = t + nach;
  let lo = 0, hi = samples.length - 1;                     // erstes Bild ab a (binäre Suche)
  while (lo < hi) { const m = (lo + hi) >> 1; if (samples[m][0] < a) lo = m + 1; else hi = m; }
  let prev = lo > 0 ? samples[lo - 1][0] : null, any = false;
  for (let i = lo; i < samples.length; i++) {
    const ts = samples[i][0];
    if (ts < a) { prev = ts; continue; }
    if (ts > b) { if (prev !== null && ts - prev > Math.max(3 * step, 3)) return true; break; }
    any = true;
    if (unreadable?.[i]) return true;
    if (prev !== null && ts - prev > Math.max(3 * step, 3)) return true;
    prev = ts;
  }
  return !any;
}

/**
 * Zeitabweichung eines zugeordneten Korbs zwischen Tafel (Videozeit der Stand-Änderung) und Bericht.
 *  Play-by-Play: Bericht-Spieluhr → über die gescannte Uhr ins Video; Abweichung = Tafel − Bericht (Sekunden).
 *  TeamSL: nur die Spielminute bekannt; Abweichung = Abstand der gescannten Spielzeit zu dieser Minute (0, wenn darin).
 */
export function timeDeviation(row, ev, smoothed, source) {
  if (!ev || row.t === null || row.t === undefined || !smoothed?.length) return null;
  if (source === 'play-by-play') {
    if (ev.sec === null || ev.sec === undefined || !ev.viertel) return null;
    const exp = videoTimeFor(smoothed, ev.viertel, ev.sec);
    return exp === null ? null : row.t - exp;
  }
  if (!Number.isFinite(ev.minute)) return null;
  const sec = s2(nearest(smoothed, row.t, 'clock', 4));
  const period = nearest(smoothed, row.t, 'period', 4) || ev.viertel;
  const el = elapsedOf(period, sec);
  if (el === null) return null;
  const lo = (ev.minute - 1) * 60, hi = ev.minute * 60;
  return el < lo ? el - lo : el > hi ? el - hi : 0;
}

/**
 * Kern: rechnet den Prüfbericht aus vorbereiteten Teilen (so in Tests mit künstlichen Daten prüfbar).
 * input = { samples, step, changes: {home, away}, blocked: {home, away}, unreadable, smoothed,
 *           report, swap, events, videoDuration, scan }
 */
export function computeReport(input) {
  const { samples = [], step = 1, changes, blocked = {}, unreadable = [], smoothed = [], report = null, swap = false, events = [], videoDuration = null, scan = null, luecken = [], einrichtung = null } = input;
  const rs = reportSides(report, swap);
  const source = reportSource(report);

  // --- Scan ------------------------------------------------------------------
  const runs = scan?.runs || [];
  const scanInfo = {
    dauer_s: runs.length ? round(runs.reduce((s, r) => s + (r.ms || 0), 0) / 1000, 0) : null,
    laeufe: runs.length,
    schritt_s: scan?.step ?? step ?? null,
    von_s: round(scan?.from ?? null, 1), bis_s: round(scan?.to ?? null, 1),
    fertig: !!scan?.finished,
    spuren: runs.length ? Math.max(...runs.map((r) => r.spuren || 1)) : null,
    kamera_ausgleich: runs.length ? runs.some((r) => r.ausgleich) : null,
    zweitmeinung: runs.length ? runs.some((r) => r.zweitmeinung) : null,
    aufloesung: runs.find((r) => r.aufloesung)?.aufloesung || null,
    weg: scan?.weg || (runs.length ? 'video' : null),                 // 'webcodecs' = schneller Scan, 'video' = alter Weg
    phasen_ms: scan?.stats?.phasen_ms || null,                        // Messung je Phase (letzter Lauf)
    video_info: scan?.stats?.video || null,                            // Codec, Auflösung, Bildrate, Schlüsselbild-Abstand
    zaehler: scan?.stats ? { ablesungen: scan.stats.ablesungen ?? null, grob_bilder: scan.stats.grob_bilder ?? null, fein_bilder: scan.stats.fein_bilder ?? null, ausgefallen: scan.stats.ausgefallen ?? scan.stats.lesefehler ?? null, dekodiert: (scan.stats.grob_dekodiert ?? 0) + (scan.stats.fein_dekodiert ?? 0) || null, zweit_aufrufe: scan.stats.zweit_aufrufe ?? null } : null,
  };
  if (scanInfo.dauer_s !== null && Number.isFinite(scan?.to) && Number.isFinite(scan?.from) && scanInfo.dauer_s > 0) {
    scanInfo.tempo = round((scan.to - scan.from) / scanInfo.dauer_s, 1);   // x-fache Echtzeit
  }

  // --- Lesbare Tafel-Sekunden ------------------------------------------------------------
  // lesbar: keine unlesbare Strecke (mind. 3 Bilder am Stück, bei denen beide Stände nicht passen – Tafel verdeckt,
  // Kamera verschoben). einzelbilder: wie im Reiter „Scan“ – jedes Bild, bei dem ein Stand nicht passt, zählt als Fehllesung.
  const spans = sampleSpans(samples, step);
  let gescannt = 0, lesbar = 0, passend = 0;
  spans.forEach((d, i) => {
    gescannt += d;
    if (!unreadable?.[i]) lesbar += d;
    if (!blocked.home?.[i] && !blocked.away?.[i]) passend += d;
  });
  const tafel = {
    gescannt_s: round(gescannt, 0), lesbar_s: round(lesbar, 0), anteil: gescannt ? round(lesbar / gescannt, 3) : null,
    einzelbilder_passend: gescannt ? round(passend / gescannt, 3) : null,
    // Abschnitte ohne sichere Ablesungen (unlesbar / nicht gescannt) – nie still überspringen
    luecken: luecken.map((g) => ({ von_s: round(g.von, 1), bis_s: round(g.bis, 1), art: g.art, viertel: g.viertel ?? null })),
    luecken_s: round(luecken.reduce((s, g) => s + (g.bis - g.von), 0), 0),
  };

  // --- Körbe laut Tafel / laut Bericht -------------------------------------
  const tafelK = {}, berichtK = {};
  const ueber = { home: 0, away: 0 };
  for (const side of SIDES) {
    const ups = (changes?.[side]?.changes || []).filter((c) => c.to > c.from);
    tafelK[side] = { koerbe: ups.length, punkte: ups.reduce((s, c) => s + (c.to - c.from), 0) };
    if (rs) {
      const made = rs[side].filter((e) => !e.missed && e.pts > 0);
      berichtK[side] = { koerbe: made.length, punkte: made.reduce((s, e) => s + e.pts, 0) };
      const final = made.length ? made[made.length - 1].stand : Infinity;
      ueber[side] = (changes?.[side]?.changes || []).filter((c) => c.to > final || (c.to < c.from && c.from > final)).length;
    }
  }

  // --- Je Korb: zugeordnet? Grund? Abweichung? Unsicher? ---------------------
  const changeAt = (side, t) => (changes?.[side]?.changes || []).find((c) => Math.abs(c.t - t) < 0.011);
  const items = checkRows(events).map((r) => {
    const korr = isKorrektur(r);
    const ev = rs && !korr ? rs[r.side].find((e) => !e.missed && e.stand === r.stand) : null;
    const luecke = gapNear(samples, unreadable, step, r.t);
    const zugeordnet = !!rs && !korr && r.src === 'video' && r.pts > 0 && r.note !== 'Nicht im Spielbericht' && !!ev;
    let grund = null;
    if (!zugeordnet) {
      if (korr) grund = 'korrektur';
      else if (!rs) grund = 'kein_bericht';
      else if (r.note === 'Nicht im Spielbericht' || !ev) grund = 'nicht_im_bericht';
      else grund = luecke ? 'tafel_unlesbar' : 'tafel_nicht_erkannt';
    }
    const support = r.src === 'video' ? changeAt(r.side, r.t)?.support ?? null : null;
    const abw = zugeordnet ? timeDeviation(r, ev, smoothed, source) : null;
    const unsicher = [];
    if (r.status === 'pruefen' || (support !== null && support < GRENZE.sicherheit)) unsicher.push('sicherheit');
    if (r.src !== 'video') unsicher.push('geschaetzt');
    if (abw !== null && Math.abs(abw) > GRENZE.abweichung) unsicher.push('abweichung');
    if (luecke) unsicher.push('luecke');
    return {
      key: rowKey(r), id: r.id, side: r.side, t: r.t ?? null, pts: r.pts, stand: r.stand, score: r.score || null,
      nr: r.nr ?? null, viertel: r.viertel ?? null, clock: r.clock || null, src: r.src || null, status: r.status || null,
      korrektur: korr, zugeordnet, grund, support: round(support, 2), abw: round(abw, 1), luecke, unsicher,
      pruefung: r.pruefung || null,
    };
  });

  const count = (fn) => ({ home: items.filter((x) => x.side === 'home' && fn(x)).length, away: items.filter((x) => x.side === 'away' && fn(x)).length });
  const withTotal = (o) => ({ ...o, gesamt: o.home + o.away });
  const zugeordnet = withTotal(count((x) => x.zugeordnet));
  const sicher = withTotal(count((x) => x.zugeordnet && !x.unsicher.length));
  const gruende = {};
  for (const x of items) if (x.grund) gruende[x.grund] = (gruende[x.grund] || 0) + 1;
  if (ueber.home + ueber.away) gruende.ueber_endstand = ueber.home + ueber.away;
  const nicht = { gesamt: Object.values(gruende).reduce((s, n) => s + n, 0), gruende };

  // --- Zeitabweichung (nur zugeordnete Körbe mit Vergleichswert) --------------
  const abws = items.filter((x) => x.zugeordnet && x.abw !== null).map((x) => x.abw);
  const zeit = {
    quelle: source === 'play-by-play' ? 'spieluhr' : source === 'teamsl' ? 'spielminute' : null,
    n: abws.length,
    mittel_s: abws.length ? round(abws.reduce((s, v) => s + Math.abs(v), 0) / abws.length, 1) : null,
    max_s: abws.length ? round(Math.max(...abws.map(Math.abs)), 1) : null,
    mittel_vorzeichen_s: abws.length ? round(abws.reduce((s, v) => s + v, 0) / abws.length, 1) : null,
  };

  // --- Endstand -----------------------------------------------------------------
  const lastOf = (side) => { const c = changes?.[side]; if (!c) return null; return c.changes?.length ? c.changes[c.changes.length - 1].to : c.start ?? null; };
  const endTafel = { home: lastOf('home'), away: lastOf('away') };
  const endBericht = rs ? {
    home: Number.isFinite(rs.endHome) ? rs.endHome : rs.home.filter((e) => !e.missed).at(-1)?.stand ?? 0,
    away: Number.isFinite(rs.endAway) ? rs.endAway : rs.away.filter((e) => !e.missed).at(-1)?.stand ?? 0,
  } : null;
  const endstand = { tafel: endTafel, bericht: endBericht, gleich: endBericht ? endTafel.home === endBericht.home && endTafel.away === endBericht.away : null };

  // --- Reihenfolge der Schnellprüfung: unsichere zuerst, dann der Rest, jeweils nach Zeit --------------
  const byT = (a, b) => (a.t ?? Infinity) - (b.t ?? Infinity);
  const order = [...items.filter((x) => x.unsicher.length).sort(byT), ...items.filter((x) => !x.unsicher.length).sort(byT)];

  return {
    video: { laenge_s: round(videoDuration, 0) },
    scan: scanInfo,
    einrichtung,
    tafel,
    bericht: { quelle: source },
    koerbe: { tafel: tafelK, bericht: rs ? berichtK : null, zugeordnet, sicher, nicht_zugeordnet: nicht, geprueft_werden: items.length },
    zeit,
    endstand,
    items: order,
    pruefung: reviewSummary(order),
  };
}

/** Quote nach der Prüfung: automatisch richtig = bestätigt / geprüft, getrennt nach Heim und Gast. */
export function reviewSummary(items) {
  const part = (list) => {
    const done = list.filter((x) => x.pruefung?.v);
    const ok = done.filter((x) => x.pruefung.v === 'ok').length;
    return { geprueft: done.length, bestaetigt: ok, quote: done.length ? round(ok / done.length, 3) : null };
  };
  const fehler = {};
  for (const x of items) {
    const p = x.pruefung;
    if (!p?.v || p.v === 'ok') continue;
    const k = p.v === 'spieler' ? 'anderer_spieler' : `falsch:${p.grund || 'ohne_grund'}`;
    fehler[k] = (fehler[k] || 0) + 1;
  }
  return {
    ...part(items),
    offen: items.filter((x) => !x.pruefung?.v).length,
    home: part(items.filter((x) => x.side === 'home')),
    away: part(items.filter((x) => x.side === 'away')),
    fehlerarten: fehler,
  };
}

/** Alle Teile aus einem Spiel holen und den Prüfbericht rechnen. */
export function reportFor(game) {
  const samples = game?.scan?.samples || [];
  const opts = scoreOpts(game);
  const step = game?.scan?.step || 1;
  let changes = null, blocked = {}, unreadable = [], smoothed = [], luecken = [], beginn = null;
  if (samples.length) {
    changes = scoreChanges(samples, opts);
    blocked = { home: changes.home.blocked || [], away: changes.away.blocked || [] };
    const a = analyse(samples, opts);
    unreadable = a.blocked || [];
    luecken = a.luecken || [];
    beginn = a.beginn ?? null;
    smoothed = smoothSamples(samples, opts);
  }
  // Einrichtung vor dem Scan: Spielbeginn, bestätigte Felder, Abschnitte (Kamera bewegt), 60-Sekunden-Probe
  const c = game?.calibration || {};
  const einrichtung = {
    spielbeginn_s: round(c.spielbeginn?.t ?? beginn ?? null, 1), spielbeginn_quelle: c.spielbeginn?.t != null ? (c.spielbeginn.manuell ? 'manuell' : 'einrichtung') : beginn != null ? 'uhr' : null,
    bestaetigt: confirmState(c).ok, abschnitte: fieldSets(c).length,
    kamera_bewegt: (c.positionen?.moves || []).length,
    probe: c.probe ? { gesamt: c.probe.gesamt, heim: round(c.probe.felder?.home?.lesbar ?? null, 3), gast: round(c.probe.felder?.away?.lesbar ?? null, 3), uhr: round(c.probe.felder?.clock?.lesbar ?? null, 3), weg: c.probe.weg } : null,
  };
  return computeReport({
    samples, step, changes, blocked, unreadable, smoothed, luecken, einrichtung,
    report: game?.report || null, swap: !!game?.report_swap, events: game?.events || [],
    videoDuration: game?.video_duration ?? null, scan: game?.scan || null,
  });
}

/**
 * Export „pruefbericht.json“: nur Zahlen, Zeiten, Spielstände, Trikotnummern und Fehlerarten.
 * Keine Namen (weder Spieler noch Mannschaften), keine Bilder, keine Videodaten, kein Dateiname.
 * env = { appVersion, geraet: {...}, hallenPreset, kamera: {...}, pruefDauerS }
 */
export function exportReport(rep, env = {}) {
  const team = (s) => (s === 'home' ? 'heim' : 'gast');
  const hg = (o) => (o ? { heim: o.home, gast: o.away, ...(o.gesamt !== undefined ? { gesamt: o.gesamt } : {}) } : null);
  const kp = (o) => (o ? { heim: o.home, gast: o.away } : null);
  const quote = (p) => ({ geprueft: p.geprueft, bestaetigt: p.bestaetigt, quote: p.quote });
  return {
    format: 'prostats-v2/pruefbericht',
    version: 1,
    erstellt: env.erstellt || new Date().toISOString(),
    app: { version: env.appVersion || null },
    geraet: env.geraet || null,
    halle: { preset: env.hallenPreset || null, kamera: env.kamera || null },
    video: { laenge_s: rep.video.laenge_s },
    scan: rep.scan,
    einrichtung: rep.einrichtung || null,
    tafel: rep.tafel,
    bericht: rep.bericht,
    koerbe: {
      tafel: kp(rep.koerbe.tafel),
      bericht: kp(rep.koerbe.bericht),
      zugeordnet: hg(rep.koerbe.zugeordnet),
      zugeordnet_sicher: hg(rep.koerbe.sicher),
      nicht_zugeordnet: rep.koerbe.nicht_zugeordnet,
      geprueft_werden: rep.koerbe.geprueft_werden,
    },
    zeitabweichung: rep.zeit,
    endstand: {
      tafel: rep.endstand.tafel ? `${rep.endstand.tafel.home ?? '–'}:${rep.endstand.tafel.away ?? '–'}` : null,
      bericht: rep.endstand.bericht ? `${rep.endstand.bericht.home}:${rep.endstand.bericht.away}` : null,
      gleich: rep.endstand.gleich,
    },
    pruefung: {
      dauer_s: env.pruefDauerS ?? null,
      ...quote(rep.pruefung), offen: rep.pruefung.offen,
      heim: quote(rep.pruefung.home), gast: quote(rep.pruefung.away),
      fehlerarten: rep.pruefung.fehlerarten,
    },
    koerbe_liste: rep.items.map((x, i) => ({
      reihenfolge: i + 1,
      team: team(x.side),
      videozeit_s: round(x.t, 1),
      viertel: x.viertel,
      spieluhr: x.clock,
      stand: x.score,
      punkte: x.pts,
      trikot_auto: x.pruefung?.nrAuto !== undefined ? x.pruefung.nrAuto : x.nr,
      trikot_geprueft: x.pruefung?.v === 'spieler' ? x.pruefung.nr ?? null : x.pruefung?.v === 'ok' ? x.nr : null,
      quelle: x.src,
      status: x.status,
      korrektur: x.korrektur,
      zugeordnet: x.zugeordnet,
      grund: x.grund,
      sicherheit: x.support,
      abweichung_s: x.abw,
      luecke: x.luecke,
      unsicher: x.unsicher,
      ergebnis: x.pruefung?.v === 'ok' ? 'stimmt' : x.pruefung?.v === 'falsch' ? 'falsch' : x.pruefung?.v === 'spieler' ? 'anderer_spieler' : null,
      fehlerart: x.pruefung?.v === 'falsch' ? x.pruefung.grund || null : null,
    })),
  };
}

/** Kurze Geräte-Angabe aus dem User-Agent (für den Export). */
export function deviceInfo(nav = {}, scr = {}) {
  const ua = nav.userAgent || '';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'unbekannt';
  const os = /iPad/.test(ua) || (/Macintosh/.test(ua) && (nav.maxTouchPoints || 0) > 1) ? 'iPadOS' : /iPhone/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'unbekannt';
  const touch = (nav.maxTouchPoints || 0) > 0;
  const w = scr.width || null, hgt = scr.height || null;
  const art = /iPad/.test(ua) || os === 'iPadOS' || (/Android/.test(ua) && !/Mobile/.test(ua)) ? 'Tablet' : /iPhone|Mobile/.test(ua) ? 'Handy' : touch && Math.min(w || 0, hgt || 0) >= 600 ? 'Tablet' : 'PC';
  return { browser, system: os, art, touch, bildschirm: w && hgt ? `${w}x${hgt}` : null, pixel_ratio: scr.dpr || null, user_agent: ua || null };
}
