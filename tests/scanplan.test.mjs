// Schneller Scan: Planung Grob-/Feindurchgang, Zusammenführen, PaddleOCR-Auswahl, Zeitmessung (künstliche Daten).
import { gops, coarsePlan, finePlan, framesPlan, splitFeed, mergeWindows, changeWindows, mergeRows, thin, paddleTargets, phaseTimer, tempo, restzeit, usOf } from '../src/core/scanplan.js';

let fails = 0;
const ok = (c, m) => { if (c) console.log(`ok – ${m}`); else { console.log(`FEHLER – ${m}`); fails++; } };

/** Künstliche Bild-Tabelle: fps, Länge, Schlüsselbild alle gop Bilder, optional B-Frames (Anzeige-Reihenfolge vertauscht). */
function table(fps, seconds, gop, bframes = false) {
  const n = Math.round(fps * seconds);
  const time = new Float64Array(n), sync = new Uint8Array(n);
  for (let i = 0; i < n; i++) { time[i] = i / fps; sync[i] = i % gop === 0 ? 1 : 0; }
  if (bframes) {   // Dekodier-Reihenfolge I P B B P B B …: Anzeigezeiten paarweise vertauscht (geschlossene GOP)
    for (let i = 1; i + 1 < n; i += 3) if ((i + 1) % gop !== 0 && i % gop !== 0) { const x = time[i]; time[i] = time[i + 1]; time[i + 1] = x; }
  }
  return { count: n, time, sync, offset: Float64Array.from({ length: n }, (_, i) => i * 1000), size: new Uint32Array(n).fill(1000) };
}

