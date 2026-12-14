// Misst die ganze Tafel-Kette an einem echten Tafel-Testpaket (Export im Reiter Scan) gegen eine Wahrheit.
// Die Wahrheit (Stände je Sekunde, aus Spielbericht/Play-by-Play abgeleitet und von Hand geprüft) liegt NICHT im Repo.
//
// Aufruf:  node tests/tools/echtmessung.mjs <paket.zip | entpackter-ordner> <wahrheit.json> [--neu] [--json <out.json>] [--name <text>]
//   paket.zip wird mit tests/tools/paket_roh.py entpackt (Python + Pillow).
//   ohne --neu: misst die Ablesungen, die die App beim Export gemacht hat (= aktuelle Version, mit gelernten Ziffern)
//   --neu:      liest die Ausschnitte mit dem Leser aus src/ neu (ohne gelernte Ziffern – die bleiben auf dem Gerät)
//   --scan:     misst den Scan, der beim Export im Spiel gespeichert war (genau der Lauf des Nutzers)
//
// wahrheit.json: { name, felder: { home: [[t, 12|null], …], away: …, clock: [[t, "9:58"|"55.2"|null], …], period: [[t, 1], …] },
//                  koerbe: [{ t, seite: "home"|"away", stand, pts, nr? }], endstand: [heim, gast], toleranz_s?: 0.25 }
//   t = Videozeit in s; null = an dieser Stelle nicht eindeutig (zählt nicht).
import { readFileSync, existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { analyse, scoreChanges, smoothSamples } = await import(join(root, 'src/core/timeline.js'));
const { scoreOpts } = await import(join(root, 'src/core/gameopts.js'));
const { matchEvents } = await import(join(root, 'src/core/match.js'));
const { clockRead, fieldSets, setIndexAt } = await import(join(root, 'src/core/tafel.js'));
const { makeFieldReader } = await import(join(root, 'src/core/fieldread.js'));

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const [src, wpfad] = args.filter((a, i) => !a.startsWith('--') && !['--json', '--name'].includes(args[i - 1]));
if (!src || !wpfad) { console.error('Aufruf: node tests/tools/echtmessung.mjs <paket.zip|ordner> <wahrheit.json> [--neu|--scan] [--json out.json]'); process.exit(2); }

let dir = src;
if (src.endsWith('.zip')) {
  dir = mkdtempSync(join(tmpdir(), 'paket-'));
  execFileSync('python3', [join(root, 'tests/tools/paket_roh.py'), src, dir], { stdio: 'inherit' });
}
const P = JSON.parse(readFileSync(join(dir, 'paket.json'), 'utf8'));
const W = JSON.parse(readFileSync(wpfad, 'utf8'));
const TOL = W.toleranz_s ?? 0.25;

// ---------------------------------------------------------------- Wahrheit nachschlagen
const sorted = {};
for (const [k, list] of Object.entries(W.felder || {})) sorted[k] = [...list].sort((a, b) => a[0] - b[0]);
function wahr(k, t) {
  const L = sorted[k]; if (!L?.length) return undefined;
  let lo = 0, hi = L.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (L[m][0] < t) lo = m + 1; else hi = m; }
  let best = null, bd = Infinity;
  for (const j of [lo - 1, lo]) if (j >= 0 && j < L.length && Math.abs(L[j][0] - t) < bd) { bd = Math.abs(L[j][0] - t); best = L[j]; }
  return bd <= TOL ? best[1] : undefined;
}
const uhrSek = (v) => {
  if (v == null) return null;
  const s = String(v);
  if (s.includes(':')) { const [m, ss] = s.split(':'); return +m * 60 + +ss; }
  if (s.includes('.')) return Math.floor(parseFloat(s));
  return clockRead([0, null, null, s]).sec;
};

// ---------------------------------------------------------------- Ausschnitte (für --neu)
function ladeBin(pfad) {
  const b = readFileSync(pfad); let o = 0;
  const n = b.readInt32LE(o); o += 4;
  const out = [];
  for (let i = 0; i < n; i++) {
    const w = b.readInt32LE(o), h = b.readInt32LE(o + 4); o += 8;
    if (!w) { out.push(null); continue; }
    out.push({ width: w, height: h, data: new Uint8ClampedArray(b.buffer, b.byteOffset + o, w * h * 4) }); o += w * h * 4;
  }
  return out;
}
function zeilenNeu() {
  const E = P.einrichtung;
  const cal = { fields: E.felder, abschnitte: (E.abschnitte || []).map((a) => ({ ab: a.ab, fields: a.felder })) };
  const sets = fieldSets(cal);
  const keys = Object.keys(P.felder);
  const crops = Object.fromEntries(keys.map((k) => [k, existsSync(join(dir, `${k}.bin`)) ? ladeBin(join(dir, `${k}.bin`)) : []]));
  const readers = {};
  return P.zeiten.map((t, i) => {
    const alt = P.zeilen[i];
    if (!alt) return null;
    const tt = alt[0], si = setIndexAt(sets, tt);
    if (!readers[si]) readers[si] = makeFieldReader(structuredClone(sets[si].fields), { learn: false });
    const c = {}; for (const k of keys) if (crops[k][i]) c[k] = crops[k][i];
    return [tt, ...readers[si].readCrops(c).row];
  });
}

