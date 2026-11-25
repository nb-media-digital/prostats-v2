// Bildausschnitte aus dem Video holen und die Anzeigetafel lesen.
import { readDigits } from '../core/sevenseg.js';

export const FIELD_DEFS = {
  home: { label: 'Heim-Punkte', color: '#6EE7B7', defaults: { digits: 2 }, required: true },
  away: { label: 'Gast-Punkte', color: '#7CC4FF', defaults: { digits: 2 }, required: true },
  clock: { label: 'Spieluhr', color: '#F5B94A', defaults: { digits: 4, colon: true }, required: false },
  period: { label: 'Viertel', color: '#C3A6FF', defaults: { digits: 1 }, required: false },
};

/** Wo das Videobild im Element liegt (wegen object-fit: contain). */
export function contentRect(video) {
  const ew = video.clientWidth, eh = video.clientHeight;
  const vw = video.videoWidth || 16, vh = video.videoHeight || 9;
  const s = Math.min(ew / vw, eh / vh);
  const w = vw * s, hh = vh * s;
  return { x: (ew - w) / 2, y: (eh - hh) / 2, w, h: hh };
}

const work = document.createElement('canvas');
const wctx = work.getContext('2d', { willReadFrequently: true });

/** Feld (normierte Box 0..1) aus dem aktuellen Videobild ausschneiden, auf feste Hoehe skaliert. */
export function grab(video, f, height = 64) {
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!vw || !vh) return null;
  const sx = f.x * vw, sy = f.y * vh, sw = Math.max(2, f.w * vw), sh = Math.max(2, f.h * vh);
  const w = Math.max(8, Math.round((sw / sh) * height));
  work.width = w; work.height = height;
  wctx.drawImage(video, sx, sy, sw, sh, 0, 0, w, height);
  return wctx.getImageData(0, 0, w, height);
}

export function readField(video, f) {
  const img = grab(video, f);
  if (!img) return { img: null, res: null };
  return { img, res: readDigits(img, f.params) };
}

/** Alle gesetzten Felder lesen: [heim, gast, uhr-text, viertel] */
export function readAll(video, fields) {
  const val = (k) => (fields[k] ? readField(video, fields[k]).res : null);
  const home = val('home'), away = val('away'), clock = val('clock'), period = val('period');
  return [
    home?.value ?? null,
    away?.value ?? null,
    clock?.ok ? clock.text : null,
    period?.value ?? null,
  ];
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
