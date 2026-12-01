// Wurf-Erkennung mit künstlichen Ballbahnen prüfen: node tests/shots.test.mjs
import { ShotTracker, pickBall, angleAt, summarize, POSE } from '../src/core/shotlogic.js';
import { findBallBlobs, isBallColor, estimateShift } from '../src/core/motionball.js';

let fails = 0;
const ok = (c, msg) => { if (!c) { fails++; console.error('FEHLER:', msg); } else console.log('ok –', msg); };

const RIM = { cx: 640, cy: 300, w: 60 };
const FPS = 30, G = 1800;   // Pixel/s² (Schwerkraft im Bild)

// Wurfparabel von (x0,y0) durch (xTarget, cy) mit Scheitel apexY. Liefert Funktion t→{x,y} und Zeit bis zur Ringebene.
function parabola(x0, y0, xTarget, apexY) {
  const vy = -Math.sqrt(2 * G * (y0 - apexY));           // nach oben
  const tUp = -vy / G;
  const tDown = Math.sqrt((2 * (RIM.cy - apexY)) / G);
  const tHit = tUp + tDown;
  const vx = (xTarget - x0) / tHit;
  return { at: (t) => ({ x: x0 + vx * t, y: y0 + vy * t + 0.5 * G * t * t }), tHit, vx, vy };
}

let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

/** Bahn abspielen. pts(t) → {x,y} | null. Optionen: drop (Anteil fehlender Bilder), jitter (px). */
function run(pts, dur, { drop = 0, jitter = 0, tracker = new ShotTracker(RIM), pose = null, t0 = 0 } = {}) {
  const events = [];
  for (let i = 0; i <= dur * FPS; i++) {
    const t = t0 + i / FPS;
    let p = pts(i / FPS);
    if (p && drop && rnd() < drop) p = null;
    if (p && jitter) p = { x: p.x + (rnd() - 0.5) * 2 * jitter, y: p.y + (rnd() - 0.5) * 2 * jitter };
    const ev = tracker.update(t, p ? { ...p, r: 8 } : null, pose ? pose(i / FPS, p) : null);
    if (ev) events.push(ev);
  }
  return { events, tracker };
}

