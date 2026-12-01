// Wurf-Erkennung aus der Ballbahn (ohne Browser, testbar mit node).
// Idee wie bei HomeCourt & Co.: Der Korb ist bekannt (einmal antippen). Steigt der Ball über den Ring und fällt
// dann durch die Ring-Ebene, entscheidet die Stelle, an der er die Ebene kreuzt: innerhalb des Rings = Treffer,
// außerhalb = Fehlwurf. Springt er nach dem Kreuzen wieder hoch (Ring/Brett), wird weiter gewartet.
// Alle Koordinaten in Pixeln des Videobilds, y nach unten. Zeit in Sekunden.

const POSE = { lShoulder: 11, rShoulder: 12, lElbow: 13, rElbow: 14, lWrist: 15, rWrist: 16, lHip: 23, rHip: 24, lKnee: 25, rKnee: 26, lAnkle: 27, rAnkle: 28 };
export { POSE };

/** Winkel ABC in Grad (an B), Punkte {x,y}. */
export function angleAt(a, b, c) {
  const v1x = a.x - b.x, v1y = a.y - b.y, v2x = c.x - b.x, v2y = c.y - b.y;
  const n = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
  if (!n) return null;
  return (Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / n))) * 180) / Math.PI;
}

/**
 * Aus mehreren Ball-Kandidaten den richtigen wählen: nahe an der Vorhersage, sonst der sicherste.
 * dets: [{x,y,w,h,score}] (Kasten), last: {t,x,y,vx,vy} | null. Rückgabe {x,y,r,score} | null.
 */
export function pickBall(dets, last, t, rimW) {
  if (!dets?.length) return null;
  const cands = dets.map((d) => ({ x: d.x + d.w / 2, y: d.y + d.h / 2, r: (d.w + d.h) / 4, score: d.score }));
  if (!last || t - last.t > 0.6) {
    const best = cands.sort((a, b) => b.score - a.score)[0];
    return best.score >= 0.3 ? best : null;   // ohne Vorgeschichte nur sichere Treffer der KI
  }
  const dt = t - last.t;
  // Geschwindigkeit begrenzen (ein falscher Sprung in der Spur soll die Vorhersage nicht wegschleudern)
  let vx = last.vx || 0, vy = last.vy || 0;
  const vmax = rimW * 15, v = Math.hypot(vx, vy);
  if (v > vmax) { vx *= vmax / v; vy *= vmax / v; }
  const px = last.x + vx * dt, py = last.y + vy * dt;
  const maxJump = Math.max(rimW * 1.2, rimW * 9 * dt);   // Ball fliegt max. ~9 Ringbreiten pro Sekunde
  let best = null, bestCost = Infinity;
  for (const c of cands) {
    const d = Math.hypot(c.x - px, c.y - py);
    if (d > maxJump) continue;
    const cost = d / maxJump - c.score * 0.5;
    if (cost < bestCost) { bestCost = cost; best = c; }
  }
  if (best) return best;
  // Spur verloren (oder war falsch): ein klar erkannter Ball holt sie zurück
  if (dt > 0.12) {
    const strong = cands.filter((c) => c.score >= 0.6).sort((a, b) => b.score - a.score)[0];
    if (strong) return strong;
  }
  return null;
}

/** Wurfbahn (x linear, y quadratisch in t) an Punkte anpassen und x an der Ebene y = cy (fallend) liefern. */
export function ballisticCross(pts, cy) {
  if (pts.length < 3) return null;
  const t0 = pts[0].t, n = pts.length;
  let st = 0, stt = 0, sx = 0, stx = 0;
  for (const p of pts) { const t = p.t - t0; st += t; stt += t * t; sx += p.x; stx += t * p.x; }
  const den = n * stt - st * st;
  if (Math.abs(den) < 1e-9) return null;
  const b = (n * stx - st * sx) / den, a = (sx - b * st) / n;
  // y = c + d t + e t² (kleinste Quadrate, 3×3)
  const S = [0, 0, 0, 0, 0], Y = [0, 0, 0];
  for (const p of pts) { const t = p.t - t0; let tk = 1; for (let k = 0; k < 5; k++) { S[k] += tk; if (k < 3) Y[k] += tk * p.y; tk *= t; } }
  const M = [[S[0], S[1], S[2]], [S[1], S[2], S[3]], [S[2], S[3], S[4]]];
  const det3 = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const D = det3(M);
  if (Math.abs(D) < 1e-12) return null;
  const col = (i) => M.map((r, j) => r.map((v, k) => (k === i ? Y[j] : v)));
  const c = det3(col(0)) / D, d = det3(col(1)) / D, e = det3(col(2)) / D;
  if (e <= 0) return null;                       // muss nach unten gekrümmt fallen (y wächst nach unten)
  const disc = d * d - 4 * e * (c - cy);
  if (disc < 0) return null;
  const tc = (-d + Math.sqrt(disc)) / (2 * e);   // spätere Lösung = fallend
  if (tc < pts[n - 1].t - t0) return null;
  return a + b * tc;
}

