// Ein Scan darf nie still ganze Abschnitte verlieren – Tests mit künstlichen Verläufen (ohne Video):
// Ausreißer am Anfang, Aufwärmen mit dem Endstand vom Vorspiel, unlesbares erstes Viertel, Kamerasprung, Loch im Scan,
// Spielbeginn finden (auch bei Aufwärm-Uhr), Feld-Abschnitte, Bestätigung, Lage der Tafel, 60-Sekunden-Probe.
import assert from 'node:assert/strict';
import { makeGame } from './synthgame.mjs';
import { analyse } from '../src/core/timeline.js';
import {
  findGameStart, rowsFromSamples, fieldSets, setIndexAt, fieldsAt, splitAtSets, confirmState, withConfirm, fieldSig,
  judgePosition, findMoves, moveText, probeSummary, clockRead, mmss, plausibility,
} from '../src/core/tafel.js';
import { edgeMap, matchOffset, stabGeometry } from '../src/core/stabilize.js';
import { boardDiff, sameBoard, boardMajority } from '../src/core/board.js';

let fails = 0;
const test = (name, fn) => { try { fn(); console.log(`✓ ${name}`); } catch (e) { fails++; console.log(`✗ ${name}\n  ${e.message}`); } };

/** Anteil Bilder (ab Spielbeginn), in denen der Verlauf den echten Stand hat; dazu Körbe vor dem Spielbeginn. */
function score(g, a, from = 0) {
  let ok = 0, n = 0;
  for (let i = 0; i < g.samples.length; i++) {
    const tr = g.truth[i];
    if (tr.warmup || tr.gameT === null || tr.gameT < from) continue;
    n++;
    if (a.score.home.path[i] === tr.hs && a.score.away.path[i] === tr.as) ok++;
  }
  const early = [...a.score.home.changes, ...a.score.away.changes].filter((c) => c.t < g.start).length;
  const downs = [...a.score.home.changes, ...a.score.away.changes].filter((c) => c.to < c.from).length;
  return { quote: ok / n, early, downs };
}
const near = (txt, re) => re.test(txt);

// ---------------------------------------------------------------- Verlauf: Anfang
test('Einzelne falsche hohe Ablesungen am Anfang blockieren den Start nicht', () => {
  const g = makeGame({ seed: 4, periods: 1, outliers: [{ t: 2, h: 88, a: 88 }, { t: 3, h: 88, a: 88 }, { t: 9, h: 48, a: 7 }, { t: 15, h: 18, a: 8 }] });
  const a = analyse(g.samples);
  const r = score(g, a);
  assert.ok(r.quote >= 0.98, `nur ${(r.quote * 100).toFixed(1)} % richtig`);
  assert.equal(a.score.home.start, 0); assert.equal(a.score.away.start, 0);
  assert.equal(r.downs, 0, 'keine Rücksprünge');
  assert.equal(a.luecken.length, 0, JSON.stringify(a.luecken));
});

test('Ausreißer-Serie (40 s 18:8) am Anfang: danach richtig, die 40 s werden als unlesbar gemeldet', () => {
  const g = makeGame({ seed: 3, periods: 1, outliers: Array.from({ length: 40 }, (_, i) => ({ t: i, h: 18, a: 8 })) });
  const a = analyse(g.samples);
  const r = score(g, a, 40);
  assert.ok(r.quote >= 0.98, `nur ${(r.quote * 100).toFixed(1)} % richtig`);
  assert.equal(a.score.home.path.at(-1), g.truth.at(-1).hs); assert.equal(a.score.away.path.at(-1), g.truth.at(-1).as);
  assert.ok(a.luecken.some((x) => x.von <= 1 && x.bis >= 35 && x.viertel === 1), JSON.stringify(a.luecken));
});

