// Schneller Scan mit WebCodecs (nur im Browser): Video prüfen, Bilder per Hardware dekodieren,
// Tafel-Felder in mehreren Web Workern parallel lesen. Planung (welche Bilder) steckt in scanplan.js.
import { parseFile } from './mp4.js';
import { splitFeed, usOf } from './scanplan.js';
import { cropRect, shownSize, drawShown, CROP_H } from './fieldread.js';

const r2 = (v, d = 2) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : null);

export function webCodecsAvailable() {
  return typeof VideoDecoder !== 'undefined' && typeof EncodedVideoChunk !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof Worker !== 'undefined';
}

/** Kurzinfo zum Video (für Anzeige und Messung). */
export function videoInfo(v) {
  if (!v) return null;
  return {
    codec: v.codecName, codec_string: v.codec || null, container: v.type || null,
    breite: (v.rotation || 0) % 180 ? v.codedHeight : v.codedWidth, hoehe: (v.rotation || 0) % 180 ? v.codedWidth : v.codedHeight, fps: r2(v.fps), bilder: v.samples?.count ?? null, dauer_s: r2(v.duration, 1),
    schluesselbilder: v.keyCount, schluesselbild_abstand_s: r2(v.keyInterval), schluesselbild_max_s: r2(v.keyMax), rotation: v.rotation || 0,
  };
}

const cache = new WeakMap();
/**
 * Kann der schnelle Scan dieses Video lesen? Rückgabe { ok, reason?, video, config, hw, info, parseMs, hint? }.
 * hint = Tipp für iPhone-Videos (HEVC ohne Unterstützung).
 */
export function probeVideo(file) {
  if (!file) return Promise.resolve({ ok: false, reason: 'Kein Video' });
  if (!cache.has(file)) cache.set(file, probe(file));
  return cache.get(file);
}
export const IPHONE_HINT = 'Am iPhone unter Einstellungen > Kamera > Formate „Maximale Kompatibilität“ (H.264) wählen';

async function probe(file) {
  const t0 = performance.now();
  let r;
  try { r = await parseFile(file); } catch (e) { return { ok: false, reason: `Datei nicht lesbar (${e.message})`, parseMs: performance.now() - t0 }; }
  const parseMs = Math.round(performance.now() - t0);
  if (!r.ok) return { ok: false, reason: r.reason, parseMs, hint: /mov|quicktime/i.test(file.type || file.name) ? IPHONE_HINT : null };
  const v = r.video;
  const info = videoInfo(v);
  if (!webCodecsAvailable()) return { ok: false, reason: 'Dieser Browser kann kein WebCodecs (Chrome oder Edge nehmen)', info, parseMs, video: v };
  if (!v.codec) return { ok: false, reason: `Codec ${v.codecName} wird vom schnellen Scan nicht unterstützt`, info, parseMs, video: v, hint: IPHONE_HINT };
  if (v.flip || ![0, 90, 180, 270].includes(v.rotation || 0)) return { ok: false, reason: `Video ist gespiegelt oder schräg gedreht gespeichert (${v.rotation}°)`, info, parseMs, video: v };
  const base = { codec: v.codec, description: v.description, codedWidth: v.codedWidth, codedHeight: v.codedHeight };
  let hw = 'prefer-hardware';
  let sup = await VideoDecoder.isConfigSupported({ ...base, hardwareAcceleration: hw }).catch(() => ({ supported: false }));
  if (!sup.supported) { hw = 'no-preference'; sup = await VideoDecoder.isConfigSupported({ ...base, hardwareAcceleration: hw }).catch(() => ({ supported: false })); }
  if (!sup.supported) return { ok: false, reason: `${v.codecName} (${v.codec}) kann dieser Browser nicht dekodieren`, info, parseMs, video: v, hint: IPHONE_HINT };
  return { ok: true, video: v, config: { ...base, hardwareAcceleration: hw }, hw: hw === 'prefer-hardware', info, parseMs };
}

/**
 * Worker-Pool: liest Bilder parallel. onRow({ t, row, si, shift?, error? }) für jedes gelesene Bild.
 * Kamera-Ausgleich: jedes 4. Bild misst Worker 0 die Verschiebung (wie der alte Scan), die anderen übernehmen sie.
 * sets: Feld-Abschnitte [{ ab, fields, stab }] (Kamera hat sich bewegt: ab `ab` eigene Felder); ohne sets gelten fields/stab.
 */