// 1) Sauberer Treffer: Ball kommt aus der Hand (unter dem Ring), Scheitel über dem Ring, fällt mittig durch und weiter nach unten
{
  const P = parabola(300, 520, 642, 150);
  const { events } = run((t) => P.at(t), P.tHit + 0.8);
  ok(events.length === 1 && events[0].made === true && events[0].conf === 'sicher', 'sauberer Treffer wird erkannt');
}
// 2) Fehlwurf zu kurz (vorne am Ring vorbei)
{
  const P = parabola(300, 520, 640 - 70, 160);
  const { events } = run((t) => P.at(t), P.tHit + 1.2);
  ok(events.length === 1 && events[0].made === false, 'zu kurz = Fehlwurf');
}
// 3) Zu lang (hinten vorbei)
{
  const P = parabola(300, 520, 640 + 75, 140);
  const { events } = run((t) => P.at(t), P.tHit + 1.2);
  ok(events.length === 1 && events[0].made === false, 'zu lang = Fehlwurf');
}
// 4) Ring raus: kreuzt am Rand innen, springt hoch und fällt außen runter
{
  const P = parabola(300, 520, 640 + 30, 150);
  const bounceT = P.tHit + 0.04;
  const pts = (t) => {
    if (t <= bounceT) return P.at(t);
    const s = t - bounceT; // neuer kleiner Bogen nach rechts außen
    return { x: 670 + 160 * s, y: 302 - 260 * s + 0.5 * G * s * s };
  };
  const { events } = run(pts, bounceT + 1.5);
  ok(events.length === 1 && events[0].made === false, 'Ring raus = Fehlwurf (kein Treffer gezählt)');
}
// 5) Brett/Ring und dann rein: kreuzt außen, springt hoch, fällt mittig durch
{
  const P = parabola(300, 520, 640 + 50, 150);
  const bT = P.tHit - 0.02;
  const pts = (t) => {
    if (t <= bT) return P.at(t);
    const s = t - bT;
    return { x: 688 - 120 * s, y: 298 - 250 * s + 0.5 * G * s * s };
  };
  const { events } = run(pts, bT + 1.5);
  ok(events.length === 1 && events[0].made === true, 'abgeprallt und dann rein = Treffer');
}
// 6) Airball weit links vorbei
{
  const P = parabola(300, 520, 640 - 170, 170);
  const { events } = run((t) => P.at(t), P.tHit + 1);
  ok(events.length === 1 && events[0].made === false, 'Airball = Fehlwurf');
}
// 7) Treffer mit Aussetzern und Wackeln (Handykamera, KI findet Ball nicht in jedem Bild)
{
  let good = 0;
  for (let k = 0; k < 20; k++) {
    const P = parabola(260 + k * 8, 520, 638 + (k % 5) - 2, 140 + k * 3);
    const { events } = run((t) => P.at(t), P.tHit + 0.8, { drop: 0.25, jitter: 3 });
    if (events.length === 1 && events[0].made) good++;
  }
  ok(good >= 18, `Treffer trotz 25 % Aussetzern + Wackeln: ${good}/20`);
}
// 8) Fehlwürfe mit Aussetzern
{
  let good = 0;
  for (let k = 0; k < 20; k++) {
    const side = k % 2 ? 1 : -1;
    const P = parabola(260 + k * 8, 520, 640 + side * (75 + k), 150);
    const { events } = run((t) => P.at(t), P.tHit + 1.2, { drop: 0.25, jitter: 3 });
    if (events.length === 1 && !events[0].made) good++;
  }
  ok(good >= 18, `Fehlwürfe trotz Aussetzern: ${good}/20`);
}
// 9) Ball im Netz verdeckt: nach dem Kreuzen mittig unsichtbar → trotzdem Treffer
{
  const P = parabola(300, 520, 640, 150);
  const { events } = run((t) => (t > P.tHit + 0.03 ? null : P.at(t)), P.tHit + 1);
  ok(events.length === 1 && events[0].made, 'Ball im Netz verdeckt = Treffer');
}
// 10) Ball verschwindet kurz vor dem Korb ganz → Fehlwurf (unsicher), zum Korrigieren
{
  const P = parabola(300, 520, 640, 150);
  const { events } = run((t) => (t > P.tHit - 0.25 ? null : P.at(t)), 3);
  ok(events.length === 1 && !events[0].made && events[0].conf === 'unsicher', 'Ball kurz vor dem Korb verloren = unsicherer Fehlwurf');
}
// 10b) Ball verschwindet weit vor dem Korb → kein Wurf (lieber nichts als falsch raten)
{
  const P = parabola(300, 520, 640, 150);
  const { events } = run((t) => (t > 0.35 ? null : P.at(t)), 3);
  ok(events.length === 0, 'Ball weit vor dem Korb verloren = nichts gezählt');
}
// 11) Dribbeln unter dem Ring: kein Wurf
{
  const { events } = run((t) => ({ x: 500 + 40 * Math.sin(t * 3), y: 560 + 60 * Math.abs(Math.sin(t * 6)) }), 6);
  ok(events.length === 0, 'Dribbeln zählt nicht als Wurf');
}
// 12) Ball liegt oben im Bild weit weg (z. B. auf der Tribüne): kein Wurf
{
  const { events } = run(() => ({ x: 100, y: 80 }), 3);
  ok(events.length === 0, 'Ball oben außerhalb zählt nicht');
}
// 13) Serie: 5 Würfe hintereinander, 3 Treffer
{
  const tracker = new ShotTracker(RIM);
  const shots = [642, 560, 638, 720, 641];
  const all = [];
  let t0 = 0;
  for (const x of shots) {
    const P = parabola(300, 520, x, 150);
    const { events } = run((t) => P.at(t), P.tHit + 1.4, { tracker, t0 });
    all.push(...events);
    t0 += P.tHit + 1.6;
  }
  ok(all.length === 5 && all.filter((e) => e.made).length === 3, `Serie: ${all.filter((e) => e.made).length}/${all.length} (erwartet 3/5)`);
}
// 14) Wurfform: Ellbogen beim Abwurf, Kniebeuge, Abwurfwinkel
{
  const P = parabola(300, 520, 640, 150);
  const tRel = 0.1; // Ball verlässt die Hand nach 0.1 s
  const pts = (t) => (t < tRel ? { x: 300, y: 520 } : P.at(t - tRel));
  const pose = (t, ball) => {
    const lm = Array.from({ length: 33 }, () => ({ x: 0, y: 0, v: 1 }));
    // rechter Arm: Schulter über dem Ellbogen, Handgelenk am Ball → 90° vor dem Abwurf
    const w = t < tRel ? { x: 300, y: 520 } : { x: 300, y: 500 };
    lm[POSE.rWrist] = w; lm[POSE.rElbow] = { x: w.x - 40, y: w.y }; lm[POSE.rShoulder] = { x: w.x - 40, y: w.y - 50 };
    lm[POSE.lWrist] = { x: 200, y: 700 }; lm[POSE.lElbow] = { x: 200, y: 650 }; lm[POSE.lShoulder] = { x: 200, y: 600 };
    // Knie: 120° gebeugt
    for (const [hp, kn, an] of [[POSE.lHip, POSE.lKnee, POSE.lAnkle], [POSE.rHip, POSE.rKnee, POSE.rAnkle]]) {
      lm[kn] = { x: 300, y: 800 }; lm[an] = { x: 300, y: 900 };
      lm[hp] = { x: 300 + 100 * Math.sin((60 * Math.PI) / 180), y: 800 - 100 * Math.cos((60 * Math.PI) / 180) };
    }
    return lm;
  };
  const { events } = run(pts, P.tHit + 1, { pose });
  const f = events[0]?.form || {};
  ok(events.length === 1 && events[0].made, 'Wurf mit Skelett erkannt');
  ok(f.elbow !== null && Math.abs(f.elbow - 90) <= 2, `Ellbogenwinkel beim Abwurf ≈ 90° (gemessen ${f.elbow})`);
  ok(f.knee !== null && Math.abs(f.knee - 120) <= 2, `Kniebeuge ≈ 120° (gemessen ${f.knee})`);
  const trueAngle = Math.round((Math.atan2(-P.vy, P.vx) * 180) / Math.PI);
  ok(f.angle !== null && Math.abs(f.angle - trueAngle) <= 8, `Abwurfwinkel ≈ ${trueAngle}° (gemessen ${f.angle})`);
  ok(f.spot && Math.abs(f.spot.y - 900) < 1, 'Standort (Füße) gemessen');
}
// 15) Hilfsfunktionen
{
  ok(Math.round(angleAt({ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 })) === 90, 'Winkel 90°');
  const pick = pickBall([{ x: 0, y: 0, w: 20, h: 20, score: 0.9 }, { x: 600, y: 290, w: 16, h: 16, score: 0.4 }], { t: 0, x: 600, y: 300, vx: 0, vy: 0 }, 0.033, 60);
  ok(pick && Math.abs(pick.x - 608) < 1, 'Ball-Wahl folgt der Bahn statt dem sichersten Fremdobjekt');
  ok(pickBall([{ x: 0, y: 0, w: 20, h: 20, score: 0.25 }], null, 0, 60) === null, 'ohne Vorgeschichte nur sichere Erkennungen');
  const s = summarize([{ made: true, zone: 'Freiwurf' }, { made: true, zone: 'Freiwurf' }, { made: false, zone: 'Dreier' }, { made: true, zone: 'Dreier' }]);
  ok(s.att === 4 && s.made === 3 && s.pct === 75 && s.best === 2 && s.streak === 1 && s.zones.Freiwurf.made === 2, 'Zusammenfassung (Quote, Serie, Zonen)');
}

