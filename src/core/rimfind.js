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

// ---------- Brett finden: heller Rahmen + Innenquadrat → daraus Ring-Schätzung ----------
// Maße (FIBA): Brett 1,80 × 1,05 m, Innenquadrat 0,59 × 0,45 m, dessen Unterkante auf Ringhöhe; Ring Ø 0,46 m.

/** Dünne helle Linien (heller als die Umgebung, wenig Farbe): Brett-Rahmen und Innenquadrat. */
function brightLines(px, w, h) {
  const L = new Float32Array(w * h);
  for (let i = 0, p = 0; i < w * h; i++, p += 4) L[i] = (px[p] + px[p + 1] + px[p + 2]) / 3;
  const m = new Uint8Array(w * h);
  const d = 3;
  for (let y = d; y < h - d; y++) for (let x = d; x < w - d; x++) {
    const i = y * w + x, v = L[i];
    if (v < 120) continue;
    const p = i * 4, sat = Math.max(px[p], px[p + 1], px[p + 2]) - Math.min(px[p], px[p + 1], px[p + 2]);
    if (sat > 70) continue;
    // heller als links/rechts ODER oben/unten (Linie in eine der Richtungen)
    const hz = v - Math.max(L[i - d], L[i + d]), vt = v - Math.max(L[i - d * w], L[i + d * w]);
    if (hz > 18 || vt > 18) m[i] = 1;
  }
  return m;
}

/** Waagerechte Linienstücke: [{y, x0, x1}] (zusammengefasst über benachbarte Zeilen). */
function hSegments(m, w, h, minLen) {
  const runs = [];
  for (let y = 0; y < h; y++) {
    let x = 0;
    while (x < w) {
      if (!m[y * w + x]) { x++; continue; }
      let x1 = x, gap = 0;
      for (let k = x + 1; k < w && gap <= 2; k++) { if (m[y * w + k]) { x1 = k; gap = 0; } else gap++; }
      if (x1 - x + 1 >= minLen) runs.push({ y, x0: x, x1 });
      x = x1 + 3;
    }
  }
  const segs = [];
  for (const r of runs) {
    const s = segs.find((q) => r.y - q.y1 <= 2 && Math.min(q.x1, r.x1) - Math.max(q.x0, r.x0) > 0.7 * Math.min(q.x1 - q.x0, r.x1 - r.x0));
    if (s) { s.y1 = r.y; s.x0 = Math.min(s.x0, r.x0); s.x1 = Math.max(s.x1, r.x1); s.n++; } else segs.push({ y0: r.y, y1: r.y, x0: r.x0, x1: r.x1, n: 1 });
  }
  let out = segs.map((s) => ({ y: (s.y0 + s.y1) / 2, x0: s.x0, x1: s.x1 }));
  // Stücke derselben Linie zusammenfügen (die Unterkante des Bretts wird z. B. vom Ring und Netz verdeckt)
  for (let changed = true; changed;) {
    changed = false;
    out.sort((p, q) => p.y - q.y || p.x0 - q.x0);
    for (let i = 0; i < out.length && !changed; i++) for (let j = i + 1; j < out.length; j++) {
      const p = out[i], q = out[j];
      if (Math.abs(p.y - q.y) > 2.5) continue;
      const gap = Math.max(p.x0, q.x0) - Math.min(p.x1, q.x1);
      if (gap > Math.max(12, 1.2 * ((p.x1 - p.x0) + (q.x1 - q.x0)))) continue;
      out[i] = { y: (p.y + q.y) / 2, x0: Math.min(p.x0, q.x0), x1: Math.max(p.x1, q.x1) };
      out.splice(j, 1); changed = true; break;
    }
  }
  return out;
}

/** Anteil heller Linienpixel entlang einer senkrechten Linie (±2 px Toleranz). */
function vCoverage(m, w, h, x, y0, y1) {
  let on = 0, n = 0;
  for (let y = Math.max(0, Math.round(y0)); y <= Math.min(h - 1, Math.round(y1)); y++) {
    n++;
    for (let dx = -2; dx <= 2; dx++) { const xx = Math.round(x) + dx; if (xx >= 0 && xx < w && m[y * w + xx]) { on++; break; } }
  }
  return n ? on / n : 0;
}

/**
 * Rechtecke aus hellen Linien finden (Brett und Innenquadrat). Rückgabe: [{x0,y0,x1,y1,score,kind:'brett'|'quadrat'}], beste zuerst.
 */
