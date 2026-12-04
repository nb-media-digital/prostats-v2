// Wurftraining mit KI-Wurftracker – fürs Handy gebaut.
//  Handy aufs Stativ (Korb im Bild), einmal den Ring antippen, werfen. Die KI im Browser erkennt den Ball,
//  verfolgt die Flugbahn und zählt Treffer/Fehlwurf. Dazu das Skelett (Körperpunkte) für die Wurfform:
//  Ellbogen beim Abwurf, Kniebeuge, Abwurfwinkel. Geht auch mit einem fertigen Video vom Gerät.
//  Nichts wird hochgeladen; gespeichert werden nur die Würfe (calibration.wurf).
//  Die KI schlägt vor, du bestätigst: jeder Wurf lässt sich umdrehen oder löschen, ✓/✗ geht immer von Hand.
import * as store from '../store.js';
import { h, clear, toast, fmtTime, download, csvCell } from '../ui/dom.js';
import { fileCache } from '../core/files.js';
import { loadVision } from '../core/vision.js';
import { ShotTracker, pickBall, summarize } from '../core/shotlogic.js';
import { findBallBlobs, estimateShift } from '../core/motionball.js';

export const ZONES = ['Frei', 'Korbleger', 'Freiwurf', 'Mitteldistanz', 'Ecke links', 'Ecke rechts', 'Dreier'];
const DEFAULT_SETTINGS = { source: 'kamera', camera: 'environment', zone: 'Frei', genau: false, skelett: true, sound: true, toleranz: 0.55, rim: null, aufnahme: true };

const ico = {
  back: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  gear: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M19.4 13a7.5 7.5 0 000-2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 00-1.7-1L15 3.5h-4l-.4 2.5a7.6 7.6 0 00-1.7 1l-2.4-1-2 3.4L6.6 11a7.5 7.5 0 000 2l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 001.7 1l.4 2.5h4l.4-2.5a7.6 7.6 0 001.7-1l2.4 1 2-3.4zM13 15.5a3.5 3.5 0 110-7 3.5 3.5 0 010 7z" transform="translate(-1 0)"/></svg>',
  stats: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M4 20h3V10H4zM10.5 20h3V4h-3zM17 20h3v-7h-3z"/></svg>',
  undo: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/></svg>',
  play: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M7 4.5v15l13-7.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M6 4h4.5v16H6zM13.5 4H18v16h-4.5z"/></svg>',
  flip: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h12l-3-3M20 16H8l3 3"/></svg>',
  hoop: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><ellipse cx="12" cy="9" rx="7" ry="2.5"/><path d="M6 10l2 9h8l2-9M9 11l1 8M15 11l-1 8"/></svg>',
};

