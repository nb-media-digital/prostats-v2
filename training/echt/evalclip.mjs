// Bewertet die App-Pipeline (findSlots [+ refineLayout] + readSlots + Verlauf) am echten Clip.
import fs from 'fs';
const root = process.env.ROOT || '/home/claude/prostats-v2';
const refine = process.argv.includes('--refine');
const net = await import(root + '/src/core/net.js');
const dig = await import(root + '/src/core/digits.js');
const tl = await import(root + '/src/core/timeline.js');
const L = JSON.parse(fs.readFileSync('/home/claude/work/labels.json'));
function load(k) {
  const b = fs.readFileSync(`/home/claude/work/${process.env.SET ? process.env.SET + '/' : ''}${k}.bin`); const [n, w, h] = new Int32Array(b.buffer, b.byteOffset, 3);
  const imgs = []; const sz = w * h * 4;
  for (let i = 0; i < n; i++) imgs.push({ data: new Uint8ClampedArray(b.buffer, b.byteOffset + 12 + i * sz, sz), width: w, height: h });
  return imgs;
}
const clockStr = (s) => { if (s.includes('.')) return s.replace('.', '').padEnd(4, 'x'); const [m, ss] = s.split(':'); return (String(+m) + ss).padStart(4, 'x'); };
const reads = {}; let N = 0;
for (const [k, opts] of [['home', { maxDigits: 3 }], ['away', { maxDigits: 3 }], ['clock', { maxDigits: 4, clock: true }], ['period', { maxDigits: 1 }]]) {
  const imgs = load(k); N = imgs.length;
  const pick = Array.from({ length: 20 }, (_, i) => Math.round((i + 0.5) * N / 20));
  const maps = pick.map((i) => net.glowMap(imgs[i], dig.ledMask));
  let layout = net.findSlots(maps, imgs[0].width, imgs[0].height, opts);
  const t0 = Date.now();
  if (refine) layout = net.refineLayout(pick.map((i) => net.prepare(imgs[i])), layout, opts);
  const tr = Date.now() - t0;
  let ok = 0, tot = 0; const errs = {}; reads[k] = [];
  for (let i = 0; i < N; i++) {
    const r = net.readSlots(net.prepare(imgs[i]), layout);
    reads[k].push(r);
    let truth = L[k][i]; if (truth == null) continue;
    const got = k === 'clock' ? r.raw : r.text;
    if (k === 'clock') truth = clockStr(truth);
    tot++; if (got === truth) ok++; else { const key = truth + '→' + got; errs[key] = (errs[key] || 0) + 1; }
  }
  const W = imgs[0].width;
  console.log(k, 'slots(px)', layout.slots.map(([a, b]) => `${Math.round(a * W)}-${Math.round(b * W)}`).join(' '), 'band', layout.band.map((v) => v.toFixed(2)).join('-'), refine ? `refine ${tr} ms` : '');
  console.log(`  Einzelbild ${ok}/${tot} = ${(100 * ok / tot).toFixed(1)}%`, Object.entries(errs).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([a, b]) => `${a}×${b}`).join('  '));
}
// Verlauf wie in der App: Samples [t, heim, gast, uhr, viertel, P]; Clip lief mit 2-facher Geschwindigkeit
const samples = [];
for (let i = 0; i < N; i++) {
  const h = reads.home[i], a = reads.away[i], c = reads.clock[i], p = reads.period[i];
  samples.push([i / 6 * 2, h.ok ? h.value : null, a.ok ? a.value : null, c.raw, p.ok ? p.value : null, { h: h.nll, a: a.nll, c: c.nll, p: p.nll }]);
}
const sc = tl.scoreChanges(samples);
for (const side of ['home', 'away']) {
  const path = sc[side].path; let ok = 0;
  for (let i = 0; i < N; i++) if (String(path[i]) === L[side + '_all'][i]) ok++;
  console.log(`Verlauf ${side}: ${(100 * ok / N).toFixed(1)}% Bilder richtig; Aenderungen:`, sc[side].changes.map((c) => `${c.from}→${c.to}@${Math.round(c.t * 3)}`).join(' '));
}
const clk = tl.decodeClockFull(samples);
let ok = 0, tot = 0; const bad = [];
for (let i = 0; i < N; i++) {
  const lab = L.clock[i]; if (!lab) continue;
  const sec = lab.includes('.') ? Math.floor(parseFloat(lab)) : (+lab.split(':')[0]) * 60 + +lab.split(':')[1];
  const want = `${Math.floor(sec / 60)}${String(sec % 60).padStart(2, '0')}`;
  tot++; if (clk.text[i] === want) ok++; else if (bad.length < 40 && i % 5 === 0) bad.push(`${i}:${want}→${clk.text[i]}`);
}
console.log(`Verlauf Uhr: ${(100 * ok / tot).toFixed(1)}% sekundengenau`, bad.join(' '));
const modes = {}; clk.mode.forEach((m, i) => { if (i > 1000) modes[m] = (modes[m] || 0) + 1; });
console.log('Uhr-Modus ab Bild 1000 (Pause zaehlt hoch ab ~1020):', JSON.stringify(modes));
const per = tl.decodePeriod(samples); console.log('Viertel:', [...new Set(per)].join(','));
if (process.argv.includes('--tail')) console.log([...Array(16)].map((_, q) => { const i = 960 + q * 6; return `${i}:${clk.text[i]}/${clk.mode[i]}(${L.anchors[i] ?? ''})`; }).join(' '));
