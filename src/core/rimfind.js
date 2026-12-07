// Ring und Netz im Bild finden (ohne KI, reine Pixelrechnung – mit node testbar).
// Der Ring ist eine dünne, waagerechte, orange-rote Ellipse; direkt darunter hängt das helle Netz mit Maschen.
// Rote Wände, Tribünen oder der Brettrahmen haben dieselbe Farbe, aber nicht diese Form und kein Netz darunter.
// Alle Koordinaten in Pixeln des übergebenen Bildes (RGBA, w×h).

/** Ring-Farbe: orange bis rot, kräftig. */
export function isRimColor(r, g, b) {
  // Farbton Rot bis Orange (auch blass bei Hallenlicht), genug Sättigung, nicht zu dunkel
  if (r < 90 || r <= g || r <= b) return false;
  const mn = Math.min(g, b), sat = (r - mn) / r;
  if (sat < 0.17 || r - mn < 30) return false;
  const hue = (60 * (g - b)) / (r - mn);          // −60…60, 0 = Rot, ~30 = Orange
  return hue > -20 && hue < 42;
}
/** Netz-Farbe: hell, wenig Farbe (weiß/grau). */
export function isNetColor(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  return mx > 135 && mx - mn < 60;
}

/** Netz-Bereich unter einem Ring (Trapez vereinfacht als Rechteck). */
export function netBox(rim, { depth = 0.9, half = 0.42 } = {}) {
  return { x0: rim.cx - half * rim.w, x1: rim.cx + half * rim.w, y0: rim.cy + Math.max(2, (rim.h || rim.w * 0.2) * 0.5), y1: rim.cy + depth * rim.w };
}

/**
 * Wie sehr sieht der Bereich unter dem Ring nach Netz aus? 0..1
 * Netz = viele helle, farblose Pixel UND Maschen (häufiger Wechsel hell/dunkel in einer Zeile).
 */
export function netScore(px, w, h, rim) {
  const b = netBox(rim);
  const x0 = Math.max(1, Math.round(b.x0)), x1 = Math.min(w - 2, Math.round(b.x1));
  const y0 = Math.max(0, Math.round(b.y0)), y1 = Math.min(h - 1, Math.round(b.y1));
  if (x1 - x0 < 3 || y1 - y0 < 3) return 0;
  const L = (x, y) => { const p = (y * w + x) * 4; return px[p] + px[p + 1] + px[p + 2]; };
  let bright = 0, n = 0, edges = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const p = (y * w + x) * 4;
      if (isNetColor(px[p], px[p + 1], px[p + 2])) bright++;
      if (Math.abs(L(x + 1, y) - L(x - 1, y)) > 75) edges++;     // Maschen: viele scharfe Hell-Dunkel-Kanten
      n++;
    }
  }
  const frac = bright / n, dens = edges / n;
  return Math.max(0, Math.min(1, Math.min(1, frac / 0.22) * Math.min(1, dens / 0.16)));
}

/**
 * Ring suchen: Ellipsen verschiedener Größe und Form werden über das Bild geschoben. Gut ist eine Ellipse, deren Rand
 * fast überall Ring-Farbe hat, deren Umgebung aber nicht (rote Wand fällt raus) – und unter der ein Netz hängt.
 * seed: {x,y} (angetippt) oder null (ganzes Bild). expW: erwartete Ringbreite in px (oder null).
 * Rückgabe: { cx, cy, w, h, score, ring, net } | null – w = Breite der Ellipse, h = ihre Höhe.
 */
