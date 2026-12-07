// Entfernung aus Ring- und Körpergröße: node tests/shotgeo.test.mjs
import { shotDistance, focalPx, zoneFromDist, RIM_DIAMETER, RIM_HEIGHT } from '../src/core/shotgeo.js';
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.error('FEHLER:', m); } else console.log('ok –', m); };
// Szene künstlich: Kamera im Ursprung, 1,2 m über dem Boden, geneigt um tilt Grad nach oben. Projektion → Pixel.
function project(P, W, H, f, tilt) {
  const t = (tilt * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  // Weltkoordinaten: x rechts, y nach unten, z nach vorne; Kamera nach oben gedreht
  const y = P[1] * c + P[2] * s, z = -P[1] * s + P[2] * c;
  return { x: W / 2 + (f * P[0]) / z, y: H / 2 + (f * y) / z, z };
}
for (const [tilt, dist, side] of [[0, 4.6, 0], [15, 6.75, 1.5], [25, 2, -1], [10, 8, 3]]) {
  const W = 720, H = 1280, f = focalPx(W, H, 70), cam = 1.2;
  const rimW = [0, -(RIM_HEIGHT - cam), 9];                          // Ring 9 m vor der Kamera
  const feet = [rimW[0] + side, cam, rimW[2] - Math.sqrt(dist * dist - side * side)];
  const head = [feet[0], cam - 1.8, feet[2]];
  const R = project(rimW, W, H, f, tilt), F = project(feet, W, H, f, tilt), Hd = project(head, W, H, f, tilt);
  const rimPx = (f * RIM_DIAMETER) / Math.hypot(...rimW);
  const bodyH = Math.hypot(F.x - Hd.x, F.y - Hd.y);
  const el = Math.atan2(RIM_HEIGHT - cam, rimW[2]);   // Blick von unten auf die Ringebene
  const r = shotDistance({ rim: { cx: R.x, cy: R.y, w: rimPx, h: rimPx * Math.sin(el) }, feet: { x: F.x, y: F.y }, bodyH, W, H, heightM: 1.8, fov: 70 });
  ok(r && Math.abs(r.dist - dist) < 0.6, `Entfernung ${dist} m (Neigung ${tilt}°, seitlich ${side} m) → ${r?.dist} m`);
}
ok(zoneFromDist(0.8) === 'Korbleger' && zoneFromDist(4.5) === 'Freiwurf' && zoneFromDist(7) === 'Dreier' && zoneFromDist(3) === 'Mitteldistanz', 'Position aus Entfernung');
console.log(fails ? `\n${fails} FEHLER` : '\nAlle Entfernungs-Tests bestanden.');
process.exit(fails ? 1 : 0);