export const DEFAULTS = {
  armAbove: 0.25,      // Ball muss mind. so viele Ringbreiten über der Ringebene sein
  armSide: 3,          // ... und seitlich höchstens so viele Ringbreiten vom Korb entfernt
  inside: 0.55,        // Kreuzung höchstens so weit (in Ringbreiten) von der Mitte = im Ring (0.5 = Ringkante, etwas Spiel für Ballradius/Perspektive)
  confirmBelow: 0.35,  // Treffer bestätigt, wenn Ball danach so weit unter dem Ring ist
  bounceUp: 0.2,       // so weit wieder über dem Ring nach dem Kreuzen = abgeprallt
  settle: 0.7,         // Sekunden Wartezeit nach dem Kreuzen
  lostMiss: 1.4,       // Ball so lange weg während eines Wurfs → Fehlwurf (unsicher)
  maxFlight: 4,        // länger als das in der Luft → abbrechen
  cooldown: 0.9,       // nach einer Entscheidung so lange nichts Neues starten
  needRise: 1.5,       // Ball muss in diesen Sekunden vor dem Scharfschalten unterhalb der Ringebene gewesen sein (kommt aus den Händen) …
  minSpeed: 1.5,       // … oder mindestens so viele Ringbreiten pro Sekunde fliegen
  armScore: 0.4,       // Mindest-Sicherheit der Ball-Erkennung, um einen Wurf zu starten
};

export class ShotTracker {
  constructor(rim, opts = {}) {
    this.o = { ...DEFAULTS, ...opts };
    this.setRim(rim);
    this.trail = [];        // [{t,x,y}] letzte Sekunden
    this.poses = [];        // [{t, lm (Pixel)}]
    this.reset();
  }
  setRim(rim) { this.rim = rim ? { cx: rim.cx, cy: rim.cy, w: Math.max(4, rim.w) } : null; }
  reset() {
    this.phase = 'idle';    // idle | armed | crossed
    this.armT = null; this.cross = null; this.cooldownUntil = -Infinity; this.lastSeen = null;
  }
  /** Zustand fürs Overlay. */
  get state() { return { phase: this.phase, cross: this.cross, trail: this.trail }; }

  last() {
    const n = this.trail.length;
    if (!n) return null;
    const a = this.trail[n - 1];
    if (n < 2) return { ...a, vx: 0, vy: 0 };
    // Geschwindigkeit aus den letzten ~0.15 s
    let b = this.trail[n - 2];
    for (let i = n - 2; i >= 0 && a.t - this.trail[i].t < 0.15; i--) b = this.trail[i];
    const dt = a.t - b.t || 1 / 30;
    return { ...a, vx: (a.x - b.x) / dt, vy: (a.y - b.y) / dt };
  }

