// Kamera-Bewegung ausgleichen: Verrutscht das Stativ, sucht die App die Tafel im Bild wieder.
// Prinzip: Kantenbild der Tafel aus dem Referenzbild (Einrichtung) mit einem größeren Suchbereich im
// aktuellen Bild vergleichen und die Verschiebung mit der kleinsten Abweichung nehmen (grob, dann fein).
// Kanten statt Helligkeit: unabhängig von Licht und davon, welche Ziffern gerade leuchten.

/** Graustufen (Maximum der Farbkanäle, leuchtende Ziffern bleiben hell) -> Kantenstärke. */
export function edgeMap(data, w, h) {
  const g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = Math.max(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
  const e = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = g[i + 1] - g[i - 1], gy = g[i + w] - g[i - w];
      e[i] = Math.abs(gx) + Math.abs(gy);
    }
  }
  return blur(blur(e, w, h), w, h);       // Kanten etwas breiter: robuster Vergleich, auch bei Unschaerfe
}

/** 3×3-Mittelwert */
function blur(m, w, h) {
  const o = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    o[i] = (m[i - w - 1] + m[i - w] + m[i - w + 1] + m[i - 1] + m[i] + m[i + 1] + m[i + w - 1] + m[i + w] + m[i + w + 1]) / 9;
  }
  return o;
}

/** Bild auf die Hälfte verkleinern (Mittelwert 2×2). */
function half(m, w, h) {
  const W = w >> 1, H = h >> 1, o = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = 2 * y * w + 2 * x;
    o[y * W + x] = (m[i] + m[i + 1] + m[i + w] + m[i + w + 1]) / 4;
  }
  return { m: o, w: W, h: H };
}

function sad(ref, rw, rh, srch, sw, ox, oy, step = 1) {
  let s = 0, n = 0;
  for (let y = 0; y < rh; y += step) {
    const ri = y * rw, si = (y + oy) * sw + ox;
    for (let x = 0; x < rw; x += step) { s += Math.abs(ref[ri + x] - srch[si + x]); n++; }
  }
  return s / n;
}

/**
 * Wo liegt die Referenz (rw×rh) im Suchbild (sw×sh)? Rückgabe { dx, dy, score, ratio } in Pixeln relativ zur
 * Mitte (0,0 = nicht verschoben). ratio = beste / typische Abweichung (klein = eindeutiger Treffer).
 */
export function matchOffset(ref, rw, rh, srch, sw, sh) {
  const mx = (sw - rw) >> 1, my = (sh - rh) >> 1;
  // Grob auf halber Auflösung
  const r2 = half(ref, rw, rh), s2 = half(srch, sw, sh);
  let best = Infinity, bx = 0, by = 0, sum = 0, cnt = 0;
  for (let oy = 0; oy <= s2.h - r2.h; oy++) {
    for (let ox = 0; ox <= s2.w - r2.w; ox++) {
      const v = sad(r2.m, r2.w, r2.h, s2.m, s2.w, ox, oy, 2);
      sum += v; cnt++;
      if (v < best) { best = v; bx = ox; by = oy; }
    }
  }
  // Fein auf voller Auflösung um den groben Treffer
  let fb = Infinity, fx = 2 * bx, fy = 2 * by;
  for (let oy = Math.max(0, 2 * by - 2); oy <= Math.min(sh - rh, 2 * by + 2); oy++) {
    for (let ox = Math.max(0, 2 * bx - 2); ox <= Math.min(sw - rw, 2 * bx + 2); ox++) {
      const v = sad(ref, rw, rh, srch, sw, ox, oy);
      if (v < fb) { fb = v; fx = ox; fy = oy; }
    }
  }
  const typical = cnt ? sum / cnt : fb;
  return { dx: fx - mx, dy: fy - my, fx, fy, score: fb, ratio: typical ? best / typical : 1 };
}

/** Gemeinsame Box aller Felder (normiert 0..1). */
export function boardBox(fields) {
  let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
  for (const f of Object.values(fields || {})) {
    if (!f || !(f.w > 0)) continue;
    x0 = Math.min(x0, f.x); y0 = Math.min(y0, f.y); x1 = Math.max(x1, f.x + f.w); y1 = Math.max(y1, f.y + f.h);
  }
  return x1 > x0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

/**
 * Geometrie des Kamera-Ausgleichs (ohne Bildschirm, auch im Worker): Tafel mit Rand als Referenz (RW×RH),
 * Suchbereich ±35 % Breite / ±60 % Höhe (SW×SH). vw/vh = Videogröße in Pixeln.
 */
export function stabGeometry(fields, vw, vh) {
  const b = boardBox(fields);
  if (!b || !vw || !vh) return null;
  const box = { x: b.x - b.w * 0.12, y: b.y - b.h * 0.25, w: b.w * 1.24, h: b.h * 1.5 };
  const RW = 160, RH = Math.max(16, Math.min(160, Math.round((RW * box.h * vh) / (box.w * vw))));
  const rx = 0.35, ry = 0.6;
  const srch = { x: box.x - box.w * rx, y: box.y - box.h * ry, w: box.w * (1 + 2 * rx), h: box.h * (1 + 2 * ry) };
  return { box, srch, RW, RH, SW: Math.round(RW * (1 + 2 * rx)), SH: Math.round(RH * (1 + 2 * ry)) };
}

/** Verfolgt die Verschiebung: measure(Suchbild als ImageData SW×SH) → { dx, dy } (normiert, Median der letzten 3). */
export function stabTracker(ref, geo) {
  let last = { dx: 0, dy: 0 };
  const hist = [];
  return {
    measure(img) {
      const m = matchOffset(ref, geo.RW, geo.RH, edgeMap(img.data, geo.SW, geo.SH), geo.SW, geo.SH);
      if (m.ratio > 0.75) return last;                         // kein eindeutiger Treffer (verdeckt) -> wie zuletzt
      const d = { dx: (m.dx / geo.RW) * geo.box.w, dy: (m.dy / geo.RH) * geo.box.h };
      hist.push(d); if (hist.length > 3) hist.shift();
      const med = (k) => hist.map((x) => x[k]).sort((p, q) => p - q)[hist.length >> 1];
      last = { dx: med('dx'), dy: med('dy'), ratio: m.ratio };
      return last;
    },
  };
}