export function findRim(px, w, h, { seed = null, expW = null, minScore = null } = {}) {
  // Ring-Farbe einmal vorrechnen (mit 1 px Toleranz: dünne, verwaschene Ringe)
  const col = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < w * h; i++, p += 4) col[i] = isRimColor(px[p], px[p + 1], px[p + 2]) ? 1 : 0;
  const dil = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    dil[i] = col[i] | col[i - 1] | col[i + 1] | col[i - w] | col[i + w];
  }
  const at = (m, x, y) => { const xi = Math.round(x), yi = Math.round(y); return xi < 0 || yi < 0 || xi >= w || yi >= h ? 0 : m[yi * w + xi]; };
  const N = 32, CS = [], SN = [];
  for (let k = 0; k < N; k++) { const a = (2 * Math.PI * k) / N; CS.push(Math.cos(a)); SN.push(Math.sin(a)); }
  const ringScore = (cx, cy, rw, rh) => {
    let on = 0, out = 0, inn = 0;
    const arc = [0, 0, 0, 0];                          // rechts, unten, links, oben
    for (let k = 0; k < N; k++) {
      const v = at(dil, cx + CS[k] * rw / 2, cy + SN[k] * rh / 2);
      on += v; arc[Math.floor(((k + N / 8) % N) / (N / 4))] += v;
      out += at(col, cx + CS[k] * (rw / 2 + Math.max(3, rw * 0.18)), cy + SN[k] * (rh / 2 + Math.max(3, rw * 0.14)));
      inn += at(col, cx + (k / N - 0.5) * rw * 0.6, cy);           // Mitte der Ellipse (waagerecht): beim echten Ring frei
    }
    // Ring muss rundherum da sein: beide Seiten und oben oder unten
    const q = N / 4, side = Math.min(arc[0], arc[2]) / q, tb = Math.max(arc[1], arc[3]) / q;
    if (side < 0.5 || tb < 0.4) return 0;
    // die äußersten Punkte links und rechts müssen auf dem Ring liegen (sonst passt eine zu kleine Ellipse innen hinein)
    const edge = (sx) => at(dil, cx + sx * rw / 2, cy) || at(dil, cx + sx * rw / 2, cy - 1) || at(dil, cx + sx * rw / 2, cy + 1);
    if (!edge(1) || !edge(-1)) return 0;
    return on / N - 0.9 * (out / N) - 1.1 * (inn / N) + Math.min(0.08, rw / w);
  };
  const ew = expW || null;
  const widths = [];
  const wMin = Math.max(12, ew ? ew * 0.55 : w * 0.04), wMax = Math.min(w * 0.4, ew ? ew * 1.8 : w * 0.3);
  for (let rw = wMin; rw <= wMax; rw *= 1.12) widths.push(rw);
  const ASP = [0.14, 0.24, 0.36, 0.5];
  let x0 = 0, x1 = w, y0 = 0, y1 = h * 0.85;
  if (seed) {
    const r = Math.max(ew ? ew * 1.6 : w * 0.12, 16);
    x0 = Math.max(0, seed.x - r); x1 = Math.min(w, seed.x + r); y0 = Math.max(0, seed.y - r * 0.8); y1 = Math.min(h, seed.y + r * 0.8);
  }
  const cands = [];
  for (const rw of widths) {
    const step = Math.max(1, Math.round(rw / 10));
    for (let cy = y0; cy < y1; cy += step) for (let cx = x0; cx < x1; cx += step) {
      // schneller Vorfilter: links und rechts auf der Ellipse muss Ring-Farbe sein
      if (!at(dil, cx - rw / 2, cy) && !at(dil, cx + rw / 2, cy)) continue;
      for (const as of ASP) {
        const s = ringScore(cx, cy, rw, rw * as);
        if (s > 0.4) cands.push({ cx, cy, w: rw, h: rw * as, ring: s });
      }
    }
  }
  if (!cands.length) return null;
  cands.sort((a, b) => b.ring - a.ring);
  let best = null;
  for (const c of cands.slice(0, 60)) {
    const net = netScore(px, w, h, c);
    const near = seed ? 1 - Math.min(1, Math.hypot(c.cx - seed.x, c.cy - seed.y) / Math.max(c.w * 1.5, 12)) : 0.5;
    const size = ew ? 1 - Math.min(1, Math.abs(Math.log(c.w / ew)) / 1.2) : 0.5;
    const score = 0.5 * Math.min(1, c.ring / 0.85) + 0.35 * net + 0.08 * near + 0.07 * size;
    if (!best || score > best.score) best = { ...c, score, net };
  }
  // Feinsuche um den besten Kandidaten (Breite, Höhe, Lage)
  for (let it = 0; it < 2; it++) {
    const b0 = best;
    for (const dw of [0.9, 1, 1.1]) for (const dh of [0.8, 1, 1.25]) for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) {
      const c = { cx: b0.cx + dx, cy: b0.cy + dy, w: b0.w * dw, h: Math.max(2, b0.h * dh) };
      const ring = ringScore(c.cx, c.cy, c.w, c.h);
      if (ring <= b0.ring) continue;
      const net = netScore(px, w, h, c);
      const score = 0.5 * Math.min(1, ring / 0.85) + 0.35 * net + 0.15 * 0.5;
      if (score > best.score) best = { ...c, ring, net, score };
    }
  }
  const r2 = (v) => Math.round(v * 100) / 100;
  const out = { cx: r2(best.cx), cy: r2(best.cy), w: r2(best.w), h: r2(best.h), score: r2(best.score), ring: r2(best.ring), net: r2(best.net) };
  return out.score >= (minScore ?? (seed ? 0.42 : 0.55)) ? out : null;
}