for (const [name, o] of [
  ['Aufwärmen 15 min mit Vorspiel-Stand 67:54, nur ein Viertel gescannt', { periods: 1, warmup: 900, warmupScore: [67, 54] }],
  ['Aufwärmen 15 min mit 12:10, zwei Viertel (blockierte früher Viertel 1)', { periods: 2, warmup: 900, warmupScore: [12, 10] }],
  ['Aufwärm-Uhr läuft ohne Halt durch 10:00 (20:00 → 5:00)', { periods: 1, warmup: 900, warmupClock: 'countdown', warmupFrom: 1200 }],
]) {
  test(name, () => {
    const g = makeGame({ seed: 3, ...o });
    const a = analyse(g.samples);
    const r = score(g, a);
    assert.ok(r.quote >= 0.98, `nur ${(r.quote * 100).toFixed(1)} % richtig`);
    assert.equal(r.early, 0, 'keine Körbe im Aufwärmen');
    assert.equal(r.downs, 0, 'keine Korrekturen');
    assert.ok(Math.abs(a.beginn - g.start) <= 10, `Spielbeginn ${a.beginn}, echt ${g.start}`);
    assert.equal(a.luecken.length, 0, `Aufwärmen ist keine Lücke: ${JSON.stringify(a.luecken)}`);
  });
}

test('Spielbeginn aus der Einrichtung (opts.beginn) hat Vorrang', () => {
  const g = makeGame({ seed: 7, periods: 1, warmup: 300, warmupScore: [33, 30] });
  const a = analyse(g.samples, { beginn: g.start + 7 });
  assert.equal(a.beginn, g.start + 7);
  assert.ok(score(g, a).quote >= 0.98);
});

// ---------------------------------------------------------------- Verlauf: Lücken
test('Unlesbares erstes Viertel: steht im Ergebnis („Viertel 1: Tafel nicht lesbar von 0:00 bis 11:40“), danach richtig', () => {
  const g = makeGame({ seed: 3, periods: 2, unreadable: [[0, 700]] });
  const a = analyse(g.samples);
  const q1 = a.luecken.find((x) => x.viertel === 1 && x.art === 'unlesbar');
  assert.ok(q1, JSON.stringify(a.luecken));
  assert.ok(q1.von <= 5 && Math.abs(q1.bis - 700) <= 30, `${q1.text}`);
  assert.ok(near(q1.text, /^Viertel 1: Tafel nicht lesbar von 0:0\d bis 11:\d\d$/), q1.text);
  const r = score(g, a, 760);
  assert.ok(r.quote >= 0.97, `nach der Lücke nur ${(r.quote * 100).toFixed(1)} % richtig`);
  assert.equal(r.downs, 0);
});

test('Kamerasprung mitten im Spiel: Lücke mit Viertel und Zeit, davor und danach richtig, kein Rücksprung', () => {
  const g = makeGame({ seed: 3, periods: 3, unreadable: [[1400, 1700]] });
  const a = analyse(g.samples);
  const gap = a.luecken.find((x) => x.art === 'unlesbar');
  assert.ok(gap && gap.viertel === 2, JSON.stringify(a.luecken));
  const tStart = g.truth.findIndex((x) => x.gameT === 1400), tEnd = g.truth.findIndex((x) => x.gameT === 1700);
  assert.ok(Math.abs(gap.von - g.samples[tStart][0]) <= 15 && Math.abs(gap.bis - g.samples[tEnd][0]) <= 15, gap.text);
  assert.ok(score(g, a, 0).quote >= 0.88);
  let ok = 0, n = 0;
  for (let i = 0; i < g.samples.length; i++) { const tr = g.truth[i]; if (tr.gameT !== null && (tr.gameT < 1390 || tr.gameT > 1720)) { n++; if (a.score.home.path[i] === tr.hs && a.score.away.path[i] === tr.as) ok++; } }
  assert.ok(ok / n >= 0.98, `außerhalb der Lücke nur ${(ok / n * 100).toFixed(1)} %`);
  assert.equal(score(g, a).downs, 0);
});

