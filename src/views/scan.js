// Schritt 2: Das ganze Video durchgehen und die Anzeigetafel in festen Abstaenden ablesen.
// Laeuft lokal im Browser: das Video spielt mit bis zu 16-facher Geschwindigkeit, du siehst den Stand live.
import { h, clear, toast, fmtTime, parseTime } from '../ui/dom.js';
import { createReader, seekTo } from './frame.js';
import { scoreChanges } from '../core/timeline.js';

/** Uhr-Ablesung lesbar machen: "x915" -> 9:15, "552x" -> 55.2 (letzte Minute) */
function rawClock(raw) {
  if (!raw) return null;
  const m = raw.match(/^x?(\d{1,2})(\d)x+$/);
  if (m) return `${m[1]}.${m[2]}`;
  const d = raw.replace(/x/g, '');
  return d.length >= 3 ? `${d.slice(0, -2)}:${d.slice(-2)}` : d || null;
}

export function scanPanel(ctx) {
  const { game } = ctx;
  let running = false, stopFlag = false;

  const fromInput = h('input', { type: 'text', value: fmtTime(game.scan?.from ?? 0), style: { width: '90px' }, 'aria-label': 'Start' });
  const toInput = h('input', { type: 'text', value: game.scan?.to ? fmtTime(game.scan.to) : '', placeholder: 'Ende', style: { width: '90px' }, 'aria-label': 'Ende' });
  const stepSel = h('select', { 'aria-label': 'Ablesungen pro Sekunde' },
    h('option', { value: '1' }, '1 Ablesung pro Sekunde'),
    h('option', { value: '0.5' }, '2 Ablesungen pro Sekunde (genauer)'));
  if (game.scan?.step === 0.5) stepSel.value = '0.5';

  const bar = h('div');
  const progress = h('div', { class: 'progress' }, bar);
  const status = h('div', { class: 'muted small' }, '');
  const startBtn = h('button', { class: 'btn primary', onClick: () => start(false) }, 'Scan starten');
  const resumeBtn = h('button', { class: 'btn', onClick: () => start(true) }, 'Fortsetzen');
  const stopBtn = h('button', { class: 'btn', onClick: () => { stopFlag = true; } }, 'Pause');
  const stats = h('div', { class: 'stats' });
  const chart = h('canvas', { class: 'chart', 'aria-label': 'Spielstand-Verlauf, klicken springt im Video' });
  const live = h('div', { class: 'muted small num' }, '');

  const el = h('div', { class: 'panel' },
    h('h2', {}, 'Video scannen'),
    h('p', { class: 'hint' }, 'Der Scan liest die Anzeigetafel in festen Abständen ab und merkt sich jede Änderung des Spielstands. Alles läuft auf deinem Rechner, ohne Upload und ohne KI-Kosten. Das Video läuft dabei mit bis zu 16-facher Geschwindigkeit und du siehst live, was gelesen wird. 2 Stunden Video dauern etwa 8–15 Minuten; du kannst pausieren und später fortsetzen.'),
    h('div', { class: 'row' }, h('span', { class: 'small muted' }, 'Von'), fromInput, h('span', { class: 'small muted' }, 'bis'), toInput, stepSel),
    h('div', { class: 'row' }, startBtn, resumeBtn, stopBtn),
    progress, status, live, stats,
    h('h3', {}, 'Spielstand-Verlauf'),
    chart,
    h('p', { class: 'hint small' }, 'Grün = Heim, Blau = Gast. Klick in den Verlauf springt an die Stelle im Video.'));

  function check() {
    const f = game.calibration?.fields || {};
    if (!ctx.url) { toast('Bitte zuerst das Video auswählen.', 'err'); return false; }
    if (!f.home || !f.away) { toast('Bitte zuerst unter „Anzeigetafel“ die Boxen für Heim und Gast setzen.', 'err'); return false; }
    return true;
  }

  async function start(resume) {
    if (running || !check()) return;
    const prev = game.scan;
    if (!resume && prev?.samples?.length && !confirm('Vorhandenen Scan verwerfen und neu starten?')) return;
    const video = ctx.video, duration = video.duration;
    const step = resume && prev ? prev.step : Number(stepSel.value);
    const from = resume && prev ? prev.from : Math.max(0, parseTime(fromInput.value) ?? 0);
    const to = resume && prev ? prev.to : Math.min(duration, parseTime(toInput.value) || duration);
    const samples = resume && prev ? [...prev.samples] : [];
    let nextT = resume && prev?.doneUntil !== undefined ? prev.doneUntil + step : from;
    if (nextT > to) return toast('Scan ist schon fertig.', 'ok');

    running = true; stopFlag = false; updateButtons();
    // Arbeitskopie der Felder: der Leser stellt sich unterwegs selbst nach und lernt neue Beispiele
    const calibration = structuredClone(game.calibration);
    const reader = createReader(calibration.fields);
    const t0 = performance.now(), startT = nextT;
    let lastSave = performance.now(), lastSmooth = 0, smooth = null, doneUntil = nextT - step;
    const badge = h('div', { class: 'live-badge num' }, 'Scan startet …');
    ctx.stage.append(badge);
    const wasMuted = video.muted;

    // Schnell: das sichtbare Video laeuft mit bis zu 16-facher Geschwindigkeit, gelesen wird jedes passende Bild.
    // So siehst du mit, wo der Scan gerade ist. Kein Springen im Video noetig (das war der langsame Teil).
    const fast = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
    const onSample = (t) => {
      const { row: r } = reader.read(video);
      samples.push([Math.round(t * 100) / 100, ...r]);
      doneUntil = t;
      const done = (t - from) / (to - from || 1);
      bar.style.width = `${Math.min(100, done * 100).toFixed(1)}%`;
      const rate = (t - startT) / ((performance.now() - t0) / 1000);
      const eta = rate > 0 ? (to - t) / rate : 0;
      status.textContent = `${fmtTime(t)} von ${fmtTime(to)} · noch ca. ${fmtTime(eta)} · ${rate.toFixed(1)}× Echtzeit`;
      const clock = rawClock(r[2]);
      live.textContent = `Gelesen: Heim ${r[0] ?? '?'} · Gast ${r[1] ?? '?'}${clock ? ` · Uhr ${clock}` : ''}`;
      // geprueften Stand (Verlauf) alle paar Sekunden neu berechnen
      if (performance.now() - lastSmooth > 700) { smooth = scoreChanges(samples); lastSmooth = performance.now(); }
      const last = (side) => (smooth ? (smooth[side].changes.at(-1)?.to ?? smooth[side].start) : null);
      badge.textContent = `${fmtTime(t)}  ·  gelesen ${r[0] ?? '?'}:${r[1] ?? '?'}${clock ? `  ${clock}` : ''}  ·  Stand ${last('home') ?? '–'}:${last('away') ?? '–'}`;
      if (performance.now() - lastSave > 15000) {           // Zwischenstand sichern
        ctx.save({ scan: { step, from, to, samples, doneUntil: t }, ...(reader.takeDirty() ? { calibration: structuredClone(calibration) } : {}) });
        lastSave = performance.now();
        renderResult();
      }
    };
    try {
      if (fast) {
        video.pause(); video.muted = true;
        await seekTo(video, nextT);
        video.playbackRate = 16;
        await new Promise((resolve) => {
          let stalled = 0;
          const tick = (now, meta) => {
            const mt = meta.mediaTime ?? video.currentTime;
            if (stopFlag || mt >= to - 1e-3 || video.ended) { resolve(); return; }
            if (mt + 1e-3 >= nextT) {
              onSample(mt);
              nextT = Math.max(nextT + step, Math.floor(mt / step) * step + step);
            }
            video.requestVideoFrameCallback(tick);
          };
          video.requestVideoFrameCallback(tick);
          video.addEventListener('ended', () => resolve(), { once: true });
          // Sicherheitsnetz: bleibt das Video haengen (z. B. Tab im Hintergrund), weiter anstossen
          const guard = setInterval(() => {
            if (!running || stopFlag) { clearInterval(guard); return; }
            if (video.paused && !video.ended) video.play().catch(() => {});
            stalled = video.currentTime;
          }, 1000);
          video.play().catch((err) => { toast(`Video startet nicht: ${err.message}`, 'err'); resolve(); });
        });
        video.pause();
      } else {
        // Fallback fuer Browser ohne requestVideoFrameCallback: Bild fuer Bild anspringen
        for (; nextT <= to + 1e-6 && !stopFlag; nextT += step) { await seekTo(video, nextT); onSample(nextT); }
      }
    } catch (err) {
      toast(`Scan unterbrochen: ${err.message}`, 'err');
    }
    video.playbackRate = 1; video.muted = wasMuted; badge.remove();
    const finished = doneUntil >= to - step * 1.5;
    ctx.save({ scan: { step, from, to, samples, doneUntil: Math.min(doneUntil, to), finished }, ...(reader.takeDirty() ? { calibration: structuredClone(calibration) } : {}) }, true);
    running = false;
    updateButtons(); renderResult(); ctx.refreshTabs();
    toast(stopFlag ? 'Scan pausiert und gesichert.' : 'Scan fertig.', 'ok');
  }

  function updateButtons() {
    const s = game.scan;
    startBtn.disabled = running;
    resumeBtn.style.display = !running && s?.samples?.length && !s.finished ? '' : 'none';
    stopBtn.style.display = running ? '' : 'none';
    if (!running && s) {
      bar.style.width = `${Math.min(100, (((s.doneUntil ?? s.to) - s.from) / ((s.to - s.from) || 1)) * 100)}%`;
      status.textContent = s.finished ? `Fertig: ${s.samples.length} Ablesungen von ${fmtTime(s.from)} bis ${fmtTime(s.to)}.` : `Pausiert bei ${fmtTime(s.doneUntil)}.`;
    }
  }

  function renderResult() {
    const s = game.scan;
    clear(stats);
    if (!s?.samples?.length) { drawChart(); return; }
    const ch = scoreChanges(s.samples);
    const readable = s.samples.filter((x) => x[1] !== null && x[2] !== null).length / s.samples.length;
    const last = (side) => (ch[side].changes.length ? ch[side].changes[ch[side].changes.length - 1].to : ch[side].start);
    stats.append(
      h('div', { class: 'stat' }, h('div', { class: 'v' }, `${last('home') ?? '–'}:${last('away') ?? '–'}`), h('div', { class: 'l' }, 'Letzter Stand')),
      h('div', { class: 'stat' }, h('div', { class: 'v' }, `${ch.home.changes.length + ch.away.changes.length}`), h('div', { class: 'l' }, 'Stand-Änderungen')),
      h('div', { class: 'stat' }, h('div', { class: 'v' }, `${Math.round(readable * 100)} %`), h('div', { class: 'l' }, 'Lesbar')));
    if (readable < 0.6) stats.append(h('p', { class: 'hint', style: { gridColumn: '1 / -1', color: 'var(--warn)' } }, 'Viele Ablesungen sind unlesbar. Mach unter „Anzeigetafel“ den 20-Stellen-Check und bring der Erkennung falsch gelesene Stellen bei.'));
    drawChart(ch);
  }

  function drawChart(ch = null) {
    const dpr = window.devicePixelRatio || 1;
    const W = chart.clientWidth || 400, H = chart.clientHeight || 140;
    chart.width = W * dpr; chart.height = H * dpr;
    const g = chart.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const s = game.scan;
    if (!s?.samples?.length || !ch) {
      g.fillStyle = '#7D8B84'; g.font = '12px Inter, sans-serif'; g.fillText('Noch kein Scan.', 12, 24);
      return;
    }
    const t0 = s.from, t1 = Math.max(s.to, t0 + 1);
    const maxScore = Math.max(10, ...[...ch.home.changes, ...ch.away.changes].map((c) => c.to));
    const X = (t) => 8 + ((t - t0) / (t1 - t0)) * (W - 16);
    const Y = (v) => H - 10 - (v / maxScore) * (H - 22);
    for (const [side, color] of [['home', '#6EE7B7'], ['away', '#7CC4FF']]) {
      g.strokeStyle = color; g.lineWidth = 2; g.beginPath();
      let v = ch[side].start ?? 0;
      g.moveTo(X(t0), Y(v));
      for (const c of ch[side].changes) { g.lineTo(X(c.t), Y(v)); v = c.to; g.lineTo(X(c.t), Y(v)); }
      g.lineTo(X(s.doneUntil ?? t1), Y(v));
      g.stroke();
    }
    const cur = ctx.video.currentTime;
    if (cur >= t0 && cur <= t1) { g.strokeStyle = 'rgba(232,238,234,0.5)'; g.lineWidth = 1; g.beginPath(); g.moveTo(X(cur), 4); g.lineTo(X(cur), H - 4); g.stroke(); }
  }
  chart.addEventListener('click', (e) => {
    const s = game.scan;
    if (!s) return;
    const r = chart.getBoundingClientRect();
    const t = s.from + ((e.clientX - r.left - 8) / (r.width - 16)) * (s.to - s.from);
    ctx.video.pause(); ctx.seek(t);
  });
  const off = ctx.onFrame(() => drawChart(game.scan?.samples?.length ? scoreChanges(game.scan.samples) : null));

  updateButtons();
  requestAnimationFrame(renderResult);
  return { el, destroy() { stopFlag = true; off(); } };
}