  /**
   * Ein Bild verarbeiten. ball: {x,y,r} | null. pose: 33 Punkte in Pixeln {x,y,v} | null.
   * Rückgabe: null oder { made, conf: 'sicher'|'unsicher', t, tStart, form }.
   */
  update(t, ball, pose = null) {
    if (pose) { this.poses.push({ t, lm: pose }); while (this.poses.length && t - this.poses[0].t > 3) this.poses.shift(); }
    if (ball) { this.trail.push({ t, x: ball.x, y: ball.y, r: ball.r }); this.lastSeen = t; }
    while (this.trail.length && t - this.trail[0].t > 3) this.trail.shift();
    if (!this.rim) return null;
    const { cx, cy, w } = this.rim, o = this.o;
    const n = this.trail.length;

    if (this.phase === 'idle') {
      if (!ball || t < this.cooldownUntil) return null;
      const high = ball.y < cy - o.armAbove * w && Math.abs(ball.x - cx) < o.armSide * w;
      if (!high) return null;
      // Kommt der Ball von unten (aus den Händen)? Sonst z. B. Ball, der nur oben im Bild liegt/rollt.
      const cameUp = this.trail.some((p) => t - p.t <= o.needRise && p.y > cy - 0.1 * w);
      // oder: Ball fliegt (bewegt sich deutlich) – z. B. wenn nur der Ausschnitt um den Korb beobachtet wird
      const l = this.last();
      const recent = this.trail.filter((p) => t - p.t <= 0.3).length;
      const moving = l && recent >= 3 && Math.hypot(l.vx, l.vy) > o.minSpeed * w;
      if (!cameUp && !moving) return null;
      if ((ball.score ?? 1) < o.armScore) return null;   // nur ein sicher erkannter Ball startet einen Wurf
      this.phase = 'armed'; this.armT = t; this.cross = null;
      return null;
    }

    // Wurf läuft
    if (t - this.armT > o.maxFlight) { this.reset(); return null; }

    if (this.phase === 'armed') {
      if (!ball) {
        if (t - this.lastSeen > o.lostMiss) return this.decide(false, 'unsicher', t);
        return null;
      }
      const prev = n >= 2 ? this.trail[n - 2] : null;
      if (prev && prev.y < cy && ball.y >= cy) {
        // Kreuzung der Ringebene nach unten: x an der Stelle y = cy
        let xc, gap = ball.t - prev.t > 0.15;
        if (!gap) {
          const k = (cy - prev.y) / (ball.y - prev.y || 1e-6);
          xc = prev.x + (ball.x - prev.x) * k;
        } else {
          // Lücke (Ball kurz nicht gesehen): Flugkurve der letzten Punkte über dem Ring weiterrechnen
          xc = ballisticCross(this.trail.slice(0, -1).filter((p) => prev.t - p.t <= 0.6), cy);
          if (xc === null) { const k = (cy - prev.y) / (ball.y - prev.y || 1e-6); xc = prev.x + (ball.x - prev.x) * k; }
        }
        const dist = Math.abs(xc - cx) / w;
        this.phase = 'crossed';
        this.cross = { t, x: xc, inside: dist <= o.inside, dist, gap };
      }
      return null;
    }

    // phase === 'crossed': kurz abwarten (Durchfallen bestätigen oder Abpraller erkennen)
    const c = this.cross;
    if (ball) {
      if (ball.y < cy - o.bounceUp * w && Math.abs(ball.x - cx) < o.armSide * w) {
        // wieder über dem Ring: abgeprallt, Wurf läuft weiter
        this.phase = 'armed'; this.cross = null;
        return null;
      }
      if (c.inside && ball.y > cy + o.confirmBelow * w && Math.abs(ball.x - cx) < 1.1 * w) return this.decide(true, c.gap ? 'unsicher' : 'sicher', t);
      if (c.inside && ball.y > cy + o.confirmBelow * w && Math.abs(ball.x - cx) >= 1.5 * w) return this.decide(false, 'unsicher', t);   // fällt weit neben dem Korb runter
      if (!c.inside && t - c.t > o.settle) return this.decide(false, c.gap ? 'unsicher' : 'sicher', t);
      if (c.inside && t - c.t > o.settle) return this.decide(true, 'unsicher', t);
      return null;
    }
    // Ball nach dem Kreuzen weg (Netz verdeckt ihn oft)
    if (t - c.t > o.settle) return this.decide(c.inside, c.inside ? (c.dist < 0.35 && !c.gap ? 'sicher' : 'unsicher') : (c.gap ? 'unsicher' : 'sicher'), t);
    return null;
  }

  decide(made, conf, t) {
    const tStart = this.armT;
    const form = this.form(tStart);
    this.reset();
    this.cooldownUntil = t + this.o.cooldown;
    return { made, conf, t, tStart, form };
  }