test('Loch im Scan (60 s ohne Ablesungen) und Ende nicht gescannt: „nicht gescannt“', () => {
  const g = makeGame({ seed: 3, periods: 1 });
  const s = g.samples.filter((x) => x[0] < 300 || x[0] >= 360);
  const a = analyse(s, { von: 0, bis: g.end + 120 });
  const holes = a.luecken.filter((x) => x.art === 'nicht-gescannt');
  assert.equal(holes.length, 2, JSON.stringify(a.luecken));
  assert.ok(holes[0].von >= 299 && holes[0].bis <= 361 && holes[0].text.startsWith('Viertel 1: nicht gescannt von 5:00'), holes[0].text);
  assert.ok(holes[1].bis === g.end + 120, holes[1].text);
});

test('Normales Spiel: keine Lücken, Ergebnis wie vorher', () => {
  const g = makeGame({ seed: 9, periods: 2 });
  const a = analyse(g.samples);
  assert.equal(a.luecken.length, 0, JSON.stringify(a.luecken));
  assert.ok(score(g, a).quote >= 0.98);
});

// ---------------------------------------------------------------- Spielbeginn
test('Spielbeginn: dicht auf die Sekunde, grob (alle 20 s) als Startpunkt fürs Verfeinern', () => {
  for (const o of [{}, { warmup: 600, warmupScore: [67, 54] }, { warmup: 900, warmupClock: 'countdown', warmupFrom: 900 }, { warmup: 900, warmupClock: 'countdown', warmupFrom: 1200 }]) {
    const g = makeGame({ seed: 5, periods: 1, ...o });
    const rows = rowsFromSamples(g.samples);
    const d = findGameStart(rows);
    assert.ok(d && d.t >= g.start && d.t <= g.start + 9 && d.sicher, `dicht: ${JSON.stringify(d)} statt ${g.start} (${JSON.stringify(o)})`);
    const c = findGameStart(rows.filter((x) => Math.round(x.t) % 20 === 0));
    assert.ok(c && Math.abs(c.t - g.start) <= 25, `grob: ${JSON.stringify(c)} statt ${g.start} (${JSON.stringify(o)})`);
  }
});

test('Kein Spielbeginn, wenn mitten im Spiel gescannt wird (Stand nie 0:0)', () => {
  const g = makeGame({ seed: 5, periods: 3 });
  const rows = rowsFromSamples(g.samples).filter((x) => x.t > 900);
  assert.equal(findGameStart(rows), null);
});

test('Uhr lesen: 10:00 mit dunkler 1 ("x000") kann 10:00 sein, letzte Minute "552x" = 55 s', () => {
  const enc = (s) => [...s].map((c) => [...'0123456789x'].map((d) => (d === c ? '0' : 'z')).join('')).join('');
  assert.deepEqual(clockRead([0, null, null, null, null, { c: enc('x000') }]).kann, [0, 600]);
  assert.equal(clockRead([0, null, null, null, null, { c: enc('552x') }]).sec, 55);
  assert.equal(clockRead([0, null, null, null, null, { c: enc('x915') }]).sec, 555);
});

// ---------------------------------------------------------------- Abschnitte, Bestätigung
const F = (x) => ({ x, y: 0.1, w: 0.05, h: 0.05 });
test('Feld-Abschnitte: richtige Felder je Zeit, Scan-Stücke an den Grenzen geteilt', () => {
  const c = { fields: { home: F(0.1) }, abschnitte: [{ ab: 860, fields: { home: F(0.3) } }, { ab: 400, fields: { home: F(0.2) } }] };
  const sets = fieldSets(c);
  assert.deepEqual(sets.map((s) => s.ab), [0, 400, 860]);
  assert.equal(fieldsAt(c, 399).home.x, 0.1); assert.equal(fieldsAt(c, 400).home.x, 0.2); assert.equal(fieldsAt(c, 2000).home.x, 0.3);
  assert.equal(setIndexAt(sets, 860), 2);
  assert.deepEqual(splitAtSets([[100, 1000]], sets), [[100, 400, 0], [400, 860, 1], [860, 1000, 2]]);
});

