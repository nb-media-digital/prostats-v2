// Ganze Anzeigetafel markieren, die App findet die Felder selbst:
// Heim- und Gast-Punkte, Spieluhr, Viertel, Teamfouls und (falls auf der Tafel) die 24-Sekunden-Uhr. Grundlage sind ~20 Bilder quer durchs Video.
//
// Idee: LED-Ziffern leuchten farbig/hell und AENDERN sich im Lauf des Spiels. Beschriftungen ("HEIM", "GÄSTE")
// und Werbung bleiben gleich. Die Uhr aendert sich fast in jedem Bild, die Punkte selten, aber sie werden
// im Lauf des Spiels zweistellig. Heim steht links, Gast rechts.

/** Leucht-Maske eines Bildes: hell und (farbig oder sehr hell). */
function litMask(img) {
  const { data, width: w, height: h } = img, out = new Uint8Array(w * h);
  for (let p = 0, i = 0; p < w * h; p++, i += 4) {
    const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), s = mx > 0 ? (mx - mn) / mx : 0;
    out[p] = mx > 0.5 && (s > 0.45 || mx > 0.82) ? 1 : 0;
  }
  return out;
}

function components(mask, w, h, minArea) {
  const lab = new Int32Array(w * h).fill(-1), comps = [], stack = [];
  for (let s = 0; s < w * h; s++) {
    if (!mask[s] || lab[s] >= 0) continue;
    const c = { x0: w, y0: h, x1: 0, y1: 0, n: 0, id: comps.length };
    lab[s] = c.id; stack.push(s);
    while (stack.length) {
      const p = stack.pop(), x = p % w, y = (p / w) | 0;
      c.n++; if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      for (const q of [p - 1, p + 1, p - w, p + w]) {
        if (q < 0 || q >= w * h || lab[q] >= 0 || !mask[q]) continue;
        if ((q === p - 1 && x === 0) || (q === p + 1 && x === w - 1)) continue;
        lab[q] = c.id; stack.push(q);
      }
    }
    if (c.n >= minArea) comps.push(c);
  }
  return comps;
}

/**
 * imgs: Bilder der Tafel-Box (gleiche Groesse), z. B. 20 Stellen im Video.
 * Rueckgabe: { home, away, clock, period } als Boxen relativ zur Tafel-Box (x, y, w, h in 0..1) oder null.
 */
