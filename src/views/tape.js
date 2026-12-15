// Highlight-Tape: Körbe hintereinander als ein Video, mit Einblendung (wer, wie viele Punkte, Stand danach, Viertel/Uhr).
// Läuft im Browser: ein zweites Video-Element spielt die Clips ab, ein Canvas zeichnet Bild + Einblendung,
// MediaRecorder nimmt auf (Ton über Web Audio, nicht über die Lautsprecher). Dauer = Länge des Tapes.
import { clipOf } from '../core/scenes.js';
import { seekTo } from './frame.js';

/** Clips aus Korb-Zeilen: [{ from, to, rows: [Zeile …] }], überlappende zusammengelegt. */
export function tapeClips(rows) {
  const list = rows.filter((r) => r.t !== null && Number.isFinite(r.t) && r.pts > 0 && !r.ignored).sort((a, b) => a.t - b.t);
  const out = [];
  for (const r of list) {
    const c = clipOf({ pts: r.pts }, r.t);
    const last = out.at(-1);
    if (last && c.from <= last.to + 0.5) { last.to = Math.max(last.to, c.to); last.rows.push(r); } else out.push({ from: c.from, to: c.to, rows: [r] });
  }
  return out;
}
export const tapeLength = (clips, intro = 2) => intro + clips.reduce((s, c) => s + (c.to - c.from), 0);

function pickMime() {
  const list = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.4D401F,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,opus', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  return list.find((m) => window.MediaRecorder?.isTypeSupported?.(m)) || '';
}