// ---------------------------------------------------------------- Messen
const neu = args.includes('--neu'), alsScan = args.includes('--scan');
if (alsScan && !P.scan?.samples?.length) { console.error('Im Paket ist kein Scan gespeichert.'); process.exit(2); }
const zeilen = (alsScan ? P.scan.samples : neu ? zeilenNeu() : P.zeilen).filter(Boolean);
const samples = zeilen.map((z) => z.slice());

// 1) je Feld: Anteil richtig gelesener Bilder
const feld = {};
const idx = { home: 1, away: 2, clock: 3, period: 4 };
for (const k of Object.keys(idx)) {
  if (!sorted[k]) continue;
  let n = 0, ok = 0, leer = 0, falsch = 0; const fehler = {};
  for (const z of samples) {
    const w = wahr(k, z[0]);
    if (w === undefined || w === null) continue;
    n++;
    const v = z[idx[k]];
    if (v === null || v === undefined || v === '') { leer++; continue; }
    const gut = k === 'clock' ? uhrSek(v) === uhrSek(w) : Number(v) === Number(w);
    if (gut) ok++; else { falsch++; const key = `${w}→${v}`; fehler[key] = (fehler[key] || 0) + 1; }
  }
  feld[k] = { n, richtig: ok, leer, falsch, anteil: n ? ok / n : null, haeufig: Object.entries(fehler).sort((a, b) => b[1] - a[1]).slice(0, 5) };
}

// 2) Verlauf und Körbe wie in der App (Reiter Körbe: scoreChanges + matchEvents)
const game = {
  calibration: { spielbeginn: P.einrichtung?.spielbeginn || null },
  scan: alsScan ? { from: P.scan.von, to: P.scan.bis, step: P.scan.schritt, samples } : { from: P.bereich.von, to: P.bereich.bis, step: P.schritt, samples },
  report: P.bericht ? { teams: { A: { endstand: P.bericht.teams.A.endstand, events: P.bericht.teams.A.ereignisse.map((e) => ({ ...e, missed: e.daneben })) }, B: { endstand: P.bericht.teams.B.endstand, events: P.bericht.teams.B.ereignisse.map((e) => ({ ...e, missed: e.daneben })) } }, actions: P.bericht.aktionen?.length ? P.bericht.aktionen : undefined } : null,
  report_swap: !!P.bericht?.team_a_ist_gast,
};
const opts = scoreOpts(game);
const res = analyse(samples, opts);
const changes = scoreChanges(samples, opts);
const rows = matchEvents({ changes, report: game.report, swap: game.report_swap, samples: smoothSamples(samples, opts) }).filter((r) => r.pts > 0);

const koerbe = (W.koerbe || []).map((k) => ({ ...k }));
const benutzt = new Set();
for (const k of koerbe) {
  let best = -1, bd = Infinity;
  rows.forEach((r, j) => { if (benutzt.has(j) || r.side !== k.seite || r.stand !== k.stand || r.t == null) return; const d = Math.abs(r.t - k.t); if (d < bd) { bd = d; best = j; } });
  if (best >= 0) { benutzt.add(best); k.gefunden = rows[best].t; k.dt = rows[best].t - k.t; k.nr_app = rows[best].nr ?? null; }
}
const inZeit = koerbe.filter((k) => k.dt !== undefined && Math.abs(k.dt) <= 3);
const mitNr = koerbe.filter((k) => k.nr != null);
const nrRichtig = inZeit.filter((k) => k.nr != null && String(k.nr) === String(k.nr_app));
const extra = rows.filter((r, j) => !benutzt.has(j) && r.t != null);
const dts = inZeit.map((k) => Math.abs(k.dt));
const last = (arr) => { for (let i = arr.length - 1; i >= 0; i--) if (arr[i] !== null) return arr[i]; return null; };
const end = [last(res.score.home.path), last(res.score.away.path)];
const lueckenS = (res.luecken || []).reduce((s, l) => s + (l.bis - l.von), 0);

