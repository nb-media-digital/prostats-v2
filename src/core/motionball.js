// Klassische Ball-Erkennung am Korb (ohne KI): Bewegung + Ballfarbe.
// Das Handy steht still (Stativ) – rund um den Korb bewegt sich fast nur der Ball. Pixel, die sich gegenüber dem
// letzten Bild geändert haben UND jetzt orange/braun sind, werden zu Flecken zusammengefasst; Flecken in Ballgröße
// sind Kandidaten. Ergänzt die KI (EfficientDet), die kleine, verwischte Bälle oft übersieht.
// Reine Rechnung auf RGBA-Pixeln → in node testbar.

/** Ist der Pixel ballfarben (orange bis braun)? */
export function isBallColor(r, g, b) {
  return r > 70 && r > g * 1.12 && g > b * 1.02 && r - b > 40;
}

/** Verwackeln zwischen zwei Bildern schätzen (ganzes Bild verschoben um dx/dy Pixel). */
export function estimateShift(curr, prev, w, h, maxShift = 3) {
  let best = { dx: 0, dy: 0 }, bestE = Infinity;
  const m = maxShift + 1;
  for (let dy = -maxShift; dy <= maxShift; dy++) {
    for (let dx = -maxShift; dx <= maxShift; dx++) {
      let e = 0, c = 0;
      for (let y = m; y < h - m; y += 2) {
        for (let x = m; x < w - m; x += 2) {
          const p = (y * w + x) * 4, q = ((y + dy) * w + (x + dx)) * 4;
          e += Math.abs(curr[p + 1] - prev[q + 1]); c++;
        }
      }
      e /= c;
      if (e < bestE - 1e-6 || (Math.abs(e - bestE) < 1e-6 && Math.abs(dx) + Math.abs(dy) < Math.abs(best.dx) + Math.abs(best.dy))) { bestE = e; best = { dx, dy }; }
    }
  }
  return best;
}

/**
 * Flecken finden. curr/prev: RGBA (Uint8ClampedArray) gleicher Größe w×h. expR: erwarteter Ballradius in Pixeln.
 * Rückgabe: [{x,y,w,h,score}] (Kasten in Pixeln dieses Bildes), beste zuerst.
 */
export function findBallBlobs(curr, prev, w, h, expR, { diff = 22, needColor = true, shift = null } = {}) {
  if (!prev || prev.length !== curr.length) return [];
  const n = w * h;
  const mask = new Uint8Array(n);
  const { dx, dy } = shift || { dx: 0, dy: 0 };
  let any = 0;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const x = i % w, y = (i - x) / w;
    const px = x + dx, py = y + dy;
    if (px < 0 || py < 0 || px >= w || py >= h) continue;
    const q = (py * w + px) * 4;
    const r = curr[p], g = curr[p + 1], b = curr[p + 2];
    // Unterschied zum (verschoben passenden) letzten Bild; Kanten-Rauschen: auch Nachbarn prüfen
    let d = Math.abs(r - prev[q]) + Math.abs(g - prev[q + 1]) + Math.abs(b - prev[q + 2]);
    if (d >= diff * 3) {
      for (const o of [-4, 4, -w * 4, w * 4]) {
        const qq = q + o;
        if (qq < 0 || qq >= prev.length) continue;
        const dd = Math.abs(r - prev[qq]) + Math.abs(g - prev[qq + 1]) + Math.abs(b - prev[qq + 2]);
        if (dd < d) d = dd;
      }
    }
    if (d < diff * 3) continue;
    const col = isBallColor(r, g, b);
    if (needColor && !col) continue;
    mask[i] = col ? 2 : 1; any++;
  }
  if (!any) return [];
  // Zusammenhängende Flecken (4er-Nachbarschaft)
  const seen = new Uint8Array(n), stack = new Int32Array(n);
  const area0 = Math.PI * expR * expR;
  const out = [];
  for (let s = 0; s < n; s++) {
    if (!mask[s] || seen[s]) continue;
    let top = 0, cnt = 0, colCnt = 0, minX = w, minY = h, maxX = 0, maxY = 0, sx = 0, sy = 0;
    stack[top++] = s; seen[s] = 1;
    while (top) {
      const i = stack[--top];
      const x = i % w, y = (i - x) / w;
      cnt++; if (mask[i] === 2) colCnt++;
      sx += x; sy += y;
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (x > 0 && mask[i - 1] && !seen[i - 1]) { seen[i - 1] = 1; stack[top++] = i - 1; }
      if (x < w - 1 && mask[i + 1] && !seen[i + 1]) { seen[i + 1] = 1; stack[top++] = i + 1; }
      if (y > 0 && mask[i - w] && !seen[i - w]) { seen[i - w] = 1; stack[top++] = i - w; }
      if (y < h - 1 && mask[i + w] && !seen[i + w]) { seen[i + w] = 1; stack[top++] = i + w; }
    }
    const bw = maxX - minX + 1, bh = maxY - minY + 1;
    if (cnt < Math.max(4, area0 * 0.15) || cnt > area0 * 3.5) continue;          // zu klein / zu groß für einen Ball
    const aspect = Math.max(bw, bh) / Math.max(1, Math.min(bw, bh));
    if (aspect > 2.6) continue;                                                   // Ball ist rund, nicht länglich
    const sizeFit = 1 - Math.min(1, Math.abs(Math.sqrt(cnt / area0) - 1));      // 1 = genau Ballgröße
    const fill = cnt / (bw * bh);                                                 // Kreis füllt ~0.78 des Kastens
    const score = Math.max(0, Math.min(1, 0.35 * sizeFit + 0.35 * Math.min(1, fill / 0.6) + 0.3 * (colCnt / cnt)));
    // Kasten um den Schwerpunkt (Bewegungsflecken sind oft halbmondförmig)
    const cx = sx / cnt, cy = sy / cnt, rr = Math.max(bw, bh) / 2;
    out.push({ x: cx - rr, y: cy - rr, w: rr * 2, h: rr * 2, score });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 4);
}
