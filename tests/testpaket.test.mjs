// Tafel-Testpaket: ZIP schreiben/lesen, Zeitraster, Flimmer-Serien, Bericht ohne Namen, Kachel-Buch, paket.json.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zipBytes, unzip, crc32 } from '../src/core/zip.js';
import { rasterZeiten, flimmerStarts, flimmerBilder, anonBericht, KachelBuch, manifest, boxOhneBilder, blattName } from '../src/core/testpaket.js';

let fails = 0;
const test = (name, fn) => { try { fn(); console.log('✓', name); } catch (e) { fails++; console.log('✗', name, '\n ', e.message); } };

test('CRC32 wie zlib', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('ZIP: schreiben, selbst lesen und mit Python lesen', () => {
  const bin = new Uint8Array(70000).map((_, i) => (i * 7) % 256);
  const z = zipBytes([{ name: 'paket.json', data: '{"a":1}' }, { name: 'felder/home/000.jpg', data: bin }, { name: 'ä.txt', data: 'Umlaut' }]);
  const u = unzip(z);
  assert.equal(new TextDecoder().decode(u['paket.json']), '{"a":1}');
  assert.deepEqual([...u['felder/home/000.jpg'].slice(0, 5)], [0, 7, 14, 21, 28]);
  assert.equal(u['felder/home/000.jpg'].length, 70000);
  const dir = mkdtempSync(join(tmpdir(), 'zip-')), f = join(dir, 't.zip');
  writeFileSync(f, z);
  try {
    const out = execFileSync('python3', ['-c', 'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(sorted(z.namelist()))', f]).toString();
    assert.ok(out.includes('felder/home/000.jpg') && out.includes('ä.txt'), out);
  } catch (e) { if (!String(e.message).includes('ENOENT')) throw e; }
});

test('Zeitraster 2 Bilder/s und Flimmer-Serien', () => {
  const z = rasterZeiten(10.2, 13, 0.5);
  assert.deepEqual(z, [10.5, 11, 11.5, 12, 12.5, 13]);
  assert.equal(rasterZeiten(0, 3600).length, 7201);
  const st = flimmerStarts(0, 100, 10);
  assert.equal(st.length, 10); assert.equal(st[0], 5); assert.equal(st[9], 95);
  const frames = Array.from({ length: 3000 }, (_, i) => i / 30);
  const ser = flimmerBilder(frames, [5, 50], 8);
  assert.equal(ser.length, 2); assert.equal(ser[0].length, 8);
  assert.ok(Math.abs(ser[0][0] - 5) < 1 / 30 && Math.abs(ser[0][7] - ser[0][0] - 7 / 30) < 1e-9);
});

test('Bericht ohne Namen (TeamSL und Play-by-Play)', () => {
  const rep = {
    kopf: { heim: 'TSV Musterstadt' }, teams: {
      A: { endstand: 40, events: [{ nr: '5', viertel: 1, minute: 1, pts: 2, stand: 2, missed: false, name: 'Muster, Max' }], spieler: [{ name: 'Muster, Max' }] },
      B: { endstand: 56, events: [{ nr: 7, viertel: 1, minute: 2, pts: 3, stand: 3, missed: false, name: 'Beispiel, Ben' }] },
    },
    actions: [{ period: 1, sec: 590, clock: '09:50', action: '2Pkt getroffen', nr: '5', name: 'Max Muster', side: 'A', score: '2-0', pts: 2 }],
  };
  const a = anonBericht(rep, true);
  const txt = JSON.stringify(a);
  assert.ok(!txt.includes('Muster') && !txt.includes('Beispiel') && !txt.includes('Musterstadt'), txt);
  assert.equal(a.teams.A.ereignisse[0].nr, '5'); assert.equal(a.teams.B.ereignisse[0].nr, '7');
  assert.equal(a.aktionen[0].uhr, '09:50'); assert.equal(a.quelle, 'play-by-play'); assert.equal(a.team_a_ist_gast, true);
  assert.equal(anonBericht(null), null);
});

test('Kachel-Buch: Blätter werden voll, fehlende Bilder bleiben leer', () => {
  const zeiten = rasterZeiten(0, 129.5);          // 260 Zeiten -> 3 Blätter (120, 120, 20)
  const b = new KachelBuch(zeiten, ['home', 'clock']);
  assert.deepEqual(b.blaetter(), [0, 1, 2]);
  let voll = [];
  for (let i = 0; i < 120; i++) { const r = b.eintragen(b.pos(zeiten[i]), { home: 77, clock: 150 }, [zeiten[i], 1, 2]); if (r >= 0) voll.push(r); }
  assert.deepEqual(voll, [0]);
  assert.equal(b.eintragen(b.pos(zeiten[3]), {}, [0]), -1, 'doppelt zählt nicht');
  assert.equal(b.pos(1.0001), 2); assert.equal(b.pos(1.3), -1);
  const m = manifest({ appVersion: 'x', video: null, weg: 'webcodecs', von: 0, bis: 129.5, calibration: { fields: { home: { x: 0.1, y: 0.1, w: 0.1, h: 0.1, samples: [{ img: 'xx' }] } } }, buch: b });
  assert.equal(m.felder.home.blaetter.length, 3); assert.equal(m.felder.home.blaetter[2], blattName('home', 2));
  assert.equal(m.zeilen[0][0], 0); assert.equal(m.zeilen[200], null);
  assert.equal(m.einrichtung.felder.home.samples, undefined, 'keine gelernten Ziffernbilder im Paket');
  assert.equal(m.einrichtung.felder.home.gelernte_ziffern, 1);
  assert.equal(boxOhneBilder(null), null);
});

if (fails) { console.log(`${fails} Test(s) fehlgeschlagen`); process.exit(1); }
console.log('Alle Testpaket-Tests bestanden');
