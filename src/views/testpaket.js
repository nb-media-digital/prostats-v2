// Export „Tafel-Testpaket“ (Reiter Scan): schneidet im gewählten Bereich je Feld 2 Bilder pro Sekunde aus – genau die
// Ausschnitte, die der Scan liest – dazu 10 Flimmer-Serien und die Ablesung der App. Eine ZIP-Datei zum Messen an echten Daten.
// Schneller Weg (WebCodecs + Lese-Worker) wenn möglich, sonst über Springen im Video.
import { probeVideo, decodeFeed, videoInfo } from '../core/wcscan.js';
import { finePlan, burstPlan, MEHRBILD, framesPlan } from '../core/scanplan.js';
import { fieldSets, setIndexAt } from '../core/tafel.js';
import { createReader, seekTo } from './frame.js';
import { openVideo } from './tafelcheck.js';
import { startPool, frameRouter } from './scanfast.js';
import { zipParts } from '../core/zip.js';
import { deviceInfo } from '../core/pruefung.js';
import { APP_VERSION } from '../version.js';
import {
  KachelBuch, rasterZeiten, flimmerStarts, flimmerBilder, anonBericht, manifest, blattName, flimmerName,
  PAKET_FELDER, SCHRITT, LIESMICH, FLIMMER_BILDER,
} from '../core/testpaket.js';

const QUALITAET = 0.8;          // ~40 MB für 1 h (gemessen am echten Clip: 2,3 MB für 175 s bei 0,85)

/** Kacheln (ImageData, gleiche Höhe) untereinander als JPEG. */
async function blattJpeg(kacheln, hoehe) {
  const w = Math.max(8, ...kacheln.map((k) => (k ? k.width : 0)));
  const c = new OffscreenCanvas(w, hoehe * kacheln.length);
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
  kacheln.forEach((k, i) => { if (k) g.putImageData(k, 0, i * hoehe); });
  const blob = await c.convertToBlob({ type: 'image/jpeg', quality: QUALITAET });
  return new Uint8Array(await blob.arrayBuffer());
}

const toImg = (c) => (c instanceof ImageData ? c : c ? new ImageData(new Uint8ClampedArray(c.data), c.w, c.h) : null);

/**
 * Paket bauen. Rückgabe { blob, name, info: { bilder, flimmer, mb, weg, ms } }.
 * onProgress(text, anteil 0..1), shouldStop() bricht ab.
 */
