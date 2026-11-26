// Spielstand-Einblendung auf ein Canvas zeichnen (Vorschau und ins Video eingebrannt – derselbe Code).
import { clockText, periodLabel } from './livestate.js';

const SIZE = { klein: 0.8, normal: 1, gross: 1.3 };
const FONT = 'Inter, "Helvetica Neue", Arial, sans-serif';

function rr(g, x, y, w, h, r) {
  g.beginPath();
  if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h);
}

/** Mannschafts-Symbol: drei Köpfe im Kreis */
function teamIcon(g, cx, cy, r, bg, fg) {
  g.fillStyle = bg; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
  g.fillStyle = fg;
  const k = r / 12;
  for (const [dx, s] of [[-5.5, 0.8], [5.5, 0.8], [0, 1]]) {
    g.beginPath(); g.arc(cx + dx * k, cy - 3 * k, 2.6 * k * s, 0, Math.PI * 2); g.fill();
    rr(g, cx + dx * k - 3.6 * k * s, cy + 0.4 * k, 7.2 * k * s, 4.6 * k * s, 2 * k); g.fill();
  }
}

const isLight = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return false;
  const n = parseInt(m[1], 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 160;
};

const short = (name, n = 3) => (name || '').trim().toUpperCase().slice(0, n) || '—';

/** Teamfouls als Striche (bis 5, ab 5 rot = Bonus) */
function foulDashes(g, x, y, fouls, unit) {
  for (let i = 0; i < 5; i++) {
    g.fillStyle = i < fouls ? (fouls >= 5 ? '#F87171' : '#FFFFFF') : 'rgba(255,255,255,0.28)';
    g.fillRect(x + i * 11 * unit, y, 8 * unit, 2 * unit);
  }
}

/**
 * Zeichnet die Tafel. W, H = Größe des Bildes. flash = { home: 0..1, away: 0..1 } (Animation bei neuem Stand).
 * Rückgabe: Rechteck der Tafel { x, y, w, h }.
 */
