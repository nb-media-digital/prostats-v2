// Schritt 2: Das ganze Video durchgehen und die Anzeigetafel in festen Abstaenden ablesen.
// Laeuft lokal im Browser auf einer zweiten, unsichtbaren Kopie des Videos.
import { h, clear, toast, fmtTime, parseTime } from '../ui/dom.js';
import { createReader, seekTo } from './frame.js';
import { scoreChanges } from '../core/timeline.js';

export function scanPanel(ctx) {
  const { game } = ctx;
  let running = false, stopFlag = false, scanVideo = null;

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
    h('p', { class: 'hint' }, 'Der Scan liest die Anzeigetafel in festen Abständen ab und merkt sich jede Änderung des Spielstands. Alles läuft auf deinem Rechner, ohne Upload und ohne KI-Kosten. Bei 2 Stunden Video dauert das je nach Rechner 10–40 Minuten; du kannst pausieren und später fortsetzen.'),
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
    const duration = ctx.video.duration;
    const step = resume && prev ? prev.step : Number(stepSel.value);
    const from = resume && prev ? prev.from : Math.max(0, parseTime(fromInput.value) ?? 0);
    const to = resume && prev ? prev.to : Math.min(duration, parseTime(toInput.value) || duration);
    const samples = resume && prev ? [...prev.samples] : [];
    let t = resume && prev?.doneUntil !== undefined ? prev.doneUntil + step : from;
    if (t > to) return toast('Scan ist schon fertig.', 'ok');

    running = true; stopFlag = false; updateButtons();
    scanVideo = document.createElement('video');
    scanVideo.muted = true; scanVideo.preload = 'auto'; scanVideo.src = ctx.url;
    await new Promise((res, rej) => { scanVideo.onloadeddata = res; scanVideo.onerror = () => rej(new Error('Video nicht lesbar')); });

    // Arbeitskopie der Felder: der Leser stellt sich unterwegs selbst nach und lernt neue Beispiele
    const calibration = structuredClone(game.calibration);
    const reader = createReader(calibration.fields);
    const t0 = performance.now(), startT = t;
    let lastSave = performance.now();
    try {
      for (; t <= to + 1e-6; t += step) {
        if (stopFlag) break;
        await seekTo(scanVideo, t);
        const { row: r } = reader.read(scanVideo);
        samples.push([Math.round(t * 100) / 100, ...r]);
        const done = (t - from) / (to - from || 1);
        bar.style.width = `${Math.min(100, done * 100).toFixed(1)}%`;
        const rate = (t - startT) / ((performance.now() - t0) / 1000);          // Videosekunden pro Sekunde
        const eta = rate > 0 ? (to - t) / rate : 0;
        status.textContent = `${fmtTime(t)} von ${fmtTime(to)} · noch ca. ${fmtTime(eta)} · ${rate.toFixed(1)}× Echtzeit`;
        live.textContent = `Gelesen: Heim ${r[0] ?? '?'} · Gast ${r[1] ?? '?'}${r[2] ? ` · Uhr ${r[2].slice(0, -2)}:${r[2].slice(-2)}` : ''}`;
        if (performance.now() - lastSave > 15000) {           // Zwischenstand sichern
          ctx.save({ scan: { step, from, to, samples, doneUntil: t }, ...(reader.takeDirty() ? { calibration: structuredClone(calibration) } : {}) });
          lastSave = performance.now();
          renderResult();
        }
      }
    } catch (err) {
      toast(`Scan unterbrochen: ${err.message}`, 'err');
    }
    const doneUntil = Math.min(t - step, to);
    ctx.save({ scan: { step, from, to, samples, doneUntil, finished: doneUntil >= to - step }, ...(reader.takeDirty() ? { calibration: structuredClone(calibration) } : {}) }, true);
    running = false; scanVideo.removeAttribute('src'); scanVideo = null;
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
