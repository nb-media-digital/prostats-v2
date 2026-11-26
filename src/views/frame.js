// Bildausschnitte aus dem Video holen und die Anzeigetafel lesen.
import { recognize, addSamples, formatClock, ledMask } from '../core/digits.js';
import { prepare, readSlots, glowMap, findSlots, refineLayout } from '../core/net.js';

export const FIELD_DEFS = {
  home: { label: 'Heim-Punkte', color: '#6EE7B7', maxDigits: 3, required: true },
  away: { label: 'Gast-Punkte', color: '#7CC4FF', maxDigits: 3, required: true },
  // (3 Stellen nur, wenn die Box Platz fuer eine Hunderterstelle hat – das prueft die Platzsuche)
  clock: { label: 'Spieluhr', color: '#F5B94A', maxDigits: 4, clock: true, required: false },
  period: { label: 'Viertel', color: '#C3A6FF', maxDigits: 1, required: false },
  foulsHome: { label: 'Teamfouls Heim', color: '#F08A9C', maxDigits: 1, required: false },
  foulsAway: { label: 'Teamfouls Gast', color: '#F0B08A', maxDigits: 1, required: false },
  // 24-Sekunden-Uhr bewusst nicht dabei (zu unzuverlaessig, bringt fuer die Auswertung wenig)
};

/** Wo das Videobild im Element liegt (wegen object-fit: contain). */
export function contentRect(video) {
  const ew = video.clientWidth, eh = video.clientHeight;
  const vw = video.videoWidth || 16, vh = video.videoHeight || 9;
  const s = Math.min(ew / vw, eh / vh);
  const w = vw * s, hh = vh * s;
  return { x: (ew - w) / 2, y: (eh - hh) / 2, w, h: hh };
}

import { edgeMap, matchOffset, boardBox } from '../core/stabilize.js';

const work = document.createElement('canvas');
const wctx = work.getContext('2d', { willReadFrequently: true });

/** Feld (normierte Box 0..1) aus dem aktuellen Videobild ausschneiden, auf feste Hoehe skaliert. */
export function grab(video, f, height = 64) {
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!vw || !vh) return null;
  const sx = f.x * vw, sy = f.y * vh, sw = Math.max(2, f.w * vw), sh = Math.max(2, f.h * vh);
  const w = Math.max(8, Math.round((sw / sh) * height));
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

/**
 * Kamera-Bewegung ausgleichen. Referenz = Tafel im aktuellen Bild von refVideo (beim Start des Scans,
 * an der Stelle der Einrichtung). measure(video) liefert die Verschiebung { dx, dy } (normiert) der Tafel.
 */
export function createStabilizer(refVideo, fields) {
  const b = boardBox(fields);
  if (!b || !refVideo.videoWidth) return null;
  const vw = refVideo.videoWidth, vh = refVideo.videoHeight;
  // Tafel mit etwas Rand (Rahmen, Beschriftungen bleiben gleich, Ziffern aendern sich)
  const box = { x: b.x - b.w * 0.12, y: b.y - b.h * 0.25, w: b.w * 1.24, h: b.h * 1.5 };
  const RW = 160, RH = Math.max(16, Math.min(160, Math.round((RW * box.h * vh) / (box.w * vw))));
  const rx = 0.35, ry = 0.6;                                  // Suchbereich: ±35 % Breite, ±60 % Hoehe
  const srch = { x: box.x - box.w * rx, y: box.y - box.h * ry, w: box.w * (1 + 2 * rx), h: box.h * (1 + 2 * ry) };
  const SW = Math.round(RW * (1 + 2 * rx)), SH = Math.round(RH * (1 + 2 * ry));
  const refImg = grabRect(refVideo, box, RW, RH);
  const ref = edgeMap(refImg.data, RW, RH);
  if (ref.reduce((a, v) => a + v, 0) / ref.length < 2) return null;   // kein Bild / zu wenig Struktur
  let last = { dx: 0, dy: 0 }, hist = [];
  return {
    box,
    measure(video) {
      if (!video.videoWidth) return last;
      const img = grabRect(video, srch, SW, SH);
      const m = matchOffset(ref, RW, RH, edgeMap(img.data, SW, SH), SW, SH);
      if (m.ratio > 0.75) return last;                         // kein eindeutiger Treffer (verdeckt) -> wie zuletzt
      const d = { dx: (m.dx / RW) * box.w, dy: (m.dy / RH) * box.h };
      hist.push(d); if (hist.length > 3) hist.shift();
      const med = (k) => hist.map((x) => x[k]).sort((p, q) => p - q)[hist.length >> 1];
      last = { dx: med('dx'), dy: med('dy'), ratio: m.ratio };
      return last;
    },
  };
}

