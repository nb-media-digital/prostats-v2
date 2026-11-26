// Selbst mitzählen – fürs Handy gebaut.
//  Modus "kamera": Spiel mit der Handykamera filmen, Punkte per Knopf, Spielstand wird eingeblendet
//                  und (wenn gewünscht) direkt ins Video eingebrannt.
//  Modus "video":  fertiges Video abspielen und Punkte/Fouls selbst antippen (mit Videozeit).
// Alles wird mit Videozeit protokolliert -> Körbe, Highlights und Auswertung in der Spielansicht.
import * as store from '../store.js';
import { h, clear, toast, fmtTime, icon } from '../ui/dom.js';
import { LiveGame, DEFAULT_SETTINGS, clockText, periodLabel, periodSeconds } from '../core/livestate.js';
import { drawBoard } from '../core/board-draw.js';
import { fileCache } from '../core/files.js';

const STYLES = [['klassisch', 'Klassisch'], ['standard', 'Standard'], ['spotlight', 'Spotlight']];
const POSITIONS = [['tl', 'Oben links'], ['tc', 'Oben Mitte'], ['tr', 'Oben rechts'], ['bl', 'Unten links'], ['bc', 'Unten Mitte'], ['br', 'Unten rechts']];

const ico = {
  undo: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/></svg>',
  gear: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M19.4 13a7.5 7.5 0 000-2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 00-1.7-1L15 3.5h-4l-.4 2.5a7.6 7.6 0 00-1.7 1l-2.4-1-2 3.4L6.6 11a7.5 7.5 0 000 2l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 001.7 1l.4 2.5h4l.4-2.5a7.6 7.6 0 001.7-1l2.4 1 2-3.4zM13 15.5a3.5 3.5 0 110-7 3.5 3.5 0 010 7z" transform="translate(-1 0)"/></svg>',
  more: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
  play: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M7 4.5v15l13-7.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M6 4h4.5v16H6zM13.5 4H18v16h-4.5z"/></svg>',
  close: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  back: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  flip: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h12l-3-3M20 16H8l3 3"/></svg>',
};