// 3) Flimmern: wie oft weicht in 8 aufeinanderfolgenden Bildern die Ablesung von der Wahrheit ab
const flimmer = (P.flimmern || []).map((f) => {
  let n = 0, ab = 0;
  for (const z of f.zeilen || []) for (const k of ['home', 'away']) { const w = wahr(k, z[0]); if (w == null) continue; n++; if (Number(z[idx[k]]) !== Number(w)) ab++; }
  return { start: f.start, n, abweichend: ab };
});

const out = {
  name: opt('--name') || W.name || 'Paket', leser: alsScan ? `gespeicherter Scan (${P.scan.weg || '?'})` : neu ? 'neu gelesen (src/)' : `App ${P.app_version}, 2 Bilder/s`, weg: P.weg,
  bereich_s: Math.round(P.bereich.bis - P.bereich.von), bilder: samples.length,
  felder: Object.fromEntries(Object.entries(feld).map(([k, v]) => [k, { ...v, anteil: v.anteil != null ? Math.round(v.anteil * 1000) / 10 : null }])),
  koerbe: { falsch_liste: extra.map((r) => `${r.side} ${r.stand} (+${r.pts}) @${Math.round(r.t * 10) / 10}s`), wahr: koerbe.length, zeit_richtig_3s: inZeit.length, mit_nr: mitNr.length, spieler_richtig: nrRichtig.length, falsche_koerbe: extra.length,
    dt_mittel_s: dts.length ? Math.round(dts.reduce((a, b) => a + b, 0) / dts.length * 10) / 10 : null, dt_max_s: dts.length ? Math.round(Math.max(...dts) * 10) / 10 : null,
    fehlend: koerbe.filter((k) => !(k.dt !== undefined && Math.abs(k.dt) <= 3)).map((k) => `${k.seite} ${k.stand} @${k.t}s${k.dt !== undefined ? ` (${k.dt > 0 ? '+' : ''}${Math.round(k.dt * 10) / 10}s)` : ''}`) },
  endstand: { app: end, wahr: W.endstand || null, richtig: W.endstand ? end[0] === W.endstand[0] && end[1] === W.endstand[1] : null },
  luecken: { anzahl: (res.luecken || []).length, sekunden: Math.round(lueckenS), liste: (res.luecken || []).map((l) => l.text || `${l.art} ${l.von}-${l.bis}`) },
  flimmern: flimmer,
};

const pct = (v) => (v == null ? '–' : `${String(v).replace('.', ',')} %`);
console.log(`\n${out.name} · ${out.leser} · ${out.weg} · ${out.bereich_s} s · ${out.bilder} Bilder`);
for (const [k, v] of Object.entries(out.felder)) console.log(`  ${k.padEnd(6)} ${pct(v.anteil)} richtig (${v.richtig}/${v.n}, leer ${v.leer}, falsch ${v.falsch})${v.haeufig.length ? '  häufig: ' + v.haeufig.map(([a, b]) => `${a}×${b}`).join(' ') : ''}`);
const K = out.koerbe;
console.log(`  Körbe   ${K.zeit_richtig_3s}/${K.wahr} auf ±3 s${K.mit_nr ? `, Spieler richtig ${K.spieler_richtig}/${K.mit_nr}` : ''}, falsche Körbe ${K.falsche_koerbe}, Abweichung Ø ${K.dt_mittel_s ?? '–'} s, max ${K.dt_max_s ?? '–'} s`);
if (K.falsch_liste.length) console.log(`          zu viel: ${K.falsch_liste.slice(0, 12).join(", ")}`);
if (K.fehlend.length) console.log(`          fehlend/daneben: ${K.fehlend.slice(0, 12).join(', ')}${K.fehlend.length > 12 ? ' …' : ''}`);
console.log(`  Endstand App ${out.endstand.app.join(':')} · wahr ${out.endstand.wahr ? out.endstand.wahr.join(':') : '–'} ${out.endstand.richtig ? '✓' : out.endstand.richtig === false ? '✗' : ''}`);
console.log(`  Lücken  ${out.luecken.anzahl} (${out.luecken.sekunden} s)${out.luecken.liste.length ? ': ' + out.luecken.liste.join('; ') : ''}`);
if (flimmer.length) console.log(`  Flimmern: ${flimmer.reduce((s, f) => s + f.abweichend, 0)} von ${flimmer.reduce((s, f) => s + f.n, 0)} Punkte-Ablesungen weichen ab`);
if (opt('--json')) writeFileSync(opt('--json'), JSON.stringify(out, null, 2));
