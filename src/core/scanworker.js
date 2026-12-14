// Web Worker des schnellen Scans: bekommt dekodierte Bilder (VideoFrame), schneidet die Felder der Anzeigetafel
// aus und liest sie – mit genau derselben Logik wie der alte Scan (fieldread.js). Mehrere Worker laufen parallel.
// Nachrichten: init { sets: [{ ab, fields, stab? }], rot?, crops? } (oder alt: { fields, stab? }) · frame { id, frame, t, si, shift, measure }
//   → row { id, t, si, row, shift? }. Je Feld-Abschnitt (Kamera hat sich bewegt) eigene Felder, eigener Kamera-Ausgleich.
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
  if (m.type !== 'frame') return;
  const { frame, t, id } = m;
  const si = m.si || 0, S = sets[si] || sets[0];
  let shift = m.shift || null, measured = null;
  try {
    const { vw, vh } = shownSize(frame, rot);
    if (S.tracker && m.measure) { measured = S.tracker.measure(grabRect(frame, S.geo.srch, S.geo.SW, S.geo.SH, vw, vh)); shift = measured; }
    const crops = {};
    for (const k of S.reader.keys) crops[k] = grabField(frame, shiftedField(S.fields[k], shift), vw, vh);
    const { row } = S.reader.readCrops(crops, S.tracker ? shift : null);
    if (sendCrops) {
      // genau die Ausschnitte, die gelesen wurden (für das Tafel-Testpaket)
      const out = {}, buf = [];
      for (const k of Object.keys(crops)) { const c = crops[k]; out[k] = { w: c.width, h: c.height, data: c.data.buffer }; buf.push(c.data.buffer); }
      self.postMessage({ type: 'row', id, t, si, row, shift: measured, crops: out }, buf);
    } else self.postMessage({ type: 'row', id, t, si, row, shift: measured });
  } catch (err) {
    self.postMessage({ type: 'row', id, t, si, row: null, error: String(err?.message || err) });
  } finally {
    frame.close();
  }
};