  /** Abwurf finden und Wurfform messen: Ellbogen beim Abwurf, tiefste Kniebeuge davor, Abwurfwinkel des Balls, Standort. */
  form(tArm) {
    const out = { tRelease: null, elbow: null, knee: null, angle: null, spot: null };
    if (tArm === null || !this.trail.length) return out;
    const ballAt = (t) => {
      let best = null, bd = Infinity;
      for (const p of this.trail) { const d = Math.abs(p.t - t); if (d < bd) { bd = d; best = p; } }
      return bd < 0.08 ? best : null;
    };
    // Abwurf: letzter Moment vor dem Scharfschalten, in dem der Ball nahe einer Hand war
    let rel = null;
    for (let i = this.poses.length - 1; i >= 0; i--) {
      const ps = this.poses[i];
      if (ps.t > tArm || tArm - ps.t > 2) continue;
      const b = ballAt(ps.t);
      if (!b) continue;
      const lw = ps.lm[POSE.lWrist], rw = ps.lm[POSE.rWrist];
      const dl = Math.hypot(b.x - lw.x, b.y - lw.y), dr = Math.hypot(b.x - rw.x, b.y - rw.y);
      const near = Math.min(dl, dr) < Math.max(3 * (b.r || 10), 25);
      if (near) { rel = { ps, b, right: dr <= dl }; break; }
    }
    if (rel) {
      const lm = rel.ps.lm;
      out.tRelease = rel.ps.t;
      out.elbow = rel.right ? angleAt(lm[POSE.rShoulder], lm[POSE.rElbow], lm[POSE.rWrist]) : angleAt(lm[POSE.lShoulder], lm[POSE.lElbow], lm[POSE.lWrist]);
      const ax = (lm[POSE.lAnkle].x + lm[POSE.rAnkle].x) / 2, ay = (lm[POSE.lAnkle].y + lm[POSE.rAnkle].y) / 2;
      out.spot = { x: ax, y: ay };
      // tiefste Kniebeuge in der Sekunde vor dem Abwurf
      let kmin = null;
      for (const ps of this.poses) {
        if (ps.t > rel.ps.t || rel.ps.t - ps.t > 1.2) continue;
        const l = angleAt(ps.lm[POSE.lHip], ps.lm[POSE.lKnee], ps.lm[POSE.lAnkle]);
        const r = angleAt(ps.lm[POSE.rHip], ps.lm[POSE.rKnee], ps.lm[POSE.rAnkle]);
        const k = l !== null && r !== null ? (l + r) / 2 : (l ?? r);
        if (k !== null && (kmin === null || k < kmin)) kmin = k;
      }
      out.knee = kmin;
      // Abwurfwinkel: Ballbahn kurz nach dem Abwurf
      const after = this.trail.filter((p) => p.t > rel.ps.t && p.t - rel.ps.t <= 0.2);
      if (after.length >= 3) {
        const a = after[0], z = after[after.length - 1];
        const dx = Math.abs(z.x - a.x), dy = a.y - z.y;
        if (dy > 0) out.angle = (Math.atan2(dy, dx) * 180) / Math.PI;
      }
    }
    for (const k of ['elbow', 'knee', 'angle']) if (out[k] !== null) out[k] = Math.round(out[k]);
    return out;
  }
}

/** Zusammenfassung einer Serie. shots: [{made, zone, form}] */
export function summarize(shots) {
  const att = shots.length, made = shots.filter((s) => s.made).length;
  let streak = 0, best = 0, cur = 0;
  for (const s of shots) { cur = s.made ? cur + 1 : 0; best = Math.max(best, cur); }
  for (let i = shots.length - 1; i >= 0 && shots[i].made; i--) streak++;
  const zones = {};
  for (const s of shots) { const z = (zones[s.zone || 'frei'] ||= { att: 0, made: 0 }); z.att++; if (s.made) z.made++; }
  const avg = (list, k) => { const v = list.map((s) => s.form?.[k]).filter((x) => typeof x === 'number'); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null; };
  const hits = shots.filter((s) => s.made), misses = shots.filter((s) => !s.made);
  const form = {};
  for (const k of ['elbow', 'knee', 'angle']) form[k] = { treffer: avg(hits, k), fehl: avg(misses, k), alle: avg(shots, k) };
  return { att, made, pct: att ? Math.round((made / att) * 100) : 0, streak, best, zones, form };
}