export async function renderLive(root, id, mode = 'kamera') {
  const game = await store.db.get(id);
  if (!game) {
    root.append(h('div', { class: 'page' }, h('p', {}, 'Spiel nicht gefunden. '), h('a', { href: '#/' }, 'Zur Übersicht')));
    return {};
  }
  const stored = game.calibration?.live || {};
  const lg = new LiveGame({
    ...stored,
    settings: { homeName: game.heim || DEFAULT_SETTINGS.homeName, awayName: game.gast || DEFAULT_SETTINGS.awayName, ...(stored.settings || {}) },
  });
  const isVideo = mode === 'video';

  // ---------- Speichern (gebündelt) ----------
  let saveTimer = null;
  async function flush() {
    clearTimeout(saveTimer); saveTimer = null;
    const live = { ...lg.toJSON(), source: isVideo ? 'video' : 'kamera' };
    const patch = { calibration: { ...(game.calibration || {}), live }, events: lg.events(), heim: lg.settings.homeName, gast: lg.settings.awayName };
    Object.assign(game, patch);
    try { await store.db.update(game.id, patch, game); } catch (err) { toast(`Nicht gespeichert: ${err.message}`, 'err'); }
  }
  const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(flush, 700); };

  // ---------- Bühne ----------
  const video = h('video', { playsinline: true, muted: !isVideo, autoplay: !isVideo, class: 'live-video' });
  if (!isVideo) video.muted = true;
  const board = h('canvas', { class: 'live-board' });
  const recPill = h('div', { class: 'rec-pill', hidden: true }, h('span', { class: 'dot' }), h('span', { class: 'txt' }, 'Aufnahme'));
  const hint = h('div', { class: 'live-hint' });
  const exitBtn = h('button', { class: 'lv-btn exit', 'aria-label': 'Zurück zur Übersicht', html: ico.back, onClick: () => leave() });

  const flash = { home: 0, away: 0 };
  const now = () => (isVideo ? video.currentTime : (rec ? recTime() : null));
  const vibrate = (ms = 12) => { try { navigator.vibrate?.(ms); } catch { /* egal */ } };

  function addPts(side, pts) {
    lg.score(side, pts, now());
    if (lg.settings.animate) flash[side] = 0.0001;
    vibrate(); save(); paint();
  }
  function undo(side) {
    const e = lg.undo(side);
    if (!e) return toast('Nichts zum Zurücknehmen.', 'info');
    vibrate(25); save(); paint();
  }

  const group = (side) => h('div', { class: `lv-group ${side}` },
    h('button', { class: 'lv-btn', 'aria-label': `${side === 'home' ? 'Heim' : 'Gast'}: letzte Punkte zurück`, html: ico.undo, onClick: () => undo(side) }),
    ...[1, 2, 3].map((p) => h('button', { class: 'lv-btn pts', 'aria-label': `${side === 'home' ? 'Heim' : 'Gast'} +${p}`, onClick: () => addPts(side, p) }, `+${p}`)));
  const homeGroup = group('home'), awayGroup = group('away');
  const gearBtn = h('button', { class: 'lv-btn solo', 'aria-label': 'Einstellungen', html: ico.gear, onClick: () => openSettings() });
  const moreBtn = h('button', { class: 'lv-btn solo', 'aria-label': 'Weitere Steuerung', html: ico.more, onClick: () => toggleMore() });
  const clockBtn = h('button', { class: 'lv-btn clock', 'aria-label': 'Spieluhr starten/anhalten', html: ico.play, onClick: () => toggleClock() });
  const recBtn = h('button', { class: 'rec-btn', 'aria-label': 'Aufnahme starten/stoppen', onClick: () => (rec ? stopRec() : startRec()) }, h('span'));

  // Video-Modus: Leiste zum Abspielen
  const fileInput = h('input', { type: 'file', accept: 'video/*,.mov,.mp4,.m4v', style: { display: 'none' } });
  const vPlay = h('button', { class: 'lv-btn', 'aria-label': 'Video abspielen/anhalten', html: ico.play, onClick: () => (video.paused ? video.play() : video.pause()) });
  const vTime = h('span', { class: 'num small' }, '0:00');
  const vSeek = h('input', { type: 'range', min: 0, max: 1000, value: 0, 'aria-label': 'Videoposition' });
  const vSpeed = h('select', { 'aria-label': 'Geschwindigkeit' }, ...['0.5', '1', '1.5', '2', '3'].map((v) => h('option', { value: v, selected: v === '1' }, `${v}×`)));
  const vBar = h('div', { class: 'lv-vbar' },
    h('button', { class: 'lv-btn sm', onClick: () => { video.currentTime = Math.max(0, video.currentTime - 5); } }, '−5'),
    vPlay,
    h('button', { class: 'lv-btn sm', onClick: () => { video.currentTime = Math.min(video.duration || 0, video.currentTime + 5); } }, '+5'),
    vSeek, vTime, vSpeed);
  vSeek.addEventListener('input', () => { if (video.duration) video.currentTime = (vSeek.value / 1000) * video.duration; });
  vSpeed.addEventListener('change', () => { video.playbackRate = Number(vSpeed.value); });
  video.addEventListener('play', () => { vPlay.innerHTML = ico.pause; });
  video.addEventListener('pause', () => { vPlay.innerHTML = ico.play; if (lg.settings.clockWithVideo && lg.state.running) { lg.stop(video.currentTime); paint(); save(); } });
  video.addEventListener('timeupdate', () => { vTime.textContent = `${fmtTime(video.currentTime)} / ${fmtTime(video.duration)}`; if (video.duration) vSeek.value = Math.round((video.currentTime / video.duration) * 1000); });
  const pickBox = h('div', { class: 'lv-pick' },
    h('div', {}, game.video_name ? `Video „${game.video_name}“ auswählen` : 'Video auswählen'),
    h('div', { class: 'small dim' }, 'Bleibt auf deinem Gerät, wird nicht hochgeladen.'),
    h('button', { class: 'btn primary', onClick: () => fileInput.click() }, 'Video wählen'));
  let url = null;
  function loadFile(file) {
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(file);
    video.src = url;
    fileCache.set(game.id, file);
    pickBox.hidden = true;
    video.addEventListener('loadedmetadata', () => {
      if (game.video_name !== file.name || !game.video_duration) {
        const patch = { video_name: file.name, video_size: file.size, video_duration: video.duration };
        Object.assign(game, patch); store.db.update(game.id, patch, game).catch(() => {});
      }
    }, { once: true });
  }
  fileInput.addEventListener('change', () => { if (fileInput.files[0]) loadFile(fileInput.files[0]); });

  // ---------- Weitere Steuerung (Viertel, Uhr, Teamfouls) ----------
  const more = h('div', { class: 'lv-panel', hidden: true });
  function renderMore() {
    clear(more);
    const s = lg.state;
    const mm = h('input', { type: 'number', inputmode: 'numeric', min: 0, max: 99, value: String(Math.floor(Math.ceil(s.clock) / 60)).padStart(2, '0'), disabled: s.running, 'aria-label': 'Minuten' });
    const ss = h('input', { type: 'number', inputmode: 'numeric', min: 0, max: 59, value: String(Math.ceil(s.clock) % 60).padStart(2, '0'), disabled: s.running, 'aria-label': 'Sekunden' });
    const setClock = () => { lg.setClock((Number(mm.value) || 0) * 60 + Math.min(59, Number(ss.value) || 0)); paint(); save(); };
    mm.addEventListener('change', setClock); ss.addEventListener('change', setClock);
    const foulCtl = (side, label) => h('div', { class: 'foul-ctl' },
      h('div', { class: 'small dim' }, label),
      h('div', { class: 'row', style: { gap: '14px', justifyContent: 'center' } },
        h('button', { class: 'link-btn big', 'aria-label': `${label} Foul weg`, onClick: () => { lg.foul(side, -1, now()); paint(); save(); renderMore(); } }, '−'),
        h('span', { class: 'num big' }, side === 'home' ? s.foulsHome : s.foulsAway),
        h('button', { class: 'link-btn big', 'aria-label': `${label} Foul dazu`, onClick: () => { lg.foul(side, +1, now()); vibrate(); paint(); save(); renderMore(); } }, '+')));
    more.append(
      h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('b', {}, 'Weitere Steuerung'),
        h('button', { class: 'lv-btn tiny', 'aria-label': 'Schließen', html: ico.close, onClick: () => toggleMore(false) })),
      h('div', { class: 'small dim' }, 'Periode'),
      h('div', { class: 'row', style: { gap: '18px' } },
        h('button', { class: 'chip-btn', onClick: () => { lg.setPeriod(s.period - 1, now()); paint(); save(); renderMore(); } }, 'Zurück'),
        h('b', { class: 'num' }, periodLabel(s.period, lg.settings)),
        h('button', { class: 'chip-btn', onClick: () => { lg.setPeriod(s.period + 1, now()); paint(); save(); renderMore(); } }, 'Weiter')),
      h('div', { class: 'small dim' }, s.running ? 'Uhr (zum Stellen anhalten)' : 'Uhr'),
      h('div', { class: 'row clock-set' }, mm, h('b', {}, ':'), ss),
      h('div', { class: 'small dim' }, 'Teamfouls'),
      h('div', { class: 'row', style: { justifyContent: 'space-around' } }, foulCtl('home', lg.settings.homeName || 'Heim'), foulCtl('away', lg.settings.awayName || 'Gast')));
  }
  function toggleMore(force) {
    const show = force ?? more.hidden;
    more.hidden = !show;
    if (show) renderMore();
  }

  // ---------- Spieluhr ----------
  function toggleClock() {
    if (lg.state.running) lg.stop(now());
    else {
      if (lg.state.clock <= 0) { toast('Viertel ist vorbei – unter „…“ das nächste wählen.', 'info'); return; }
      lg.start(now());
      if (isVideo && video.paused && video.src) video.play();
    }
    vibrate(); paint(); save();
    if (!more.hidden) renderMore();
  }

  // ---------- Kamera ----------
  let stream = null;
  async function startCamera() {
    stopCamera();
    if (!navigator.mediaDevices?.getUserMedia) { hint.textContent = 'Dieser Browser erlaubt keinen Kamerazugriff. Mitzählen geht trotzdem.'; return; }
    const hi = lg.settings.quality === '1080';
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: lg.settings.camera }, width: { ideal: hi ? 1920 : 1280 }, height: { ideal: hi ? 1080 : 720 }, frameRate: { ideal: 30 } },
        audio: lg.settings.audio ? { echoCancellation: false, noiseSuppression: false } : false,
      });
      video.srcObject = stream;
      await video.play().catch(() => {});
      hint.textContent = '';
    } catch (err) {
      hint.textContent = `Kamera nicht verfügbar (${err.name === 'NotAllowedError' ? 'Zugriff verweigert – in den Browser-Einstellungen erlauben' : err.message}). Mitzählen geht trotzdem.`;
    }
  }
  function stopCamera() { stream?.getTracks().forEach((t) => t.stop()); stream = null; }

  // ---------- Aufnahme (Kamera + eingebrannter Spielstand) ----------
  let rec = null;   // { recorder, chunks, t0, paused, canvas, raf, mime }
  const recTime = () => (rec ? (performance.now() - rec.t0) / 1000 : null);
  function pickMime() {
    const list = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    return list.find((m) => window.MediaRecorder?.isTypeSupported?.(m)) || '';
  }
  async function startRec() {
    if (!stream) { await startCamera(); if (!stream) return toast('Ohne Kamera keine Aufnahme.', 'err'); }
    if (!window.MediaRecorder) return toast('Dieser Browser kann nicht aufnehmen.', 'err');
    let out = stream, canvas = null, raf = 0;
    if (lg.settings.burnIn) {
      const vw = video.videoWidth || 1280, vh = video.videoHeight || 720;
      const target = lg.settings.quality === '1080' ? 1080 : 720;
      const k = Math.min(1, target / Math.min(vw, vh));
      canvas = h('canvas'); canvas.width = Math.round((vw * k) / 2) * 2; canvas.height = Math.round((vh * k) / 2) * 2;
      const g = canvas.getContext('2d');
      const draw = () => {
        g.drawImage(video, 0, 0, canvas.width, canvas.height);
        drawBoard(g, lg.state, lg.settings, canvas.width, canvas.height, flash);
        raf = requestAnimationFrame(draw);
      };
      draw();
      out = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...stream.getAudioTracks()]);
    }
    const mime = pickMime();
    const recorder = new MediaRecorder(out, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: lg.settings.quality === '1080' ? 8e6 : 4.5e6 });
    const chunks = [];
    recorder.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
    recorder.onstop = () => finishRec(chunks, recorder.mimeType || mime || 'video/mp4');
    recorder.start(1000);
    rec = { recorder, chunks, t0: performance.now(), canvas, raf: () => raf, mime };
    recPill.hidden = false; recBtn.classList.add('on');
    try { wake = await navigator.wakeLock?.request('screen'); } catch { /* egal */ }
    paint();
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
    const name = `${(lg.settings.homeName || 'Heim').replace(/\W+/g, '_')}-${(lg.settings.awayName || 'Gast').replace(/\W+/g, '_')}_${stamp}.${ext}`;
    const file = new File(chunks, name, { type: mime.split(';')[0] });
    fileCache.set(game.id, file);
    const patch = { video_name: name, video_size: file.size, video_duration: dur };
    Object.assign(game, patch); store.db.update(game.id, patch, game).catch(() => {});
    flush();
    openSheet(h('div', { class: 'stack' },
      h('h2', {}, 'Aufnahme fertig'),
      h('p', { class: 'muted' }, `${fmtTime(dur)} · ${(file.size / 1e6).toFixed(1)} MB · ${lg.events().filter((e) => e.t !== null).length} Körbe mit Videozeit`),
      h('p', { class: 'small dim' }, 'Das Video liegt nur auf diesem Gerät. Sichere es jetzt – nach dem Schließen der Seite ist es weg.'),
      navigator.canShare?.({ files: [file] })
        ? h('button', { class: 'btn primary', onClick: async () => { try { await navigator.share({ files: [file], title: name }); } catch { /* abgebrochen */ } } }, 'In Fotos / Dateien sichern')
        : null,
      h('button', { class: 'btn', onClick: () => { const a = h('a', { href: URL.createObjectURL(file), download: name }); document.body.append(a); a.click(); a.remove(); } }, 'Herunterladen'),
      h('a', { class: 'btn', href: `#/spiel/${game.id}` }, 'Zur Auswertung (Körbe, Highlights)'),
      h('button', { class: 'btn ghost', onClick: closeSheet }, 'Weiter zählen')));
  }

  // ---------- Bottom-Sheets ----------
  const sheetWrap = h('div', { class: 'lv-sheet-wrap', hidden: true, onClick: (e) => { if (e.target === sheetWrap) closeSheet(); } });
  const sheet = h('div', { class: 'lv-sheet' });
  sheetWrap.append(sheet);
  function openSheet(content) { clear(sheet).append(content); sheetWrap.hidden = false; }
  function closeSheet() { sheetWrap.hidden = true; clear(sheet); paint(); }

  // ---------- Einstellungen ----------
  function openSettings() {
    const S = lg.settings;
    const set = (k, v) => { S[k] = v; save(); paint(); };
    const stepper = (k, label, min, max) => {
      const val = h('span', { class: 'num dim' }, S[k]);
      return h('div', { class: 'set-row' }, h('span', {}, label), h('span', { class: 'spacer' }), val,
        h('div', { class: 'stepper' },
          h('button', { 'aria-label': `${label} weniger`, onClick: () => { set(k, Math.max(min, S[k] - 1)); val.textContent = S[k]; if (k === 'periodLen' && !lg.state.running && lg.log.length === 0) { lg.setClock(periodSeconds(lg.state.period, S)); paint(); } } }, '−'),
          h('button', { 'aria-label': `${label} mehr`, onClick: () => { set(k, Math.min(max, S[k] + 1)); val.textContent = S[k]; if (k === 'periodLen' && !lg.state.running && lg.log.length === 0) { lg.setClock(periodSeconds(lg.state.period, S)); paint(); } } }, '+')));
    };
    const toggle = (k, label, note) => {
      const cb = h('input', { type: 'checkbox', class: 'switch', checked: !!S[k], onChange: () => set(k, cb.checked) });
      return [h('label', { class: 'set-row' }, h('span', {}, label), h('span', { class: 'spacer' }), cb), note ? h('div', { class: 'set-note' }, note) : null];
    };
    const select = (k, label, opts) => {
      const sel = h('select', { onChange: () => set(k, sel.value) }, ...opts.map(([v, l]) => h('option', { value: v, selected: S[k] === v }, l)));
      return h('label', { class: 'set-row' }, h('span', {}, label), h('span', { class: 'spacer' }), sel);
    };
    const text = (k, label, ph) => {
      const inp = h('input', { type: 'text', value: S[k] || '', placeholder: ph, onChange: () => set(k, inp.value.trim()) });
      return h('label', { class: 'set-row' }, h('span', {}, label), h('span', { class: 'spacer' }), inp);
    };
    const color = (k, label) => {
      const inp = h('input', { type: 'color', value: S[k], onInput: () => set(k, inp.value) });
      return h('label', { class: 'set-row' }, h('span', {}, label), h('span', { class: 'spacer' }), inp);
    };
    // Vorlagen mit echter Vorschau
    const templates = h('div', { class: 'tpl-row' }, ...STYLES.map(([v, label]) => {
      const c = h('canvas', { width: 330, height: 120 });
      const g = c.getContext('2d');
      g.fillStyle = '#2A2F36'; g.fillRect(0, 0, 330, 120);
      const u = 290 / { klassisch: 312, standard: 300, spotlight: 264 }[v];
      const hh = { klassisch: 74, standard: 76, spotlight: 86 }[v] * u;
      g.save(); g.translate(0, (120 - hh) / 2 - 22 * u);   // Tafel senkrecht mittig (oben: Abstand 22 Einheiten)
      drawBoard(g, { home: 58, away: 56, foulsHome: 3, foulsAway: 4, period: 3, clock: 312 }, { ...S, style: v, position: 'tc', translucent: false }, 330, 120, {}, u);
      g.restore();
      return h('button', { class: `tpl${S.style === v ? ' on' : ''}`, onClick: (e) => { set('style', v); [...templates.children].forEach((b) => b.classList.remove('on')); e.currentTarget.classList.add('on'); } }, c, h('span', {}, label));
    }));
    const page = h('div', { class: 'settings' },
      h('div', { class: 'set-head' }, h('b', {}, 'Einstellungen'), h('button', { class: 'chip-btn', onClick: closeSheet }, 'Fertig')),
      h('div', { class: 'set-title' }, 'Spielregeln'),
      h('div', { class: 'set-group' },
        h('div', { class: 'set-row' }, h('span', {}, 'Sportart'), h('span', { class: 'spacer' }), h('span', { class: 'dim' }, 'Basketball')),
        h('div', { class: 'set-row col' }, h('span', {}, 'Vorlage'), templates),
        stepper('periodLen', 'Periodendauer', 1, 20),
        stepper('periods', 'Anzahl Perioden', 1, 8),
        stepper('otLen', 'Dauer der Verlängerung', 1, 10),
        h('button', { class: 'set-row danger', onClick: () => {
          if (!confirm('Neues Spiel: Stand, Fouls, Uhr und Protokoll auf Anfang? (Einstellungen bleiben)')) return;
          lg.reset(); save(); paint(); closeSheet(); toast('Neues Spiel gestartet.', 'ok');
        } }, 'Neues Spiel')),
      h('div', { class: 'set-title' }, 'Mannschaften'),
      h('div', { class: 'set-group' },
        text('homeName', 'Team 1 (Heim)', 'Heim'), color('homeColor', 'Farbe Heim'),
        text('awayName', 'Team 2 (Gast)', 'Gast'), color('awayColor', 'Farbe Gast')),
      h('div', { class: 'set-title' }, 'Spielname'),
      h('div', { class: 'set-group' }, text('title', 'Name', `${S.homeName || 'Heim'} – ${S.awayName || 'Gast'}`)),
      h('div', { class: 'set-title' }, 'Einblendungen'),
      h('div', { class: 'set-group' },
        select('position', 'Position', POSITIONS),
        select('size', 'Größe', [['klein', 'Klein'], ['normal', 'Normal'], ['gross', 'Groß']]),
        select('corners', 'Ränder', [['kompakt', 'Kompakt'], ['rund', 'Abgerundet']]),
        ...toggle('translucent', 'Halbtransparenter Hintergrund', 'Ein leicht transparenter Hintergrund macht den Spielstand im Video unauffälliger, ohne dass er schlechter lesbar wird.'),
        ...toggle('animate', 'Spielstand-Animation', 'Kurze Animation, wenn sich der Spielstand ändert.')),
      h('div', { class: 'set-title' }, isVideo ? 'Video' : 'Aufnahme'),
      h('div', { class: 'set-group' },
        ...(isVideo
          ? [...toggle('clockWithVideo', 'Uhr hält mit dem Video an', 'Pausierst du das Video, bleibt auch die Spieluhr stehen.'),
            h('button', { class: 'set-row', onClick: () => fileInput.click() }, 'Anderes Video wählen')]
          : [...toggle('burnIn', 'Spielstand ins Video einbrennen', 'Aus: Das Video wird ohne Einblendung aufgenommen (beste Qualität). Die Körbe sind trotzdem mit Zeit gespeichert.'),
            select('quality', 'Qualität', [['720', 'Mittel (720p)'], ['1080', 'Hoch (1080p)']]),
            select('camera', 'Kamera', [['environment', 'Rückseite'], ['user', 'Vorderseite']]),
            ...toggle('audio', 'Ton aufnehmen'),
            h('button', { class: 'set-row', onClick: () => { closeSheet(); if (!rec) startCamera(); else toast('Während der Aufnahme nicht möglich.', 'info'); } }, 'Kamera neu starten (nach Änderungen)')])),
      h('div', { class: 'set-title' }, 'Spiel'),
      h('div', { class: 'set-group' },
        h('a', { class: 'set-row', href: `#/spiel/${game.id}` }, 'Auswertung (Körbe, Highlights, Statistik)', h('span', { class: 'spacer' }), '›'),
        h('a', { class: 'set-row', href: '#/' }, 'Frühere Spiele', h('span', { class: 'spacer' }), '›'),
        h('button', { class: 'set-row', onClick: exportLog }, 'Protokoll exportieren (CSV)')),
      h('p', { class: 'set-note' }, 'Alles kostenlos, ohne Abo. Videos bleiben auf deinem Gerät.'));
    openSheet(page);
  }

  function exportLog() {
    const lines = ['zeit;videozeit;aktion;team;wert;viertel;spieluhr;heim;gast;teamfouls_heim;teamfouls_gast'];
    const name = { home: lg.settings.homeName, away: lg.settings.awayName };
    for (const e of lg.log) {
      lines.push([new Date(e.at).toLocaleTimeString('de-DE'), e.t !== null ? fmtTime(e.t) : '', { pts: 'Punkte', foul: 'Teamfoul', period: 'Viertel', clock: 'Uhr' }[e.type], e.side ? name[e.side] : '', e.value,
        periodLabel(e.period, lg.settings), clockText(e.clock), e.home, e.away, e.foulsHome, e.foulsAway].join(';'));
    }
    const a = h('a', { href: URL.createObjectURL(new Blob([`﻿${lines.join('\n')}`], { type: 'text/csv' })), download: `protokoll_${(lg.settings.homeName || 'heim')}_${(lg.settings.awayName || 'gast')}.csv` });
    document.body.append(a); a.click(); a.remove();
  }

  // ---------- Zeichnen ----------
  const bctx = board.getContext('2d');
  let lastFrame = performance.now(), raf = 0, wake = null;
  function paint() {
    const r = board.getBoundingClientRect(), dpr = Math.min(3, window.devicePixelRatio || 1);
    const W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
    if (board.width !== W || board.height !== H) { board.width = W; board.height = H; }
    bctx.clearRect(0, 0, W, H);
    drawBoard(bctx, lg.state, lg.settings, W, H, flash);
    clockBtn.innerHTML = lg.state.running ? ico.pause : ico.play;
    clockBtn.classList.toggle('running', lg.state.running);
    if (rec) recPill.querySelector('.txt').textContent = `Aufnahme ${fmtTime(recTime())}`;
  }
  function loop() {
    const t = performance.now();
    const dt = Math.min(0.5, (t - lastFrame) / 1000);
    lastFrame = t;
    let dirty = false;
    if (lg.state.running) {
      const blocked = isVideo && lg.settings.clockWithVideo && video.paused;
      if (!blocked) {
        const ended = lg.tick(dt * (isVideo ? video.playbackRate || 1 : 1));
        dirty = true;
        if (ended) { vibrate([60, 40, 60]); toast(`${periodLabel(lg.state.period, lg.settings)} vorbei.`, 'info'); save(); }
      }
    }
    for (const k of ['home', 'away']) if (flash[k]) { flash[k] += dt / 0.6; if (flash[k] >= 1) flash[k] = 0; dirty = true; }
    if (dirty || rec) paint();
    raf = requestAnimationFrame(loop);
  }

  // ---------- Aufbau ----------
  const rail = h('div', { class: 'lv-rail' }, homeGroup, h('div', { class: 'lv-mid' }, gearBtn, moreBtn), awayGroup);
  const el = h('div', { class: `live${isVideo ? ' video-mode' : ''}` },
    video, board, recPill, exitBtn, hint, rail, clockBtn, more,
    isVideo ? h('div', { class: 'lv-bottom' }, vBar) : h('div', { class: 'lv-bottom' }, recBtn),
    isVideo ? pickBox : null, fileInput, sheetWrap);
  root.append(el);
  document.body.classList.add('live-open');

  const onResize = () => paint();
  window.addEventListener('resize', onResize);
  const onKey = (e) => {
    if (e.target.closest?.('input,select,textarea')) return;
    const map = { 1: ['home', 1], 2: ['home', 2], 3: ['home', 3], 8: ['away', 1], 9: ['away', 2], 0: ['away', 3] };
    if (map[e.key]) addPts(...map[e.key]);
    else if (e.key === ' ') { e.preventDefault(); toggleClock(); }
  };
  window.addEventListener('keydown', onKey);
  const onVis = () => { if (document.visibilityState === 'hidden') flush(); };
  document.addEventListener('visibilitychange', onVis);

  if (isVideo) {
    if (fileCache.has(game.id)) loadFile(fileCache.get(game.id));
  } else {
    startCamera();
    try { wake = await navigator.wakeLock?.request('screen'); } catch { /* egal */ }
  }
  paint();
  raf = requestAnimationFrame(loop);
  if (!lg.log.length && !stored.settings) setTimeout(() => toast(isVideo ? 'Video abspielen und Punkte rechts antippen (oben Heim, unten Gast).' : 'Oben rechts Heim, unten rechts Gast. Links die Spieluhr, unten Aufnahme.', 'info'), 400);

  function leave() {
    if (rec && !confirm('Die Aufnahme läuft noch. Wirklich verlassen? Das Video geht verloren.')) return;
    location.hash = '#/';
  }

  return {
    destroy() {
      cancelAnimationFrame(raf);
      if (rec) { try { rec.recorder.stop(); } catch { /* egal */ } }
      flush();
      stopCamera();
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
