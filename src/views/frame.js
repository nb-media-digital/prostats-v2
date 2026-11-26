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
export function createReader(fields, { learn = true } = {}) {
  const state = {};
  const keys = Object.keys(FIELD_DEFS).filter((k) => fields[k]);
  for (const k of keys) state[k] = { last: null, streak: 0, wins: {}, learned: new Set() };
  let dirty = false;

  function read(video) {
    const out = {}, crops = {};
    for (const k of keys) {
      const f = fields[k];
      const { img, res } = readField(video, k, f, { fast: true });
      crops[k] = img;
      const st = state[k];
      if (res?.variant != null) {
        st.wins[res.variant] = (st.wins[res.variant] || 0) + 1;
        // Wenn eine andere Einstellung immer wieder besser ist: umstellen
        if (res.variant !== f.prefer && st.wins[res.variant] >= 8 && st.wins[res.variant] > 2 * (st.wins[f.prefer] || 0)) {
          f.prefer = res.variant; st.wins = {}; dirty = true;
        }
      }
      const val = res?.ok || (FIELD_DEFS[k].clock && res?.text) ? res.text : null;
      if (val !== null && val === st.last) st.streak++; else st.streak = val !== null ? 1 : 0;
      st.last = val;
      // Dreimal hintereinander sicher derselbe Wert: Ziffern als Beispiel lernen
      // (nur, wenn die Segment-Erkennung das selbst so gelesen hat, damit sich keine Fehler hochschaukeln)
      if (learn && val !== null && st.streak === 3 && res.conf >= 0.75 && !st.learned.has(val) && !FIELD_DEFS[k].clock && !res.net && !res.digits.some((d) => d.learned)) {
        f.samples = addSamples(f.samples, res.digits, val, 6);
        st.learned.add(val); dirty = true;
      }
      out[k] = res;
    }
    const P = {};
    for (const [k, short] of [['home', 'h'], ['away', 'a'], ['clock', 'c'], ['period', 'p'], ['foulsHome', 'fh'], ['foulsAway', 'fa'], ['shot', 's']]) if (out[k]?.nll) P[short] = out[k].nll;
    return {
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