export function findRects(px, w, h) {
  const m = brightLines(px, w, h);
  const segs = hSegments(m, w, h, Math.max(8, Math.round(w * 0.035))).filter((s) => s.y < h * 0.85);
  const out = [];
  for (let i = 0; i < segs.length; i++) for (let j = 0; j < segs.length; j++) {
    const a = segs[i], b = segs[j];
    if (b.y <= a.y + 4) continue;
    const ov = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), wid = Math.max(a.x1, b.x1) - Math.min(a.x0, b.x0);
    if (ov < 0.8 * wid) continue;
    // Seitenkanten: die beste senkrechte Linie nahe den Enden (Linien sind an den Ecken oft unterbrochen)
    const bestX = (xa, xb) => { let bx = xa, bc = -1; for (let x = Math.min(xa, xb) - 5; x <= Math.max(xa, xb) + 5; x++) { const c = vCoverage(m, w, h, x, a.y + 2, b.y - 2); if (c > bc) { bc = c; bx = x; } } return [bx, bc]; };
    const [x0, c0] = bestX(a.x0, b.x0), [x1, c1] = bestX(a.x1, b.x1);
    const rw = x1 - x0, rh = b.y - a.y;
    const asp = rw / rh;
    if (asp < 0.9 || asp > 2.6) continue;
    const cov = (c0 + c1) / 2;
    if (cov < 0.45) continue;
    const kind = asp > 1.5 ? 'brett' : 'quadrat';
    const fit = kind === 'brett' ? 1 - Math.min(1, Math.abs(asp - 1.71) / 0.8) : 1 - Math.min(1, Math.abs(asp - 1.31) / 0.6);
    out.push({ x0, y0: a.y, x1, y1: b.y, kind, score: Math.round((0.6 * cov + 0.4 * fit) * 100) / 100 });
  }
  out.sort((p, q) => q.score - p.score);
  // Doppelte (fast gleiche Rechtecke) entfernen
  const res = [];
  for (const r of out) if (!res.some((q) => Math.abs(q.x0 - r.x0) < 4 && Math.abs(q.x1 - r.x1) < 4 && Math.abs(q.y0 - r.y0) < 4 && Math.abs(q.y1 - r.y1) < 4)) res.push(r);
  return res.slice(0, 12);
}

/**
 * Korb komplett finden: Brett (Rahmen + Innenquadrat), Ring an der Unterkante des Innenquadrats, Netz darunter.
 * Rückgabe: { rim: {cx,cy,w,h,score,net}, board: {x0,y0,x1,y1} | null, square: {…} | null, how } | null
 */
export function findHoop(px, w, h) {
  const rects = findRects(px, w, h);
  const cands = [];
  // a) Innenquadrat im Brett (am sichersten)
  for (const sq of rects.filter((r) => r.kind === 'quadrat')) {
    const sw = sq.x1 - sq.x0;
    const board = rects.find((b) => b.kind === 'brett' && b.x0 < sq.x0 && b.x1 > sq.x1 && b.y0 < sq.y0 && b.y1 >= sq.y1 - 2 && (b.x1 - b.x0) / sw > 2.2 && (b.x1 - b.x0) / sw < 4.2) || null;
    cands.push({ seed: { x: (sq.x0 + sq.x1) / 2, y: sq.y1 + sw * 0.06 }, expW: sw * 0.78, board, square: sq, base: sq.score * 0.5 + (board ? 0.3 : 0) });
  }
  // b) nur das Brett
  for (const b of rects.filter((r) => r.kind === 'brett')) {
    const bw = b.x1 - b.x0, bh = b.y1 - b.y0;
    cands.push({ seed: { x: (b.x0 + b.x1) / 2, y: b.y1 - bh * 0.14 }, expW: bw * 0.255, board: b, square: null, base: b.score * 0.35 });
  }
  let best = null;
  for (const c of cands) {
    // Ring nahe der geschätzten Stelle suchen; sonst die Schätzung selbst nehmen (wenn ein Netz darunter hängt)
    const found = findRim(px, w, h, { seed: c.seed, expW: c.expW, minScore: 0.35 });
    let rim = found && Math.abs(found.cx - c.seed.x) < c.expW * 0.5 && Math.abs(found.w / c.expW - 1) < 0.45 ? found : null;
    if (!rim) {
      const guess = { cx: c.seed.x, cy: c.seed.y, w: c.expW, h: c.expW * 0.3 };
      const net = netScore(px, w, h, guess);
      if (net < 0.25) continue;
      rim = { ...guess, score: 0.4, net, ring: 0 };
    }
    const score = c.base + 0.3 * rim.score + 0.25 * (rim.net || 0);
    if (!best || score > best.score) best = { rim, board: c.board, square: c.square, score, how: rim === found ? 'ring' : 'schaetzung' };
  }
  // c) ohne Brett: Ringsuche im ganzen Bild
  if (!best || best.score < 0.6) {
    const r = findRim(px, w, h);
    if (r && (!best || r.score > best.score)) best = { rim: r, board: null, square: null, score: r.score, how: 'ring' };
  }
  if (!best) return null;
  best.score = Math.round(best.score * 100) / 100;
  return best;
}