export function drawBoard(g, state, settings, W, H, flash = {}, fixedUnit = null) {
  // Breite der Tafel ~ 53 % der kurzen Bildseite (wie bei gängigen Spielstand-Apps)
  const base = Math.min(W, H);
  const unit = fixedUnit ?? (base / 590) * (SIZE[settings.size] || 1);
  const style = settings.style || 'klassisch';
  const dims = { klassisch: [312, 74], standard: [300, 76], spotlight: [264, 86] }[style] || [312, 74];
  const w = dims[0] * unit, h = dims[1] * unit;
  const m = 14 * unit;
  const pos = settings.position || 'tl';
  const x = pos[1] === 'l' ? m : pos[1] === 'r' ? W - w - m : (W - w) / 2;
  const y = pos[0] === 't' ? m + 8 * unit : H - h - m - 8 * unit;
  const alpha = settings.translucent ? 0.72 : 1;
  const r = settings.corners === 'rund' ? 12 * unit : 3 * unit;
  const clock = clockText(state.clock), per = periodLabel(state.period, settings);
  const hn = settings.homeName || 'Heim', an = settings.awayName || 'Gast';
  g.save();
  g.textBaseline = 'middle';
  const pulse = (side) => (flash[side] ? 1 + 0.18 * Math.sin(Math.PI * flash[side]) : 1);
  const scoreText = (txt, sx, sy, size, color, side, align = 'right') => {
    const k = pulse(side);
    g.save(); g.translate(sx, sy); g.scale(k, k);
    g.fillStyle = color; g.textAlign = align; g.font = `700 ${size * unit}px ${FONT}`; g.fillText(txt, 0, 0);
    g.restore();
  };

  if (style === 'standard') {
    const rowH = h / 2, left = w * 0.66;
    g.globalAlpha = alpha;
    rr(g, x, y, w, h, r); g.save(); g.clip();
    g.fillStyle = settings.homeColor || '#1D4ED8'; g.fillRect(x, y, left, rowH);
    g.fillStyle = '#FFFFFF'; g.fillRect(x, y + rowH, left, rowH);
    g.fillStyle = '#3B3366'; g.fillRect(x + left, y, w - left, h);
    g.restore(); g.globalAlpha = 1;
    const homeInk = isLight(settings.homeColor) ? '#0B1220' : '#FFFFFF';
    teamIcon(g, x + 20 * unit, y + rowH / 2, 10 * unit, 'rgba(0,0,0,0.0)', homeInk);
    teamIcon(g, x + 20 * unit, y + rowH * 1.5, 10 * unit, 'rgba(0,0,0,0.0)', '#0B1220');
    g.font = `700 ${19 * unit}px ${FONT}`; g.textAlign = 'left';
    g.fillStyle = homeInk; g.fillText(short(hn), x + 40 * unit, y + rowH / 2);
    g.fillStyle = '#0B1220'; g.fillText(short(an), x + 40 * unit, y + rowH * 1.5);
    foulDashes(g, x + 40 * unit, y + rowH - 6 * unit, state.foulsHome, unit * 0.7);
    foulDashes(g, x + 40 * unit, y + h - 6 * unit, state.foulsAway, unit * 0.7);
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x + left - 50 * unit, y, 1.5 * unit, h);
    scoreText(String(state.home), x + left - 12 * unit, y + rowH / 2, 21, homeInk, 'home');
    scoreText(String(state.away), x + left - 12 * unit, y + rowH * 1.5, 21, '#0B1220', 'away');
    g.textAlign = 'center'; g.fillStyle = '#FFFFFF';
    g.font = `500 ${19 * unit}px ${FONT}`; g.fillText(clock, x + left + (w - left) / 2, y + rowH / 2);
    g.font = `500 ${18 * unit}px ${FONT}`; g.fillText(per, x + left + (w - left) / 2, y + rowH * 1.5);
  } else if (style === 'spotlight') {
    const top = 16 * unit, body = h - top - 14 * unit, mid = x + w / 2;
    g.globalAlpha = alpha;
    // Reiter oben: Viertel + Uhr
    g.fillStyle = '#FFFFFF'; rr(g, mid - 52 * unit, y, 104 * unit, top + 2 * unit, 3 * unit); g.fill();
    rr(g, x, y + top, w, body, r); g.save(); g.clip();
    g.fillStyle = settings.homeColor || '#1D4ED8'; g.fillRect(x, y + top, w / 2, body);
    g.fillStyle = '#FFFFFF'; g.fillRect(mid, y + top, w / 2, body);
    g.restore();
    g.fillStyle = '#0B1220'; g.fillRect(x, y + top + body, w, 14 * unit);
    g.globalAlpha = 1;
    g.textAlign = 'center'; g.fillStyle = '#0B1220'; g.font = `600 ${11 * unit}px ${FONT}`;
    g.fillText(`${per}    ${clock}`, mid, y + top / 2 + 1 * unit);
    const homeInk = isLight(settings.homeColor) ? '#0B1220' : '#FFFFFF';
    teamIcon(g, x + 26 * unit, y + top + body / 2, 13 * unit, 'rgba(0,0,0,0)', homeInk);
    teamIcon(g, x + w - 26 * unit, y + top + body / 2, 13 * unit, 'rgba(0,0,0,0)', '#0B1220');
    scoreText(String(state.home), mid - 12 * unit, y + top + body / 2 + 1 * unit, 30, homeInk, 'home');
    scoreText(String(state.away), mid + 12 * unit, y + top + body / 2 + 1 * unit, 30, '#0B1220', 'away', 'left');
    g.font = `600 ${9 * unit}px ${FONT}`; g.fillStyle = '#FFFFFF';
    g.textAlign = 'left'; g.fillText(short(hn), x + 8 * unit, y + top + body + 7 * unit);
    g.textAlign = 'right'; g.fillText(short(an), x + w - 8 * unit, y + top + body + 7 * unit);
    foulDashes(g, mid - 62 * unit, y + top + body + 6 * unit, state.foulsHome, unit * 0.6);
    foulDashes(g, mid + 30 * unit, y + top + body + 6 * unit, state.foulsAway, unit * 0.6);
  } else {
    // Klassisch: dunkelblau, links Uhr/Viertel, Mitte Namen mit Teamfoul-Strichen, rechts Stand
    g.globalAlpha = alpha;
    g.fillStyle = '#0E1838'; rr(g, x, y, w, h, r); g.fill();
    g.globalAlpha = 1;
    const r1 = y + h * 0.3, r2 = y + h * 0.74;
    g.fillStyle = '#FFFFFF'; g.textAlign = 'left';
    g.font = `700 ${18 * unit}px ${FONT}`; g.fillText(clock, x + 10 * unit, r1);
    g.font = `700 ${16 * unit}px ${FONT}`; g.fillText(per, x + 18 * unit, r2);
    g.textAlign = 'center'; g.font = `400 ${16 * unit}px ${FONT}`;
    const nx = x + 138 * unit;
    g.fillText(short(hn, 8), nx, r1); g.fillText(short(an, 8), nx, r2);
    foulDashes(g, nx - 27 * unit, r1 + 12 * unit, state.foulsHome, unit);
    foulDashes(g, nx - 27 * unit, r2 + 12 * unit, state.foulsAway, unit);
    teamIcon(g, x + 228 * unit, r1, 12 * unit, settings.homeColor || '#1D4ED8', isLight(settings.homeColor) ? '#0B1220' : '#FFFFFF');
    teamIcon(g, x + 228 * unit, r2, 12 * unit, settings.awayColor || '#F8FAFC', isLight(settings.awayColor || '#F8FAFC') ? '#0B1220' : '#FFFFFF');
    g.fillStyle = settings.homeColor || '#1D4ED8'; g.fillRect(x + 248 * unit, y + 6 * unit, 4 * unit, h / 2 - 8 * unit);
    g.fillStyle = '#FFFFFF'; g.fillRect(x + 248 * unit, y + h / 2 + 2 * unit, 4 * unit, h / 2 - 8 * unit);
    scoreText(String(state.home), x + w - 12 * unit, r1, 21, '#FFFFFF', 'home');
    scoreText(String(state.away), x + w - 12 * unit, r2, 21, '#FFFFFF', 'away');
  }
  g.restore();
  return { x, y, w, h };
}