/**
 * Bewegung im Netz zwischen zwei Bildern: mittlere Helligkeitsänderung (0..255) im Netz-Bereich.
 * shift: Verwackeln {dx,dy} (aus estimateShift), damit das Stativ-Wackeln nicht als Netz-Bewegung zählt.
 */
export function netMotion(curr, prev, w, h, rim, shift = null) {
  if (!prev || prev.length !== curr.length) return null;
  const b = netBox(rim);
  const x0 = Math.max(1, Math.round(b.x0)), x1 = Math.min(w - 2, Math.round(b.x1));
  const y0 = Math.max(1, Math.round(b.y0)), y1 = Math.min(h - 2, Math.round(b.y1));
  if (x1 <= x0 || y1 <= y0) return null;
  const { dx, dy } = shift || { dx: 0, dy: 0 };
  let s = 0, n = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const px = x + dx, py = y + dy;
    if (px < 0 || py < 0 || px >= w || py >= h) continue;
    const p = (y * w + x) * 4, q = (py * w + px) * 4;
    s += Math.abs((curr[p] + curr[p + 1] + curr[p + 2]) - (prev[q] + prev[q + 1] + prev[q + 2])) / 3; n++;
  }
  return n ? s / n : null;
}

// ---------- Ring verfolgen (Kamera verrutscht leicht): Bildmuster statt Farbe ----------

/** Graustufen-Ausschnitt (Bildmuster) um den Ring merken. box: {x0,y0,x1,y1} in Pixeln. */
export function patchOf(px, w, h, box) {
  const x0 = Math.max(0, Math.round(box.x0)), y0 = Math.max(0, Math.round(box.y0));
  const x1 = Math.min(w - 1, Math.round(box.x1)), y1 = Math.min(h - 1, Math.round(box.y1));
  const pw = x1 - x0 + 1, ph = y1 - y0 + 1;
  if (pw < 4 || ph < 4) return null;
  const g = new Float32Array(pw * ph);
  let mean = 0;
  for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
    const p = ((y + y0) * w + (x + x0)) * 4;
    const v = (px[p] + px[p + 1] + px[p + 2]) / 3;
    g[y * pw + x] = v; mean += v;
  }
  mean /= g.length;
  for (let i = 0; i < g.length; i++) g[i] -= mean;      // ohne Helligkeit: Licht darf sich ändern
  return { g, w: pw, h: ph, x0, y0 };
}

/**
 * Wo ist das gemerkte Muster jetzt? Sucht ±maxShift Pixel um die alte Stelle.
 * Rückgabe: { dx, dy, err, conf } – err = mittlere Abweichung, conf 0..1 (wie eindeutig).
 */
export function trackPatch(ref, px, w, h, maxShift = 12) {
  if (!ref) return null;
  const step = ref.w * ref.h > 2500 ? 2 : 1;
  let best = null, second = Infinity;
  for (let dy = -maxShift; dy <= maxShift; dy++) for (let dx = -maxShift; dx <= maxShift; dx++) {
    const ox = ref.x0 + dx, oy = ref.y0 + dy;
    if (ox < 0 || oy < 0 || ox + ref.w > w || oy + ref.h > h) continue;
    let mean = 0, n = 0;
    for (let y = 0; y < ref.h; y += step) for (let x = 0; x < ref.w; x += step) { const p = ((y + oy) * w + (x + ox)) * 4; mean += (px[p] + px[p + 1] + px[p + 2]) / 3; n++; }
    mean /= n;
    let e = 0;
    for (let y = 0; y < ref.h; y += step) for (let x = 0; x < ref.w; x += step) {
      const p = ((y + oy) * w + (x + ox)) * 4;
      e += Math.abs((px[p] + px[p + 1] + px[p + 2]) / 3 - mean - ref.g[y * ref.w + x]);
    }
    e /= n;
    if (!best || e < best.err) { if (best) second = Math.min(second, best.err); best = { dx, dy, err: e }; }
    else if (e < second && (Math.abs(dx - best.dx) > 2 || Math.abs(dy - best.dy) > 2)) second = e;
  }
  if (!best) return null;
  best.conf = second === Infinity ? 1 : Math.max(0, Math.min(1, (second - best.err) / Math.max(1, second)));
  return best;
}