export function createPool({ n, fields = null, stab = null, sets = null, rot = 0, crops = false, onRow }) {
  const url = new URL('./scanworker.js', import.meta.url);
  const S = (sets && sets.length ? sets : [{ ab: 0, fields, stab }]).map((s) => ({ ab: s.ab || 0, fields: s.fields, stab: s.stab || null }));
  const setAt = (t) => { let k = 0; for (let i = 1; i < S.length; i++) if (t >= S[i].ab - 1e-9) k = i; return k; };
  const workers = [];
  let inflight = 0, waiters = [], failed = null;
  const counter = S.map(() => 0), shift = S.map(() => null), sticky = new Map();
  const notify = () => { const w = waiters; waiters = []; for (const f of w) f(); };
  const ready = [];
  for (let i = 0; i < n; i++) {
    const w = new Worker(url, { type: 'module' });
    w.busy = 0;
    ready.push(new Promise((res, rej) => {
      w.onerror = (e) => { failed = new Error(e.message || 'Worker konnte nicht starten'); rej(failed); notify(); };
      w.onmessage = (e) => {
        const m = e.data;
        if (m.type === 'ready') { res(); return; }
        if (m.type !== 'row') return;
        w.busy--; inflight--;
        for (const r of m.rows || [m]) {
          if (r.shift) shift[r.si || 0] = r.shift;
          onRow(r);
        }
        notify();
      };
    }));
    w.postMessage({ type: 'init', sets: S, rot, crops });
    workers.push(w);
  }
  return {
    n,
    ready: Promise.all(ready),
    get inflight() { return inflight; },
    get failed() { return failed; },
    setAt,
    /** Bild lesen lassen. burst = { key, last }: Mehrbild-Lesen – alle Bilder einer Stelle gehen an denselben Worker. */
    dispatch(frame, t, burst = null) {
      const si = setAt(t);
      let w = burst ? sticky.get(burst.key) : null, measure = false;
      if (!w) {
        measure = !!S[si].stab && counter[si] % 4 === 0;
        counter[si]++;
        w = workers[0];
        if (!measure) for (const x of workers) if (x.busy < w.busy) w = x;
        if (burst && !burst.last) sticky.set(burst.key, w);
      } else if (burst.last) sticky.delete(burst.key);
      w.busy++; inflight++;
      w.postMessage({ type: 'frame', frame, t, si, shift: shift[si], measure, id: counter[si], burst }, [frame]);
    },
    wait(ms = 15) { return new Promise((r) => { waiters.push(r); setTimeout(r, ms); }); },
    /** Angefangene Mehrbild-Stellen lesen (letztes Bild fehlte, z. B. am Ende oder beim Anhalten). */
    async flush() {
      sticky.clear();
      for (const w of workers) { w.busy++; inflight++; w.postMessage({ type: 'flush' }); }
      await this.drain();
    },
    async drain() { while (inflight > 0 && !failed) await this.wait(); },
    terminate() { for (const w of workers) w.terminate(); },
  };
}

/** Bilder einer Feed-Liste zu Lese-Blöcken bündeln (nah beieinander liegende Bilder mit einem Dateizugriff). */
export function planBlocks(part, s, { maxBlock = 8 * 1024 * 1024, maxGap = 512 * 1024 } = {}) {
  const blocks = [];
  let cur = null;
  for (const i of part) {
    const a = s.offset[i], b = a + s.size[i];
    if (cur && a >= cur.start && a - cur.end <= maxGap && b - cur.start <= maxBlock) { cur.items.push(i); cur.end = Math.max(cur.end, b); continue; }
    cur = { start: a, end: b, items: [i] };
    blocks.push(cur);
  }
  return blocks;
}

/**
 * Feed-Liste dekodieren (aufgeteilt auf `segments` Decoder, die gleichzeitig laufen).
 * onFrame(frame) muss jedes Bild schließen oder weitergeben. busy() = true bremst die Zufuhr (Worker ausgelastet).
 * Rückgabe { fed, parts: [{ stopped, lastT, endT }], decodeMs }.
 */
export async function decodeFeed({ file, video: v, config, feed, onFrame, shouldStop = () => false, busy = () => false, segments = 1, onFed = () => {} }) {
  const s = v.samples;
  const parts = splitFeed(feed, s, segments);
  let fed = 0;
  const runPart = async (part) => {
    let error = null, stopped = false, lastT = null;
    const endT = part.reduce((m, i) => Math.max(m, s.time[i]), -Infinity);
    const dec = new VideoDecoder({ output: (f) => { try { onFrame(f); } catch (e) { try { f.close(); } catch { /* schon zu */ } error = error || e; } }, error: (e) => { error = error || e; } });
    dec.configure(config);
    const blocks = planBlocks(part, s);
    const ahead = [];
    const load = (b) => file.slice(b.start, b.end).arrayBuffer().then((buf) => ({ buf: new Uint8Array(buf), start: b.start }));
    let nb = 0;
    const fill = () => { while (ahead.length < 4 && nb < blocks.length) ahead.push(load(blocks[nb++])); };
    fill();
    outer: for (let b = 0; b < blocks.length; b++) {
      const { buf, start } = await ahead.shift();
      fill();
      for (const i of blocks[b].items) {
        if (error) break outer;
        if (shouldStop()) { stopped = true; break outer; }
        while ((dec.decodeQueueSize > 4 || busy()) && !error && !shouldStop()) await new Promise((r) => setTimeout(r, 2));
        if (error) break outer;
        const o = s.offset[i] - start;
        dec.decode(new EncodedVideoChunk({ type: s.sync[i] ? 'key' : 'delta', timestamp: usOf(s.time[i]), duration: Math.max(1, Math.round(s.dur[i] * 1e6)), data: buf.subarray(o, o + s.size[i]) }));
        lastT = s.time[i]; fed++; onFed(i);
      }
    }
    if (dec.state === 'configured') { try { await dec.flush(); } catch (e) { error = error || e; } }
    if (dec.state !== 'closed') dec.close();
    if (error) throw error;
    return { stopped, lastT, endT };
  };
  const t0 = performance.now();
  const res = await Promise.all(parts.map(runPart));
  return { fed, parts: res, decodeMs: performance.now() - t0 };
}

/** Feld aus einem VideoFrame ausschneiden (Hauptfenster, für PaddleOCR) – wie im Worker. */
export function grabFrameField(frame, f, rot = 0) {
  const { vw, vh } = shownSize(frame, rot);
  const r = cropRect(f, vw, vh, CROP_H);
  const c = new OffscreenCanvas(r.w, r.h);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  drawShown(g, frame, rot, r.sx, r.sy, r.sw, r.sh, 0, 0, r.w, r.h);
  return g.getImageData(0, 0, r.w, r.h);
}