export async function exportTestpaket({ ctx, game, from, to, useStab = true, preferFast = true, onProgress = () => {}, shouldStop = () => false }) {
  const t0 = performance.now();
  const cal = structuredClone(game.calibration || {});
  const sets = fieldSets(cal);
  const felder = PAKET_FELDER.filter((k) => sets.some((s) => s.fields?.[k]));
  if (!felder.length) throw new Error('Erst die Anzeigetafel einrichten (Reiter Anzeigetafel).');
  const zeiten = rasterZeiten(from, to, SCHRITT);
  const buch = new KachelBuch(zeiten, felder);
  const H = buch.hoehe;
  const files = [];
  const offen = new Map();                         // `${feld}:${blatt}` -> Array der Kacheln
  const fertig = [];                               // Blätter, die kodiert werden
  let gelesen = 0;

  const ablegen = (i, crops, zeile) => {
    if (i < 0) return;
    const breiten = {};
    for (const k of felder) {
      const img = toImg(crops?.[k]);
      breiten[k] = img ? img.width : null;
      const b = buch.blattVon(i), key = `${k}:${b}`;
      if (!offen.has(key)) offen.set(key, new Array(Math.min(buch.kacheln, zeiten.length - b * buch.kacheln)).fill(null));
      offen.get(key)[i % buch.kacheln] = img;
    }
    const voll = buch.eintragen(i, breiten, zeile);
    gelesen++;
    if (voll >= 0) for (const k of felder) {
      const key = `${k}:${voll}`, kach = offen.get(key);
      offen.delete(key);
      fertig.push(blattJpeg(kach, H).then((data) => files.push({ name: blattName(k, voll), data })));
    }
  };
  const restBlaetter = async () => {
    for (const [key, kach] of offen) {
      const [k, b] = key.split(':');
      fertig.push(blattJpeg(kach, H).then((data) => files.push({ name: blattName(k, +b), data })));
    }
    offen.clear();
    await Promise.all(fertig);
  };
  const flimmer = [];
  const flimmerAblegen = async (k, serie) => {
    // serie: [{ t, crops, zeile }] sortiert
    const eintrag = { start: serie[0]?.t ?? null, zeiten: serie.map((x) => x.t), zeilen: serie.map((x) => x.zeile), blaetter: {}, breiten: {} };
    for (const f of felder) {
      const kach = serie.map((x) => toImg(x.crops?.[f]));
      eintrag.breiten[f] = kach.map((x) => (x ? x.width : null));
      eintrag.blaetter[f] = flimmerName(f, k);
      files.push({ name: flimmerName(f, k), data: await blattJpeg(kach, H) });
    }
    flimmer.push(eintrag);
  };

  const pr = ctx.file ? await probeVideo(ctx.file) : { ok: false };
  let weg = 'video', video = null;
  if (preferFast && pr.ok) {
    weg = 'webcodecs'; video = videoInfo(pr.video);
    const s = pr.video.samples;
    let mode = 'raster', serieRows = [];
    const { pool } = await startPool(ctx, pr, sets, useStab, (m) => {
      const zeile = [Math.round(m.t * 1000) / 1000, ...(m.row || [])];
      if (mode === 'raster') ablegen(buch.pos(Math.round(m.t / SCHRITT) * SCHRITT), m.crops, zeile);
      else serieRows.push({ t: zeile[0], crops: m.crops, zeile });
    }, { crops: true });
    try {
      // wie der Scan: je Rasterpunkt mehrere Bilder zusammengefasst (Flackern)
      const plan = burstPlan(s, finePlan(s, [[from, to]], { step: SCHRITT, have: [] }), MEHRBILD);
      let n = 0;
      const route = frameRouter(pool, plan);
      await decodeFeed({
        file: ctx.file, video: pr.video, config: pr.config, feed: plan.feed, segments: 1, shouldStop,
        busy: () => pool.inflight >= pool.n * 3,
        onFrame: (f) => { if (plan.want.has(f.timestamp) && ++n % 20 === 0) onProgress(`Ausschnitte ${n} von ${plan.n}`, 0.9 * n / plan.n); route(f); },
      });
      await pool.flush();
      if (!shouldStop()) {
        mode = 'flimmer';
        const alle = []; for (let i = 0; i < s.count; i++) if (s.time[i] >= from && s.time[i] <= to) alle.push(s.time[i]);
        const serien = flimmerBilder(alle, flimmerStarts(from, to), FLIMMER_BILDER);
        for (let k = 0; k < serien.length && !shouldStop(); k++) {
          onProgress(`Flimmer-Stelle ${k + 1} von ${serien.length}`, 0.9 + 0.08 * k / serien.length);
          serieRows = [];
          const fp = framesPlan(s, serien[k]);
          await decodeFeed({ file: ctx.file, video: pr.video, config: pr.config, feed: fp.feed, segments: 1, shouldStop,
            busy: () => pool.inflight >= pool.n * 3,
            onFrame: (f) => { if (fp.want.has(f.timestamp)) pool.dispatch(f, f.timestamp / 1e6); else f.close(); } });
          await pool.drain();
          await flimmerAblegen(k, serieRows.sort((a, b) => a.t - b.t));
        }
      }
    } finally { pool.terminate(); }
  } else {
    // alter Weg: Video an jede Stelle setzen (langsamer, ohne Kamera-Ausgleich)
    const v2 = await openVideo(ctx.url);
    try {
      const readers = {};
      const lesen = (t) => {
        const si = setIndexAt(sets, t);
        if (!readers[si]) readers[si] = createReader(sets[si].fields, { learn: false });
        const r = readers[si].read(v2);
        return { crops: r.crops, zeile: [Math.round(v2.currentTime * 1000) / 1000, ...r.row] };
      };
      for (let i = 0; i < zeiten.length && !shouldStop(); i++) {
        await seekTo(v2, zeiten[i]);
        const { crops, zeile } = lesen(zeiten[i]);
        ablegen(i, crops, zeile);
        if (i % 10 === 0) onProgress(`Ausschnitte ${i + 1} von ${zeiten.length}`, 0.9 * i / zeiten.length);
      }
      const fps = pr.info?.fps || 30;
      const starts = flimmerStarts(from, to);
      for (let k = 0; k < starts.length && !shouldStop(); k++) {
        onProgress(`Flimmer-Stelle ${k + 1} von ${starts.length}`, 0.9 + 0.08 * k / starts.length);
        const serie = [];
        for (let j = 0; j < FLIMMER_BILDER; j++) { await seekTo(v2, starts[k] + j / fps); const r = lesen(starts[k]); serie.push({ t: r.zeile[0], ...r }); }
        await flimmerAblegen(k, serie);
      }
    } finally { v2.removeAttribute('src'); v2.load(); }
  }
  if (shouldStop()) throw new Error('Abgebrochen');
  onProgress('Paket wird gepackt …', 0.99);
  await restBlaetter();
  if (!video) video = { breite: ctx.video.videoWidth, hoehe: ctx.video.videoHeight, dauer_s: Math.round(ctx.video.duration * 10) / 10 };
  const geraet = (() => { try { return deviceInfo(navigator, screen); } catch { return null; } })();
  const m = manifest({ appVersion: APP_VERSION, video, weg, von: from, bis: to, calibration: cal, buch, flimmer, bericht: anonBericht(game.report, game.report_swap), dauerMs: performance.now() - t0, geraet, scan: game.scan || null });
  files.sort((a, b) => a.name.localeCompare(b.name));
  const parts = zipParts([{ name: 'paket.json', data: JSON.stringify(m) }, { name: 'LIESMICH.txt', data: LIESMICH }, ...files]);
  const blob = new Blob(parts, { type: 'application/zip' });
  const datum = (game.datum || new Date().toISOString().slice(0, 10)).replace(/[^0-9-]/g, '');
  return { blob, name: `tafel-testpaket-${datum}-${APP_VERSION}.zip`, info: { bilder: gelesen, flimmer: flimmer.length, mb: Math.round(blob.size / 1e5) / 10, weg, ms: Math.round(performance.now() - t0) } };
}
