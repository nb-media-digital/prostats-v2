// MP4/MOV-Zerleger gegen ffprobe: Bildanzahl, Lage und Größe jedes Bildes, Anzeigezeiten, Schlüsselbilder,
// Codec-String, Rotation. Testdateien: tests/fixtures/video (künstliches Testbild, je ~30 KB).
import fs from 'fs';
import { parseMp4, avcCodec, hevcCodec } from '../src/core/mp4.js';

const DIR = new URL('./fixtures/video/', import.meta.url);
const exp = JSON.parse(fs.readFileSync(new URL('expected.json', DIR)));
let fails = 0;
const ok = (c, m) => { if (c) console.log(`ok – ${m}`); else { console.log(`FEHLER – ${m}`); fails++; } };

for (const [file, e] of Object.entries(exp)) {
  const buf = fs.readFileSync(new URL(file, DIR));
  let reads = 0;
  const res = await parseMp4(async (o, n) => { reads++; return new Uint8Array(buf.buffer, buf.byteOffset + o, Math.min(n, buf.length - o)); }, buf.length);
  if (!res.ok) { ok(false, `${file}: ${res.reason}`); continue; }
  const v = res.video, s = v.samples;
  ok(s.count === e.count, `${file}: ${s.count} Bilder (ffprobe ${e.count})`);
  ok(e.pos.every((p, i) => s.offset[i] === p) && e.size.every((z, i) => s.size[i] === z), `${file}: Lage und Größe aller Bilder stimmen`);
  ok(e.pts.every((t, i) => Math.abs(s.time[i] - t) < 0.002), `${file}: Anzeigezeiten (mit B-Frames/Edit-Liste) stimmen`);
  const keys = [...s.sync].map((x, i) => (x ? Math.round(s.time[i] * 1e4) / 1e4 : null)).filter((x) => x !== null);
  ok(JSON.stringify(keys) === JSON.stringify(e.keys), `${file}: Schlüsselbilder ${keys.join(', ')}`);
  ok(reads <= 6, `${file}: nur die Inhaltstabelle gelesen (${reads} Lesezugriffe)`);
  const codecOk = e.profile === 'High' ? /^avc1\.64[0-9A-F]{2}0B$/.test(v.codec) : /^(hvc1|hev1)\.1\.6\.L30\./.test(v.codec);
  ok(codecOk && v.description?.length > 10, `${file}: Codec ${v.codec} (${v.codecName}), Beschreibung ${v.description?.length} Bytes`);
  ok(v.width === 160 && v.height === 96 && Math.abs(v.fps - (file.includes('2997') ? 29.97 : 30)) < 0.05, `${file}: ${v.width}×${v.height}, ${v.fps.toFixed(2)} Bilder/s`);
  ok(v.rotation === (file.startsWith('rotated90') ? 270 : 0) || v.rotation === (file.startsWith('rotated90') ? 90 : 0), `${file}: Rotation ${v.rotation}°`);
}

// Codec-Strings nach bekannten Beispielen
ok(avcCodec('avc1', new Uint8Array([1, 0x64, 0x00, 0x28])) === 'avc1.640028', 'avc1.640028 (High, Level 4.0)');
ok(hevcCodec('hvc1', new Uint8Array([1, 0x01, 0x60, 0, 0, 0, 0x90, 0, 0, 0, 0, 0, 0x5d])) === 'hvc1.1.6.L93.90', 'hvc1.1.6.L93.90 (Main, Level 3.1)');
ok(hevcCodec('hvc1', new Uint8Array([1, 0x22, 0x20, 0, 0, 0, 0xb0, 0, 0, 0, 0, 0, 0x99])) === 'hvc1.2.4.H153.B0', 'hvc1.2.4.H153.B0 (Main 10, High Tier)');

// Kein MP4
{
  const junk = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x93, 0x42, 0x82, 0x88, ...new Array(64).fill(0)]);   // WebM-Anfang
  const r = await parseMp4(async (o, n) => junk.subarray(o, o + n), junk.length);
  ok(!r.ok && /MP4|Inhaltstabelle|beschädigt/.test(r.reason), `WebM wird abgelehnt: ${r.reason}`);
}

console.log(fails ? `\n${fails} Prüfungen fehlgeschlagen.` : '\nAlle MP4-Tests bestanden.');
if (fails) process.exitCode = 1;