// --- Grobdurchgang -----------------------------------------------------------------------------
{
  const s = table(30, 600, 30, true);                   // Schlüsselbild jede Sekunde
  const p = coarsePlan(s, { todo: [[0, 600]], keyInterval: 1 });
  ok(p.mode === 'schluessel' && p.n === 600 && p.feed.length === 600 && p.feed.every((i) => s.sync[i]), 'Schlüsselbilder alle 1 s: nur 600 Schlüsselbilder dekodieren und lesen (statt 18 000 Bilder)');
  const q = coarsePlan(s, { todo: [[100, 200]], keyInterval: 1 });
  ok(q.n === 101 && Math.min(...q.feed.map((i) => s.time[i])) >= 100 && Math.max(...q.feed.map((i) => s.time[i])) <= 200, 'Fortsetzen: nur offene Abschnitte');
}
{
  const s = table(30, 120, 150, true);                  // Schlüsselbild alle 5 s
  const p = coarsePlan(s, { todo: [[0, 119]], keyInterval: 5 });
  const wantT = [...p.want].map((u) => u / 1e6).sort((a, b) => a - b);
  ok(p.mode === 'sekunde' && p.n === 120 && wantT.every((t, i) => Math.abs(t - i) < 0.02), 'Schlüsselbilder seltener als alle 2 s: 1 Bild pro Sekunde');
  ok(p.feed.length === s.count && s.sync[p.feed[0]], 'dafür ganze Gruppen ab dem Schlüsselbild dekodieren');
}
// --- Gruppen, Aufteilen auf Decoder --------------------------------------------------------------
{
  const s = table(30, 60, 30);
  ok(gops(s).length === 60 && gops(s)[1].start === 30 && gops(s)[1].end === 60, 'Bildgruppen erkannt');
  const feed = Array.from({ length: s.count }, (_, i) => i);
  const parts = splitFeed(feed, s, 3);
  ok(parts.length === 3 && parts.every((x) => s.sync[x[0]]) && parts.reduce((n, x) => n + x.length, 0) === feed.length && Math.max(...parts.map((x) => x.length)) <= 630, 'Auf 3 Decoder verteilt, jeder Teil beginnt mit Schlüsselbild');
}
// --- Fenster und Feindurchgang -------------------------------------------------------------------
{
  const w = mergeWindows([[10, 16], [14, 20], [20.3, 25], [40, 46], [-2, 3]], { from: 0, to: 44 });
  ok(JSON.stringify(w) === JSON.stringify([[0, 3], [10, 25], [40, 44]]), `Fenster zusammengeführt: ${JSON.stringify(w)}`);
  const s = table(30, 60, 60, true);                    // Schlüsselbild alle 2 s
  const f = finePlan(s, [[10, 13]], { all: true });
  const wt = [...f.want].map((u) => u / 1e6);
  ok(f.n === 91 && wt.every((t) => t >= 10 && t <= 13), 'Feindurchgang: alle 91 Bilder in 10–13 s');
  ok(f.feed.length === 120 && s.sync[f.feed[0]] && s.time[f.feed[0]] === 10, 'dekodiert werden nur die 2 berührten Gruppen');
  const g1 = finePlan(s, [[10, 13]], { step: 1, have: [10, 12] });
  ok(g1.n === 2 && g1.want.has(usOf(11)) && g1.want.has(usOf(13)), 'Feindurchgang (Raster): nur 11 s und 13 s – 10 s und 12 s sind schon gelesen');
  ok(g1.feed.length === 31 + 31 && s.sync[g1.feed[0]], 'dekodiert je Gruppe nur bis zum gebrauchten Bild');
  const g2 = finePlan(table(30, 60, 30), [[10, 13]], { step: 1, have: [10, 11, 12, 13] });
  ok(g2.n === 0 && g2.feed.length === 0, 'Schlüsselbilder schon jede Sekunde gelesen: Feindurchgang hat nichts zu tun');
  const g3 = finePlan(table(30, 60, 30), [[10, 12]], { step: 0.5, have: [10, 11, 12] });
  ok(g3.n === 2 && g3.want.has(usOf(10.5)) && g3.want.has(usOf(11.5)), '2 Ablesungen pro Sekunde: die halben Sekunden werden ergänzt');
  const fp = framesPlan(s, [21.01, 33.5]);
  // Gruppen 600–659 und 960–1019: dekodiert wird je Gruppe nur bis zum gebrauchten Bild
  const i33 = [...s.time].reduce((b, t, i) => (Math.abs(t - 33.5) < Math.abs(s.time[b] - 33.5) ? i : b), 0);
  ok(fp.n === 2 && fp.want.has(usOf(s.time[630])) && fp.feed.length === (630 - 600 + 1) + (i33 - 960 + 1) && fp.feed[0] === 600, 'Einzelne Bilder (PaddleOCR): nur ihre Gruppen, je bis zum gebrauchten Bild');
}
// --- Zusammenführen für den Verlauf --------------------------------------------------------------
{
  const coarse = Array.from({ length: 31 }, (_, k) => [k * 2, 1, 1, null, 1]);          // alle 2 s (Schlüsselbilder)
  const fine = Array.from({ length: 6 * 30 + 1 }, (_, k) => [20 + k / 30, 2, 1, null, 1]); // 20–26 s jedes Bild
  const rows = mergeRows(coarse, fine, [[20, 26]], 1);
  const gaps = rows.slice(1).map((r, i) => r[0] - rows[i][0]);
  ok(gaps.every((g) => g >= 0.6 - 1e-9), 'Abstände ≥ 0,6 s (passt zum Verlauf)');
  ok([21, 23, 25].every((g) => rows.some((r) => Math.abs(r[0] - g) < 0.02)), 'im Fenster jede Sekunde eine Ablesung');
  ok(rows.filter((r) => r[0] < 20 || r[0] > 26).length === 27, 'außerhalb die Schlüsselbilder');
  ok(thin([[0], [0.3], [0.7], [1.2]], 1).length === 2, 'zu dichte Ablesungen zusammengefasst');
}
// --- Fenster aus einem künstlichen Spiel (Ziffern-Wahrscheinlichkeiten wie das Netz) ----------
let samples;
{
  let seed = 5;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const CH = '0123456789x';
  const enc = (chars, conf) => chars.map((c) => [...CH].map((d) => Math.min(35, Math.round(-Math.log(d === c ? conf : (1 - conf) / 10) / 0.35)).toString(36)).join('')).join('');
  const clockTxt = (c) => `${Math.floor(c / 60)}${String(c % 60).padStart(2, '0')}`.padStart(4, 'x');
  samples = [];
  let hs = 0, as = 0, c = 600, running = false;
  const truth = { punkte: [], uhr: [] };
  for (let t = 0; t < 400; t++) {
    if (t === 20) { running = true; truth.uhr.push(t); }
    if (t === 150) { running = false; truth.uhr.push(t); }
    if (t === 180) { running = true; truth.uhr.push(t); }
    if (t === 90) { hs += 2; truth.punkte.push(t); }
    if (t === 160) { as += 1; truth.punkte.push(t); }
    if (t === 300) { hs += 3; truth.punkte.push(t); }
    if (running) c--;
    samples.push([t, null, null, null, null, { h: enc(String(hs).padStart(2, 'x').split(''), 0.9), a: enc(String(as).padStart(2, 'x').split(''), 0.9), c: enc(clockTxt(c).split(''), 0.9), p: enc(['1'], 0.9) }]);
  }
  const { windows, anlass } = changeWindows(samples, {}, { from: 0, to: 399 });
  const hit = (t) => windows.some(([a, b]) => t >= a && t <= b);
  ok(truth.punkte.every(hit) && anlass.punkte === 3, `Fenster um alle 3 Korb-Änderungen (${JSON.stringify(windows)})`);
  ok(truth.uhr.every(hit) && anlass.uhr >= 3, `Fenster um Uhr-Start/Stopp (${anlass.uhr} erkannt)`);
  const cover = windows.reduce((n, [a, b]) => n + b - a, 0);
  ok(cover < 60, `Feindurchgang nur ${cover.toFixed(0)} s von 400 s`);
}
// --- PaddleOCR-Auswahl --------------------------------------------------------------------------
{
  const opts = {};
  const none = paddleTargets(samples, opts);
  ok(none.length === 0, 'Klare Änderungen: keine PaddleOCR-Ausschnitte');
  // unsicher: Heim-Punkte um t=300 kaum lesbar
  const blurry = samples.map((s) => (s[0] >= 298 && s[0] <= 306 ? [s[0], null, null, null, null, { ...s[5], h: s[5].h.replace(/./g, 'a') }] : s));
  const tg = paddleTargets(blurry, opts, { max: 150 });
  ok(tg.length > 0 && tg.length <= 150 && tg.every((x) => x.short === 'oh' || x.short === 'oa'), `Unsichere Stelle: ${tg.length} Ausschnitte (höchstens 150)`);
  const capped = paddleTargets(blurry, opts, { max: 2 });
  ok(capped.length === 2, 'Obergrenze wird eingehalten');
}
// --- Zeitmessung -----------------------------------------------------------------------------------
{
  let now = 0;
  const pt = phaseTimer(() => now);
  pt.start('laden'); now = 120; pt.start('grob'); now = 4120; pt.start('fein'); now = 5120; pt.add('zweit', 300); pt.start('verlauf'); now = 5320;
  const r = pt.result();
  ok(r.laden === 120 && r.grob === 4000 && r.fein === 1000 && r.zweit === 300 && r.verlauf === 200, `Phasen gemessen: ${JSON.stringify(r)}`);
  ok(tempo(3600, 60) === 60 && Math.abs(restzeit(25, 100, 30) - 90) < 1e-9 && restzeit(0, 100, 5) === 0, 'Tempo (60× Echtzeit) und Restzeit');
}

console.log(fails ? `\n${fails} Prüfungen fehlgeschlagen.` : '\nAlle Planungs-Tests bestanden.');
if (fails) process.exitCode = 1;