export function findFields(imgs) {
  if (!imgs.length) return null;
  const { width: w, height: h } = imgs[0];
  const N = imgs.length;
  const masks = imgs.filter((i) => i.width === w && i.height === h).map(litMask);
  const freq = new Float32Array(w * h), flips = new Float32Array(w * h);
  for (const m of masks) for (let p = 0; p < w * h; p++) freq[p] += m[p];
  // Wechsel zwischen den Bildern: wie oft ein Pixel anders ist als im Bild davor
  for (let k = 1; k < masks.length; k++) for (let p = 0; p < w * h; p++) if (masks[k][p] !== masks[k - 1][p]) flips[p]++;
  // Alles, was mindestens einmal leuchtet, leicht verbreitert (Segmente einer Ziffer zusammenfassen)
  const any = new Uint8Array(w * h);
  const rad = Math.max(1, Math.round(h * 0.012));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (freq[y * w + x] < Math.max(1, N * 0.05)) continue;
    for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) {
      const yy = y + dy, xx = x + dx;
      if (yy >= 0 && yy < h && xx >= 0 && xx < w) any[yy * w + xx] = 1;
    }
  }
  const digits = components(any, w, h, Math.max(6, (w * h) / 6000))
    .map((c) => ({ ...c, cw: c.x1 - c.x0 + 1, ch: c.y1 - c.y0 + 1 }))
    .filter((c) => c.ch >= h * 0.05 && c.ch <= h * 0.6 && c.cw <= c.ch * 7);   // breite Stuecke = mehrere Ziffern (Schein verbindet sie)
  // Farbe und Veraenderung je Ziffer
  for (const c of digits) {
    let r = 0, g = 0, b = 0, n = 0, fl = 0, px = 0;
    for (let y = c.y0; y <= c.y1; y++) for (let x = c.x0; x <= c.x1; x++) {
      const p = y * w + x;
      if (freq[p] > 0) { px++; fl += flips[p]; }
      for (let k = 0; k < masks.length; k++) if (masks[k][p]) { const i = p * 4; r += imgs[k].data[i]; g += imgs[k].data[i + 1]; b += imgs[k].data[i + 2]; n++; }
    }
    c.rgb = n ? [r / n, g / n, b / n] : [0, 0, 0];
    c.change = px ? fl / px / Math.max(1, masks.length - 1) : 0;   // 0 = nie, 1 = in jedem Bild anders
  }
  // Ziffern zu Zahlen gruppieren: gleiche Zeile, aehnliche Hoehe und Farbe, kleiner Abstand
  const used = new Set(), groups = [];
  const sameColor = (a, b) => Math.hypot(a.rgb[0] - b.rgb[0], a.rgb[1] - b.rgb[1], a.rgb[2] - b.rgb[2]) < 110;
  const sorted = [...digits].sort((a, b) => a.x0 - b.x0);
  for (const d of sorted) {
    if (used.has(d)) continue;
    const g = [d]; used.add(d);
    let grew = true;
    while (grew) {
      grew = false;
      for (const e of sorted) {
        if (used.has(e)) continue;
        const last = g[g.length - 1];
        const ov = Math.min(last.y1, e.y1) - Math.max(last.y0, e.y0);
        const hgt = Math.max(last.ch, e.ch);
        if (ov > 0.55 * Math.min(last.ch, e.ch) && Math.abs(last.ch - e.ch) < 0.35 * hgt && e.x0 > last.x0 && e.x0 - last.x1 < 0.9 * hgt && sameColor(last, e)) {
          g.push(e); used.add(e); grew = true;
        }
      }
    }
    const x0 = Math.min(...g.map((q) => q.x0)), x1 = Math.max(...g.map((q) => q.x1));
    const y0 = Math.min(...g.map((q) => q.y0)), y1 = Math.max(...g.map((q) => q.y1));
    const big = g.filter((q) => q.ch > 0.6 * (y1 - y0 + 1));           // Doppelpunkt/Punkt nicht mitzaehlen
    // Ziffernzahl aus der Breite (LED-Ziffern sind etwa 0,55-mal so breit wie hoch, Schein eingerechnet)
    const nDig = big.reduce((s, q) => s + Math.max(1, Math.min(4, Math.round(q.cw / (0.55 * q.ch)))), 0);
    groups.push({
      x0, x1, y0, y1, gh: y1 - y0 + 1, gw: x1 - x0 + 1, n: Math.min(4, nDig), parts: g,
      change: g.reduce((s, q) => s + q.change * q.n, 0) / Math.max(1, g.reduce((s, q) => s + q.n, 0)),
      rgb: g[0].rgb, cx: (x0 + x1) / 2 / w, cy: (y0 + y1) / 2 / h,
    });
  }
  // Was sich nie aendert, ist Beschriftung/Werbung
  const live = groups.filter((g) => g.change > 0.01);
  if (!live.length) return null;
  // Uhr: aendert sich am staerksten, 3–4 Ziffern
  const clockCands = live.filter((g) => g.n >= 3).sort((a, b) => b.change * b.gh - a.change * a.gh);
  const clock = clockCands[0] || null;
  const rest = live.filter((g) => g !== clock);
  // Punkte: Paar mit aehnlicher Hoehe und Farbe auf aehnlicher Hoehe, links Heim, rechts Gast;
  // bevorzugt das Paar, das breiter wird (zweistellig) und groessere Ziffern hat
  let best = null;
  for (const a of rest) for (const b of rest) {
    if (a === b || a.cx >= b.cx) continue;
    if (Math.abs(a.cy - b.cy) > 0.12 || Math.abs(a.gh - b.gh) > 0.3 * Math.max(a.gh, b.gh) || !sameColor(a.parts[0], b.parts[0])) continue;
    const score = (a.gh + b.gh) * (1 + 0.6 * Math.min(2, Math.max(a.n, b.n) - 1)) * (1 - 0.3 * (a.cy + b.cy) / 2) + 20 * (b.cx - a.cx);
    if (!best || score > best.score) best = { a, b, score };
  }
  const home = best?.a || null, away = best?.b || null;
  // Viertel: einzelne Ziffer zwischen Heim und Gast oder nahe der Uhr, aendert sich selten
  let period = null;
  if (home && away) {
    const mid = rest.filter((g) => g !== home && g !== away && g.n === 1 && g.cx > home.cx && g.cx < away.cx && g.gh < 1.3 * home.gh);
    period = mid.sort((p, q) => Math.abs(p.cy - home.cy) - Math.abs(q.cy - home.cy))[0] || null;
  }
  // Hoehe der Ziffern: Zeilen, in denen sich im Lauf des Spiels etwas aendert (Beschriftung aendert sich nie,
  // der farbige Schein reicht weiter als die Ziffer, aendert sich aber schwaecher)
  const coreRows = (g) => {
    const rows = new Float32Array(g.y1 - g.y0 + 1);
    for (let y = g.y0; y <= g.y1; y++) for (let x = g.x0; x <= g.x1; x++) rows[y - g.y0] += flips[y * w + x];
    const top = Math.max(...rows);
    if (top <= 0) return [g.y0, g.y1];
    let a = 0, b = rows.length - 1;
    while (a < b && rows[a] < 0.3 * top) a++;
    while (b > a && rows[b] < 0.3 * top) b--;
    return b - a + 1 >= 0.35 * rows.length ? [g.y0 + a, g.y0 + b] : [g.y0, g.y1];
  };
  // Teamfouls: zweites Paar (links Heim, rechts Gast), meist einstellig; 24-Sekunden-Uhr: aendert sich sehr oft, 1–2 Ziffern
  const used2 = new Set([home, away, clock, period].filter(Boolean));
  let fouls = null;
  for (const a of rest) for (const b of rest) {
    if (a === b || a.cx >= b.cx || used2.has(a) || used2.has(b)) continue;
    if (Math.abs(a.cy - b.cy) > 0.12 || Math.abs(a.gh - b.gh) > 0.35 * Math.max(a.gh, b.gh) || !sameColor(a.parts[0], b.parts[0])) continue;
    if (a.n > 2 || b.n > 2) continue;
    const score = (a.gh + b.gh) + 20 * (b.cx - a.cx);
    if (!fouls || score > fouls.score) fouls = { a, b, score };
  }
  if (fouls) { used2.add(fouls.a); used2.add(fouls.b); }
  const shotCands = rest.filter((g) => !used2.has(g) && g.n <= 2 && g.change > 0.3).sort((p, q) => q.change - p.change);
  const shot = shotCands[0] || null;
  // Boxen: oben/unten eng, links Platz fuer eine weitere Ziffer, rechts etwas Rand
  const box = (g, { left = 0.25, digit = null } = {}) => {
    if (!g) return null;
    const dw = digit || Math.min(g.gw / Math.max(1, g.n), g.gh * 0.75);
    const [cy0, cy1] = coreRows(g), ch = cy1 - cy0 + 1;
    const x0 = Math.max(0, g.x0 - left * dw), x1 = Math.min(w, g.x1 + 1 + 0.25 * dw);
    const y0 = Math.max(0, cy0 - 0.1 * ch), y1 = Math.min(h, cy1 + 1 + 0.1 * ch);
    return { x: x0 / w, y: y0 / h, w: (x1 - x0) / w, h: (y1 - y0) / h };
  };
  const scoreLeft = (g) => (g && g.n < 2 ? 1.2 : 0.25);       // einstellig gesehen: Platz fuer die Zehner
  return {
    home: box(home, { left: scoreLeft(home) }),
    away: box(away, { left: scoreLeft(away) }),
    clock: box(clock, { left: clock && clock.n < 4 ? 1.2 : 0.25 }),
    period: box(period, { left: 0.5 }),
    foulsHome: box(fouls?.a, { left: 0.35 }),
    foulsAway: box(fouls?.b, { left: 0.35 }),
    shot: box(shot, { left: scoreLeft(shot) }),
    debug: { groups: groups.map((g) => ({ x: g.x0, y: g.y0, w: g.gw, h: g.gh, n: g.n, change: +g.change.toFixed(3) })) },
  };
}

