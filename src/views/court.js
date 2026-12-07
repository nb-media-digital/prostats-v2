// Halbfeld wie im Design-Template (150 × 140): Würfe als Punkte oder Heatmap nach Zonen, dazu ein Ort-Wähler.
import { h } from '../ui/dom.js';
import { ZONES, zoneCounts, COURT } from '../core/gamestats.js';

const ZONE_PATHS = {
  paint: 'M50.5 0 H99.5 V58 H50.5 Z',
  midL: 'M9 0 H50.5 V78.6 A67.5 67.5 0 0 1 9 29.9 Z',
  midR: 'M99.5 0 H141 V29.9 A67.5 67.5 0 0 1 99.5 78.6 Z',
  midT: 'M50.5 58 H99.5 V78.6 A67.5 67.5 0 0 1 50.5 78.6 Z',
  cL: 'M0 0 H9 V29.9 H0 Z',
  cR: 'M141 0 H150 V29.9 H141 Z',
  wL: 'M0 29.9 H9 A67.5 67.5 0 0 0 50.5 78.6 V112 H0 Z',
  t3: 'M50.5 78.6 A67.5 67.5 0 0 0 99.5 78.6 V112 H50.5 Z',
  wR: 'M99.5 78.6 A67.5 67.5 0 0 0 141 29.9 H150 V112 H99.5 Z',
};
const LINES = `<rect x="0.3" y="0.3" width="149.4" height="139.4"/><path d="M50.5 0 V58 H99.5 V0"/><path d="M57 58 A18 18 0 0 0 93 58"/><path d="M57 58 A18 18 0 0 1 93 58" stroke-dasharray="1.6 1.6"/><path d="M9 0 V29.9 A67.5 67.5 0 0 0 141 29.9 V0"/><path d="M62.5 15.75 A12.5 12.5 0 0 0 87.5 15.75"/><path d="M66 12 H84" stroke-width="0.9"/><circle cx="75" cy="15.75" r="2.25"/><path d="M57 140 A18 18 0 0 1 93 140"/>`;

/** Deckkraft einer Zone nach Quote (wie im Design: 15 % → kalt, 65 % → heiß). */
export const heatOp = (z) => (z.a ? 0.1 + 0.62 * Math.max(0, Math.min(1, (z.m / z.a - 0.15) / 0.5)) : 0.03);

export function courtSvg(zf = {}, { height = 140, lineOp = 0.5, lineW = 0.45 } = {}) {
  const zones = ZONES.map((z) => `<path d="${ZONE_PATHS[z.id]}" style="opacity:${zf[z.id] ?? 0}"/>`).join('');
  return `<svg viewBox="0 0 150 ${height}" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><g fill="#ECEDEF">${zones}</g><g fill="none" stroke="#ECEDEF" stroke-opacity="${lineOp}" stroke-width="${lineW}">${LINES}</g></svg>`;
}

/**
 * Wurfkarte. shots: [{x,y,made,nr}] (ohne Ort werden ignoriert). heat: Heatmap statt Punkten.
 * sel: Nummer eines Spielers (andere werden blass). Rückgabe: Element.
 */
export function shotCourt(shots, { heat = false, sel = null, extra = null } = {}) {
  const placed = shots.filter((s) => s.x !== null && s.y !== null);
  const counts = zoneCounts(sel === null ? placed : placed.filter((s) => s.nr === sel));
  const zf = {};
  for (const z of ZONES) zf[z.id] = heat ? heatOp(counts[z.id]).toFixed(3) : 0;
  const box = h('div', { class: 'court', html: courtSvg(zf) });
  if (!heat) {
    for (const s of placed) {
      box.append(h('div', { class: `dot ${s.made ? 'made' : 'miss'}`, style: { left: `${(s.x / COURT.w) * 100}%`, top: `${(s.y / COURT.h) * 100}%`, opacity: sel !== null && s.nr !== sel ? '0.14' : '1' }, title: `${s.name || (s.nr !== null ? `#${s.nr}` : '')} · ${s.pts === 3 ? 'Dreier' : 'Zweier'} ${s.made ? 'getroffen' : 'daneben'}` }));
    }
  } else {
    for (const z of ZONES) {
      const c = counts[z.id];
      box.append(h('div', { class: 'zone-lbl', style: { left: `${(z.lx / COURT.w) * 100}%`, top: `${(z.ly / COURT.h) * 100}%` } },
        h('div', { class: 'zl-p' }, c.a ? `${Math.round((c.m / c.a) * 100)} %` : '–'), h('div', { class: 'muted' }, `${c.m}/${c.a}`)));
    }
  }
  if (extra) box.append(extra);
  return box;
}

/** Kleines Feld für die Spielerkarte (nur Heatmap). */
export function miniCourt(shots) {
  const counts = zoneCounts(shots.filter((s) => s.x !== null));
  const zf = {};
  for (const z of ZONES) zf[z.id] = heatOp(counts[z.id]).toFixed(3);
  return courtSvg(zf, { height: 112, lineOp: 0.45, lineW: 0.7 });
}

/**
 * Ort wählen: Feld antippen → onPick({x,y}). Liefert { el, set(x,y) }.
 * Optional ist ein Punkt schon gesetzt.
 */
export function courtPicker(onPick, { x = null, y = null } = {}) {
  const box = h('div', { class: 'court picker', html: courtSvg({}), role: 'button', tabindex: '0', 'aria-label': 'Wurfort auf dem Halbfeld antippen' });
  const mark = h('div', { class: 'dot pick-mark', hidden: x === null });
  box.append(mark);
  const set = (px, py) => {
    if (px === null || px === undefined) { mark.hidden = true; return; }
    mark.hidden = false; mark.style.left = `${(px / COURT.w) * 100}%`; mark.style.top = `${(py / COURT.h) * 100}%`;
  };
  set(x, y);
  box.addEventListener('click', (e) => {
    const r = box.getBoundingClientRect();
    const px = Math.max(0, Math.min(COURT.w, ((e.clientX - r.left) / r.width) * COURT.w));
    const py = Math.max(0, Math.min(COURT.h, ((e.clientY - r.top) / r.height) * COURT.h));
    const v = { x: Math.round(px * 10) / 10, y: Math.round(py * 10) / 10 };
    set(v.x, v.y);
    onPick(v);
  });
  return { el: box, set };
}
