// Web Worker des schnellen Scans: bekommt dekodierte Bilder (VideoFrame), schneidet die Felder der Anzeigetafel
// aus und liest sie – mit genau derselben Logik wie der alte Scan (fieldread.js). Mehrere Worker laufen parallel.
// Nachrichten: init { sets: [{ ab, fields, stab? }], rot?, crops? } (oder alt: { fields, stab? }) · frame { id, frame, t, si, shift, measure, burst? }
//   → row { rows: [{ id, t, si, row, shift?, bilder }] } (je Bild-Nachricht genau eine Antwort, 0–2 Zeilen) · flush → row { rows }.
//   burst = { key, last }: Mehrbild-Lesen gegen LED-Flackern – Bilder derselben Stelle (key) werden zusammengefasst
//   (hellster Wert je Bildpunkt) und erst mit dem letzten Bild (last) gelesen. Je Feld-Abschnitt (Kamera hat sich bewegt) eigene Felder, eigener Kamera-Ausgleich.
import { makeFieldReader, cropRect, shiftedField, shownSize, drawShown, CROP_H } from './fieldread.js';
import { stabTracker } from './stabilize.js';

let sets = [], rot = 0, sendCrops = false;   // je Abschnitt { fields, reader, tracker, geo }; sendCrops: Ausschnitte mitschicken (Tafel-Testpaket)
const canvas = new OffscreenCanvas(8, 8);
const g = canvas.getContext('2d', { willReadFrequently: true });

function grabField(frame, f, vw, vh) {
  const { sx, sy, sw, sh, w, h } = cropRect(f, vw, vh, CROP_H);
  canvas.width = w; canvas.height = h;
  g.imageSmoothingQuality = 'high';
  drawShown(g, frame, rot, sx, sy, sw, sh, 0, 0, w, h);
  return g.getImageData(0, 0, w, h);
}

/** Bereich (normiert) in fester Größe ausschneiden, außerhalb des Bilds schwarz (wie frame.js grabRect). */
function grabRect(frame, r, w, h, vw, vh) {
  canvas.width = w; canvas.height = h;
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
  const sx = r.x * vw, sy = r.y * vh, sw = r.w * vw, sh = r.h * vh;
  const cx0 = Math.max(0, sx), cy0 = Math.max(0, sy), cx1 = Math.min(vw, sx + sw), cy1 = Math.min(vh, sy + sh);
  if (cx1 > cx0 && cy1 > cy0) drawShown(g, frame, rot, cx0, cy0, cx1 - cx0, cy1 - cy0, ((cx0 - sx) / sw) * w, ((cy0 - sy) / sh) * h, ((cx1 - cx0) / sw) * w, ((cy1 - cy0) / sh) * h);
  return g.getImageData(0, 0, w, h);
}

/** Ausschnitte zweier Bilder zusammenfassen: je Bildpunkt und Kanal der hellste Wert (LED-Flackern). */
function mergeInto(dst, src) {
  for (const k of Object.keys(src)) {
    const a = dst[k], b = src[k];
    if (!a) { dst[k] = b; continue; }
    if (a.width !== b.width || a.height !== b.height) continue;
    const da = a.data, db = b.data;
    for (let i = 0; i < da.length; i++) if (db[i] > da[i]) da[i] = db[i];
  }
}

let pend = null;     // Mehrbild-Lesen: angefangene Stelle { key, t, si, id, crops, shift, n }

/** Gesammelte Ausschnitte einer Stelle lesen → Zeile (und Übertragungsliste). */
function finish(p, buf) {
  const S = sets[p.si] || sets[0];
  const { row } = S.reader.readCrops(p.crops, S.tracker ? p.shiftUsed : null);
  const out = { id: p.id, t: p.t, si: p.si, row, shift: p.shift, bilder: p.n };
  if (sendCrops) {
    // genau die Ausschnitte, die gelesen wurden (für das Tafel-Testpaket)
    const c = {};
    for (const k of Object.keys(p.crops)) { const x = p.crops[k]; c[k] = { w: x.width, h: x.height, data: x.data.buffer }; buf.push(x.data.buffer); }
    out.crops = c;
  }
  return out;
}

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'init') {
    const list = m.sets || [{ ab: 0, fields: m.fields, stab: m.stab }];
    sets = list.map((s) => ({
      fields: s.fields, reader: makeFieldReader(s.fields, { learn: false }),
      tracker: s.stab ? stabTracker(s.stab.ref, s.stab.geo) : null, geo: s.stab?.geo || null,
    }));
    rot = m.rot || 0;
    sendCrops = !!m.crops;
    self.postMessage({ type: 'ready' });
    return;
  }
  if (m.type === 'flush') {
    const buf = [], rows = [];
    try { if (pend) rows.push(finish(pend, buf)); } catch (err) { rows.push({ id: pend.id, t: pend.t, si: pend.si, row: null, error: String(err?.message || err) }); }
    pend = null;
    self.postMessage({ type: 'row', rows }, buf);
    return;
  }
  if (m.type !== 'frame') return;
  const { frame, t, id } = m;
  const si = m.si || 0, S = sets[si] || sets[0];
  const rows = [], buf = [];
  let shift = m.shift || null, measured = null;
  try {
    const { vw, vh } = shownSize(frame, rot);
    if (S.tracker && m.measure) { measured = S.tracker.measure(grabRect(frame, S.geo.srch, S.geo.SW, S.geo.SH, vw, vh)); shift = measured; }
    const b = m.burst || null;
    if (b && pend && pend.key !== b.key) { rows.push(finish(pend, buf)); pend = null; }
    if (b && pend) {
      // gleiche Stelle wie vorher: dieselbe Verschiebung nehmen, Ausschnitte zusammenfassen
      const crops = {};
      for (const k of S.reader.keys) crops[k] = grabField(frame, shiftedField(S.fields[k], pend.shiftUsed), vw, vh);
      mergeInto(pend.crops, crops); pend.n++;
    } else {
      const crops = {};
      for (const k of S.reader.keys) crops[k] = grabField(frame, shiftedField(S.fields[k], shift), vw, vh);
      pend = { key: b ? b.key : null, t, si, id, crops, shift: measured, shiftUsed: shift, n: 1 };
    }
    if (!b || b.last) { rows.push(finish(pend, buf)); pend = null; }
    self.postMessage({ type: 'row', rows }, buf);
  } catch (err) {
    pend = null;
    rows.push({ id, t, si, row: null, error: String(err?.message || err) });
    self.postMessage({ type: 'row', rows });
  } finally {
    frame.close();
  }
};
