// Prüfbericht: Kennzahlen, Reihenfolge der Schnellprüfung, Quote, Export ohne Namen.
// Nur künstliche Daten (Spieler heißen „Test A1“ usw.).
import { computeReport, reportFor, exportReport, reviewSummary, gapNear, deviceInfo, checkRows, rowKey } from '../src/core/pruefung.js';
import { scoreChanges, smoothSamples } from '../src/core/timeline.js';
import { matchEvents } from '../src/core/match.js';
import { scoreOpts } from '../src/core/gameopts.js';

let fails = 0;
const ok = (cond, msg) => { if (cond) console.log(`ok – ${msg}`); else { console.log(`FEHLER – ${msg}`); fails++; } };
const near = (a, b, tol = 0.051) => a !== null && Math.abs(a - b) <= tol;
const mmss = (sec) => `${Math.floor(sec / 60)}${String(sec % 60).padStart(2, '0')}`;

// ---------------------------------------------------------------------------------------------
// 1) Genau ausgerechnet: 100 s gescannt (1 Bild/s), Tafel 40–49 s unlesbar, Play-by-Play-Bericht
// ---------------------------------------------------------------------------------------------
{
  const samples = Array.from({ length: 100 }, (_, t) => [t, null, null, null, null, null]);
  const blk = samples.map((_, t) => t >= 40 && t <= 49);
  // Uhr läuft ab 10:00 im 1. Viertel: Videozeit t ↔ Restzeit 600 − t
  const smoothed = samples.map(([t]) => [t, null, null, mmss(600 - t), 1, 'run', null, null, null]);
  const changes = {
    home: { start: 0, changes: [
      { t: 10, from: 0, to: 2, support: 0.9 },
      { t: 30, from: 2, to: 4, support: 0.4 },        // geringe Sicherheit
      { t: 60, from: 4, to: 7, support: 0.95 },
      { t: 80, from: 7, to: 9, support: 0.9 },        // über dem Endstand laut Bericht (7) → verworfen
    ] },
    away: { start: 0, changes: [
      { t: 20, from: 0, to: 3, support: 0.9 },
      { t: 70, from: 3, to: 5, support: 0.9 },
    ] },
  };
  const report = {
    actions: [{ dummy: true }],                        // Play-by-Play (mit Spieluhr)
    teams: {
      A: { endstand: 7, events: [
        { nr: '4', name: 'Test A1', viertel: 1, pts: 2, stand: 2, sec: 600 - 12, missed: false },   // Tafel 10 → −2 s
        { nr: '5', name: 'Test A2', viertel: 1, pts: 2, stand: 4, sec: 600 - 29, missed: false },   // Tafel 30 → +1 s
        { nr: '6', name: 'Test A3', viertel: 1, pts: 3, stand: 7, sec: 600 - 52, missed: false },   // Tafel 60 → +8 s
      ] },
      B: { endstand: 6, events: [
        { nr: '7', name: 'Test B1', viertel: 1, pts: 3, stand: 3, sec: 600 - 20, missed: false },   // Tafel 20 → 0 s
        { nr: '8', name: 'Test B2', viertel: 1, pts: 1, stand: 4, sec: 600 - 45, missed: false },   // nicht auf der Tafel (unlesbar)
        { nr: '8', name: 'Test B2', viertel: 1, pts: 0, stand: 4, sec: 600 - 45, missed: true },
        { nr: '9', name: 'Test B3', viertel: 1, pts: 2, stand: 6, sec: 600 - 69, missed: false },   // Tafel 70 hat 3→5: passt nicht
      ] },
    },
  };
  const events = [
    { id: 'a', side: 'home', t: 10, src: 'video', pts: 2, stand: 2, nr: '4', name: 'Test A1', status: 'ok', score: '2:0' },
    { id: 'b', side: 'home', t: 30, src: 'video', pts: 2, stand: 4, nr: '5', name: 'Test A2', status: 'ok', score: '4:3' },
    { id: 'c', side: 'home', t: 60, src: 'video', pts: 3, stand: 7, nr: '6', name: 'Test A3', status: 'ok', score: '7:4' },
    { id: 'd', side: 'away', t: 20, src: 'video', pts: 3, stand: 3, nr: '7', name: 'Test B1', status: 'ok', score: '2:3' },
    { id: 'e', side: 'away', t: 45, src: 'spieluhr', pts: 1, stand: 4, nr: '8', name: 'Test B2', status: 'pruefen', note: 'Über die Spieluhr ins Video gelegt', score: '4:4' },
    { id: 'f', side: 'away', t: 45, src: 'geschaetzt', pts: 0, stand: 4, nr: '8', name: 'Test B2', missed: true, status: 'geschaetzt', score: '4:4' },
    { id: 'g', side: 'away', t: 70, src: 'video', pts: 2, stand: 5, nr: null, name: '', status: 'pruefen', note: 'Nicht im Spielbericht', score: '7:5' },
    { id: 'h', side: 'away', t: 74, src: 'geschaetzt', pts: 2, stand: 6, nr: '9', name: 'Test B3', status: 'geschaetzt', note: 'Im Video nicht erkannt, Zeit geschaetzt', score: '7:6' },
  ];
  const rep = computeReport({
    samples, step: 1, changes, blocked: { home: blk, away: blk.map(() => false) }, unreadable: blk, smoothed, report, swap: false, events,
    videoDuration: 5400.4, scan: { step: 1, from: 0, to: 100, finished: true, runs: [{ ms: 61000, spuren: 2, ausgleich: true, zweitmeinung: false, aufloesung: [1920, 1080] }, { ms: 14000, spuren: 1 }] },
  });

  ok(rep.video.laenge_s === 5400, 'Videolänge gerundet auf Sekunden');
  ok(rep.scan.dauer_s === 75 && rep.scan.laeufe === 2, 'Scan-Dauer = Summe der Läufe (61 s + 14 s)');
  ok(rep.scan.tempo === 1.3 && rep.scan.spuren === 2 && rep.scan.kamera_ausgleich === true, 'Scan-Tempo, Spuren, Kamera-Ausgleich');
  ok(rep.tafel.gescannt_s === 100 && rep.tafel.lesbar_s === 90 && rep.tafel.anteil === 0.9 && rep.tafel.einzelbilder_passend === 0.9, 'Lesbare Tafel-Sekunden 90 von 100');
  ok(rep.koerbe.tafel.home.koerbe === 4 && rep.koerbe.tafel.away.koerbe === 2, 'Körbe laut Tafel 4 : 2');
  ok(rep.koerbe.bericht.home.koerbe === 3 && rep.koerbe.bericht.away.koerbe === 3 && rep.koerbe.bericht.away.punkte === 6, 'Körbe laut Bericht 3 : 3 (verworfener Freiwurf zählt nicht)');
  ok(rep.koerbe.zugeordnet.home === 3 && rep.koerbe.zugeordnet.away === 1 && rep.koerbe.zugeordnet.gesamt === 4, 'Automatisch zugeordnet 3 + 1');
  const g = rep.koerbe.nicht_zugeordnet.gruende;
  ok(g.tafel_unlesbar === 1 && g.nicht_im_bericht === 1 && g.tafel_nicht_erkannt === 1 && g.ueber_endstand === 1 && rep.koerbe.nicht_zugeordnet.gesamt === 4,
    `Nicht zugeordnet mit Grund: ${JSON.stringify(g)}`);
  ok(rep.zeit.quelle === 'spieluhr' && rep.zeit.n === 4, 'Zeitabweichung über die Spieluhr an 4 Körben');
  ok(near(rep.zeit.mittel_s, 2.8) && near(rep.zeit.max_s, 8) && near(rep.zeit.mittel_vorzeichen_s, 1.8), `Abweichung Ø ${rep.zeit.mittel_s} s, max ${rep.zeit.max_s} s`);
  ok(rep.endstand.tafel.home === 9 && rep.endstand.bericht.home === 7 && rep.endstand.gleich === false, 'Endstand Tafel 9:5 vs. Bericht 7:6');

  const keys = rep.items.map((x) => x.id);
  ok(rep.items.length === 7, 'Verworfener Freiwurf wird nicht geprüft');
  ok(JSON.stringify(keys) === JSON.stringify(['b', 'e', 'c', 'g', 'h', 'a', 'd']), `Unsichere zuerst: ${keys.join(',')}`);
  const byId = Object.fromEntries(rep.items.map((x) => [x.id, x]));
  ok(byId.b.unsicher.includes('sicherheit'), 'Geringe Sicherheit (Unterstützung 0,4) erkannt');
  ok(byId.c.unsicher.includes('abweichung') && near(byId.c.abw, 8), 'Große Abweichung (8 s) erkannt');
  ok(byId.e.unsicher.includes('luecke') && byId.e.grund === 'tafel_unlesbar', 'Lücke in der Tafel erkannt');
  ok(byId.a.unsicher.length === 0 && byId.d.unsicher.length === 0, 'Sichere Körbe ohne Hinweis');

  // Schnellprüfung: Ergebnisse an den Zeilen
  const reviewed = events.map((r) => ({ ...r }));
  const set = (id, p) => { reviewed.find((r) => r.id === id).pruefung = p; };
  set('a', { v: 'ok' }); set('b', { v: 'ok' }); set('c', { v: 'spieler', nr: '11', nrAuto: '6' });
  set('d', { v: 'ok' }); set('g', { v: 'falsch', grund: 'kein_korb' });
  const rep2 = computeReport({ samples, step: 1, changes, blocked: { home: blk, away: blk.map(() => false) }, unreadable: blk, smoothed, report, events: reviewed });
  const p = rep2.pruefung;
  ok(p.geprueft === 5 && p.bestaetigt === 3 && p.quote === 0.6 && p.offen === 2, 'Quote gesamt 3/5 = 60 %, 2 offen');
  ok(p.home.quote === 0.667 && p.away.quote === 0.5, 'Quote Heim 2/3, Gast 1/2');
  ok(p.fehlerarten.anderer_spieler === 1 && p.fehlerarten['falsch:kein_korb'] === 1, 'Fehlerarten gezählt');

  // Export: keine Namen, nur Zahlen/Zeiten/Stände/Trikotnummern
  const ex = exportReport(rep2, { appVersion: 'test', hallenPreset: 'Halle Test', kamera: { standort: 'Tribüne' }, pruefDauerS: 312, erstellt: '2026-01-01T00:00:00Z',
    geraet: deviceInfo({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0', maxTouchPoints: 0 }, { width: 1920, height: 1080, dpr: 1 }) });
  const txt = JSON.stringify(ex);
  ok(!/Test [AB]\d/.test(txt) && !/"name"/.test(txt), 'Export enthält keine Spielernamen');
  ok(ex.format === 'prostats-v2/pruefbericht' && ex.app.version === 'test' && ex.halle.preset === 'Halle Test', 'Export: Format, App-Version, Hallen-Preset');
  ok(ex.koerbe_liste.length === 7 && ex.koerbe_liste.find((x) => x.videozeit_s === 60).trikot_auto === '6' && ex.koerbe_liste.find((x) => x.videozeit_s === 60).trikot_geprueft === '11', 'Export: Trikot automatisch 6, geprüft 11');
  ok(ex.pruefung.dauer_s === 312 && ex.pruefung.heim.quote === 0.667 && ex.geraet.art === 'PC', 'Export: Prüfdauer, Quote Heim, Gerät PC');
  ok(ex.endstand.tafel === '9:5' && ex.endstand.bericht === '7:6', 'Export: Endstände als Text');
}

// ---------------------------------------------------------------------------------------------
// 2) TeamSL (nur Spielminute) und ohne Bericht
// ---------------------------------------------------------------------------------------------
{
  const samples = Array.from({ length: 200 }, (_, t) => [t, null, null, null, null, null]);
  const smoothed = samples.map(([t]) => [t, null, null, mmss(600 - t), 1, 'run', null, null, null]);
  const changes = { home: { start: 0, changes: [{ t: 50, from: 0, to: 2, support: 1 }, { t: 150, from: 2, to: 4, support: 1 }] }, away: { start: 0, changes: [] } };
  const report = { teams: { A: { endstand: 4, events: [
    { nr: '4', name: 'Test C1', viertel: 1, minute: 1, pts: 2, stand: 2, missed: false },   // gespielt 50 s: in Minute 1 → 0
    { nr: '5', name: 'Test C2', viertel: 1, minute: 2, pts: 2, stand: 4, missed: false },   // gespielt 150 s: Minute 2 endet bei 120 → +30
  ] }, B: { endstand: 0, events: [] } } };
  const events = [
    { id: 'x', side: 'home', t: 50, src: 'video', pts: 2, stand: 2, nr: '4', status: 'ok', score: '2:0' },
    { id: 'y', side: 'home', t: 150, src: 'video', pts: 2, stand: 4, nr: '5', status: 'ok', score: '4:0' },
  ];
  const rep = computeReport({ samples, step: 1, changes, blocked: {}, unreadable: [], smoothed, report, events });
  ok(rep.bericht.quelle === 'teamsl' && rep.zeit.quelle === 'spielminute', 'TeamSL: Abweichung über die Spielminute');
  ok(rep.items.find((x) => x.id === 'x').abw === 0 && rep.items.find((x) => x.id === 'y').abw === 30, 'TeamSL: 0 s in der Minute, 30 s daneben');
  ok(rep.endstand.gleich === true && rep.scan.dauer_s === null, 'Endstand gleich; Scan ohne Messung → null');

  const rep0 = computeReport({ samples, step: 1, changes, blocked: {}, unreadable: [], smoothed, report: null, events: events.map((r) => ({ ...r, nr: null })) });
  ok(rep0.koerbe.bericht === null && rep0.koerbe.zugeordnet.gesamt === 0 && rep0.koerbe.nicht_zugeordnet.gruende.kein_bericht === 2, 'Ohne Bericht: Grund „kein Spielbericht“');
}

// ---------------------------------------------------------------------------------------------
// 3) Hilfsfunktionen
// ---------------------------------------------------------------------------------------------
{
  const s = [[0], [1], [2], [3], [10], [11], [12]];
  ok(gapNear(s, [], 1, 2) === true, 'Lücke: fehlende Ablesungen 3 → 10 s im Fenster');
  ok(gapNear(s.map((x, i) => [i]), [], 1, 3) === false, 'Keine Lücke bei durchgehenden Ablesungen');
  ok(gapNear(s, [], 1, null) === true, 'Ohne Zeit gilt als Lücke');
  const ipad = deviceInfo({ userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit Safari/604.1', maxTouchPoints: 5 }, { width: 1024, height: 1366, dpr: 2 });
  ok(ipad.art === 'Tablet' && ipad.system === 'iPadOS' && ipad.browser === 'Safari', 'Gerät: iPad = Tablet, Safari');
  const mac = deviceInfo({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit Safari/605.1', maxTouchPoints: 5 }, { width: 1024, height: 1366 });
  ok(mac.art === 'Tablet' && mac.system === 'iPadOS', 'Gerät: iPad im Desktop-Modus erkannt');
  ok(rowKey({ side: 'home', stand: 12, note: '' }) === 'home|12|b' && rowKey({ side: 'away', stand: 9, note: 'Korrektur auf der Tafel' }) === 'away|9|k', 'Fester Schlüssel je Korb');
  ok(checkRows([{ pts: 2 }, { pts: 0, missed: true }, { pts: 2, ignored: true }, { pts: -2, note: 'Korrektur auf der Tafel' }]).length === 2, 'Geprüft werden Körbe und Korrekturen');
  const sum = reviewSummary([]);
  ok(sum.quote === null && sum.geprueft === 0, 'Leere Prüfung: Quote unbekannt');
}

// ---------------------------------------------------------------------------------------------
// 4) Ganze Kette mit künstlichem Spiel: Tafel-Ablesungen mit Ziffern-Wahrscheinlichkeiten → Abgleich → Prüfbericht
// ---------------------------------------------------------------------------------------------
{
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const CH = '0123456789x';
  const enc = (chars, conf) => chars.map((c) => [...CH].map((d) => Math.min(35, Math.round(-Math.log(d === c ? conf : (1 - conf) / 10) / 0.35)).toString(36)).join('')).join('');
  const noisy = (txt, p) => txt.split('').map((c) => (rnd() < p ? CH[Math.floor(rnd() * 11)] : c));
  const clockTxt = (c) => `${Math.floor(c / 60)}${String(c % 60).padStart(2, '0')}`.padStart(4, 'x');
  const samples = [];
  let t = 0, hs = 0, as = 0;
  const evA = [], evB = [], actions = [];
  // Körbe: [Restzeit, Team, Punkte]
  const plan = new Map([[580, ['A', 2]], [560, ['B', 3]], [530, ['A', 2]], [505, ['B', 2]], [470, ['A', 3]], [440, ['B', 1]], [415, ['A', 2]], [380, ['B', 2]], [350, ['A', 2]], [320, ['B', 3]]]);
  let nrA = 3, nrB = 10;
  for (let c = 600; c >= 300; c--) {
    const p = plan.get(c);
    if (p) {
      const [T, pts] = p;
      const nr = String(T === 'A' ? nrA++ : nrB++);
      if (T === 'A') { hs += pts; evA.push({ nr, name: `Test ${T}${nr}`, viertel: 1, minute: 10 - Math.floor(c / 60) + 0, pts, stand: hs, missed: false, sec: c }); }
      else { as += pts; evB.push({ nr, name: `Test ${T}${nr}`, viertel: 1, minute: 10 - Math.floor(c / 60) + 0, pts, stand: as, missed: false, sec: c }); }
      actions.push({ period: 1, sec: c, side: T, pts });
    }
    const garbage = c <= 445 && c > 433;                                    // 12 s Tafel unlesbar (Korb bei 440 fällt hinein)
    const P = garbage
      ? { h: enc(['x', '8'], 0.9), a: enc(['5', '5'], 0.9), c: enc(['x', '8', '1', '2'], 0.9), p: enc(['7'], 0.9) }
      : { h: enc(noisy(String(hs).padStart(2, 'x'), 0.05), 0.85), a: enc(noisy(String(as).padStart(2, 'x'), 0.05), 0.85), c: enc(noisy(clockTxt(c), 0.05), 0.85), p: enc(['1'], 0.85) };
    samples.push([t, null, null, null, null, P]);
    t++;
  }
  const report = { actions, teams: { A: { endstand: hs, events: evA, spieler: [] }, B: { endstand: as, events: evB, spieler: [] } } };
  const game = { report, report_swap: false, video_duration: 301, scan: { step: 1, from: 0, to: 301, finished: true, samples, runs: [{ ms: 20000, spuren: 1 }] } };
  const opts = scoreOpts(game);
  game.events = matchEvents({ changes: scoreChanges(samples, opts), report, swap: false, samples: smoothSamples(samples, opts) });
  const rep = reportFor(game);
  console.log(`   Kette: Tafel ${rep.koerbe.tafel.home.koerbe}+${rep.koerbe.tafel.away.koerbe} Körbe, Bericht ${rep.koerbe.bericht.home.koerbe}+${rep.koerbe.bericht.away.koerbe}, zugeordnet ${rep.koerbe.zugeordnet.gesamt}, Abweichung Ø ${rep.zeit.mittel_s} s / max ${rep.zeit.max_s} s, lesbar ${Math.round(rep.tafel.anteil * 100)} %`);
  ok(rep.koerbe.bericht.home.koerbe === 5 && rep.koerbe.bericht.away.koerbe === 5, 'Kette: 10 Körbe im Bericht');
  ok(rep.koerbe.zugeordnet.gesamt >= 9, 'Kette: mindestens 9 von 10 Körben automatisch zugeordnet');
  ok(rep.endstand.gleich === true, `Kette: Endstand Tafel = Bericht (${hs}:${as})`);
  ok(rep.tafel.anteil > 0.9 && rep.tafel.anteil < 0.99, 'Kette: unlesbare Strecke senkt den lesbaren Anteil');
  ok(rep.zeit.n >= 9 && rep.zeit.mittel_s <= 3, 'Kette: Zeitabweichung klein (Tafel zeigt den Korb sofort)');
  const first = rep.items[0];
  ok(first.unsicher.length > 0 && first.side === 'away' && first.stand === 6, 'Kette: Korb in der unlesbaren Strecke steht in der Schnellprüfung vorne');
}

console.log(fails ? `\n${fails} Prüfungen fehlgeschlagen.` : '\nAlle Prüfbericht-Tests bestanden.');
if (fails) process.exitCode = 1;