// 16) Klassische Ball-Erkennung (Bewegung + Farbe)
{
  const W = 192, H = 192;
  const frame = (ball, block, floor = true) => {
    const a = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const p = (y * W + x) * 4;
      let c = y > 150 && floor ? [190, 130, 80] : [150, 150, 150];            // oranger Hallenboden (steht still)
      if (block && x >= block.x && x < block.x + 14 && y >= block.y && y < block.y + 30) c = [60, 60, 70];   // Arm/Spieler (grau)
      if (ball && (x - ball.x) ** 2 + (y - ball.y) ** 2 <= 36) c = [220, 110, 40];                         // Ball r=6
      a[p] = c[0]; a[p + 1] = c[1]; a[p + 2] = c[2]; a[p + 3] = 255;
    }
    return a;
  };
  ok(isBallColor(220, 110, 40) && isBallColor(150, 80, 45) && !isBallColor(150, 150, 150) && !isBallColor(240, 240, 240), 'Ballfarbe orange/braun erkannt, grau/weiß nicht');
  const prev = frame({ x: 60, y: 80 }, { x: 120, y: 60 });
  const curr = frame({ x: 70, y: 70 }, { x: 128, y: 64 });
  const b = findBallBlobs(curr, prev, W, H, 6);
  ok(b.length >= 1 && Math.abs(b[0].x + b[0].w / 2 - 70) < 4 && Math.abs(b[0].y + b[0].h / 2 - 70) < 4, `bewegter Ball gefunden (${b.length ? Math.round(b[0].x + b[0].w / 2) + '/' + Math.round(b[0].y + b[0].h / 2) : 'nichts'})`);
  ok(!b.some((x) => Math.abs(x.x + x.w / 2 - 128) < 10), 'bewegter grauer Arm wird nicht als Ball genommen');
  ok(findBallBlobs(frame(null, null), frame(null, null), W, H, 6).length === 0, 'stillstehender oranger Boden = kein Ball');
  ok(findBallBlobs(curr, null, W, H, 6).length === 0, 'ohne Vorbild nichts');
  // Stativ wackelt: ganzes Bild 2 px verschoben, oranger Ring steht still im Bild → darf kein Ball sein
  const scene = (ox, oy, ball) => {
    const a = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const p = (y * W + x) * 4, X = x - ox, Y = y - oy;
      let c = [120 + ((X * 7 + Y * 13) % 40), 120, 120];                                     // Wand mit Muster
      if (Math.abs(Y - 100) <= 3 && X > 80 && X < 120) c = [170, 65, 15];                     // oranger Ring
      if (ball && (x - ball.x) ** 2 + (y - ball.y) ** 2 <= 36) c = [220, 110, 40];
      a[p] = c[0]; a[p + 1] = c[1]; a[p + 2] = c[2]; a[p + 3] = 255;
    }
    return a;
  };
  const p0 = scene(0, 0, { x: 40, y: 40 }), p1 = scene(2, 1, { x: 50, y: 48 });
  const sh = estimateShift(p1, p0, W, H, 3);
  ok(sh.dx === -2 && sh.dy === -1, `Verwackeln erkannt (dx ${sh.dx}, dy ${sh.dy})`);
  const bb = findBallBlobs(p1, p0, W, H, 6, { shift: sh });
  ok(bb.length >= 1 && Math.abs(bb[0].x + bb[0].w / 2 - 50) < 4 && !bb.some((x) => Math.abs(x.y + x.h / 2 - 101) < 5), 'mit Ausgleich: Ball ja, wackelnder Ring nein');
}

console.log(fails ? `\n${fails} Fehler` : '\nAlle Wurf-Tests bestanden.');
if (fails) process.exit(1);
