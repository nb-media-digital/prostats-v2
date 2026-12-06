// Bild für die Texterkennung aufbereiten (Listen, Tabellen, Screenshots von Webseiten).
// Tesseract im Browser stolpert über Tabellenlinien und farbige Zeilen ("[Hamouch__| ha Rsea—").
// Darum: Text gegen den lokalen Hintergrund schwarz/weiß machen und lange Linien (Tabellenrahmen) entfernen.

/** Vergrößerung, damit die lange Seite etwa `target` px hat (kleine Screenshots hoch-, große Fotos runterskalieren). */
export function ocrScale(w, h, target = 1800) {
  return Math.max(0.4, Math.min(3, target / Math.max(w, h)));
}

/**
 * RGBA-Daten (Uint8ClampedArray, W×H) an Ort und Stelle in sauberes Schwarz-Weiß umwandeln.
 * dunkel = deutlich dunkler als der hellste Punkt in der Nähe (Zeilenhintergrund egal welcher Farbe);
 * waagrechte/senkrechte Linien ab `lineLen` px werden gelöscht.
 */
export function cleanForOcr(d, W, H) {
  const N = W * H, g = new Float32Array(N);
  let mean = 0;
  for (let i = 0; i < N; i++) { g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]; mean += g[i]; }
  if (mean / N < 105) for (let i = 0; i < N; i++) g[i] = 255 - g[i];   // dunkles Design (helle Schrift): umkehren
  const win = Math.max(8, Math.round(Math.max(W, H) * 0.016)), step = Math.max(2, win >> 2);
  const dark = new Uint8Array(N), loose = new Uint8Array(N);   // loose: auch blasse Pixel (für Linien)
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      let m = 0;
      for (let k = -win; k <= win; k += step) { const xx = x + k; if (xx >= 0 && xx < W) { const v = g[row + xx]; if (v > m) m = v; } }
      const v = g[row + x];
      if (v < m * 0.7) dark[row + x] = 1;
      if (v < m * 0.84) loose[row + x] = 1;
    }
  }
  // Lange Linien (Tabellenrahmen) löschen: in der blassen Maske suchen (kleine Lücken erlaubt), 1 px breiter löschen
  const L = Math.max(40, Math.round(Math.max(W, H) * 0.055)), GAP = 2;
  const kill = new Uint8Array(N);
  for (let y = 0; y < H; y++) {
    let start = -1, last = -9;
    for (let x = 0; x <= W; x++) {
      const on = x < W && loose[y * W + x];
      if (on) { if (start < 0 || x - last > GAP + 1) { if (start >= 0 && last - start + 1 >= L) for (let k = start; k <= last; k++) kill[y * W + k] = 1; start = x; } last = x; }
      else if (x === W && start >= 0 && last - start + 1 >= L) for (let k = start; k <= last; k++) kill[y * W + k] = 1;
    }
  }
  for (let x = 0; x < W; x++) {
    let start = -1, last = -9;
    for (let y = 0; y <= H; y++) {
      const on = y < H && loose[y * W + x];
      if (on) { if (start < 0 || y - last > GAP + 1) { if (start >= 0 && last - start + 1 >= L) for (let k = start; k <= last; k++) kill[k * W + x] = 2; start = y; } last = y; }
      else if (y === H && start >= 0 && last - start + 1 >= L) for (let k = start; k <= last; k++) kill[k * W + x] = 2;
    }
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = kill[y * W + x];
    if (!k) continue;
    dark[y * W + x] = 0;
    if (k === 1) { if (y > 0) dark[(y - 1) * W + x] = 0; if (y < H - 1) dark[(y + 1) * W + x] = 0; }
    else { if (x > 0) dark[y * W + x - 1] = 0; if (x < W - 1) dark[y * W + x + 1] = 0; }
  }
  for (let i = 0; i < N; i++) { const v = dark[i] ? 0 : 255; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; }
  return d;
}

/** Güte eines Lese-Ergebnisses: viele Namen, möglichst mit Vor- UND Nachname. */
export const rosterScore = (players) => players.length + 2 * players.filter((p) => p.name.includes(' ')).length;
