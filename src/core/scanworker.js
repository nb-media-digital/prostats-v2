// Web Worker des schnellen Scans: bekommt dekodierte Bilder (VideoFrame), schneidet die Felder der Anzeigetafel
// aus und liest sie – mit genau derselben Logik wie der alte Scan (fieldread.js). Mehrere Worker laufen parallel.
// Nachrichten: init { fields, stab?, rot? } · frame { id, frame, t, shift, measure } → row { id, t, row, shift? }
import { makeFieldReader, cropRect, shiftedField, shownSize, drawShown, CROP_H } from './fieldread.js';
import { stabTracker } from './stabilize.js';

let reader = null, fields = null, tracker = null, geo = null, rot = 0;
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
    fields = m.fields;
    reader = makeFieldReader(fields, { learn: false });
    tracker = m.stab ? stabTracker(m.stab.ref, m.stab.geo) : null;
    geo = m.stab?.geo || null;
    rot = m.rot || 0;
    self.postMessage({ type: 'ready' });
    return;
  }
  if (m.type !== 'frame') return;
  const { frame, t, id } = m;
  let shift = m.shift || null, measured = null;
  try {
    const { vw, vh } = shownSize(frame, rot);
    if (tracker && m.measure) { measured = tracker.measure(grabRect(frame, geo.srch, geo.SW, geo.SH, vw, vh)); shift = measured; }
    const crops = {};
    for (const k of reader.keys) crops[k] = grabField(frame, shiftedField(fields[k], shift), vw, vh);
    const { row } = reader.readCrops(crops, tracker ? shift : null);
    self.postMessage({ type: 'row', id, t, row, shift: measured });
  } catch (err) {
    self.postMessage({ type: 'row', id, t, row: null, error: String(err?.message || err) });
  } finally {
    frame.close();
  }
};
