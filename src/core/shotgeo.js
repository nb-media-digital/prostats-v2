// Entfernung des Werfers zum Korb aus einem Handyvideo (ohne Kalibrierung, Schätzung).
// Bekannt sind zwei echte Größen: der Ring (Ø ~0,46 m außen) und die Körpergröße des Spielers. Aus ihrer Größe im Bild
// folgt der Abstand zur Kamera, aus der Lage im Bild die Richtung. Der Ring hängt 3,05 m über dem Boden, die Füße stehen
// auf dem Boden – daraus ergibt sich der Abstand am Boden. Unabhängig davon, wie das Handy geneigt ist.
import { POSE } from './shotlogic.js';

export const RIM_DIAMETER = 0.46;   // m, außen
export const RIM_HEIGHT = 3.05;     // m
export const LENSES = { haupt: { label: 'Hauptkamera (1×)', fov: 70 }, weit: { label: 'Weitwinkel (0,5×)', fov: 108 }, tele: { label: 'Tele (2×–3×)', fov: 38 } };

/** Brennweite in Pixeln aus dem Bildwinkel der langen Bildseite. */
export const focalPx = (W, H, fovLong = 70) => Math.max(W, H) / 2 / Math.tan((fovLong * Math.PI) / 360);

/** Richtung (Einheitsvektor) eines Bildpunkts. */
function ray(x, y, W, H, f) { const v = [x - W / 2, y - H / 2, f]; const n = Math.hypot(...v); return v.map((c) => c / n); }

/**
 * Körpergröße im Bild (Pixel): Nase bis Knöchel × 1,13 (Scheitel und Fußsohle fehlen bei den Punkten).
 * lm: 33 Punkte in Pixeln. Rückgabe null, wenn Kopf oder Füße nicht sicher sichtbar sind.
 */
export function bodyPx(lm) {
  if (!lm) return null;
  const nose = lm[0], la = lm[POSE.lAnkle], ra = lm[POSE.rAnkle];
  const vis = (p) => p && (p.v ?? 1) > 0.4;
  if (!vis(nose) || (!vis(la) && !vis(ra))) return null;
  const ank = vis(la) && vis(ra) ? { x: (la.x + ra.x) / 2, y: (la.y + ra.y) / 2 } : (vis(la) ? la : ra);
  const d = Math.hypot(nose.x - ank.x, nose.y - ank.y);
  return d > 10 ? { h: d * 1.13, feet: ank } : null;
}

/**
 * Abstand Werfer–Korb am Boden in Metern.
 * rim: {cx, cy, w} (Pixel), feet: {x,y}, bodyH: Körpergröße im Bild (Pixel), W/H: Bildgröße, heightM: Körpergröße (m), fov: Bildwinkel.
 * Rückgabe: { dist, camRim, camPlayer } oder null.
 */
export function shotDistance({ rim, feet, bodyH, W, H, heightM = 1.75, fov = 70 }) {
  if (!rim || !feet || !bodyH || !rim.w) return null;
  const f = focalPx(W, H, fov);
  const rr = (f * RIM_DIAMETER) / rim.w;          // Kamera → Ring (m)
  const a = ray(rim.cx, rim.cy, W, H, f), b = ray(feet.x, feet.y, W, H, f);
  // Senkrechte („oben“) im Kamerabild. Ohne weiteres Wissen: Handy aufrecht. Mit Ellipsenform des Rings (h/w = Sinus des
  // Blickwinkels auf die Ringebene) lässt sich die Neigung des Handys schätzen (keine seitliche Drehung angenommen).
  let u = [0, -1, 0];
  if (rim.h && rim.h / rim.w > 0.04 && rim.h / rim.w < 0.95) {
    const se = rim.h / rim.w, A = -a[1], B = a[2], R = Math.hypot(A, B), phi = Math.atan2(B, A);
    if (R > 1e-6 && Math.abs(se / R) <= 1) {
      // zwei Lösungen; die mit kleinerer Neigung nehmen
      const ts = [phi + Math.acos(se / R), phi - Math.acos(se / R)].map((x) => Math.atan2(Math.sin(x), Math.cos(x)));
      const tt = ts.sort((p, q) => Math.abs(p) - Math.abs(q))[0];
      u = [0, -Math.cos(tt), Math.sin(tt)];
    }
  }
  // Spieler: Füße liegen auf dem Strahl b in Abstand s, Kopf = Füße + Körpergröße · u. s so wählen, dass die Größe im Bild passt.
  const proj = (P) => [W / 2 + (f * P[0]) / P[2], H / 2 + (f * P[1]) / P[2]];
  const sizeAt = (s) => { const F = b.map((c) => c * s), Hd = F.map((c, i) => c + heightM * u[i]); if (Hd[2] <= 0.05) return Infinity; const p = proj(F), q = proj(Hd); return Math.hypot(p[0] - q[0], p[1] - q[1]); };
  let lo = 0.3, hi = 60;
  for (let i = 0; i < 50; i++) { const mid = (lo + hi) / 2; if (sizeAt(mid) > bodyH) lo = mid; else hi = mid; }
  const rp = (lo + hi) / 2;                        // Kamera → Füße (m)
  const cos = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const d3 = Math.sqrt(Math.max(0, rr * rr + rp * rp - 2 * rr * rp * cos));   // Ring ↔ Füße (Luftlinie)
  const dist = Math.sqrt(Math.max(0, d3 * d3 - RIM_HEIGHT * RIM_HEIGHT));
  if (!Number.isFinite(dist) || dist > 15) return null;
  return { dist: Math.round(dist * 10) / 10, camRim: Math.round(rr * 10) / 10, camPlayer: Math.round(rp * 10) / 10 };
}

/** Position aus der Entfernung: Korbleger, Mitteldistanz (davon Freiwurf-Bereich), Dreier. */
export function zoneFromDist(d) {
  if (d === null || d === undefined) return null;
  if (d < 1.6) return 'Korbleger';
  if (d >= 6.6) return 'Dreier';
  if (d >= 4.0 && d <= 5.0) return 'Freiwurf';
  return 'Mitteldistanz';
}