function rund(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

/** Einblendung für einen Korb. nach = true, sobald der Korb gefallen ist (Stand hervorheben). */
function einblenden(g, W, H, r, { heim, gast, nr, gesamt, nach }) {
  const u = W / 1280;
  const team = r.side === 'home' ? heim : gast;
  const farbe = r.side === 'home' ? '#ECEDEF' : '#8D95A3';
  const wer = r.nr ? `#${r.nr}${r.name ? ` ${r.name}` : ''}` : team;
  const x = 28 * u, hh = 92 * u, y = H - hh - 28 * u, w = Math.min(W - 56 * u, 560 * u);
  g.save();
  g.globalAlpha = 0.86; g.fillStyle = '#121418'; rund(g, x, y, w, hh, 14 * u); g.fill(); g.globalAlpha = 1;
  g.fillStyle = farbe; g.fillRect(x, y + 12 * u, 6 * u, hh - 24 * u);
  g.fillStyle = '#F5B94A'; g.font = `800 ${46 * u}px Inter, system-ui, sans-serif`; g.textBaseline = 'middle';
  g.fillText(`+${r.pts}`, x + 24 * u, y + hh / 2);
  const tx = x + 110 * u;
  g.fillStyle = '#ECEDEF'; g.font = `700 ${26 * u}px Inter, system-ui, sans-serif`;
  g.fillText(wer.length > 28 ? `${wer.slice(0, 27)}…` : wer, tx, y + 30 * u);
  g.fillStyle = '#9AA0AA'; g.font = `500 ${19 * u}px Inter, system-ui, sans-serif`;
  const wann = [r.nr ? team : '', r.viertel ? `${r.viertel}. Viertel` : '', r.clock || ''].filter(Boolean).join(' · ');
  g.fillText(wann, tx, y + 64 * u);
  // Stand danach (rechts)
  if (r.score) {
    const [a, b] = r.score.split(':');
    g.textAlign = 'right';
    g.font = `800 ${40 * u}px Inter, system-ui, sans-serif`;
    g.fillStyle = nach ? '#ECEDEF' : '#6B717C';
    g.fillText(`${a}:${b}`, x + w - 22 * u, y + hh / 2);
    g.textAlign = 'left';
  }
  // Zähler oben rechts
  g.font = `600 ${18 * u}px Inter, system-ui, sans-serif`;
  const z = `Korb ${nr}/${gesamt}`;
  const zw = g.measureText(z).width + 24 * u;
  g.globalAlpha = 0.8; g.fillStyle = '#121418'; rund(g, W - zw - 24 * u, 24 * u, zw, 36 * u, 10 * u); g.fill(); g.globalAlpha = 1;
  g.fillStyle = '#ECEDEF'; g.fillText(z, W - zw - 12 * u, 42 * u);
  g.restore();
}

/**
 * Tape aufnehmen. ctx: Spiel-Kontext (ctx.url, ctx.game). rows: Korb-Zeilen (aus game.events, gefiltert).
 * Rückgabe File (mp4 oder webm). onProgress(anteil, text), shouldStop() → Abbruch (liefert, was bis dahin da ist).
 */
export async function recordTape(ctx, rows, { titel = '', onProgress = () => {}, shouldStop = () => false } = {}) {
  if (!window.MediaRecorder) throw new Error('Dieser Browser kann keine Videos aufnehmen.');
  const clips = tapeClips(rows);
  if (!clips.length) throw new Error('Keine Körbe mit Videozeit.');
  const { game } = ctx;
  const v = document.createElement('video');
  v.src = ctx.url; v.preload = 'auto'; v.playsInline = true;
  await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('Video lässt sich nicht öffnen.')); });
  const k = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
  const W = Math.round((v.videoWidth * k) / 2) * 2, H = Math.round((v.videoHeight * k) / 2) * 2;
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d');
  const stream = canvas.captureStream(30);
  // Ton: Video → Web Audio → Aufnahme (nicht auf die Lautsprecher)
  let ac = null;
  try {
    ac = new AudioContext();
    const src = ac.createMediaElementSource(v), dst = ac.createMediaStreamDestination();
    src.connect(dst);
    for (const tr of dst.stream.getAudioTracks()) stream.addTrack(tr);
  } catch { v.muted = true; }
  const mime = pickMime();
  const rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 6e6 });
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
  const fertig = new Promise((res) => { rec.onstop = res; });
  const total = tapeLength(clips);
  let done = 0;
  const alle = clips.flatMap((c) => c.rows);
  let state = { mode: 'intro', clip: null };
  let raf = 0;
  const draw = () => {
    if (state.mode === 'intro') {
      g.fillStyle = '#0B0C0E'; g.fillRect(0, 0, W, H);
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#ECEDEF';
      g.font = `800 ${Math.round(W / 22)}px Inter, system-ui, sans-serif`;
      g.fillText('Highlights', W / 2, H / 2 - W / 30);
      g.font = `600 ${Math.round(W / 40)}px Inter, system-ui, sans-serif`; g.fillStyle = '#9AA0AA';
      g.fillText(titel || `${game.heim || 'Heim'} – ${game.gast || 'Gast'}`, W / 2, H / 2 + W / 40);
      g.textAlign = 'left';
    } else if (state.clip) {
      g.drawImage(v, 0, 0, W, H);
      const t = v.currentTime, rs = state.clip.rows;
      const r = rs.find((x) => t <= x.t + 1.5) || rs.at(-1);
      einblenden(g, W, H, r, { heim: game.heim || 'Heim', gast: game.gast || 'Gast', nr: alle.indexOf(r) + 1, gesamt: alle.length, nach: t >= r.t - 0.2 });
    }
    raf = requestAnimationFrame(draw);
  };
  try {
    if (ac?.state === 'suspended') await ac.resume();
    draw();
    rec.start(1000);
    await new Promise((res) => setTimeout(res, 2000));
    done = 2;
    for (let i = 0; i < clips.length; i++) {
      if (shouldStop()) break;
      const c = clips[i];
      rec.pause();
      await seekTo(v, c.from);
      state = { mode: 'clip', clip: c };
      rec.resume();
      await v.play();
      await new Promise((res) => {
        const iv = setInterval(() => {
          if (v.currentTime >= c.to || v.ended || shouldStop()) { clearInterval(iv); res(); }
          onProgress((done + Math.max(0, v.currentTime - c.from)) / total, `Korb ${i + 1} von ${clips.length}`);
        }, 50);
      });
      v.pause();
      done += c.to - c.from;
    }
  } finally {
    cancelAnimationFrame(raf);
    if (rec.state !== 'inactive') rec.stop();
    await fertig;
    try { await ac?.close(); } catch { /* egal */ }
    v.removeAttribute('src'); v.load();
  }
  const type = (rec.mimeType || mime || 'video/webm').split(';')[0];
  const ext = type.includes('mp4') ? 'mp4' : 'webm';
  const name = `Highlights_${(game.heim || 'Heim').replace(/\W+/g, '_')}_${(game.gast || 'Gast').replace(/\W+/g, '_')}_${game.datum || ''}.${ext}`.replace(/_+\./, '.');
  return new File(chunks, name, { type });
}