export async function renderShots(root, id) {
  const game = await store.db.get(id);
  if (!game) {
    root.append(h('div', { class: 'page' }, h('p', {}, 'Training nicht gefunden. '), h('a', { href: '#/einzel' }, 'Zu Einzelspieler')));
    return {};
  }
  const stored = game.calibration?.wurf || {};
  const S = { ...DEFAULT_SETTINGS, ...(stored.settings || {}) };
  const shots = Array.isArray(stored.shots) ? stored.shots.map((s) => ({ ...s })) : [];
  const isVideo = () => S.source === 'video';

  // ---------- Speichern (gebündelt) ----------
  let saveTimer = null;
  async function flush() {
    clearTimeout(saveTimer); saveTimer = null;
    const wurf = { settings: S, shots };
    const patch = { calibration: { ...(game.calibration || {}), wurf } };
    Object.assign(game, patch);
    try { await store.db.update(game.id, patch, game); } catch (err) { toast(`Nicht gespeichert: ${err.message}`, 'err'); }
  }
  const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(flush, 800); };

  // ---------- Bühne ----------
  const video = h('video', { playsinline: true, muted: true, class: 'live-video' });
  video.muted = true;
  const board = h('canvas', { class: 'live-board' });
  const hint = h('div', { class: 'wurf-hint', hidden: true });
  const aiChip = h('button', { class: 'wurf-ai', onClick: () => openSettings() }, 'KI aus');
  const recPill = h('div', { class: 'rec-pill', hidden: true }, h('span', { class: 'dot' }), h('span', { class: 'txt' }, 'Aufnahme'));
  const vibrate = (ms = 15) => { try { navigator.vibrate?.(ms); } catch { /* egal */ } };

  // Ton (kurzer Piep, ohne Datei)
  let actx = null;
  function beep(made) {
    if (!S.sound) return;
    try {
      actx ||= new (window.AudioContext || window.webkitAudioContext)();
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = 'sine'; o.frequency.value = made ? 880 : 220;
      g.gain.setValueAtTime(0.0001, actx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.25, actx.currentTime + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + (made ? 0.25 : 0.35));
      o.connect(g).connect(actx.destination); o.start(); o.stop(actx.currentTime + 0.4);
    } catch { /* kein Ton */ }
  }

  // ---------- Würfe ----------
  const flash = { made: null, at: 0 };
  function nowT() { return isVideo() ? video.currentTime : (rec ? recTime() : null); }
  function addShot(made, auto, extra = {}) {
    const s = { n: shots.length + 1, made, auto, zone: S.zone, t: nowT(), ts: new Date().toISOString(), ...extra };
    shots.push(s);
    flash.made = made; flash.at = performance.now();
    vibrate(made ? [20, 40, 20] : 40); beep(made);
    save(); paint(); if (sheetOpen === 'stats') renderStats();
  }
  function undo() {
    if (!shots.length) return;
    const s = shots.pop();
    toast(`Wurf ${s.n} (${s.made ? 'Treffer' : 'Fehlwurf'}) entfernt.`, 'info');
    save(); paint(); if (sheetOpen === 'stats') renderStats();
  }

  // ---------- Quelle: Kamera oder Video ----------
  let stream = null;
  async function startCamera() {
    stopCamera();
    if (!navigator.mediaDevices?.getUserMedia) { setHint('Dieser Browser erlaubt keinen Kamerazugriff. Wähle ein Video vom Gerät oder zähle mit ✓/✗.'); return; }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: S.camera }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, audio: false });
      video.srcObject = stream;
      await video.play().catch(() => {});
    } catch (err) {
      setHint(`Kamera nicht verfügbar (${err.name === 'NotAllowedError' ? 'Zugriff verweigert – in den Browser-Einstellungen erlauben' : err.message}).`);
    }
  }
  function stopCamera() { stream?.getTracks().forEach((t) => t.stop()); stream = null; }

  const fileInput = h('input', { type: 'file', accept: 'video/*', hidden: true });
  let url = null;
  function loadFile(file) {
    stopCamera();
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(file);
    video.srcObject = null;
    video.src = url;
    fileCache.set(game.id, file);
    startBox.hidden = true;
    tracker.reset(); tracker.trail.length = 0;
    video.addEventListener('loadedmetadata', () => { paint(); updateVbar(); }, { once: true });
    if (game.video_name !== file.name) { const patch = { video_name: file.name, video_size: file.size }; Object.assign(game, patch); store.db.update(game.id, patch, game).catch(() => {}); }
  }
  fileInput.addEventListener('change', () => { if (fileInput.files[0]) { S.source = 'video'; save(); applySource(); loadFile(fileInput.files[0]); } });

  const startBox = h('div', { class: 'lv-pick wurf-start' },
    h('div', { class: 'wurf-start-t' }, '🏀 Wurftraining'),
    h('div', { class: 'small dim' }, 'Handy aufs Stativ, der Korb muss gut im Bild sein. Die KI läuft auf deinem Gerät, nichts wird hochgeladen.'),
    h('button', { class: 'btn primary', onClick: () => { S.source = 'kamera'; save(); applySource(); } }, '📷 Kamera starten'),
    h('button', { class: 'btn', onClick: () => fileInput.click() }, '🎞 Video vom Gerät'));

  function applySource() {
    el.classList.toggle('video-mode', isVideo());
    vBar.hidden = !isVideo(); recBtn.hidden = isVideo();
    if (isVideo()) {
      stopCamera();
      if (fileCache.has(game.id) && !video.src) loadFile(fileCache.get(game.id));
      else if (!video.src) { startBox.hidden = false; }
    } else {
      startBox.hidden = true;
      if (url) { URL.revokeObjectURL(url); url = null; video.removeAttribute('src'); }
      startCamera();
    }
    if (!S.rim) { placing = true; setHint('Tippe im Bild auf die Mitte des Rings.'); }
    ensureVision();
    paint();
  }

  // ---------- Video-Leiste ----------
  const playBtn = h('button', { class: 'lv-btn sm', 'aria-label': 'Abspielen', html: ico.play, onClick: () => (video.paused ? video.play() : video.pause()) });
  const seek = h('input', { type: 'range', min: 0, max: 1000, value: 0, 'aria-label': 'Videoposition' });
  const tLabel = h('span', { class: 'num small' }, '0:00');
  const speed = h('select', { 'aria-label': 'Tempo', onChange: () => { video.playbackRate = Number(speed.value); } },
    ...[0.5, 1, 1.5, 2].map((v) => h('option', { value: v, selected: v === 1 ? true : null }, `${v}x`)));
  const vBar = h('div', { class: 'lv-vbar', hidden: true }, playBtn, seek, tLabel, speed,
    h('button', { class: 'lv-btn sm', 'aria-label': 'Anderes Video', onClick: () => fileInput.click(), html: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>' }));
  seek.addEventListener('input', () => { if (video.duration) video.currentTime = (seek.value / 1000) * video.duration; });
  function updateVbar() {
    playBtn.innerHTML = video.paused ? ico.play : ico.pause;
    if (video.duration) { seek.value = String(Math.round((video.currentTime / video.duration) * 1000)); tLabel.textContent = `${fmtTime(video.currentTime)} / ${fmtTime(video.duration)}`; }
  }
  for (const ev of ['play', 'pause', 'timeupdate']) video.addEventListener(ev, updateVbar);
  video.addEventListener('seeked', () => { tracker.reset(); tracker.trail.length = 0; tracker.poses.length = 0; prevSmall = null; });

  // ---------- KI ----------
  let vision = null, visionState = 'aus', visionErr = '';
  const tracker = new ShotTracker(null, { inside: S.toleranz });
  async function ensureVision() {
    if (vision || visionState === 'lädt') return;
    visionState = 'lädt'; paint();
    try {
      vision = await loadVision({ genau: S.genau, mitSkelett: S.skelett, onStep: (t) => { aiChip.textContent = t; } });
      visionState = 'an';
      if (!S.rim) setHint('Tippe im Bild auf die Mitte des Rings.');
    } catch (err) {
      console.error(err);
      visionState = 'fehler'; visionErr = err.message;
      toast(`KI nicht geladen: ${err.message}. Zählen mit ✓/✗ geht trotzdem.`, 'err');
    }
    paint();
  }
  async function reloadVision() { try { vision?.close(); } catch { /* egal */ } vision = null; visionState = 'aus'; await ensureVision(); }

  // Videobild ↔ Bildschirm (object-fit: contain)
  function fit() {
    const r = board.getBoundingClientRect(), vw = video.videoWidth || 1280, vh = video.videoHeight || 720;
    const s = Math.min(r.width / vw, r.height / vh);
    return { s, ox: (r.width - vw * s) / 2, oy: (r.height - vh * s) / 2, vw, vh, W: r.width, H: r.height };
  }
  const rimPx = () => {
    if (!S.rim || !video.videoWidth) return null;
    return { cx: S.rim.cx * video.videoWidth, cy: S.rim.cy * video.videoHeight, w: S.rim.w * video.videoWidth };
  };

  // Ring antippen
  let placing = !S.rim;
  board.style.pointerEvents = 'auto';
  board.addEventListener('click', (e) => {
    if (!placing || !video.videoWidth) return;
    const f = fit(), r = board.getBoundingClientRect();
    const x = (e.clientX - r.left - f.ox) / f.s, y = (e.clientY - r.top - f.oy) / f.s;
    if (x < 0 || y < 0 || x > f.vw || y > f.vh) return;
    S.rim = { cx: x / f.vw, cy: y / f.vh, w: S.rim?.w || 0.06 };
    placing = false;
    save(); showRimSize(); setHint('');
    paint();
  });
  const rimSize = h('input', { type: 'range', min: 15, max: 250, value: 60, 'aria-label': 'Ringbreite' });
  const rimPanel = h('div', { class: 'wurf-rim', hidden: true },
    h('div', { class: 'small' }, 'Ringbreite anpassen: Der grüne Ring soll genau auf dem echten liegen.'),
    rimSize,
    h('div', { class: 'row' },
      h('button', { class: 'btn sm', onClick: () => { placing = true; rimPanel.hidden = true; setHint('Tippe im Bild auf die Mitte des Rings.'); } }, 'Neu setzen'),
      h('button', { class: 'btn sm primary', onClick: () => { rimPanel.hidden = true; toast('Los geht’s – einfach werfen.', 'ok'); } }, 'Fertig')));
  rimSize.addEventListener('input', () => { if (S.rim) { S.rim.w = Number(rimSize.value) / 1000; save(); paint(); } });
  function showRimSize() { rimSize.value = String(Math.round((S.rim?.w || 0.06) * 1000)); rimPanel.hidden = false; }

  function setHint(t) { hint.textContent = t; hint.hidden = !t; }

  // Bildausschnitte für die KI
  const cropC = h('canvas'), fullC = h('canvas'), smallC = h('canvas');
  const cropX = cropC.getContext('2d'), fullX = fullC.getContext('2d'), smallX = smallC.getContext('2d', { willReadFrequently: true });
  const SMALL = 192;
  smallC.width = SMALL; smallC.height = SMALL;
  let prevSmall = null, prevCropKey = '';
  let frameNo = 0, lastPose = null, lastDets = [], lastBall = null, fps = 0, fpsT = performance.now(), fpsN = 0, lastVT = -1;

  function detectFrame() {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vision || !vw || video.readyState < 2) return;
    if (isVideo() && video.paused) return;
    const t = isVideo() ? video.currentTime : performance.now() / 1000;
    if (isVideo()) { if (t === lastVT) return; if (t < lastVT || t - lastVT > 1) { tracker.reset(); tracker.trail.length = 0; tracker.poses.length = 0; prevSmall = null; } lastVT = t; }
    frameNo++;
    const rim = rimPx();
    tracker.setRim(rim);
    tracker.o.inside = S.toleranz;
    let dets = [];
    // 1) Ausschnitt um den Korb (Ball ist dort klein – vergrößert sieht die KI ihn besser)
    if (rim) {
      const side = Math.round(Math.min(Math.max(rim.w * 9, 220), vw, vh));
      const x0 = Math.round(Math.min(Math.max(rim.cx - side / 2, 0), vw - side));
      const y0 = Math.round(Math.min(Math.max(rim.cy - side * 0.62, 0), vh - side));
      const c = Math.min(side, 512);
      if (cropC.width !== c) { cropC.width = c; cropC.height = c; }
      cropX.drawImage(video, x0, y0, side, side, 0, 0, c, c);
      const k = side / c;
      dets = vision.ball(cropC).map((d) => ({ x: x0 + d.x * k, y: y0 + d.y * k, w: d.w * k, h: d.h * k, score: d.score }));
      // Zusätzlich: Bewegung + Ballfarbe (findet auch kleine, verwischte Bälle, die die KI übersieht)
      const key = `${x0},${y0},${side}`;
      smallX.drawImage(cropC, 0, 0, SMALL, SMALL);
      const px = smallX.getImageData(0, 0, SMALL, SMALL).data;
      if (key === prevCropKey && prevSmall) {
        const ks = side / SMALL, expR = (rim.w * 0.26) / ks;
        const shift = estimateShift(px, prevSmall, SMALL, SMALL, 3);   // Stativ wackelt leicht → ausgleichen
        let blobs = findBallBlobs(px, prevSmall, SMALL, SMALL, expR, { shift });
        if (!blobs.length) blobs = findBallBlobs(px, prevSmall, SMALL, SMALL, expR, { needColor: false, shift }).filter((b) => b.score >= 0.6).map((b) => ({ ...b, score: b.score * 0.5 }));
        for (const b of blobs) {
          const m = { x: x0 + b.x * ks, y: y0 + b.y * ks, w: b.w * ks, h: b.h * ks, score: b.score };
          const dup = dets.find((o) => Math.hypot(o.x + o.w / 2 - m.x - m.w / 2, o.y + o.h / 2 - m.y - m.h / 2) < Math.max(m.w, 10));
          if (dup) dup.score = Math.max(dup.score, m.score); else dets.push(m);
        }
      }
      prevSmall = px; prevCropKey = key;
    }
    // 2) Ganzes Bild (für Abwurf und Bahn außerhalb des Ausschnitts) jedes 3. Bild, ohne Korb jedes Bild
    const needFull = !rim || frameNo % 3 === 0 || (S.skelett && frameNo % 2 === 0);
    if (needFull) {
      const k = Math.min(1, 640 / Math.max(vw, vh));
      const fw = Math.round(vw * k), fh = Math.round(vh * k);
      if (fullC.width !== fw || fullC.height !== fh) { fullC.width = fw; fullC.height = fh; }
      fullX.drawImage(video, 0, 0, fw, fh);
      if (!rim || frameNo % 3 === 0) {
        for (const d of vision.ball(fullC)) {
          const m = { x: d.x / k, y: d.y / k, w: d.w / k, h: d.h / k, score: d.score };
          if (!dets.some((o) => Math.hypot(o.x + o.w / 2 - m.x - m.w / 2, o.y + o.h / 2 - m.y - m.h / 2) < Math.max(m.w, 12))) dets.push(m);
        }
      }
      if (S.skelett && frameNo % 2 === 0) {
        const lm = vision.pose(fullC, t * 1000);
        lastPose = lm ? lm.map((p) => ({ x: p.x * vw, y: p.y * vh, v: p.v })) : null;
      }
    }
    lastDets = dets;
    const ball = pickBall(dets, tracker.last(), t, rim?.w || vw * 0.06);
    lastBall = ball;
    const ev = tracker.update(t, ball, S.skelett && frameNo % 2 === 0 ? lastPose : null);
    if (ev) {
      addShot(ev.made, true, { conf: ev.conf, form: ev.form, t: isVideo() ? ev.t : (rec ? recTime() : null) });
      if (ev.conf === 'unsicher') toast(`Unsicher erkannt: ${ev.made ? 'Treffer' : 'Fehlwurf'} – in der Liste (📊) korrigierbar.`, 'info');
    }
    fpsN++;
    const nowMs = performance.now();
    if (nowMs - fpsT > 1000) { fps = Math.round((fpsN * 1000) / (nowMs - fpsT)); fpsN = 0; fpsT = nowMs; }
  }

  // ---------- Zeichnen ----------
  const bctx = board.getContext('2d');
  function drawOverlay(g, tf, scale, showUi) {
    // tf: Videopixel → Zeichenfläche
    const P = (x, y) => [tf.ox + x * tf.s, tf.oy + y * tf.s];
    const rim = rimPx();
    // Skelett
    if (S.skelett && lastPose && vision) {
      g.lineWidth = 3 * scale; g.strokeStyle = 'rgba(110,231,183,0.9)';
      g.beginPath();
      for (const [a, b] of vision.connections) {
        if (a < 11 || b < 11) continue;   // Gesicht weglassen
        const pa = lastPose[a], pb = lastPose[b];
        if ((pa.v ?? 1) < 0.4 || (pb.v ?? 1) < 0.4) continue;
        const [x1, y1] = P(pa.x, pa.y), [x2, y2] = P(pb.x, pb.y);
        g.moveTo(x1, y1); g.lineTo(x2, y2);
      }
      g.stroke();
      g.fillStyle = '#fff';
      for (let i = 11; i < 33; i++) { const p = lastPose[i]; if ((p.v ?? 1) < 0.4) continue; const [x, y] = P(p.x, p.y); g.beginPath(); g.arc(x, y, 3.2 * scale, 0, 7); g.fill(); }
    }
    // Ballbahn
    const tr = tracker.trail;
    if (tr.length > 1) {
      for (let i = 1; i < tr.length; i++) {
        const a = tr[i - 1], b = tr[i];
        if (b.t - a.t > 0.3) continue;
        const age = (tr[tr.length - 1].t - b.t);
        if (age > 1.5) continue;
        g.strokeStyle = `rgba(251,146,60,${Math.max(0.15, 1 - age / 1.5)})`; g.lineWidth = 4 * scale;
        const [x1, y1] = P(a.x, a.y), [x2, y2] = P(b.x, b.y);
        g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
      }
    }
    if (lastBall) {
      const [x, y] = P(lastBall.x, lastBall.y);
      g.strokeStyle = '#FB923C'; g.lineWidth = 3 * scale;
      g.beginPath(); g.arc(x, y, Math.max(6 * scale, lastBall.r * tf.s), 0, 7); g.stroke();
    }
    // Ring
    if (rim) {
      const [x, y] = P(rim.cx, rim.cy);
      const age = (performance.now() - flash.at) / 1000;
      let col = tracker.phase === 'idle' ? 'rgba(110,231,183,0.95)' : '#FACC15';
      if (age < 0.9 && flash.made !== null) col = flash.made ? '#22C55E' : '#EF4444';
      g.strokeStyle = col; g.lineWidth = 3 * scale;
      g.beginPath(); g.ellipse(x, y, (rim.w / 2) * tf.s, Math.max(3, rim.w * 0.14 * tf.s), 0, 0, 7); g.stroke();
    }
    // Treffer/Daneben groß einblenden
    const age = (performance.now() - flash.at) / 1000;
    if (age < 0.9 && flash.made !== null) {
      g.save();
      g.globalAlpha = 1 - age / 0.9;
      g.font = `800 ${Math.round(46 * scale)}px Inter, system-ui, sans-serif`;
      g.textAlign = 'center'; g.fillStyle = flash.made ? '#22C55E' : '#EF4444';
      g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 8 * scale;
      g.fillText(flash.made ? 'TREFFER' : 'DANEBEN', tf.W / 2, tf.H * 0.42);
      g.restore();
    }
    // Zähler oben links
    const sm = summarize(shots);
    const pad = (showUi ? 64 : 12) * scale, bw = 210 * scale, bh = 74 * scale;
    const top = showUi ? (tf.safeTop || 12 * scale) : 12 * scale;
    g.fillStyle = 'rgba(10,14,13,0.78)';
    roundRect(g, pad, top, bw, bh, 14 * scale); g.fill();
    g.fillStyle = '#fff'; g.textAlign = 'left';
    g.font = `800 ${Math.round(30 * scale)}px Inter, system-ui, sans-serif`;
    g.fillText(`${sm.made}/${sm.att}`, pad + 12 * scale, top + 36 * scale);
    g.font = `700 ${Math.round(22 * scale)}px Inter, system-ui, sans-serif`;
    g.fillStyle = '#6EE7B7';
    g.textAlign = 'right'; g.fillText(`${sm.pct} %`, pad + bw - 12 * scale, top + 34 * scale);
    // letzte 10 Würfe als Punkte
    const last = shots.slice(-10);
    g.textAlign = 'left';
    last.forEach((s, i) => { g.fillStyle = s.made ? '#22C55E' : '#EF4444'; g.beginPath(); g.arc(pad + 18 * scale + i * 18 * scale, top + 56 * scale, 6 * scale, 0, 7); g.fill(); });
    if (sm.streak >= 3) { g.fillStyle = '#FACC15'; g.font = `700 ${Math.round(12 * scale)}px Inter, system-ui, sans-serif`; g.textAlign = 'right'; g.fillText(`🔥 ${sm.streak} in Folge`, pad + bw - 10 * scale, top + 61 * scale); }
    if (S.zone !== 'Frei') { g.fillStyle = 'rgba(255,255,255,0.7)'; g.font = `600 ${Math.round(12 * scale)}px Inter, system-ui, sans-serif`; g.textAlign = 'left'; g.fillText(S.zone, pad + 4 * scale, top + bh + 16 * scale); }
  }
  function roundRect(g, x, y, w, hh, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + hh, r); g.arcTo(x + w, y + hh, x, y + hh, r); g.arcTo(x, y + hh, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

  function paint() {
    const r = board.getBoundingClientRect(), dpr = Math.min(3, window.devicePixelRatio || 1);
    const W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
    if (board.width !== W || board.height !== H) { board.width = W; board.height = H; }
    bctx.clearRect(0, 0, W, H);
    const f = fit();
    const safeTop = (safeProbe.offsetHeight || 0) + 10;
    drawOverlay(bctx, { s: f.s * dpr, ox: f.ox * dpr, oy: f.oy * dpr, W, H, safeTop: safeTop * dpr }, dpr, true);
    if (placing && video.videoWidth) {
      bctx.fillStyle = 'rgba(0,0,0,0.25)'; bctx.fillRect(0, 0, W, H);
    }
    // KI-Status
    aiChip.textContent = visionState === 'an' ? `KI an · ${fps || '–'} B/s` : visionState === 'lädt' ? aiChip.textContent : visionState === 'fehler' ? 'KI-Fehler (nur ✓/✗)' : 'KI aus';
    aiChip.classList.toggle('on', visionState === 'an');
    if (rec) recPill.querySelector('.txt').textContent = `Aufnahme ${fmtTime(recTime())}`;
  }

  // ---------- Aufnahme mit Einblendung (Skelett, Bahn, Zähler) ----------
  let rec = null;
  const recTime = () => (rec ? (performance.now() - rec.t0) / 1000 : null);
  const recBtn = h('button', { class: 'rec-btn', 'aria-label': 'Aufnahme starten/stoppen', onClick: () => (rec ? stopRec() : startRec()) }, h('span', { class: 'rec-core' }));
  function pickMime() {
    const list = ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    return list.find((m) => window.MediaRecorder?.isTypeSupported?.(m)) || '';
  }
  function startRec() {
    if (!stream) return toast('Erst die Kamera starten.', 'err');
    if (!window.MediaRecorder) return toast('Dieser Browser kann nicht aufnehmen.', 'err');
    const vw = video.videoWidth || 1280, vh = video.videoHeight || 720;
    const k = Math.min(1, 1280 / Math.max(vw, vh));
    const canvas = h('canvas'); canvas.width = Math.round((vw * k) / 2) * 2; canvas.height = Math.round((vh * k) / 2) * 2;
    const g = canvas.getContext('2d');
    let raf2 = 0;
    const draw = () => {
      g.drawImage(video, 0, 0, canvas.width, canvas.height);
      drawOverlay(g, { s: canvas.width / vw, ox: 0, oy: 0, W: canvas.width, H: canvas.height }, canvas.width / 720, false);
      raf2 = requestAnimationFrame(draw);
    };
    draw();
    const out = canvas.captureStream(30);
    const mime = pickMime();
    const recorder = new MediaRecorder(out, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 5e6 });
    const chunks = [];
    recorder.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
    recorder.onstop = () => finishRec(chunks, recorder.mimeType || mime || 'video/mp4');
    recorder.start(1000);
    rec = { recorder, t0: performance.now(), raf: () => raf2 };
    recPill.hidden = false; recBtn.classList.add('on');
  }
  function stopRec() {
    if (!rec) return;
    cancelAnimationFrame(rec.raf());
    rec.recorder.stop();
    recPill.hidden = true; recBtn.classList.remove('on');
  }
  function finishRec(chunks, mime) {
    const dur = recTime();
    rec = null;
    const ext = mime.includes('mp4') ? 'mp4' : 'webm';
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    const name = `Wurftraining_${(game.heim || 'Spieler').replace(/\W+/g, '_')}_${stamp}.${ext}`;
    const file = new File(chunks, name, { type: mime.split(';')[0] });
    openSheet('rec', h('div', { class: 'stack' },
      h('h2', {}, 'Aufnahme fertig'),
      h('p', { class: 'muted' }, `${fmtTime(dur)} · ${(file.size / 1e6).toFixed(1)} MB · mit Skelett, Ballbahn und Zähler`),
      h('p', { class: 'small dim' }, 'Das Video liegt nur auf diesem Gerät. Sichere es jetzt – nach dem Schließen der Seite ist es weg.'),
      navigator.canShare?.({ files: [file] })
        ? h('button', { class: 'btn primary', onClick: async () => { try { await navigator.share({ files: [file], title: name }); } catch { /* abgebrochen */ } } }, 'In Fotos / Dateien sichern')
        : null,
      h('button', { class: 'btn', onClick: () => { const a = h('a', { href: URL.createObjectURL(file), download: name }); document.body.append(a); a.click(); a.remove(); } }, 'Herunterladen'),
      h('button', { class: 'btn ghost', onClick: closeSheet }, 'Weiter werfen')));
  }

  // ---------- Bottom-Sheets ----------
  let sheetOpen = null;
  const sheetWrap = h('div', { class: 'lv-sheet-wrap', hidden: true, onClick: (e) => { if (e.target === sheetWrap) closeSheet(); } });
  const sheet = h('div', { class: 'lv-sheet' });
  sheetWrap.append(sheet);
  function openSheet(kind, content) { sheetOpen = kind; clear(sheet).append(content); sheetWrap.hidden = false; }
  function closeSheet() { sheetWrap.hidden = true; sheetOpen = null; clear(sheet); paint(); }

  function fmtForm(v, unit = '°') { return typeof v === 'number' ? `${v}${unit}` : '–'; }
  function renderStats() {
    const sm = summarize(shots);
    const zoneRows = Object.entries(sm.zones).map(([z, v]) => h('tr', {}, h('td', {}, z), h('td', { class: 'num' }, `${v.made}/${v.att}`), h('td', { class: 'num' }, `${Math.round((v.made / v.att) * 100)} %`)));
    const formRow = (label, k, tip) => h('tr', {}, h('td', {}, label, tip ? h('div', { class: 'small dim' }, tip) : null), h('td', { class: 'num' }, fmtForm(sm.form[k].treffer)), h('td', { class: 'num' }, fmtForm(sm.form[k].fehl)));
    const list = h('div', { class: 'wurf-list' }, ...shots.slice().reverse().map((s) => {
      const i = shots.indexOf(s);
      return h('div', { class: `wurf-row${s.made ? ' made' : ' miss'}` },
        h('span', { class: 'num dim' }, `#${s.n}`),
        h('button', { class: `wurf-tag ${s.made ? 'made' : 'miss'}`, 'aria-label': 'Treffer/Fehlwurf umdrehen', onClick: () => { s.made = !s.made; s.korrigiert = true; save(); renderStats(); paint(); } }, s.made ? '✓ Treffer' : '✗ Fehlwurf'),
        h('span', { class: 'small' }, s.zone || 'Frei'),
        h('span', { class: 'small dim' }, s.auto ? (s.conf === 'unsicher' && !s.korrigiert ? 'KI ⚠ unsicher' : 'KI') : 'Hand'),
        s.form?.elbow ? h('span', { class: 'small dim' }, `Ellb. ${s.form.elbow}° · Abw. ${fmtForm(s.form.angle)}`) : null,
        h('span', { class: 'spacer' }),
        isVideo() && typeof s.t === 'number' ? h('button', { class: 'btn sm ghost', onClick: () => { video.currentTime = Math.max(0, (s.form?.tRelease ?? s.t) - 1.5); video.play(); closeSheet(); } }, '▶') : null,
        h('button', { class: 'btn sm ghost danger', 'aria-label': `Wurf ${s.n} löschen`, onClick: () => { shots.splice(i, 1); shots.forEach((x, j) => { x.n = j + 1; }); save(); renderStats(); paint(); } }, '✕'));
    }));
    openSheet('stats', h('div', { class: 'stack' },
      h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h2', {}, `🏀 ${game.heim || 'Wurftraining'}`), h('button', { class: 'btn sm ghost', onClick: closeSheet }, 'Schließen')),
      h('div', { class: 'wurf-big' },
        h('div', {}, h('div', { class: 'num wurf-big-n' }, `${sm.made}/${sm.att}`), h('div', { class: 'small dim' }, 'Treffer')),
        h('div', {}, h('div', { class: 'num wurf-big-n accent' }, `${sm.pct} %`), h('div', { class: 'small dim' }, 'Quote')),
        h('div', {}, h('div', { class: 'num wurf-big-n' }, String(sm.best)), h('div', { class: 'small dim' }, 'beste Serie'))),
      zoneRows.length ? h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, h('th', {}, 'Position'), h('th', {}, 'Treffer'), h('th', {}, 'Quote'))), h('tbody', {}, ...zoneRows)) : null,
      h('h3', {}, 'Wurfform (KI-Skelett)'),
      S.skelett ? h('table', { class: 'tbl' },
        h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'bei Treffern'), h('th', {}, 'bei Fehlwürfen'))),
        h('tbody', {},
          formRow('Ellbogen beim Abwurf', 'elbow', '180° = Arm ganz gestreckt'),
          formRow('Tiefste Kniebeuge', 'knee', 'kleiner = tiefer gebeugt'),
          formRow('Abwurfwinkel des Balls', 'angle', 'nur bei Kamera seitlich zum Wurf genau; Richtwert ca. 45–55°'))) : h('p', { class: 'small dim' }, 'Skelett ist aus (Einstellungen).'),
      h('p', { class: 'small dim' }, 'Wichtig ist der Unterschied zwischen Treffern und Fehlwürfen: Da steckt dein Fehler. Die Werte sind Schätzungen aus einem Handyvideo.'),
      h('h3', {}, `Alle Würfe (${shots.length})`),
      shots.length ? list : h('p', { class: 'small dim' }, 'Noch keine Würfe.'),
      h('div', { class: 'row' },
        h('button', { class: 'btn sm', onClick: exportCsv }, 'Als CSV (Excel)'),
        shots.length ? h('button', { class: 'btn sm ghost danger', onClick: () => { if (confirm('Alle Würfe dieser Einheit löschen?')) { shots.length = 0; save(); renderStats(); paint(); } } }, 'Alle löschen') : null)));
  }
  function exportCsv() {
    const rows = [['Nr', 'Treffer', 'Position', 'Erkannt', 'Unsicher', 'Videozeit', 'Uhrzeit', 'Ellbogen', 'Knie', 'Abwurfwinkel']];
    for (const s of shots) rows.push([s.n, s.made ? 1 : 0, s.zone || 'Frei', s.auto ? 'KI' : 'Hand', s.conf === 'unsicher' && !s.korrigiert ? 1 : 0, typeof s.t === 'number' ? s.t.toFixed(1) : '', s.ts || '', s.form?.elbow ?? '', s.form?.knee ?? '', s.form?.angle ?? '']);
    download(`Wurftraining_${(game.heim || 'Spieler').replace(/\W+/g, '_')}_${game.datum || ''}.csv`, '﻿' + rows.map((r) => r.map(csvCell).join(';')).join('\n'), 'text/csv');
  }

  function openSettings() {
    const sw = (label, key, after) => h('label', { class: 'set-row' }, h('span', {}, label), h('span', { class: 'spacer' }),
      h('input', { type: 'checkbox', checked: S[key], onChange: (e) => { S[key] = e.target.checked; save(); after?.(); paint(); } }));
    const tol = h('input', { type: 'range', min: 40, max: 75, value: Math.round(S.toleranz * 100), onInput: (e) => { S.toleranz = Number(e.target.value) / 100; tolLabel.textContent = toleranzText(); save(); } });
    const toleranzText = () => (S.toleranz < 0.5 ? 'streng' : S.toleranz > 0.62 ? 'großzügig' : 'normal');
    const tolLabel = h('span', { class: 'small dim' }, toleranzText());
    openSheet('settings', h('div', { class: 'stack' },
      h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h2', {}, 'Einstellungen'), h('button', { class: 'btn sm ghost', onClick: closeSheet }, 'Schließen')),
      h('div', { class: 'small dim' }, visionState === 'an' ? `KI läuft auf deinem Gerät (${fps || '–'} Bilder/s).` : visionState === 'fehler' ? `KI-Fehler: ${visionErr}` : 'KI wird geladen …'),
      h('button', { class: 'set-row', onClick: () => { closeSheet(); placing = true; setHint('Tippe im Bild auf die Mitte des Rings.'); paint(); } }, h('span', {}, '🎯 Korb neu setzen'), h('span', { class: 'spacer' }), '›'),
      h('button', { class: 'set-row', onClick: () => { closeSheet(); showRimSize(); } }, h('span', {}, '↔ Ringbreite anpassen'), h('span', { class: 'spacer' }), '›'),
      h('div', { class: 'set-row' }, h('span', {}, 'Treffer-Toleranz'), h('span', { class: 'spacer' }), tolLabel), tol,
      sw('Skelett / Wurfform messen', 'skelett', () => reloadVision()),
      sw('Genauere Ball-Erkennung (langsamer, 12 MB)', 'genau', () => reloadVision()),
      sw('Ton bei Treffer/Fehlwurf', 'sound'),
      h('div', { class: 'set-row' }, h('span', {}, 'Quelle'), h('span', { class: 'spacer' }),
        h('button', { class: 'btn sm', onClick: () => { closeSheet(); S.source = 'kamera'; save(); applySource(); } }, 'Kamera'),
        h('button', { class: 'btn sm', onClick: () => { closeSheet(); fileInput.click(); } }, 'Video')),
      h('label', { class: 'field' }, h('span', {}, 'Spieler'), h('input', { type: 'text', value: game.heim || '', onChange: (e) => { const v = e.target.value.trim() || 'Ich'; const patch = { heim: v }; Object.assign(game, patch); store.db.update(game.id, patch, game).catch(() => {}); } })),
      h('p', { class: 'small dim' }, 'Tipps: Kamera seitlich oder schräg hinter dem Werfer, Korb und Werfer im Bild, Handy fest (Stativ). Gutes Licht hilft der KI. Für Freiwürfe/Positionen oben die Position wählen.')));
  }

  // ---------- Positions-Leiste ----------
  const zoneBar = h('div', { class: 'wurf-zones', role: 'tablist', 'aria-label': 'Wurfposition' });
  function renderZones() {
    clear(zoneBar);
    for (const z of ZONES) zoneBar.append(h('button', { 'aria-pressed': String(S.zone === z), onClick: () => { S.zone = z; save(); renderZones(); paint(); } }, z));
  }

  // ---------- Bedienung ----------
  const exitBtn = h('button', { class: 'lv-btn exit', 'aria-label': 'Zurück zum Spielerprofil', html: ico.back, onClick: () => leave() });
  const madeBtn = h('button', { class: 'wurf-btn made', 'aria-label': 'Treffer von Hand', onClick: () => addShot(true, false) }, '✓');
  const missBtn = h('button', { class: 'wurf-btn miss', 'aria-label': 'Fehlwurf von Hand', onClick: () => addShot(false, false) }, '✗');
  const undoBtn = h('button', { class: 'lv-btn sm', 'aria-label': 'Letzten Wurf entfernen', html: ico.undo, onClick: undo });
  const side = h('div', { class: 'wurf-side' }, undoBtn,
    h('button', { class: 'lv-btn sm', 'aria-label': 'Auswertung', html: ico.stats, onClick: renderStats }),
    h('button', { class: 'lv-btn sm', 'aria-label': 'Einstellungen', html: ico.gear, onClick: openSettings }),
    h('button', { class: 'lv-btn sm', 'aria-label': 'Korb setzen', html: ico.hoop, onClick: () => { placing = true; setHint('Tippe im Bild auf die Mitte des Rings.'); paint(); } }),
    h('button', { class: 'lv-btn sm', 'aria-label': 'Kamera wechseln', html: ico.flip, onClick: () => { S.camera = S.camera === 'environment' ? 'user' : 'environment'; save(); if (!isVideo()) startCamera(); } }));
  const manual = h('div', { class: 'wurf-manual' }, missBtn, madeBtn);
  const safeProbe = h('div', { class: 'wurf-safe' });

  const el = h('div', { class: 'live wurf' },
    video, board, safeProbe, recPill, aiChip, exitBtn, hint, side, zoneBar, rimPanel, manual,
    h('div', { class: 'lv-bottom' }, recBtn, vBar), startBox, fileInput, sheetWrap);
  root.append(el);
  document.body.classList.add('live-open');
  renderZones();

  // ---------- Schleife ----------
  let raf = 0, wake = null, busy = false;
  function loop() {
    if (!busy) {
      busy = true;
      try { detectFrame(); } catch (err) { console.error(err); }
      busy = false;
    }
    paint();
    raf = requestAnimationFrame(loop);
  }

  const onResize = () => paint();
  window.addEventListener('resize', onResize);
  const onKey = (e) => {
    if (e.target.closest?.('input,select,textarea')) return;
    if (e.key === 't' || e.key === 'ArrowUp') addShot(true, false);
    else if (e.key === 'f' || e.key === 'ArrowDown') addShot(false, false);
    else if ((e.ctrlKey || e.metaKey) && e.key === 'z') undo();
    else if (e.key === ' ' && isVideo()) { e.preventDefault(); video.paused ? video.play() : video.pause(); }
  };
  window.addEventListener('keydown', onKey);
  const onVis = () => { if (document.visibilityState === 'hidden') flush(); };
  document.addEventListener('visibilitychange', onVis);

  if (stored.settings) applySource();   // Einheit läuft schon: gleiche Quelle wie zuletzt
  else { startBox.hidden = false; vBar.hidden = true; recBtn.hidden = true; ensureVision(); }
  if (S.source === 'kamera') { try { wake = await navigator.wakeLock?.request('screen'); } catch { /* egal */ } }
  raf = requestAnimationFrame(loop);

  function leave() {
    if (rec && !confirm('Die Aufnahme läuft noch. Wirklich verlassen? Das Video geht verloren.')) return;
    location.hash = `#/spieler/${encodeURIComponent((game.heim || 'Ich').trim())}`;
  }

  return {
    destroy() {
      cancelAnimationFrame(raf);
      if (rec) { try { rec.recorder.stop(); } catch { /* egal */ } }
      flush();
      stopCamera();
      try { vision?.close(); } catch { /* egal */ }
      try { actx?.close(); } catch { /* egal */ }
      wake?.release?.().catch?.(() => {});
      video.pause(); video.removeAttribute('src'); video.srcObject = null;
      if (url) URL.revokeObjectURL(url);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onVis);
      document.body.classList.remove('live-open');
    },
  };
}
