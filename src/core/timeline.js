// Macht aus den rohen Ablesungen der Anzeigetafel saubere Spielstand-Aenderungen.
// Ablesung (Sample): [t, heim, gast, uhr, viertel]  (t in Sekunden Videozeit, Werte oder null)

export const IDX = { t: 0, home: 1, away: 2, clock: 3, period: 4 };

/**
 * Bereinigt eine Punktereihe (Heim oder Gast).
 * - Ein neuer Wert zaehlt erst, wenn er `confirm` Mal hintereinander gelesen wurde.
 * - Spruenge um mehr als 3 Punkte muessen `confirmBig` Mal stabil sein.
 * - Spielstaende fallen nicht: Ein kleinerer Wert zaehlt nur, wenn er lange stabil bleibt
 *   (Korrektur durch das Kampfgericht).
 * Rueckgabe: { start, changes: [{ t, from, to, flag }] }
 */
export function cleanSeries(samples, key, { confirm = 2, confirmBig = 5, correctionConfirm = 8, maxJump = 3 } = {}) {
  const k = IDX[key];
  let current = null, start = null, cand = null;
  const changes = [];
  for (const s of samples) {
    const v = s[k];
    if (v === null || v === undefined || Number.isNaN(v)) continue;
    if (current === null) {
      if (cand && cand.v === v) cand.n++; else cand = { v, t: s[0], n: 1 };
      if (cand.n >= confirm) { current = start = v; cand = null; }
      continue;
    }
    if (v === current) { cand = null; continue; }
    if (cand && cand.v === v) cand.n++; else cand = { v, t: s[0], n: 1 };
    // Groessere Spruenge und Ruecksprung muessen laenger stabil sein (sonst Lesefehler)
    const needed = v < current ? correctionConfirm : (v - current > maxJump ? confirmBig : confirm);
    if (cand.n >= needed) {
      const jump = v - current;
      let flag = null;
      if (jump < 0) flag = 'korrektur';
      else if (jump > maxJump) flag = 'sprung';
      changes.push({ t: cand.t, from: current, to: v, flag });
      current = v;
      cand = null;
    }
  }
  return { start, changes };
}

/** Beide Teams auf einmal. */
export function scoreChanges(samples, opts) {
  return { home: cleanSeries(samples, 'home', opts), away: cleanSeries(samples, 'away', opts) };
}

/** Naechste gelesene Spieluhr/Viertel zu einer Videozeit (innerhalb von `win` Sekunden). */
export function nearest(samples, t, key, win = 3) {
  const k = IDX[key];
  let best = null, bestD = win + 1e-9;
  // Samples sind nach Zeit sortiert: binaere Suche
  let lo = 0, hi = samples.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (samples[m][0] < t) lo = m + 1; else hi = m; }
  for (let i = Math.max(0, lo - 6); i < Math.min(samples.length, lo + 6); i++) {
    const s = samples[i], d = Math.abs(s[0] - t);
    if (s[k] !== null && s[k] !== undefined && d <= bestD) { best = s[k]; bestD = d; }
  }
  return best;
}