test('Scan erst, wenn Heim, Gast und Uhr bestätigt sind – je Abschnitt; neu gezogene Box braucht neue Bestätigung', () => {
  const c = { fields: { home: F(0.1), away: F(0.2), clock: F(0.3) } };
  let st = confirmState(c);
  assert.equal(st.ok, false); assert.deepEqual(st.fehlt[0].keys, ['home', 'away', 'clock']);
  for (const k of ['home', 'away']) c.bestaetigt = withConfirm(c.bestaetigt, k, c.fields[k], 100, '12');
  st = confirmState(c);
  assert.deepEqual(st.fehlt[0].keys, ['clock']); assert.equal(st.fehlt[0].text, 'Uhr');
  c.bestaetigt = withConfirm(c.bestaetigt, 'clock', c.fields.clock, 100, '915');
  assert.equal(confirmState(c).ok, true);
  c.fields.home = F(0.15);                                              // Box neu gezogen
  assert.deepEqual(confirmState(c).fehlt[0].keys, ['home']);
  c.bestaetigt = withConfirm(c.bestaetigt, 'home', c.fields.home, 120, '14');
  c.abschnitte = [{ ab: 860, fields: {} }];                             // Kamera bewegt, dort noch nichts markiert
  st = confirmState(c);
  assert.equal(st.ok, false); assert.equal(st.fehlt[0].ab, 860); assert.match(st.fehlt[0].text, /Box fehlt/);
  assert.equal(fieldSig(F(0.1)), '100,100,50,50');
});

// ---------------------------------------------------------------- Lage der Tafel
test('Lage der Tafel: kleine Verschiebung schafft der Ausgleich, großer Sprung wird gemeldet', () => {
  // künstliches Bild: Tafel (helles Rechteck mit Ziffern-Strichen) auf dunklem Grund
  const W = 640, H = 360;
  const img = (ox, oy) => {
    const d = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const bx = x - ox, by = y - oy;
      let v = 20 + ((x * 7 + y * 13) % 9);
      if (bx >= 200 && bx < 440 && by >= 40 && by < 100) v = (bx % 40 < 6 || by % 20 < 3) ? 240 : 60;
      d.set([v, v, v, 255], (y * W + x) * 4);
    }
    return d;
  };
  const fields = { home: { x: 210 / W, y: 50 / H, w: 60 / W, h: 40 / H }, away: { x: 370 / W, y: 50 / H, w: 60 / W, h: 40 / H } };
  const geo = stabGeometry(fields, W, H);
  const cut = (data, r, w, h) => {                       // Bereich (normiert) auf w×h abtasten
    const out = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const sx = Math.floor((r.x + (x / w) * r.w) * W), sy = Math.floor((r.y + (y / h) * r.h) * H);
      const i = sx >= 0 && sy >= 0 && sx < W && sy < H ? (sy * W + sx) * 4 : -1;
      if (i >= 0) out.set(data.subarray(i, i + 4), (y * w + x) * 4);
    }
    return out;
  };
  const ref = edgeMap(cut(img(0, 0), geo.box, geo.RW, geo.RH), geo.RW, geo.RH);
  const at = (ox, oy) => judgePosition(matchOffset(ref, geo.RW, geo.RH, edgeMap(cut(img(ox, oy), geo.srch, geo.SW, geo.SH), geo.SW, geo.SH), geo.SW, geo.SH), geo);
  assert.equal(at(0, 0).ok, true);
  const s = at(12, 5);
  assert.ok(s.ok && s.art === 'verschoben' && Math.abs(s.dx - 12 / W) < 0.01, JSON.stringify(s));
  const far = at(0, 160);
  assert.equal(far.ok, false, JSON.stringify(far));
  // Prüfpunkte alle 2 Minuten → Meldung
  const mv = findMoves([{ t: 20, ok: true }, { t: 140, ok: true }, { t: 260, ok: false, art: 'weg' }, { t: 380, ok: false }, { t: 500, ok: true }]);
  assert.deepEqual(mv, [{ von: 140, bis: 260, art: 'weg' }]);
  assert.equal(moveText({ bis: 860 }), 'Kamera bei 14:20 bewegt – Tafel dort neu markieren');
});