export function optsFor(key, f, extra = {}) {
  const def = FIELD_DEFS[key];
  return { maxDigits: f.maxDigits || def.maxDigits, clock: !!def.clock, samples: f.samples, prefer: f.prefer, ...extra };
}

/** Ein Feld lesen. fast = erst die bewaehrte Einstellung probieren (beim Scannen). */
export function readField(video, key, f, extra = {}) {
  const img = grab(video, f);
  if (!img) return { img: null, res: null };
  return { img, res: readImage(img, key, f, extra) };
}

/**
 * Ein Feld lesen. Sind die festen Ziffernplaetze bekannt (f.layout, aus dem 20-Stellen-Check),
 * entscheidet das neuronale Netz je Platz: 0–9 oder leer. Sonst die alte Formerkennung.
 */
export function readImage(img, key, f, extra = {}) {
  if (f.layout?.slots?.length && !extra.target) {
    const r = readSlots(prepare(img), f.layout, { samples: f.samples });
    return { ...r, empty: false, net: true, bin: null };
  }
  return recognize(img, optsFor(key, f, extra));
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
 * Leser fuer den Scan: merkt sich, welche Einstellung je Feld am besten funktioniert,
 * und lernt aus sicheren, stabilen Ablesungen dazu (neue Beispiele fuer jede Ziffer).
 */
export function createReader(fields, { learn = true, stab = null } = {}) {
  const state = {};
  let nRead = 0, shift = { dx: 0, dy: 0 };
  const keys = Object.keys(FIELD_DEFS).filter((k) => fields[k]);
  for (const k of keys) state[k] = { last: null, streak: 0, wins: {}, learned: new Set() };
  let dirty = false;

  function read(video) {
    const out = {}, crops = {};
    // Stativ verrutscht? Alle 4 Bilder die Tafel neu suchen, Felder mitverschieben
    if (stab && nRead++ % 4 === 0) shift = stab.measure(video);
    const moved = stab && (Math.abs(shift.dx) > 1e-4 || Math.abs(shift.dy) > 1e-4);
    for (const k of keys) {
      const f = moved ? { ...fields[k], x: fields[k].x + shift.dx, y: fields[k].y + shift.dy } : fields[k];
      const { img, res } = readField(video, k, f, { fast: true });
      crops[k] = img;
      const st = state[k];
      if (res?.variant != null) {
        st.wins[res.variant] = (st.wins[res.variant] || 0) + 1;
        // Wenn eine andere Einstellung immer wieder besser ist: umstellen
        if (res.variant !== f.prefer && st.wins[res.variant] >= 8 && st.wins[res.variant] > 2 * (st.wins[f.prefer] || 0)) {
          fields[k].prefer = res.variant; st.wins = {}; dirty = true;
        }
      }
      const val = res?.ok || (FIELD_DEFS[k].clock && res?.text) ? res.text : null;
      if (val !== null && val === st.last) st.streak++; else st.streak = val !== null ? 1 : 0;
      st.last = val;
      // Dreimal hintereinander sicher derselbe Wert: Ziffern als Beispiel lernen
      // (nur, wenn die Segment-Erkennung das selbst so gelesen hat, damit sich keine Fehler hochschaukeln)
      if (learn && val !== null && st.streak === 3 && res.conf >= 0.75 && !st.learned.has(val) && !FIELD_DEFS[k].clock && !res.net && !res.digits.some((d) => d.learned)) {
        fields[k].samples = addSamples(fields[k].samples, res.digits, val, 6);
        st.learned.add(val); dirty = true;
      }
      out[k] = res;
    }
    const P = {};
    for (const [k, short] of [['home', 'h'], ['away', 'a'], ['clock', 'c'], ['period', 'p'], ['foulsHome', 'fh'], ['foulsAway', 'fa'], ['shot', 's']]) if (out[k]?.nll) P[short] = out[k].nll;
    if (moved && P.h) P.d = `${(shift.dx * 1000).toFixed(1)},${(shift.dy * 1000).toFixed(1)}`;   // Verschiebung in ‰ (Anzeige)
    return {
      shift,
      row: [
        out.home?.ok ? out.home.value : null,
        out.away?.ok ? out.away.value : null,
        out.clock?.net ? out.clock.raw : out.clock?.text ? out.clock.text : null,
        out.period?.ok ? out.period.value : null,
        ...(Object.keys(P).length ? [P] : []),
      ],
      res: out,
      crops,
    };
  }
  return { read, takeDirty: () => { const d = dirty; dirty = false; return d; } };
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
