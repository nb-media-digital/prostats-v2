// Felder der Anzeigetafel lesen – ohne Bildschirm (läuft im Hauptfenster und in Web Workern gleich).
// Eingabe sind fertige Ausschnitte (ImageData-ähnlich: { data, width, height }), Höhe CROP_H.
import { recognize, addSamples } from './digits.js';
import { prepare, readSlots } from './net.js';
import { readLed, fuseReads, resultFromProbs } from './led.js';
import { LABELS } from './net.js';
import { ERLAUBT } from './regeln.js';

export const FIELD_DEFS = {
  home: { label: 'Heim-Punkte', color: '#ECEDEF', maxDigits: 3, required: true },
  away: { label: 'Gast-Punkte', color: '#8D95A3', maxDigits: 3, required: true },
  // (3 Stellen nur, wenn die Box Platz fuer eine Hunderterstelle hat – das prueft die Platzsuche)
  clock: { label: 'Spieluhr', color: '#F5B94A', maxDigits: 4, clock: true, required: false },
  period: { label: 'Viertel', color: '#C3A6FF', maxDigits: 1, required: false },
  foulsHome: { label: 'Teamfouls Heim', color: '#F08A9C', maxDigits: 1, required: false },
  foulsAway: { label: 'Teamfouls Gast', color: '#F0B08A', maxDigits: 1, required: false },
  // 24-Sekunden-Uhr bewusst nicht dabei (zu unzuverlaessig, bringt fuer die Auswertung wenig)
};

/** Höhe der Ausschnitte, auf die jedes Feld skaliert wird. */
export const CROP_H = 64;

/** Quell- und Zielrechteck eines Felds (normierte Box 0..1) in einem Bild vw×vh. */
export function cropRect(f, vw, vh, height = CROP_H) {
  const sx = f.x * vw, sy = f.y * vh, sw = Math.max(2, f.w * vw), sh = Math.max(2, f.h * vh);
  const w = Math.max(8, Math.round((sw / sh) * height));
  return { sx, sy, sw, sh, w, h: height };
}

/**
 * Gedrehte Videos (Handy quer „falsch herum“ oder hochkant): Ein dekodiertes Bild (VideoFrame) liegt in der
 * gespeicherten Lage vor, die Felder sind aber in der angezeigten Lage markiert. rot = Drehung im Uhrzeigersinn
 * (0/90/180/270, aus der MP4-Matrix). Gibt die Größe des Bilds in angezeigter Lage zurück.
 */
export function shownSize(frame, rot = 0) {
  const cw = frame.displayWidth, ch = frame.displayHeight;
  return rot % 180 ? { vw: ch, vh: cw, cw, ch } : { vw: cw, vh: ch, cw, ch };
}

/**
 * Rechteck (Pixel in angezeigter Lage) aus einem gespeicherten Bild in das Ziel (dx, dy, dW, dH) zeichnen
 * und dabei richtig drehen. Für rot = 0 ist das ein normales drawImage.
 */
export function drawShown(g, frame, rot, sx, sy, sw, sh, dx, dy, dW, dH) {
  if (!rot) { g.drawImage(frame, sx, sy, sw, sh, dx, dy, dW, dH); return; }
  const { cw, ch } = shownSize(frame, rot);
  let c;                                                      // Quellrechteck in gespeicherter Lage
  if (rot === 90) c = [sy, ch - sx - sw, sh, sw];
  else if (rot === 180) c = [cw - sx - sw, ch - sy - sh, sw, sh];
  else c = [cw - sy - sh, sx, sh, sw];                        // 270
  g.save();
  g.translate(dx, dy);
  if (rot === 90) { g.translate(dW, 0); g.rotate(Math.PI / 2); }
  else if (rot === 180) { g.translate(dW, dH); g.rotate(Math.PI); }
  else { g.translate(0, dH); g.rotate(-Math.PI / 2); }
  g.drawImage(frame, c[0], c[1], c[2], c[3], 0, 0, rot === 180 ? dW : dH, rot === 180 ? dH : dW);
  g.restore();
}

export function optsFor(key, f, extra = {}) {
  const def = FIELD_DEFS[key];
  return { maxDigits: f.maxDigits || def.maxDigits, clock: !!def.clock, samples: f.samples, prefer: f.prefer, ...extra };
}

