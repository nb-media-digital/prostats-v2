// Wurftraining mit KI-Wurftracker – fürs Handy gebaut.
//  Handy aufs Stativ (Korb im Bild), einmal den Ring antippen, werfen. Die KI im Browser erkennt den Ball,
//  verfolgt die Flugbahn und zählt Treffer/Fehlwurf. Dazu das Skelett (Körperpunkte) für die Wurfform:
//  Ellbogen beim Abwurf, Kniebeuge, Abwurfwinkel. Geht auch mit einem fertigen Video vom Gerät.
//  Nichts wird hochgeladen; gespeichert werden nur die Würfe (calibration.wurf).
//  Die KI schlägt vor, du bestätigst: jeder Wurf lässt sich umdrehen oder löschen, ✓/✗ geht immer von Hand.
import * as store from '../store.js';
import { h, clear, toast, fmtTime, download, csvCell, videoHinweis, VIDEO_HINWEIS } from '../ui/dom.js';
import { fileCache } from '../core/files.js';
import { loadVision } from '../core/vision.js';
import { ShotTracker, pickBall, summarize, POSE as POSE_I } from '../core/shotlogic.js';
import { findBallBlobs, estimateShift } from '../core/motionball.js';
import { findRim, findHoop, netMotion, netBox, patchOf, trackPatch } from '../core/rimfind.js';
import { shotDistance, bodyPx, zoneFromDist, LENSES } from '../core/shotgeo.js';

