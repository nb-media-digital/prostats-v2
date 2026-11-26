// Spielzeit (Play-by-Play) -> Videozeit. Erst ueber die gelesene Spieluhr, bei Koerben dann genau auf den
// Moment, in dem die Tafel den neuen Stand zeigt (der Korb faellt 1–3 s davor).
import { videoTimeFor } from './timeline.js';

/**
 * a: Aktion aus report.actions. sm: smoothSamples(...). swap: Team A = Gast.
 * Rueckgabe: Videozeit in Sekunden oder null.
 */
export function sceneTime(a, sm, swap = false) {
  if (Number.isFinite(a.t)) return a.t;                       // selbst gezählt: Videozeit ist bekannt
  if (!sm?.length || a.sec === null || a.sec === undefined) return null;
  const t0 = videoTimeFor(sm, a.period, a.sec);
  if (t0 === null) return null;
  if (!(a.pts > 0) || !a.score) return t0;
  const [l, r] = String(a.score).split('-').map(Number);
  const stand = a.side === 'A' ? l : r;
  const col = (a.side === 'A') !== swap ? 1 : 2;              // Spalte in sm: 1 = Heim, 2 = Gast
  let best = null;
  for (let i = 1; i < sm.length; i++) {
    const t = sm[i][0];
    if (t < t0 - 25) continue;
    if (t > t0 + 25) break;
    if (sm[i][col] !== null && sm[i][col] >= stand && (sm[i - 1][col] ?? -1) < stand) {
      if (best === null || Math.abs(t - t0) < Math.abs(best - t0)) best = t;
    }
  }
  return best ?? t0;
}

/** Clip um eine Szene: Koerbe etwas Anlauf, Rest kuerzer. */
export function clipOf(a, t) {
  if (a.pts >= 2) return { from: Math.max(0, t - 8), to: t + 2 };
  if (a.pts === 1) return { from: Math.max(0, t - 4), to: t + 2 };
  return { from: Math.max(0, t - 6), to: t + 3 };
}
