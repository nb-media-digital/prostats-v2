// Spielansicht: Video links, Arbeitsschritte rechts.
import * as store from '../store.js';
import { h, clear, toast, fmtTime, fmtDate, icon } from '../ui/dom.js';
import { contentRect, FIELD_DEFS } from './frame.js';
import { calibratePanel } from './calibrate.js';
import { scanPanel } from './scan.js';
import { reportPanel } from './report.js';
import { eventsPanel } from './events.js';
import { pruefPanel } from './pruefung.js';

import { fileCache } from '../core/files.js';
import { fieldsAt } from '../core/tafel.js';

export async function renderGame(root, id) {
  const game = await store.db.get(id);
  if (!game) {
    root.append(h('div', { class: 'page' }, h('p', {}, 'Spiel nicht gefunden. '), h('a', { href: '#/team' }, 'Zum Team-Bereich')));
    return {};
  }

  // ---- Speichern (gebuendelt) ------------------------------------------------
  let pending = {}, timer = null, gone = false, warned = false;
  const saveState = h('span', { class: 'badge' }, 'Gespeichert');
  async function flush() {
    clearTimeout(timer); timer = null;
    const patch = pending; pending = {};
    if (!Object.keys(patch).length) return;
    saveState.textContent = 'Speichert …';
    try {
      await store.db.update(game.id, patch, game);
      saveState.textContent = 'Gespeichert';
      saveState.className = 'badge';
    } catch (err) {
      saveState.textContent = 'Nicht gespeichert';
      saveState.className = 'badge bad';
      if (err.missing) { gone = true; pending = {}; if (!warned) { warned = true; toast(err.message, 'err'); } return; }
      toast(err.message, 'err');
      Object.assign(pending, patch);
    }
  }
  function save(patch, now = false) {
    Object.assign(game, patch);
    if (gone) return;
    Object.assign(pending, patch);
    saveState.textContent = 'Ungespeichert';
    clearTimeout(timer);
    timer = setTimeout(flush, now ? 0 : 900);
  }

  // ---- Video ---------------------------------------------------------------------
  const video = h('video', { playsinline: true, preload: 'auto' });
  const overlay = h('canvas', { class: 'overlay' });
  const fileInput = h('input', { type: 'file', accept: 'video/*,.mov,.mp4,.m4v', style: { display: 'none' } });
  const empty = h('div', { class: 'empty' },
    icon('film', 36),
    h('div', {}, game.video_name ? `Video „${game.video_name}“ wieder auswählen` : 'Spielvideo auswählen oder hierher ziehen'),
    h('div', { class: 'small dim' }, 'Das Video bleibt auf deinem Rechner und wird nicht hochgeladen.'),
    h('button', { class: 'btn primary', onClick: () => fileInput.click() }, 'Video auswählen'));
  // Zoom: Video und Boxen liegen in einer Ebene, die vergroessert/verschoben werden kann (Mausrad, +/−, ziehen)
  const zoomwrap = h('div', { class: 'zoomwrap' }, video, overlay);
  const stage = h('div', { class: 'stage' }, zoomwrap, empty);
  const zoom = { z: 1, x: 0, y: 0 };
  const applyZoom = () => {
    const W = stage.clientWidth, H = stage.clientHeight;
    zoom.z = Math.min(8, Math.max(1, zoom.z));
    zoom.x = Math.min(0, Math.max(W - W * zoom.z, zoom.x)); zoom.y = Math.min(0, Math.max(H - H * zoom.z, zoom.y));
    zoomwrap.style.transform = `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.z})`;
    zoomLabel.textContent = `${Math.round(zoom.z * 100)} %`;
  };
  const zoomAt = (f, cx, cy) => { const nz = Math.min(8, Math.max(1, zoom.z * f)); zoom.x = cx - ((cx - zoom.x) * nz) / zoom.z; zoom.y = cy - ((cy - zoom.y) * nz) / zoom.z; zoom.z = nz; applyZoom(); };
  stage.addEventListener('wheel', (e) => {
    if (!video.videoWidth) return;
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  let pan = null;
  stage.addEventListener('pointerdown', (e) => { if (ctx.draw || zoom.z <= 1 || e.button !== 0) return; pan = { x: e.clientX, y: e.clientY, zx: zoom.x, zy: zoom.y }; stage.setPointerCapture(e.pointerId); });
  stage.addEventListener('pointermove', (e) => { if (!pan) return; zoom.x = pan.zx + e.clientX - pan.x; zoom.y = pan.zy + e.clientY - pan.y; applyZoom(); });
  stage.addEventListener('pointerup', () => { pan = null; });
  const zoomLabel = h('span', { class: 'small muted num' }, '100 %');

  const ctx = {
    game, video, stage, overlay, save, flush,
    file: null, url: null, draw: null,
    frameListeners: new Set(),
    onFrame(fn) { this.frameListeners.add(fn); return () => this.frameListeners.delete(fn); },
    emitFrame() { for (const fn of this.frameListeners) fn(); },
    seek(t) { video.currentTime = Math.max(0, Math.min(t, video.duration || t)); },
    sceneEnd: null,
    playScene(t, lead = 6, length = 12) {
      if (!ctx.url) return toast('Bitte zuerst das Video auswählen.', 'err');
      ctx.queue = null;
      ctx.seek(t - lead);
      ctx.sceneEnd = t - lead + length;
      video.play();
    },
    /** Mehrere Clips nacheinander abspielen (Highlights). clips: [{ from, to }]. onClip(i) bei jedem Clip. */
    playList(clips, onClip = () => {}) {
      if (!ctx.url) return toast('Bitte zuerst das Video auswählen.', 'err');
      if (!clips.length) return;
      ctx.queue = { clips, i: 0, onClip };
      ctx.seek(clips[0].from); ctx.sceneEnd = clips[0].to; onClip(0);
      video.play();
    },
    queue: null,
    redraw: () => drawOverlay(),
    refreshTabs: () => renderTabs(),
    showTab: (key) => { if (key !== active) { active = key; renderTabs(); showPanel(); } },
  };

  function loadFile(file) {
    if (!file) return;
    if (game.video_name && (file.name !== game.video_name || (game.video_size && file.size !== game.video_size))) {
      toast(`Achtung: Gespeichert war „${game.video_name}“. Neue Datei wird verwendet.`, 'info');
    }
    if (ctx.url) URL.revokeObjectURL(ctx.url);
    ctx.file = file;
    ctx.url = URL.createObjectURL(file);
    fileCache.set(game.id, file);
    video.src = ctx.url;
    empty.style.display = 'none';
  }
  fileInput.addEventListener('change', () => loadFile(fileInput.files[0]));
  stage.addEventListener('dragover', (e) => { e.preventDefault(); stage.classList.add('dragover'); });
  stage.addEventListener('dragleave', () => stage.classList.remove('dragover'));
  stage.addEventListener('drop', (e) => {
    e.preventDefault(); stage.classList.remove('dragover');
    const f = [...e.dataTransfer.files].find((x) => x.type.startsWith('video/') || /\.(mov|mp4|m4v)$/i.test(x.name));
    if (f) loadFile(f); else toast('Das ist keine Videodatei.', 'err');
  });
  video.addEventListener('loadedmetadata', () => {
    save({ video_name: ctx.file.name, video_size: ctx.file.size, video_duration: video.duration });
    drawOverlay(); renderTabs(); updateTime(); ctx.emitFrame();
  });
  video.addEventListener('error', () => {
    toast('Dieses Video kann der Browser nicht abspielen. Tipp: In Safari öffnen oder vorher in H.264 umwandeln.', 'err');
  });

  // ---- Transportleiste --------------------------------------------------------
  const playBtn = h('button', { class: 'btn icon-only', 'aria-label': 'Abspielen', onClick: () => (video.paused ? video.play() : video.pause()) }, icon('play'));
  const seekbar = h('input', { type: 'range', class: 'seekbar', min: 0, max: 1000, value: 0, 'aria-label': 'Position im Video',
    onInput: () => { if (video.duration) ctx.seek((seekbar.value / 1000) * video.duration); } });
  const timeEl = h('span', { class: 'time' }, '0:00 / 0:00');
  const speed = h('select', { 'aria-label': 'Geschwindigkeit', onChange: () => { video.playbackRate = Number(speed.value); } },
    ...[0.5, 1, 2, 4].map((r) => h('option', { value: r, selected: r === 1 }, `${r}×`)));
  function updateTime() {
    const d = video.duration || 0, t = video.currentTime || 0;
    timeEl.textContent = `${fmtTime(t)} / ${fmtTime(d)}`;
    if (d && document.activeElement !== seekbar) seekbar.value = Math.round((t / d) * 1000);
  }
  let lastSet = -2;
  video.addEventListener('timeupdate', () => {
    updateTime();
    if (game.calibration?.abschnitte?.length) { const k = game.calibration.abschnitte.filter((s) => video.currentTime >= s.ab).length; if (k !== lastSet) { lastSet = k; drawOverlay(); } }
    if (ctx.sceneEnd !== null && video.currentTime >= ctx.sceneEnd) {
      const q = ctx.queue;
      if (q && q.i + 1 < q.clips.length) { q.i++; ctx.seek(q.clips[q.i].from); ctx.sceneEnd = q.clips[q.i].to; q.onClip(q.i); video.play(); }
      else { video.pause(); ctx.sceneEnd = null; if (q) { ctx.queue = null; q.onClip(-1); } }
    }
  });
  video.addEventListener('play', () => { clear(playBtn).append(icon('pause')); playBtn.setAttribute('aria-label', 'Pause'); });
  video.addEventListener('pause', () => { clear(playBtn).append(icon('play')); playBtn.setAttribute('aria-label', 'Abspielen'); ctx.emitFrame(); });
  video.addEventListener('seeked', () => { updateTime(); if (game.calibration?.abschnitte?.length) drawOverlay(); if (video.paused) ctx.emitFrame(); });
  const step = (s) => () => { video.pause(); ctx.seek(video.currentTime + s); };
  const transport = h('div', { class: 'transport' },
    playBtn,
    h('button', { class: 'btn icon-only', 'aria-label': '5 Sekunden zurück', title: '5 s zurück (←)', onClick: step(-5) }, icon('rew')),
    h('button', { class: 'btn icon-only', 'aria-label': '5 Sekunden vor', title: '5 s vor (→)', onClick: step(5) }, icon('fwd')),
    h('button', { class: 'btn sm', title: 'Ein Bild zurück (,)', onClick: step(-1 / 30) }, '−1 Bild'),
    h('button', { class: 'btn sm', title: 'Ein Bild vor (.)', onClick: step(1 / 30) }, '+1 Bild'),
    seekbar, timeEl, speed,
    h('button', { class: 'btn sm', title: 'Hineinzoomen (oder Mausrad über dem Video)', onClick: () => zoomAt(1.5, stage.clientWidth / 2, stage.clientHeight / 2) }, '＋'),
    h('button', { class: 'btn sm', title: 'Herauszoomen', onClick: () => zoomAt(1 / 1.5, stage.clientWidth / 2, stage.clientHeight / 2) }, '－'),
    h('button', { class: 'btn sm ghost', title: 'Zoom zurücksetzen', onClick: () => { zoom.z = 1; zoom.x = 0; zoom.y = 0; applyZoom(); } }, zoomLabel),
    h('button', { class: 'btn sm ghost', onClick: () => fileInput.click() }, 'Video wechseln'));

  const onKey = (e) => {
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if (e.code === 'Space') { e.preventDefault(); video.paused ? video.play() : video.pause(); }
    else if (e.key === 'ArrowLeft') step(-5)();
    else if (e.key === 'ArrowRight') step(5)();
    else if (e.key === ',') step(-1 / 30)();
    else if (e.key === '.') step(1 / 30)();
  };
  window.addEventListener('keydown', onKey);

  // ---- Boxen der Anzeigetafel ueber dem Video zeichnen ------------------------
  function drawOverlay() {
    const dpr = window.devicePixelRatio || 1;
    const W = overlay.clientWidth, H = overlay.clientHeight;
    overlay.width = W * dpr; overlay.height = H * dpr;
    const g = overlay.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    if (!video.videoWidth) return;
    const r = contentRect(video);
    // Felder des Abschnitts an dieser Videostelle (Kamera bewegt: ab dort eigene Felder)
    const fields = fieldsAt(game.calibration, video.currentTime) || {};
    const box = (f, color, label, dashed) => {
      const x = r.x + f.x * r.w, y = r.y + f.y * r.h, w = f.w * r.w, hh = f.h * r.h;
      // feine Rahmen: die Tafel ist im Bild oft klein, dicke Striche und Schilder würden die Ziffern verdecken
      g.strokeStyle = color; g.lineWidth = dashed ? 1.5 : 1; g.setLineDash(dashed ? [6, 4] : []);
      g.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(hh));
      g.setLineDash([]);
      if (!dashed && w * zoom.z < 70) return;                  // kleines Feld: nur der Rahmen (Namen stehen im Tafel-Menü)
      g.font = '600 11px Inter, sans-serif';
      const tw = g.measureText(label).width + 8;
      g.fillStyle = color; g.fillRect(x, Math.max(0, y - 15), tw, 14);
      g.fillStyle = '#0B0C0E'; g.fillText(label, x + 4, Math.max(11, y - 4));
    };
    for (const [k, def] of Object.entries(FIELD_DEFS)) if (fields[k]) box(fields[k], def.color, def.label, false);
    if (ctx.draw?.temp) box(ctx.draw.temp, '#FFFFFF', 'neu', true);
  }
  const ro = new ResizeObserver(() => drawOverlay());
  ro.observe(stage);

  // Box ziehen (nur im Schritt "Anzeigetafel")
  let dragStart = null;
  const toNorm = (e) => {
    const rect = overlay.getBoundingClientRect(), r = contentRect(video);
    return {
      x: Math.min(1, Math.max(0, ((e.clientX - rect.left) / zoom.z - r.x) / r.w)),
      y: Math.min(1, Math.max(0, ((e.clientY - rect.top) / zoom.z - r.y) / r.h)),
    };
  };
  overlay.addEventListener('pointerdown', (e) => {
    if (!ctx.draw) return;
    overlay.setPointerCapture(e.pointerId);
    dragStart = toNorm(e);
  });
  overlay.addEventListener('pointermove', (e) => {
    if (!ctx.draw || !dragStart) return;
    const p = toNorm(e);
    ctx.draw.temp = { x: Math.min(dragStart.x, p.x), y: Math.min(dragStart.y, p.y), w: Math.abs(p.x - dragStart.x), h: Math.abs(p.y - dragStart.y) };
    drawOverlay();
  });
  overlay.addEventListener('pointerup', () => {
    if (!ctx.draw || !dragStart) return;
    const rect = ctx.draw.temp;
    dragStart = null;
    if (rect && rect.w > 0.004 && rect.h > 0.004) ctx.draw.onRect(rect);
    if (ctx.draw) ctx.draw.temp = null;
    drawOverlay();
  });

  // ---- Kopf, Reiter, Seitenleiste --------------------------------------------
  const head = h('header', { class: 'game-head' },
    h('a', { class: 'btn icon-only ghost', href: '#/team', 'aria-label': 'Zurück zu den Spielen' }, icon('back')),
    h('div', {}, h('h1', {}, `${game.heim} – ${game.gast}`), h('div', { class: 'muted small' }, [fmtDate(game.datum), game.halle].filter(Boolean).join(' · '))),
    h('span', { class: 'spacer', style: { flex: 1 } }),
    h('a', { class: 'btn sm', href: `#/zaehlen/${game.id}`, title: 'Video abspielen und Punkte/Fouls selbst antippen' }, '✋ Selbst mitzählen'),
    h('span', { class: `badge ${store.remote ? 'ok' : 'warn'}` }, store.remote ? 'Cloud' : 'Lokal'),
    saveState,
    h('button', { class: 'btn sm ghost danger', onClick: async () => {
      if (!confirm(`Spiel „${game.heim} – ${game.gast}“ wirklich löschen? Das Video bleibt auf deinem Rechner.`)) return;
      gone = true; clearTimeout(timer); pending = {};
      await store.db.remove(game.id); location.hash = '#/team';
    } }, icon('trash'), 'Löschen'));

  const TABS = [
    ['calib', 'Anzeigetafel', () => store.progressOf(game).calib],
    ['scan', 'Scan', () => store.progressOf(game).scan > 0],
    ['report', 'Spielbericht', () => store.progressOf(game).report],
    ['events', 'Körbe & Highlights', () => store.progressOf(game).events > 0],
    ['pruef', 'Prüfbericht', () => (game.events || []).some((r) => r.pruefung?.v)],
  ];
  const pg = store.progressOf(game);
  let active = pg.scan || (pg.mode !== 'auto' && pg.events) ? 'events' : pg.mode !== 'auto' ? 'report' : 'calib';
  const tabs = h('div', { class: 'tabs', role: 'tablist' });
  const panelHost = h('div', { class: 'stack' });
  let panel = null;
  function renderTabs() {
    clear(tabs);
    TABS.forEach(([key, label, done], i) => tabs.append(h('button', {
      role: 'tab', 'aria-selected': String(key === active), class: done() ? 'done' : '',
      onClick: () => { if (key !== active) { active = key; renderTabs(); showPanel(); } },
    }, h('span', { class: 'n' }, done() ? '✓' : String(i + 1)), label)));
  }
  function showPanel() {
    if (panel?.destroy) panel.destroy();
    ctx.draw = null; stage.classList.remove('drawing'); drawOverlay();
    clear(panelHost);
    const make = { calib: calibratePanel, scan: scanPanel, report: reportPanel, events: eventsPanel, pruef: pruefPanel }[active];
    panel = make(ctx);
    panelHost.append(panel.el);
  }

  root.append(head, h('div', { class: 'workspace' },
    h('section', { class: 'player-col', 'aria-label': 'Video' }, stage, transport, fileInput),
    h('section', { class: 'side-col' }, tabs, panelHost)));
  renderTabs();
  showPanel();
  if (fileCache.has(game.id)) loadFile(fileCache.get(game.id));

  const beforeUnload = (e) => { if (Object.keys(pending).length) { flush(); e.preventDefault(); } };
  window.addEventListener('beforeunload', beforeUnload);

  return {
    destroy() {
      flush();
      if (panel?.destroy) panel.destroy();
      ro.disconnect();
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('beforeunload', beforeUnload);
      video.pause();
      video.removeAttribute('src');
      if (ctx.url) URL.revokeObjectURL(ctx.url);
    },
  };
}
