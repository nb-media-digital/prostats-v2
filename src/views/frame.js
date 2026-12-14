// Bildausschnitte aus dem Video holen und die Anzeigetafel lesen.
// Die eigentliche Leselogik steckt in src/core/fieldread.js (ohne Bildschirm, auch für die Web Worker des schnellen Scans).
import { formatClock, ledMask } from '../core/digits.js';
import { prepare, glowMap, findSlots, refineLayout } from '../core/net.js';
import { FIELD_DEFS, optsFor, readImage, makeFieldReader, cropRect, shiftedField } from '../core/fieldread.js';

export { FIELD_DEFS, optsFor, readImage };

/** Wo das Videobild im Element liegt (wegen object-fit: contain). */
export function contentRect(video) {
  const ew = video.clientWidth, eh = video.clientHeight;
  const vw = video.videoWidth || 16, vh = video.videoHeight || 9;
  const s = Math.min(ew / vw, eh / vh);
  const w = vw * s, hh = vh * s;
  return { x: (ew - w) / 2, y: (eh - hh) / 2, w, h: hh };
}

import { edgeMap, stabGeometry, stabTracker, matchOffset } from '../core/stabilize.js';

const work = document.createElement('canvas');
const wctx = work.getContext('2d', { willReadFrequently: true });

/** Feld (normierte Box 0..1) aus dem aktuellen Videobild ausschneiden, auf feste Hoehe skaliert. */
export function grab(video, f, height = 64) {
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!vw || !vh) return null;
  const { sx, sy, sw, sh, w } = cropRect(f, vw, vh, height);
  work.width = w; work.height = height;
  wctx.imageSmoothingQuality = 'high';
  wctx.drawImage(video, sx, sy, sw, sh, 0, 0, w, height);
  return wctx.getImageData(0, 0, w, height);
}

/** Bereich (normiert) in fester Pixelgroesse w×h ausschneiden – auch teils ausserhalb des Bilds (dort schwarz). */
function grabRect(video, r, w, h) {
  const vw = video.videoWidth, vh = video.videoHeight;
  work.width = w; work.height = h;
  wctx.fillStyle = '#000'; wctx.fillRect(0, 0, w, h);
  const sx = r.x * vw, sy = r.y * vh, sw = r.w * vw, sh = r.h * vh;
  const cx0 = Math.max(0, sx), cy0 = Math.max(0, sy), cx1 = Math.min(vw, sx + sw), cy1 = Math.min(vh, sy + sh);
  if (cx1 > cx0 && cy1 > cy0) {
    wctx.drawImage(video, cx0, cy0, cx1 - cx0, cy1 - cy0, ((cx0 - sx) / sw) * w, ((cy0 - sy) / sh) * h, ((cx1 - cx0) / sw) * w, ((cy1 - cy0) / sh) * h);
  }
  return wctx.getImageData(0, 0, w, h);
}

/** Referenz für den Kamera-Ausgleich aus dem aktuellen Bild (beim Start des Scans, an der Stelle der Einrichtung). */
export function stabSetup(refVideo, fields) {
  const geo = stabGeometry(fields, refVideo.videoWidth, refVideo.videoHeight);
  if (!geo) return null;
  const refImg = grabRect(refVideo, geo.box, geo.RW, geo.RH);
  const ref = edgeMap(refImg.data, geo.RW, geo.RH);
  if (ref.reduce((a, v) => a + v, 0) / ref.length < 2) return null;   // kein Bild / zu wenig Struktur
  return { geo, ref };
}

/**
 * Kamera-Bewegung ausgleichen. Referenz = Tafel im aktuellen Bild von refVideo (beim Start des Scans,
 * an der Stelle der Einrichtung). measure(video) liefert die Verschiebung { dx, dy } (normiert) der Tafel.
 */
export function createStabilizer(refVideo, fields) {
  const s = stabSetup(refVideo, fields);
  if (!s) return null;
  const tr = stabTracker(s.ref, s.geo);
  let last = { dx: 0, dy: 0 };
  return {
    box: s.geo.box, setup: s,
    measure(video) {
      if (!video.videoWidth) return last;
      last = tr.measure(grabRect(video, s.geo.srch, s.geo.SW, s.geo.SH));
      return last;
    },
  };
}

/** Lage der Tafel im aktuellen Bild gegen die Referenz (stabSetup): Rohergebnis von matchOffset (Pixel im Suchbild). */
export function measureAt(video, setup) {
  if (!setup || !video.videoWidth) return null;
  const g = setup.geo;
  return matchOffset(setup.ref, g.RW, g.RH, edgeMap(grabRect(video, g.srch, g.SW, g.SH).data, g.SW, g.SH), g.SW, g.SH);
}