/**
 * Zeigt img dieselbe Tafel wie ref (gleiche Box, gleiche Groesse)? Anteil der Bildpunkte, die sich deutlich
 * unterscheiden. Dieselbe Tafel: nur die Ziffern aendern sich (meist unter 25 %). Hat sich die Kamera bewegt,
 * liegt in der Box etwas ganz anderes (meist ueber 50 %).
 */
export function boardDiff(ref, img) {
  if (!ref || !img || ref.width !== img.width || ref.height !== img.height) return 1;
  const a = ref.data, b = img.data, n = ref.width * ref.height;
  let diff = 0;
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const ga = 0.299 * a[i] + 0.587 * a[i + 1] + 0.114 * a[i + 2];
    const gb = 0.299 * b[i] + 0.587 * b[i + 1] + 0.114 * b[i + 2];
    if (Math.abs(ga - gb) > 60) diff++;
  }
  return diff / n;
}

/** Bilder behalten, die dieselbe Tafel zeigen wie ref. */
export function sameBoard(ref, imgs, max = 0.4) {
  const keep = [], drop = [];
  for (const im of imgs) (boardDiff(ref, im) <= max ? keep : drop).push(im);
  return { keep, drop };
}

/**
 * Welche Bilder zeigen die Tafel, die in den meisten Bildern an dieser Stelle steht? (ohne Bezugsbild)
 * Rueckgabe: Array true/false je Bild. Gut fuer Stichproben quer durchs Video, wenn sich die Kamera einmal bewegt hat.
 */
export function boardMajority(imgs, max = 0.4) {
  const n = imgs.length;
  if (n < 3) return imgs.map((im) => !!im);
  const near = imgs.map(() => []);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (boardDiff(imgs[i], imgs[j]) <= max) { near[i].push(j); near[j].push(i); }
  }
  let best = 0;
  for (let i = 1; i < n; i++) if (near[i].length > near[best].length) best = i;
  const ok = imgs.map(() => false);
  ok[best] = true;
  for (const j of near[best]) ok[j] = true;
  return ok;
}