export const ZONES = ['Auto', 'Frei', 'Korbleger', 'Freiwurf', 'Mitteldistanz', 'Ecke links', 'Ecke rechts', 'Dreier'];
const DEFAULT_SETTINGS = { source: 'kamera', camera: 'environment', zone: 'Auto', genau: false, skelett: true, skelettGenau: false, sound: true, toleranz: 0.55, rim: null, board: null, aufnahme: true, groesse: 1.75, linse: 'haupt', folgen: true };
const KIND = { swish: 'Swish', ring: 'Ring rein', 'ring-raus': 'Ring raus', vorbei: 'vorbei', airball: 'Airball' };
const de1 = (v) => (typeof v === 'number' ? v.toFixed(1).replace('.', ',') : '–');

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
  const flash = { made: null, at: 0, kind: null, side: null, dist: null };
  function nowT() { return isVideo() ? video.currentTime : (rec ? recTime() : null); }
  function addShot(made, auto, extra = {}) {
    const zone = S.zone === 'Auto' ? (zoneFromDist(extra.dist) || 'Frei') : S.zone;
    const s = { n: shots.length + 1, made, auto, zone, t: nowT(), ts: new Date().toISOString(), ...extra };
    shots.push(s);
    flash.made = made; flash.at = performance.now(); flash.kind = extra.kind || null; flash.side = extra.side || null; flash.dist = extra.dist ?? null;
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
    if (!S.rim) startPlacing();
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
  // Beim Start den Korb von selbst suchen (Brett, Ring, Netz – braucht keine KI-Modelle).
  // Bis zu 3 Versuche (Kamera braucht kurz für die Belichtung). Klappt es nicht, bleibt das Antippen.
  let autoTries = 0;
  function tryAuto() {
    if (S.rim || autoTries >= 3) return;
    autoTries++;
    setTimeout(() => { if (S.rim || placing !== 'left' || leftPt) return; autoFind(true); if (!S.rim) tryAuto(); }, autoTries === 1 ? 700 : 2000);
  }
  video.addEventListener('loadeddata', () => { autoTries = 0; tryAuto(); });
  video.addEventListener('seeked', () => { tracker.reset(); tracker.trail.length = 0; tracker.poses.length = 0; prevSmall = null; });

  // ---------- KI ----------
  let vision = null, visionState = 'aus', visionErr = '';
  const tracker = new ShotTracker(null, { inside: S.toleranz });
  async function ensureVision() {
    if (vision || visionState === 'lädt') return;
    visionState = 'lädt'; paint();
    try {
      vision = await loadVision({ genau: S.genau, mitSkelett: S.skelett, skelettGenau: S.skelettGenau, onStep: (t) => { aiChip.textContent = t; } });
      visionState = 'an';
      if (!S.rim) { startPlacing(); tryAuto(); }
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
    const w = S.rim.w * video.videoWidth;
    return { cx: S.rim.cx * video.videoWidth, cy: S.rim.cy * video.videoHeight, w, h: (S.rim.h ?? 0.25) * w };
  };

  // ---------- Ring setzen: linken und rechten Ringrand antippen (mit Lupe), oder automatisch suchen ----------
  // placing: '' (fertig) | 'left' | 'right'
  let placing = S.rim ? '' : 'left', leftPt = null;
  const loupe = h('canvas', { class: 'wurf-loupe', width: 220, height: 220, hidden: true });
  const lctx = loupe.getContext('2d');
  function startPlacing() { placing = 'left'; leftPt = null; rimPanel.hidden = true; el.classList.add('placing'); setHint('Ring setzen: Tippe genau auf den LINKEN Rand des Rings (halten = Lupe).'); paint(); }
  const toVideo = (e) => {
    const f = fit(), r = board.getBoundingClientRect();
    return { x: (e.clientX - r.left - f.ox) / f.s, y: (e.clientY - r.top - f.oy) / f.s, sx: e.clientX - r.left, sy: e.clientY - r.top, f };
  };
  function showLoupe(p) {
    if (!video.videoWidth) return;
    const Z = 3, L = 220, src = L / Z / fit().s;    // Ausschnitt in Videopixeln
    lctx.clearRect(0, 0, L, L);
    lctx.save(); lctx.beginPath(); lctx.arc(L / 2, L / 2, L / 2 - 2, 0, 7); lctx.clip();
    lctx.drawImage(video, p.x - src / 2, p.y - src / 2, src, src, 0, 0, L, L);
    lctx.restore();
    lctx.strokeStyle = '#ECEDEF'; lctx.lineWidth = 2; lctx.beginPath(); lctx.arc(L / 2, L / 2, L / 2 - 2, 0, 7); lctx.stroke();
    lctx.strokeStyle = '#FACC15'; lctx.lineWidth = 1.5;
    lctx.beginPath(); lctx.moveTo(L / 2 - 16, L / 2); lctx.lineTo(L / 2 + 16, L / 2); lctx.moveTo(L / 2, L / 2 - 16); lctx.lineTo(L / 2, L / 2 + 16); lctx.stroke();
    const r = board.getBoundingClientRect();
    loupe.style.left = `${Math.max(4, Math.min(r.width - L - 4, p.sx - L / 2))}px`;
    loupe.style.top = `${p.sy - L - 40 > 4 ? p.sy - L - 40 : p.sy + 40}px`;
    loupe.hidden = false;
  }
  board.style.pointerEvents = 'auto';
  board.style.touchAction = 'none';
  board.addEventListener('pointerdown', (e) => { if (!placing || !video.videoWidth) return; board.setPointerCapture?.(e.pointerId); showLoupe(toVideo(e)); });
  board.addEventListener('pointermove', (e) => { if (!placing || loupe.hidden) return; showLoupe(toVideo(e)); });
  board.addEventListener('pointerup', (e) => {
    if (!placing || !video.videoWidth) return;
    loupe.hidden = true;
    const p = toVideo(e);
    if (p.x < 0 || p.y < 0 || p.x > p.f.vw || p.y > p.f.vh) return;
    if (placing === 'left') { leftPt = p; placing = 'right'; setHint('Jetzt genau auf den RECHTEN Rand des Rings tippen.'); paint(); return; }
    const vw = p.f.vw, vh = p.f.vh;
    const w = Math.abs(p.x - leftPt.x);
    if (w < vw * 0.01) { toast('Die beiden Punkte liegen zu nah beieinander – bitte linken und rechten Ringrand antippen.', 'err'); startPlacing(); return; }
    let rim = { cx: (p.x + leftPt.x) / 2, cy: (p.y + leftPt.y) / 2, w, h: S.rim?.h ? S.rim.h * w : 0.25 * w };
    // Nachschärfen über das Bild (nur kleine Korrektur, die Antipp-Punkte bleiben maßgeblich)
    const fr = grabSmall(480);
    if (fr) {
      const k = fr.k;
      const found = findRim(fr.px, fr.w, fr.h, { seed: { x: rim.cx * k, y: rim.cy * k }, expW: rim.w * k, minScore: 0.55 });
      if (found && Math.abs(found.cx / k - rim.cx) < rim.w * 0.2 && Math.abs(found.w / k / rim.w - 1) < 0.3) rim = { cx: rim.cx, cy: found.cy / k, w: (rim.w + found.w / k) / 2, h: found.h / k };
    }
    setRim(rim, vw, vh);
    placing = ''; setHint(''); el.classList.remove('placing');
    showRimSize();
    paint();
  });
  function setRim(rim, vw = video.videoWidth, vh = video.videoHeight) {
    S.rim = { cx: rim.cx / vw, cy: rim.cy / vh, w: rim.w / vw, h: Math.max(0.05, Math.min(0.9, rim.h / rim.w)) };
    S.board = null; refPatch = null; save();
  }
  /** Aktuelles Videobild verkleinert (max. Kantenlänge L) als Pixel. */
  const grabC = h('canvas'), grabX = grabC.getContext('2d', { willReadFrequently: true });
  function grabSmall(L) {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw || video.readyState < 2) return null;
    const k = Math.min(1, L / Math.max(vw, vh)), w = Math.round(vw * k), hh = Math.round(vh * k);
    if (grabC.width !== w || grabC.height !== hh) { grabC.width = w; grabC.height = hh; }
    grabX.drawImage(video, 0, 0, w, hh);
    return { px: grabX.getImageData(0, 0, w, hh).data, w, h: hh, k };
  }
  /** Korb automatisch suchen: Brett (weiße Linien), Ring (Farbe + Form) und Netz darunter.
   *  quiet: beim Start nur übernehmen, wenn sicher – sonst bleibt das Antippen. */
  function autoFind(quiet = false) {
    const fr = grabSmall(480);
    if (!fr) { if (!quiet) toast('Noch kein Bild – Kamera oder Video starten.', 'err'); return; }
    const hoop = findHoop(fr.px, fr.w, fr.h);
    const r = hoop?.rim;
    const sure = !!r && (hoop.board ? hoop.score >= 0.6 : r.score >= (quiet ? 0.85 : 0.7));
    if (!sure) {
      if (!quiet) toast('Korb nicht sicher gefunden (schräge Ansicht von unten, Gegenlicht oder rote Wand dahinter?). Bitte linken und rechten Ringrand antippen.', 'info');
      return;
    }
    const k = fr.k, vw = video.videoWidth, vh = video.videoHeight;
    setRim({ cx: r.cx / k, cy: r.cy / k, w: r.w / k, h: r.h / k });
    const b = hoop.board;
    if (b) { S.board = { x0: b.x0 / k / vw, y0: b.y0 / k / vh, x1: b.x1 / k / vw, y1: b.y1 / k / vh }; save(); }
    placing = ''; setHint(''); el.classList.remove('placing');
    showRimSize(`KI hat ${b ? 'Brett, Ring und Netz' : 'Ring und Netz'} gefunden. Liegt die weiße Ellipse genau auf dem Ring? Sonst „Neu antippen“.`);
    paint();
  }
  const rimSize = h('input', { type: 'range', min: 10, max: 300, value: 60, 'aria-label': 'Ringbreite' });
  const rimTilt = h('input', { type: 'range', min: 5, max: 90, value: 25, 'aria-label': 'Höhe der Ellipse' });
  const rimMsg = h('div', { class: 'small' }, '');
  const rimPanel = h('div', { class: 'wurf-rim', hidden: true },
    rimMsg,
    h('label', { class: 'small dim' }, 'Breite', rimSize),
    h('label', { class: 'small dim' }, 'Höhe der Ellipse (von unten/oben gesehen)', rimTilt),
    h('div', { class: 'row' },
      h('button', { class: 'btn sm', onClick: () => startPlacing() }, 'Neu antippen'),
      h('button', { class: 'btn sm', onClick: () => autoFind(false) }, 'Automatisch suchen'),
      h('button', { class: 'btn sm primary', onClick: () => { rimPanel.hidden = true; refPatch = null; checkSetup(); toast('Los geht’s – einfach werfen.', 'ok'); } }, 'Fertig')));
  rimSize.addEventListener('input', () => { if (S.rim) { S.rim.w = Number(rimSize.value) / 1000; refPatch = null; save(); paint(); } });
  rimTilt.addEventListener('input', () => { if (S.rim) { S.rim.h = Number(rimTilt.value) / 100; save(); paint(); } });
  function showRimSize(msg = 'Weiße Ellipse genau auf den Ring legen, das Netz soll im gestrichelten Rahmen hängen.') {
    rimMsg.textContent = msg;
    rimSize.value = String(Math.round((S.rim?.w || 0.06) * 1000));
    rimTilt.value = String(Math.round((S.rim?.h ?? 0.25) * 100));
    rimPanel.hidden = false;
  }
  /** Aufbau prüfen und Tipps geben. */
  function checkSetup() {
    if (!S.rim) return;
    if (S.rim.cy < 0.16) toast('Der Ring ist sehr weit oben im Bild. Würfe, die oben rausfliegen, werden trotzdem erkannt – noch besser: Handy etwas höher stellen oder weniger kippen, damit über dem Ring Platz ist.', 'info');
    else if (S.rim.w < 0.025) toast('Der Ring ist sehr klein im Bild. Näher heran oder Tele/Zoom nutzen – dann erkennt die KI Ball und Netz besser.', 'info');
  }

  // Ring folgt der Kamera (Stativ verrutscht, Handy wird angetippt): Bildmuster rund um den Ring wiederfinden
  let refPatch = null, refAt = null, trackN = 0;
  function followRim() {
    if (!S.folgen || !S.rim || placing || !rimPanel.hidden) return;
    const fr = grabSmall(360);
    if (!fr) return;
    const rim = rimPx(); if (!rim) return;
    const k = fr.k, box = { x0: (rim.cx - rim.w * 1.2) * k, x1: (rim.cx + rim.w * 1.2) * k, y0: (rim.cy - rim.w * 0.9) * k, y1: (rim.cy + rim.w * 1.1) * k };
    if (!refPatch) { refPatch = patchOf(fr.px, fr.w, fr.h, box); refAt = { cx: rim.cx, cy: rim.cy }; return; }
    const tr = trackPatch(refPatch, fr.px, fr.w, fr.h, Math.max(4, Math.round(rim.w * k * 0.8)));
    if (!tr || tr.conf < 0.2 || tr.err > 22) return;
    const nx = refAt.cx + tr.dx / k, ny = refAt.cy + tr.dy / k;
    if (Math.hypot(nx - rim.cx, ny - rim.cy) < 1.5) return;
    const dx = (nx - rim.cx) / video.videoWidth, dy = (ny - rim.cy) / video.videoHeight;
    S.rim.cx = nx / video.videoWidth; S.rim.cy = ny / video.videoHeight;
    if (S.board) { S.board = { x0: S.board.x0 + dx, x1: S.board.x1 + dx, y0: S.board.y0 + dy, y1: S.board.y1 + dy }; }
    save();
  }

  function setHint(t) { hint.textContent = t; hint.hidden = !t; }

  // Bildausschnitte für die KI
  const cropC = h('canvas'), fullC = h('canvas'), smallC = h('canvas');
  const cropX = cropC.getContext('2d'), fullX = fullC.getContext('2d'), smallX = smallC.getContext('2d', { willReadFrequently: true });
  const SMALL = 192;
  smallC.width = SMALL; smallC.height = SMALL;
  let prevSmall = null, prevCropKey = '';
  let frameNo = 0, lastPose = null, lastDets = [], lastBall = null, fps = 0, fpsT = performance.now(), fpsN = 0, lastVT = -1;

  // Mehrere Spieler im Bild: Werfer = wer den Ball in der Hand hat, sonst wer es zuletzt war, sonst der Größte im Bild
  let otherPoses = [], shooterAt = null;
  const visP = (p) => p && (p.v ?? 1) > 0.4;
  const hipOf = (lm) => ({ x: (lm[POSE_I.lHip].x + lm[POSE_I.rHip].x) / 2, y: (lm[POSE_I.lHip].y + lm[POSE_I.rHip].y) / 2 });
  const sizeOf = (lm) => Math.abs(lm[0].y - (lm[POSE_I.lAnkle].y + lm[POSE_I.rAnkle].y) / 2) || 1;
  function pickShooter(all, t) {
    if (!all.length) return -1;
    let pick = -1;
    if (all.length === 1) pick = 0;
    const b = tracker.last();
    if (pick < 0 && b && t - b.t < 0.4) {
      let bd = Infinity;
      all.forEach((lm, i) => {
        for (const k of [POSE_I.lWrist, POSE_I.rWrist]) {
          if (!visP(lm[k])) continue;
          const d = Math.hypot(lm[k].x - b.x, lm[k].y - b.y) / sizeOf(lm);
          if (d < bd) { bd = d; pick = i; }
        }
      });
      if (bd > 0.35) pick = -1;
    }
    if (pick < 0 && shooterAt) {
      let bd = Infinity;
      all.forEach((lm, i) => { const c = hipOf(lm), d = Math.hypot(c.x - shooterAt.x, c.y - shooterAt.y); if (d < bd) { bd = d; pick = i; } });
    }
    if (pick < 0) { pick = 0; all.forEach((lm, i) => { if (sizeOf(lm) > sizeOf(all[pick])) pick = i; }); }
    shooterAt = hipOf(all[pick]);
    return pick;
  }
  // Ball-Tempo: Pixel pro Sekunde → Meter pro Sekunde über eine bekannte Größe in der Nähe
  // (am Korb: Ring 0,46 m, sonst: Körpergröße des Werfers). Nur die Bewegung quer zur Kamera ist sichtbar → Schätzung.
  let speedNow = null, speedT = 0;
  function ballSpeed(rim) {
    const l = tracker.last();
    if (!l || tracker.trail.length < 3) return null;
    const v = Math.hypot(l.vx, l.vy);
    const body = lastPose ? bodyPx(lastPose) : null;
    let mpp = null;
    if (rim && (!body || Math.hypot(l.x - rim.cx, l.y - rim.cy) < rim.w * 3)) mpp = 0.46 / rim.w;
    else if (body) mpp = (S.groesse || 1.75) / body.h;
    if (!mpp) return null;
    const kmh = v * mpp * 3.6;
    return kmh > 3 && kmh < 90 ? kmh : null;
  }
  /** Abwurf-Tempo eines Wurfs (km/h): Ballbahn kurz nach dem Abwurf, Maßstab über die Körpergröße des Werfers. */
  function releaseSpeed(ev) {
    const tr = ev.form?.tRelease;          // nur mit erkanntem Abwurf (Skelett) – sonst stimmt der Maßstab nicht
    if (typeof tr !== 'number') return null;
    const pts = tracker.trail.filter((p) => p.t >= tr && p.t <= tr + 0.3);
    if (pts.length < 3) return null;
    let best = null;
    for (const p of tracker.poses) if (!best || Math.abs(p.t - tr) < Math.abs(best.t - tr)) best = p;
    const body = best && Math.abs(best.t - tr) < 0.6 ? bodyPx(best.lm) : null;
    if (!body) return null;
    const a = pts[0], z = pts[pts.length - 1];
    const v = Math.hypot(z.x - a.x, z.y - a.y) / Math.max(1e-3, z.t - a.t);
    const kmh = v * ((S.groesse || 1.75) / body.h) * 3.6;
    return kmh > 5 && kmh < 80 ? Math.round(kmh) : null;
  }

  // Skelett glätten: kleine Zitterbewegungen raus, schnelle echte Bewegungen (Abwurf) bleiben
  let smooth = null, smoothT = 0;
  function smoothPose(lm, t, vh) {
    if (!lm) { if (t - smoothT > 0.5) smooth = null; return smooth; }
    if (!smooth || t - smoothT > 0.5) { smooth = lm.map((p) => ({ ...p })); smoothT = t; return smooth; }
    const dt = Math.max(1 / 60, t - smoothT); smoothT = t;
    smooth = lm.map((p, i) => {
      const q = smooth[i];
      const speed = Math.hypot(p.x - q.x, p.y - q.y) / dt / vh;      // Bildhöhen pro Sekunde
      const a = Math.max(0.3, Math.min(1, 0.3 + speed * 0.6));
      return { x: q.x + (p.x - q.x) * a, y: q.y + (p.y - q.y) * a, v: q.v * 0.5 + p.v * 0.5 };
    });
    return smooth;
  }
  /** Entfernung Werfer–Korb beim Abwurf (Meter, geschätzt). */
  function distanceFor(ev, rim, vw, vh) {
    if (!rim || !tracker.poses.length) return null;
    const tr = ev.form?.tRelease ?? ev.tStart;
    let best = null;
    for (const p of tracker.poses) if (!best || Math.abs(p.t - tr) < Math.abs(best.t - tr)) best = p;
    if (!best || Math.abs(best.t - tr) > 0.6) return null;
    const b = bodyPx(best.lm);
    if (!b) return null;
    const r = shotDistance({ rim, feet: b.feet, bodyH: b.h, W: vw, H: vh, heightM: S.groesse || 1.75, fov: LENSES[S.linse]?.fov || 70 });
    return r ? r.dist : null;
  }

  function detectFrame() {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vision || !vw || video.readyState < 2) return;
    if (isVideo() && video.paused) return;
    const t = isVideo() ? video.currentTime : performance.now() / 1000;
    if (isVideo()) { if (t === lastVT) return; if (t < lastVT || t - lastVT > 1) { tracker.reset(); tracker.trail.length = 0; tracker.poses.length = 0; prevSmall = null; } lastVT = t; }
    frameNo++;
    if (frameNo % 20 === 0) followRim();
    const rim = rimPx();
    tracker.setRim(rim);
    tracker.setFrame(vw, vh);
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
        // Netz-Bewegung (Treffer-Hinweis, auch wenn der Ball im Netz verdeckt ist)
        const nm = netMotion(px, prevSmall, SMALL, SMALL, { cx: (rim.cx - x0) / ks, cy: (rim.cy - y0) / ks, w: rim.w / ks, h: rim.h / ks }, shift);
        if (nm !== null) tracker.net(t, nm);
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
        const all = vision.poses(fullC, t * 1000).map((lm) => lm.map((p) => ({ x: p.x * vw, y: p.y * vh, v: p.v })));
        const sh = pickShooter(all, t);
        otherPoses = all.filter((_, i) => i !== sh);
        lastPose = smoothPose(sh >= 0 ? all[sh] : null, t, vh);
      }
    }
    lastDets = dets;
    const ball = pickBall(dets, tracker.last(), t, rim?.w || vw * 0.06);
    lastBall = ball;
    const ev = tracker.update(t, ball, S.skelett && frameNo % 2 === 0 ? lastPose : null);
    if (ball) {
      const s = ballSpeed(rim);
      if (s !== null) { speedNow = speedNow === null || t - speedT > 0.4 ? s : speedNow * 0.7 + s * 0.3; speedT = t; }
    } else if (t - speedT > 0.4) speedNow = null;
    if (ev) {
      const dist = distanceFor(ev, rim, vw, vh);
      const speed = releaseSpeed(ev);
      addShot(ev.made, true, { conf: ev.conf, form: { ...ev.form, entry: ev.entry }, kind: ev.kind, side: ev.side, apex: ev.apex, dist, speed, t: isVideo() ? ev.t : (rec ? recTime() : null) });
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
    const drawSkel = (lm, line, dot, lw, r) => {
      g.lineWidth = lw * scale; g.strokeStyle = line;
      g.beginPath();
      for (const [a, b] of vision.connections) {
        if (a < 11 || b < 11) continue;   // Gesicht weglassen
        const pa = lm[a], pb = lm[b];
        if ((pa.v ?? 1) < 0.4 || (pb.v ?? 1) < 0.4) continue;
        const [x1, y1] = P(pa.x, pa.y), [x2, y2] = P(pb.x, pb.y);
        g.moveTo(x1, y1); g.lineTo(x2, y2);
      }
      g.stroke();
      g.fillStyle = dot;
      for (let i = 11; i < 33; i++) { const p = lm[i]; if ((p.v ?? 1) < 0.4) continue; const [x, y] = P(p.x, p.y); g.beginPath(); g.arc(x, y, r * scale, 0, 7); g.fill(); }
    };
    if (S.skelett && vision) {
      for (const lm of otherPoses) drawSkel(lm, 'rgba(236,237,239,0.3)', 'rgba(236,237,239,0.4)', 2, 2.2);   // andere Spieler
      if (lastPose) drawSkel(lastPose, 'rgba(236,237,239,0.9)', '#fff', 3, 3.2);                            // Werfer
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
      const rr = Math.max(6 * scale, lastBall.r * tf.s);
      g.strokeStyle = '#FB923C'; g.lineWidth = 3 * scale;
      g.beginPath(); g.arc(x, y, rr, 0, 7); g.stroke();
      if (speedNow !== null) {   // Tempo neben dem Ball
        g.save();
        g.font = `700 ${Math.round(13 * scale)}px Inter, system-ui, sans-serif`;
        const txt = `${Math.round(speedNow)} km/h`, tw = g.measureText(txt).width;
        g.fillStyle = 'rgba(11,12,14,0.7)'; roundRect(g, x + rr + 6 * scale, y - 11 * scale, tw + 12 * scale, 20 * scale, 6 * scale); g.fill();
        g.fillStyle = '#FB923C'; g.textAlign = 'left'; g.fillText(txt, x + rr + 12 * scale, y + 4 * scale);
        g.restore();
      }
    }
    // Brett (von der KI gefunden)
    const setup = !rimPanel.hidden;
    const label = (txt, x, y) => {
      g.save(); g.font = `700 ${Math.round(12 * scale)}px Inter, system-ui, sans-serif`;
      const tw = g.measureText(txt).width;
      g.fillStyle = 'rgba(11,12,14,0.75)'; roundRect(g, x - tw / 2 - 6 * scale, y - 13 * scale, tw + 12 * scale, 18 * scale, 5 * scale); g.fill();
      g.fillStyle = '#ECEDEF'; g.textAlign = 'center'; g.fillText(txt, x, y); g.restore();
    };
    if (rim && S.board && video.videoWidth) {
      const vw = video.videoWidth, vh = video.videoHeight;
      const [bx0, by0] = P(S.board.x0 * vw, S.board.y0 * vh), [bx1, by1] = P(S.board.x1 * vw, S.board.y1 * vh);
      g.save(); g.setLineDash([8 * scale, 6 * scale]); g.lineWidth = 1.5 * scale;
      g.strokeStyle = setup ? 'rgba(236,237,239,0.8)' : 'rgba(236,237,239,0.25)';
      g.strokeRect(bx0, by0, bx1 - bx0, by1 - by0); g.restore();
      if (setup) label('Brett', (bx0 + bx1) / 2, by0 - 6 * scale);
    }
    // Ring
    if (rim) {
      const [x, y] = P(rim.cx, rim.cy);
      const age = (performance.now() - flash.at) / 1000;
      let col = tracker.phase === 'idle' ? 'rgba(236,237,239,0.95)' : '#FACC15';
      if (age < 0.9 && flash.made !== null) col = flash.made ? '#ECEDEF' : '#EF6F64';
      g.strokeStyle = col; g.lineWidth = 3 * scale;
      g.beginPath(); g.ellipse(x, y, (rim.w / 2) * tf.s, Math.max(2, (rim.h / 2) * tf.s), 0, 0, 7); g.stroke();
      // Netz-Rahmen (gestrichelt): dort muss das Netz hängen
      const nb = netBox(rim);
      const [nx0, ny0] = P(nb.x0, nb.y0), [nx1, ny1] = P(nb.x1, nb.y1);
      const net = tracker.state.net;
      g.save(); g.setLineDash([6 * scale, 5 * scale]); g.lineWidth = 1.5 * scale;
      g.strokeStyle = net?.spike ? 'rgba(250,204,21,0.95)' : 'rgba(236,237,239,0.55)';
      g.strokeRect(nx0, ny0, nx1 - nx0, ny1 - ny0); g.restore();
      if (setup) { label('Ring', x - (rim.w / 2) * tf.s - 26 * scale, y + 4 * scale); label('Netz', nx1 + 26 * scale, (ny0 + ny1) / 2 + 4 * scale); }
    }
    // Lupe beim Setzen: schon gesetzter linker Punkt
    if (placing === 'right' && leftPt) { const [x, y] = P(leftPt.x, leftPt.y); g.fillStyle = '#FACC15'; g.beginPath(); g.arc(x, y, 5 * scale, 0, 7); g.fill(); }
    // Treffer/Daneben groß einblenden
    const age = (performance.now() - flash.at) / 1000;
    if (age < 0.9 && flash.made !== null) {
      g.save();
      g.globalAlpha = 1 - age / 0.9;
      g.font = `800 ${Math.round(46 * scale)}px Inter, system-ui, sans-serif`;
      g.textAlign = 'center'; g.fillStyle = flash.made ? '#ECEDEF' : '#EF6F64';
      g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 8 * scale;
      g.fillText(flash.made ? 'TREFFER' : 'DANEBEN', tf.W / 2, tf.H * 0.42);
      const sub = [flash.kind && flash.kind !== 'vorbei' ? KIND[flash.kind] : null, !flash.made && flash.side ? `${flash.side} vorbei` : null, typeof flash.dist === 'number' ? `≈ ${de1(flash.dist)} m` : null].filter(Boolean).join(' · ');
      if (sub) { g.font = `700 ${Math.round(20 * scale)}px Inter, system-ui, sans-serif`; g.fillText(sub, tf.W / 2, tf.H * 0.42 + 34 * scale); }
      g.restore();
    }
    // Zähler oben links
    const sm = summarize(shots);
    const pad = (showUi ? 64 : 12) * scale, bw = 210 * scale, bh = 74 * scale;
    const top = showUi ? (tf.safeTop || 12 * scale) : 12 * scale;
    g.fillStyle = 'rgba(11,12,14,0.78)';
    roundRect(g, pad, top, bw, bh, 14 * scale); g.fill();
    g.fillStyle = '#fff'; g.textAlign = 'left';
    g.font = `800 ${Math.round(30 * scale)}px Inter, system-ui, sans-serif`;
    g.fillText(`${sm.made}/${sm.att}`, pad + 12 * scale, top + 36 * scale);
    g.font = `700 ${Math.round(22 * scale)}px Inter, system-ui, sans-serif`;
    g.fillStyle = '#ECEDEF';
    g.textAlign = 'right'; g.fillText(`${sm.pct} %`, pad + bw - 12 * scale, top + 34 * scale);
    // letzte 10 Würfe als Punkte
    const last = shots.slice(-10);
    g.textAlign = 'left';
    last.forEach((s, i) => { g.fillStyle = s.made ? '#ECEDEF' : '#EF6F64'; g.beginPath(); g.arc(pad + 18 * scale + i * 18 * scale, top + 56 * scale, 6 * scale, 0, 7); g.fill(); });
    if (sm.streak >= 3) { g.fillStyle = '#FACC15'; g.font = `700 ${Math.round(12 * scale)}px Inter, system-ui, sans-serif`; g.textAlign = 'right'; g.fillText(`🔥 ${sm.streak} in Folge`, pad + bw - 10 * scale, top + 61 * scale); }
    if (S.zone !== 'Frei' && S.zone !== 'Auto') { g.fillStyle = 'rgba(255,255,255,0.7)'; g.font = `600 ${Math.round(12 * scale)}px Inter, system-ui, sans-serif`; g.textAlign = 'left'; g.fillText(S.zone, pad + 4 * scale, top + bh + 16 * scale); }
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
      h('p', { class: 'small dim' }, VIDEO_HINWEIS),
      navigator.canShare?.({ files: [file] })
        ? h('button', { class: 'btn primary', onClick: async () => { if (!videoHinweis()) return; try { await navigator.share({ files: [file], title: name }); } catch { /* abgebrochen */ } } }, 'In Fotos / Dateien sichern')
        : null,
      h('button', { class: 'btn', onClick: () => { if (!videoHinweis()) return; const a = h('a', { href: URL.createObjectURL(file), download: name }); document.body.append(a); a.click(); a.remove(); } }, 'Herunterladen'),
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
        s.kind ? h('span', { class: 'small dim' }, KIND[s.kind] || s.kind) : null,
        typeof s.dist === 'number' ? h('span', { class: 'small dim' }, `≈ ${de1(s.dist)} m`) : null,
        typeof s.speed === 'number' ? h('span', { class: 'small dim' }, `${s.speed} km/h`) : null,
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
          formRow('Abwurfwinkel des Balls', 'angle', 'nur bei Kamera seitlich zum Wurf genau; Richtwert ca. 45–55°'),
          sm.form.entry ? formRow('Eintrittswinkel am Ring', 'entry', 'steiler (über 40°) = mehr Platz im Ring') : null)) : h('p', { class: 'small dim' }, 'Skelett ist aus (Einstellungen).'),
      Object.keys(sm.kinds || {}).length ? h('div', { class: 'row' }, ...Object.entries(sm.kinds).map(([k, n]) => h('span', { class: 'chip' }, `${KIND[k] || k}: ${n}`))) : null,
      (() => { const d = shots.map((s) => s.dist).filter((x) => typeof x === 'number'); return d.length ? h('p', { class: 'small' }, `Entfernung: Ø ${de1(d.reduce((a, b) => a + b, 0) / d.length)} m (${de1(Math.min(...d))}–${de1(Math.max(...d))} m) · geschätzt aus Ring- und Körpergröße`) : null; })(),
      (() => { const v = shots.map((s) => s.speed).filter((x) => typeof x === 'number'); return v.length ? h('p', { class: 'small' }, `Abwurf-Tempo: Ø ${Math.round(v.reduce((a, b) => a + b, 0) / v.length)} km/h (${Math.min(...v)}–${Math.max(...v)}) · geschätzt, nur die Bewegung quer zur Kamera zählt`) : null; })(),
      h('p', { class: 'small dim' }, 'Wichtig ist der Unterschied zwischen Treffern und Fehlwürfen: Da steckt dein Fehler. Die Werte sind Schätzungen aus einem Handyvideo.'),
      h('h3', {}, `Alle Würfe (${shots.length})`),
      shots.length ? list : h('p', { class: 'small dim' }, 'Noch keine Würfe.'),
      h('div', { class: 'row' },
        h('button', { class: 'btn sm', onClick: exportCsv }, 'Als CSV (Excel)'),
        shots.length ? h('button', { class: 'btn sm ghost danger', onClick: () => { if (confirm('Alle Würfe dieser Einheit löschen?')) { shots.length = 0; save(); renderStats(); paint(); } } }, 'Alle löschen') : null)));
  }
  function exportCsv() {
    const rows = [['Nr', 'Treffer', 'Position', 'Art', 'Entfernung (m)', 'Abwurf-Tempo (km/h)', 'Erkannt', 'Unsicher', 'Videozeit', 'Uhrzeit', 'Ellbogen', 'Knie', 'Abwurfwinkel', 'Eintrittswinkel', 'Scheitel ueber Ring (m)']];
    for (const s of shots) rows.push([s.n, s.made ? 1 : 0, s.zone || 'Frei', KIND[s.kind] || '', typeof s.dist === 'number' ? de1(s.dist) : '', typeof s.speed === 'number' ? s.speed : '', s.auto ? 'KI' : 'Hand', s.conf === 'unsicher' && !s.korrigiert ? 1 : 0, typeof s.t === 'number' ? s.t.toFixed(1) : '', s.ts || '', s.form?.elbow ?? '', s.form?.knee ?? '', s.form?.angle ?? '', s.form?.entry ?? '', typeof s.apex === 'number' ? de1(s.apex) : '']);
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
      h('button', { class: 'set-row', onClick: () => { closeSheet(); startPlacing(); } }, h('span', {}, '🎯 Ring neu setzen (linker + rechter Rand)'), h('span', { class: 'spacer' }), '›'),
      h('button', { class: 'set-row', onClick: () => { closeSheet(); autoFind(false); } }, h('span', {}, '🔍 Korb automatisch suchen (Brett, Ring, Netz)'), h('span', { class: 'spacer' }), '›'),
      h('button', { class: 'set-row', onClick: () => { closeSheet(); showRimSize(); } }, h('span', {}, '↔ Ring-Ellipse anpassen'), h('span', { class: 'spacer' }), '›'),
      sw('Ring folgt der Kamera (falls das Handy verrutscht)', 'folgen'),
      h('div', { class: 'set-row' }, h('span', {}, 'Körpergröße Werfer'), h('span', { class: 'spacer' }),
        h('input', { type: 'number', min: 100, max: 230, step: 1, value: Math.round((S.groesse || 1.75) * 100), style: { width: '80px' }, 'aria-label': 'Körpergröße in cm', onChange: (e) => { const v = Number(e.target.value); if (v >= 100 && v <= 230) { S.groesse = v / 100; save(); } } }), h('span', { class: 'small dim' }, 'cm')),
      h('div', { class: 'set-row' }, h('span', {}, 'Kamera-Linse'), h('span', { class: 'spacer' }),
        h('select', { 'aria-label': 'Kamera-Linse', onChange: (e) => { S.linse = e.target.value; save(); } }, ...Object.entries(LENSES).map(([k, v]) => h('option', { value: k, selected: S.linse === k }, v.label)))),
      h('p', { class: 'small dim' }, 'Körpergröße und Linse braucht die KI für die Entfernung zum Korb. Position „Auto“ ordnet jeden Wurf danach ein (Korbleger, Mitteldistanz, Freiwurf, Dreier).'),
      h('div', { class: 'set-row' }, h('span', {}, 'Treffer-Toleranz'), h('span', { class: 'spacer' }), tolLabel), tol,
      sw('Skelett / Wurfform messen', 'skelett', () => reloadVision()),
      sw('Genaueres Skelett (langsamer, 9 MB)', 'skelettGenau', () => reloadVision()),
      sw('Genauere Ball-Erkennung (langsamer, 12 MB)', 'genau', () => reloadVision()),
      sw('Ton bei Treffer/Fehlwurf', 'sound'),
      h('div', { class: 'set-row' }, h('span', {}, 'Quelle'), h('span', { class: 'spacer' }),
        h('button', { class: 'btn sm', onClick: () => { closeSheet(); S.source = 'kamera'; save(); applySource(); } }, 'Kamera'),
        h('button', { class: 'btn sm', onClick: () => { closeSheet(); fileInput.click(); } }, 'Video')),
      h('label', { class: 'field' }, h('span', {}, 'Spieler'), h('input', { type: 'text', value: game.heim || '', onChange: (e) => { const v = e.target.value.trim() || 'Ich'; const patch = { heim: v }; Object.assign(game, patch); store.db.update(game.id, patch, game).catch(() => {}); } })),
      h('p', { class: 'small dim' }, 'So klappt es am besten: Handy auf ca. 1–1,5 m Höhe aufs Stativ, seitlich oder schräg hinter dem Werfer. Ring im oberen Drittel, darüber noch etwas Platz, Werfer von Kopf bis Fuß im Bild. Nicht vom Boden aus nach oben filmen.')));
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
    h('button', { class: 'lv-btn sm', 'aria-label': 'Ring setzen', html: ico.hoop, onClick: () => (S.rim ? showRimSize() : startPlacing()) }),
    h('button', { class: 'lv-btn sm', 'aria-label': 'Kamera wechseln', html: ico.flip, onClick: () => { S.camera = S.camera === 'environment' ? 'user' : 'environment'; save(); if (!isVideo()) startCamera(); } }));
  const manual = h('div', { class: 'wurf-manual' }, missBtn, madeBtn);
  const safeProbe = h('div', { class: 'wurf-safe' });

  const el = h('div', { class: `live wurf${placing ? ' placing' : ''}` },
    video, board, loupe, safeProbe, recPill, aiChip, exitBtn, hint, side, zoneBar, rimPanel, manual,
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
    location.hash = `#/einzel/${encodeURIComponent((game.heim || 'Ich').trim())}`;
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
