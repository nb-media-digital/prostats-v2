// Neue Fälle der Wurf-Erkennung: node tests/shots2.test.mjs
// Ball fliegt oben aus dem Bild, schneller Ball (nur im Netz gesehen), Netz verdeckt den Ball, Airball nach Abwurf,
// Wurfart (Swish/Ring/vorbei) und Eintrittswinkel.
import { ShotTracker, POSE } from '../src/core/shotlogic.js';

let fails = 0;
const ok = (c, msg) => { if (!c) { fails++; console.error('FEHLER:', msg); } else console.log('ok –', msg); };
const RIM = { cx: 640, cy: 300, w: 60 }, G = 1800;
function parabola(x0, y0, xT, apexY, cy = RIM.cy) {
  const vy = -Math.sqrt(2 * G * (y0 - apexY)), tUp = -vy / G, tHit = tUp + Math.sqrt((2 * (cy - apexY)) / G), vx = (xT - x0) / tHit;
  return { at: (t) => ({ x: x0 + vx * t, y: y0 + vy * t + 0.5 * G * t * t }), tHit };
}
function run(pts, dur, { fps = 30, tracker, net = null, pose = null, H = 720 } = {}) {
  tracker ||= new ShotTracker(RIM);
  tracker.setFrame(1280, H);
  const ev = [];
  for (let i = 0; i <= dur * fps; i++) {
    const t = i / fps;
    let p = pts(t);
    if (p && (p.y < 0 || p.y > H)) p = null;             // außerhalb des Bildes
    if (net) tracker.net(t, net(t));
    const e = tracker.update(t, p ? { ...p, r: 8, score: 0.9 } : null, pose ? pose(t, p) : null);
    if (e) ev.push(e);
  }
  return ev;
}

// 1) Ring weit oben im Bild: Ball fliegt oben raus und fällt mittig durchs Netz
{
  const R = { cx: 640, cy: 90, w: 60 };
  const tr = new ShotTracker(R);
  const P = parabola(300, 650, 642, -150, R.cy);   // Scheitel außerhalb des Bildes
  const ev = run((t) => P.at(t), P.tHit + 0.8, { tracker: tr });
  ok(ev.length === 1 && ev[0].made, 'Ball oben aus dem Bild, dann durchs Netz = Treffer');
}
// 2) Ring weit oben: Ball oben raus, kommt neben dem Ring runter
{
  const R = { cx: 640, cy: 90, w: 60 };
  const tr = new ShotTracker(R);
  const P = parabola(300, 650, 640 + 110, -150, R.cy);
  const ev = run((t) => P.at(t), P.tHit + 1.6, { tracker: tr });
  ok(ev.length === 1 && !ev[0].made, 'Ball oben raus, daneben = Fehlwurf');
}
// 3) Schneller Ball, nur 10 Bilder/s: Kreuzung nicht zu sehen, aber Ball im Netz
{
  const P = parabola(300, 520, 641, 140);
  const ev = run((t) => P.at(t), P.tHit + 0.8, { fps: 10 });
  ok(ev.length === 1 && ev[0].made, 'wenige Bilder pro Sekunde: Ball im Netz = Treffer');
}
// 4) Ball verschwindet am Ring (vom Netz verdeckt), Netz bewegt sich stark → Treffer
{
  const P = parabola(300, 520, 640, 150);
  const tHide = P.tHit - 0.08;
  const ev = run((t) => (t < tHide ? P.at(t) : null), P.tHit + 1.2, { net: (t) => (t > P.tHit && t < P.tHit + 0.5 ? 30 : 2) });
  ok(ev.length === 1 && ev[0].made, 'Ball verdeckt, Netz bewegt sich = Treffer');
}
// 5) Gleicher Fall ohne Netz-Bewegung → kein Treffer
{
  const P = parabola(300, 520, 640 + 90, 150);
  const tHide = P.tHit - 0.08;
  const ev = run((t) => (t < tHide ? P.at(t) : null), P.tHit + 2, { net: () => 2 });
  ok(ev.length === 1 && !ev[0].made, 'Ball verschwindet, Netz ruhig = Fehlwurf');
}
// 6) Airball: Abwurf aus den Händen (Skelett), Ball erreicht den Ring nie
{
  const pose = (t) => {
    const lm = Array.from({ length: 33 }, () => ({ x: 300, y: 600, v: 1 }));
    lm[POSE.lShoulder] = lm[POSE.rShoulder] = { x: 300, y: 480, v: 1 };
    lm[POSE.lWrist] = lm[POSE.rWrist] = { x: 305, y: t < 0.3 ? 470 : 430, v: 1 };
    return lm;
  };
  const P = parabola(305, 470, 520, 330, 600);   // flache Bahn, endet weit vor dem Korb
  const ev = run((t) => (t < 0.3 ? { x: 305, y: 470 } : P.at(t - 0.3)), 2.5, { pose: (t) => pose(t) });
  ok(ev.length === 1 && !ev[0].made && ev[0].kind === 'airball', `Airball nach Abwurf erkannt (${ev[0]?.kind})`);
}
// 7) Wurfart: mittiger Treffer = Swish, mit Eintrittswinkel und Scheitelhöhe
{
  const P = parabola(300, 520, 640, 150);
  const ev = run((t) => P.at(t), P.tHit + 0.8, { net: (t) => (t > P.tHit && t < P.tHit + 0.4 ? 25 : 2) });
  ok(ev.length === 1 && ev[0].kind === 'swish' && ev[0].entry > 20 && ev[0].apex > 0.5, `Swish mit Eintrittswinkel ${ev[0]?.entry}° und Scheitel ${ev[0]?.apex} m`);
}
// 8) Vorbei rechts: Seite wird genannt
{
  const P = parabola(300, 520, 640 + 80, 150);
  const ev = run((t) => P.at(t), P.tHit + 1.2);
  ok(ev.length === 1 && !ev[0].made && ev[0].side === 'rechts', `daneben rechts (${ev[0]?.kind}, ${ev[0]?.side})`);
}
// 9) Ball nur in der Hand (kein Wurf, Dribbling) → nichts
{
  const ev = run((t) => ({ x: 300 + 20 * Math.sin(t * 6), y: 600 + 40 * Math.abs(Math.sin(t * 5)) }), 4);
  ok(ev.length === 0, 'Dribbeln ohne Wurf zählt nicht');
}

console.log(fails ? `\n${fails} FEHLER` : '\nAlle neuen Wurf-Tests bestanden.');
process.exit(fails ? 1 : 0);