/**
 * Ein Feld lesen. Sind die festen Ziffernplaetze bekannt (f.layout, aus dem 20-Stellen-Check),
 * entscheidet das neuronale Netz je Platz: 0–9 oder leer. Sonst die alte Formerkennung.
 */
/**
 * Spielregeln beim Lesen: Viertel zeigt nur 1–4, Teamfouls nur 0–5. Andere Ziffern sind Fehllesungen –
 * es zählt die wahrscheinlichste erlaubte Ziffer (oder „leer“).
 */
export function nachRegeln(key, r) {
  const allow = ERLAUBT[key];
  const d = r?.digits;
  if (!allow || !d || d.length !== 1 || !d[0].probs) return r;
  const p = d[0].probs.map((v, i) => (LABELS[i] === 'x' || allow.includes(LABELS[i]) ? v : 0));
  const sum = p.reduce((a, b) => a + b, 0);
  if (!(sum > 0)) return r;
  const out = resultFromProbs([p.map((v) => v / sum)]);
  out.digits[0] = { ...d[0], ...out.digits[0] };
  return { ...r, ...out };
}

export function readImage(img, key, f, extra = {}) {
  return nachRegeln(key, readImageRaw(img, key, f, extra));
}

function readImageRaw(img, key, f, extra = {}) {
  // Vom Tafel-Assistenten gefundene LED-Ziffernplätze: Segment für Segment lesen (flackerfest zusammen mit mergeMax)
  if (f.led?.cells?.length && !extra.target) {
    // Standard: das Netz auf den vom Assistenten gefundenen Ziffernplätzen (gemessen am künstlichen 4K-Video
    // mit Flackern am besten); 'led' = nur Segmente, 'beide' = beide Leser zusammen
    const leser = f.led.leser || 'netz';
    if (leser !== 'led' && f.layout?.slots?.length) {
      const n = readSlots(prepare(img), f.layout, { samples: f.samples });
      return { ...(leser === 'beide' ? fuseReads(n, readLed(img, f.led), 0.7) : n), empty: false, bin: null };
    }
    return { ...readLed(img, f.led), bin: null };
  }
  if (f.layout?.slots?.length && !extra.target) {
    const r = readSlots(prepare(img), f.layout, { samples: f.samples });
    return { ...r, empty: false, net: true, bin: null };
  }
  return recognize(img, optsFor(key, f, extra));
}

/**
 * Leser fuer den Scan (ohne Bildschirm): merkt sich, welche Einstellung je Feld am besten funktioniert,
 * und lernt auf Wunsch aus sicheren, stabilen Ablesungen dazu. readCrops({ home: img, … }, shift) → { row, res }.
 * row = [heim, gast, uhr, viertel, P?] wie im Scan gespeichert (ohne Videozeit vorne).
 */
export function makeFieldReader(fields, { learn = false } = {}) {
  const state = {};
  const keys = Object.keys(FIELD_DEFS).filter((k) => fields[k]);
  for (const k of keys) state[k] = { last: null, streak: 0, wins: {}, learned: new Set() };
  let dirty = false;

  function readCrops(crops, shift = null) {
    const out = {};
    for (const k of keys) {
      const f = fields[k];
      const img = crops[k];
      const res = img ? readImage(img, k, f, { fast: true }) : null;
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
    const moved = shift && (Math.abs(shift.dx) > 1e-4 || Math.abs(shift.dy) > 1e-4);
    if (moved && P.h) P.d = `${(shift.dx * 1000).toFixed(1)},${(shift.dy * 1000).toFixed(1)}`;   // Verschiebung in ‰ (Anzeige)
    return {
      row: [
        out.home?.ok ? out.home.value : null,
        out.away?.ok ? out.away.value : null,
        out.clock?.net ? out.clock.raw : out.clock?.text ? out.clock.text : null,
        out.period?.ok ? out.period.value : null,
        ...(Object.keys(P).length ? [P] : []),
      ],
      res: out,
    };
  }
  return { keys, readCrops, takeDirty: () => { const d = dirty; dirty = false; return d; } };
}

/** Felder um eine Kamera-Verschiebung versetzt (normiert). */
export function shiftedField(f, shift) {
  return shift && (Math.abs(shift.dx) > 1e-4 || Math.abs(shift.dy) > 1e-4) ? { ...f, x: f.x + shift.dx, y: f.y + shift.dy } : f;
}