// ---------------------------------------------------------------- 60-Sekunden-Probe
test('60-Sekunden-Probe: gute Tafel ≥ 90 %, leere Uhr-Box → Hinweis zur Uhr', () => {
  const g = makeGame({ seed: 2, periods: 1, noise: 0.01 });
  const minute = g.samples.slice(0, 60);
  const ok = probeSummary(minute);
  assert.ok(ok.ok && ok.gesamt >= 0.9, JSON.stringify(ok));
  const enc = (s) => [...s].map((c) => [...'0123456789x'].map((d) => (d === c ? '0' : 'z')).join('')).join('');
  const dark = minute.map((x) => [x[0], null, null, null, null, { ...x[5], c: enc('xxxx') }]);
  const bad = probeSummary(dark);
  assert.equal(bad.ok, false);
  assert.ok(bad.hinweise.some((x) => /^Uhr: In der Box ist oft keine Ziffer/.test(x)), JSON.stringify(bad.hinweise));
  const garbage = makeGame({ seed: 2, periods: 1, unreadable: [[0, 60]] }).samples.slice(0, 60);
  assert.equal(probeSummary(garbage).ok, false);
  assert.equal(mmss(860), '14:20'); assert.equal(mmss(3725), '1:02:05');
});

// ---------------------------------------------------------------- Ganze Tafel markieren bei Kamerasprung
test('Ganze Tafel markieren: Bilder nach einem Kamerasprung zählen nicht mit', () => {
  const mk = (w, h, f) => { const d = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = f(x, y), i = (y * w + x) * 4; d[i] = v[0]; d[i + 1] = v[1]; d[i + 2] = v[2]; d[i + 3] = 255; } return { width: w, height: h, data: d }; };
  // Tafel: dunkel, eine rote Ziffer wandert (Stand ändert sich); nach dem Sprung: bunte Streifen in der Box
  const tafel = (n) => mk(120, 32, (x, y) => (x > 10 + n && x < 22 + n && y > 5 && y < 27 ? [255, 40, 30] : [14, 14, 18]));
  const streifen = mk(120, 32, (x) => [[255, 0, 0], [0, 255, 0], [255, 255, 0], [0, 0, 255]][Math.floor(x / 30)]);
  assert.ok(boardDiff(tafel(0), tafel(40)) < 0.25, 'gleiche Tafel, andere Ziffer');
  assert.ok(boardDiff(tafel(0), streifen) > 0.5, 'Kamera bewegt');
  const bilder = [tafel(0), tafel(10), tafel(20), tafel(30), streifen, streifen, tafel(50), streifen];
  const { keep, drop } = sameBoard(tafel(5), bilder);
  assert.equal(keep.length, 5); assert.equal(drop.length, 3);
  assert.deepEqual(boardMajority(bilder), [true, true, true, true, false, false, true, false]);
});

// ---------------------------------------------------------------- Gegenprobe Ziffernplätze
test('Ziffernplätze nur, wenn sie plausibler lesen: „überall 3“ verliert gegen echte Werte', () => {
  // so las der 20-Stellen-Check mit falsch gesetzten Plätzen bzw. ohne (Stichproben quer durchs Video, mit Aufwärmen)
  const mitHeim = ['3', '3', '3', '3', '8', '3', '3', null, '3', '3', '3', '3', '3'];
  const ohneHeim = ['12', '12', '12', '12', '0', '3', '3', '5', '7', '7', '9', '9', '13'];
  assert.ok(plausibility(ohneHeim) >= plausibility(mitHeim) + 2);
  const mitUhr = [null, null, '7', null], ohneUhr = ['1000', '1000', '959', '930', '845', '804', '744'];
  assert.ok(plausibility(ohneUhr, { clock: true }) > plausibility(mitUhr, { clock: true }) + 2);
  // ohne Plätze unsicher, mit Plätzen sauber → Plätze gewinnen
  assert.ok(plausibility(['2', '4', '4', '7', '9', '12']) >= plausibility([null, null, '4', null, null, null]) + 2);
});

if (fails) { console.log(`${fails} Test(s) fehlgeschlagen.`); process.exitCode = 1; } else console.log('Alle Tafel-Tests bestanden.');