/**
 * Tafel im ganzen Bild suchen (nach einer größeren Kamera-Bewegung, nur Verschiebung, kein Zoom).
 * Rückgabe { dx, dy, ratio } (normiert, relativ zur Referenzlage) oder null.
 */
export function findBoardWide(video, setup) {
  if (!setup || !video.videoWidth) return null;
  const g = setup.geo;
  const W = Math.min(900, Math.round(g.RW / g.box.w)), H = Math.round((W * video.videoHeight) / video.videoWidth);
  const s = W / (g.RW / g.box.w);                                  // < 1: Bild verkleinert -> Referenz mit verkleinern
  let ref = setup.ref, rw = g.RW, rh = g.RH;
  if (s < 0.999) {
    rw = Math.max(8, Math.round(g.RW * s)); rh = Math.max(8, Math.round(g.RH * s));
    const r = new Float32Array(rw * rh);
    for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) r[y * rw + x] = setup.ref[Math.min(g.RH - 1, Math.floor(y / s)) * g.RW + Math.min(g.RW - 1, Math.floor(x / s))];
    ref = r;
  }
  if (rw >= W || rh >= H) return null;
  const m = matchOffset(ref, rw, rh, edgeMap(grabRect(video, { x: 0, y: 0, w: 1, h: 1 }, W, H).data, W, H), W, H);
  return { dx: m.fx / W - g.box.x, dy: m.fy / H - g.box.y, ratio: m.ratio };
}

/** Ein Feld lesen. fast = erst die bewaehrte Einstellung probieren (beim Scannen). */
export function readField(video, key, f, extra = {}) {
  const img = grab(video, f);
  if (!img) return { img: null, res: null };
  return { img, res: readImage(img, key, f, extra) };
}

/** Feste Ziffernplaetze eines Felds aus mehreren Ausschnitten bestimmen. */
export function layoutFrom(imgs, key, f) {
  if (!imgs.length) return null;
  const w = imgs[0].width, h = imgs[0].height;
  const same = imgs.filter((i) => i.width === w && i.height === h);
  const opts = { maxDigits: f.maxDigits || FIELD_DEFS[key].maxDigits, clock: !!FIELD_DEFS[key].clock };
  const rough = findSlots(same.map((i) => glowMap(i, ledMask)), w, h, opts);
  // Feinsuche: Lage, Breite und Abstand der Plaetze so, dass das Netz in allen Bildern sicher liest
  return rough ? refineLayout(same.map((i) => prepare(i)), rough, opts) : null;
}

export function shownValue(key, res) {
  if (!res || !res.text) return null;
  if (FIELD_DEFS[key].clock) {
    const m = res.raw?.match(/^x?(\d{1,2})(\d)x+$/);       // letzte Minute: "552x" = 55.2
    if (m) return `${m[1]}.${m[2]}`;
    return formatClock(res.text);
  }
  return res.ok ? res.text : null;
}

/**
 * Leser fuer den Scan (alter Weg, liest aus dem Video-Element): merkt sich, welche Einstellung je Feld am besten
 * funktioniert, und lernt aus sicheren, stabilen Ablesungen dazu. Logik in makeFieldReader (fieldread.js).
 */
export function createReader(fields, { learn = true, stab = null } = {}) {
  const fr = makeFieldReader(fields, { learn });
  let nRead = 0, shift = { dx: 0, dy: 0 };
  function read(video) {
    const crops = {};
    // Stativ verrutscht? Alle 4 Bilder die Tafel neu suchen, Felder mitverschieben
    if (stab && nRead++ % 4 === 0) shift = stab.measure(video);
    for (const k of fr.keys) crops[k] = grab(video, shiftedField(fields[k], stab ? shift : null));
    const { row, res } = fr.readCrops(crops, stab ? shift : null);
    return { shift, row, res, crops };
  }
  return { read, takeDirty: fr.takeDirty };
}

/** Video an eine Stelle setzen und warten, bis das Bild da ist. */
export function seekTo(video, t, timeout = 4000) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      video.removeEventListener('seeked', onSeeked);
      resolve();
    };
    const onSeeked = () => {
      if (video.requestVideoFrameCallback) {
        video.requestVideoFrameCallback(() => finish());
        setTimeout(finish, 250);
      } else finish();
    };
    video.addEventListener('seeked', onSeeked);
    setTimeout(finish, timeout);
    video.currentTime = t;
  });
}
