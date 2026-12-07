// Schritt 2: Das ganze Video durchgehen und die Anzeigetafel in festen Abstaenden ablesen.
// Laeuft lokal im Browser: das Video spielt mit bis zu 16-facher Geschwindigkeit, du siehst den Stand live.
import { h, clear, toast, fmtTime, parseTime, download, csvCell } from '../ui/dom.js';
import { createReader, seekTo, createStabilizer } from './frame.js';
import { scoreChanges, analyse, readValue, accuracy, verlauf } from '../core/timeline.js';
import { scoreOpts } from '../core/gameopts.js';
import { loadPaddle, paddleRead } from '../core/paddle.js';
import { correctionCard, exportTraining } from './correct.js';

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
  // Mehrere Spuren = mehrere Videos gleichzeitig (jedes mit 16-facher Geschwindigkeit)
  const trackSel = h('select', { 'aria-label': 'Scan-Geschwindigkeit' },
    h('option', { value: '1' }, '16× (1 Spur)'),
    h('option', { value: '2' }, '32× (2 Spuren)'),
    h('option', { value: '3' }, '48× (3 Spuren)'),
    h('option', { value: '4' }, '64× (4 Spuren)'));
  trackSel.value = localStorage.getItem('ps2:tracks') || '2';
  // Zweitmeinung: fertiges Texterkennungs-Modell (PaddleOCR) fuer unsichere Stellen
  const paddleBox = h('input', { type: 'checkbox', checked: localStorage.getItem('ps2:paddle') !== '0',
    onChange: () => { try { localStorage.setItem('ps2:paddle', paddleBox.checked ? '1' : '0'); } catch { /* egal */ } } });
  const paddleLabel = h('label', { class: 'row small', style: { gap: '6px' }, title: 'PaddleOCR PP-OCRv5: auf Millionen Textbildern trainiert, läuft im Browser. Einmalig ca. 8 MB Download.' },
    paddleBox, 'Zweitmeinung mit PaddleOCR (fertiges KI-Texterkennungsmodell) für unsichere Ziffern');
  const stabBox = h('input', { type: 'checkbox', checked: localStorage.getItem('ps2:stab') !== '0',
    onChange: () => { try { localStorage.setItem('ps2:stab', stabBox.checked ? '1' : '0'); } catch { /* egal */ } } });
  const stabLabel = h('label', { class: 'row small', style: { gap: '6px' }, title: 'Verrutscht das Stativ, sucht die App die Tafel im Bild und verschiebt die Felder mit.' },
    stabBox, 'Kamera-Bewegung ausgleichen (Stativ verrutscht)');
  trackSel.addEventListener('change', () => { try { localStorage.setItem('ps2:tracks', trackSel.value); } catch { /* egal */ } });

  const bar = h('div');
  const progress = h('div', { class: 'progress' }, bar);
  const status = h('div', { class: 'muted small' }, '');
  const startBtn = h('button', { class: 'btn primary', onClick: () => start(false) }, 'Scan starten');
  const resumeBtn = h('button', { class: 'btn', onClick: () => start(true) }, 'Fortsetzen');
  const stopBtn = h('button', { class: 'btn', onClick: () => { stopFlag = true; } }, 'Pause');
  const stats = h('div', { class: 'stats' });
  const chart = h('canvas', { class: 'chart', 'aria-label': 'Spielstand-Verlauf, klicken springt im Video' });
  const live = h('div', { class: 'muted small num' }, '');
  const nowBox = h('div', { class: 'now-box' });
  const oldHint = h('div');
  const fixHost = h('div');

  const el = h('div', { class: 'panel' },
    h('h2', {}, 'Video scannen'),
    h('p', { class: 'hint' }, 'Der Scan liest die Anzeigetafel in festen Abständen ab und merkt sich jede Änderung des Spielstands. Alles läuft auf deinem Rechner, ohne Upload und ohne KI-Kosten. Das Video läuft dabei sichtbar mit 16-facher Geschwindigkeit, mit mehreren Spuren gleichzeitig (32× bis 64×). Bei 2 Stunden Video und 4 Spuren sind das etwa 2–4 Minuten, je nach Rechner. Du kannst pausieren und später fortsetzen.'),
    h('div', { class: 'row' }, h('span', { class: 'small muted' }, 'Von'), fromInput, h('span', { class: 'small muted' }, 'bis'), toInput, stepSel, trackSel),
    h('div', { class: 'row' }, paddleLabel),
    h('div', { class: 'row' }, stabLabel),
    h('div', { class: 'row' }, startBtn, resumeBtn, stopBtn),
    progress, status, live, oldHint, stats,
    h('h3', {}, 'Spielstand-Verlauf'),
    nowBox,
    chart,
    h('p', { class: 'hint small' }, 'Oben: weiß = Heim, grau = Gast. Unten: Teamfouls je Viertel (rot ab dem 5. Foul = Bonus/Freiwürfe). Orange = Auszeit (TO), grau = Pause, lila Linie = neues Viertel. Klick in den Verlauf springt an die Stelle im Video.'),
    h('div', { class: 'row' },
      h('button', { class: 'btn', onClick: () => { clear(fixHost); fixHost.append(correctionCard(ctx, { onDone: () => { clear(fixHost); renderResult(); } })); } }, 'Stand an dieser Videostelle falsch?'),
      h('button', { class: 'btn ghost', onClick: () => { const n = exportTraining(game); toast(n ? `${n} Korrekturen exportiert.` : 'Noch keine Korrekturen.', n ? 'ok' : 'info'); } }, 'Korrekturen exportieren')),
    h('h3', {}, 'Verlauf zum Synchronisieren'),
    h('p', { class: 'hint small' }, 'Eine Zeile je Ereignis mit Videozeit, Viertel, Spieluhr, gespielter Zeit und Stand: Start, jeder Korb, Korrekturen des Kampfgerichts, Auszeiten und Pausen (Beginn/Ende), Viertelbeginn, Uhr-Korrekturen, unlesbare Stellen und jede volle Minute. Damit lassen sich Video, Play-by-Play und Statistik später zusammenführen.'),
    h('div', { class: 'row' },
      h('button', { class: 'btn', onClick: () => exportVerlauf('csv') }, 'Verlauf als CSV'),
      h('button', { class: 'btn ghost', onClick: () => exportVerlauf('json') }, 'Verlauf als JSON')),
    fixHost);

  function exportVerlauf(kind) {
    const s = game.scan;
    if (!s?.samples?.length) { toast('Noch kein Scan.', 'err'); return; }
    const rows = verlauf(s.samples, scoreOpts(game));
    if (!rows.length) { toast('Im Scan ist keine Spielzeit lesbar.', 'err'); return; }
    const base = `prostats-verlauf-${game.datum || 'spiel'}-${game.heim}-${game.gast}`.replace(/[^\w.-]+/g, '_');
    if (kind === 'json') {
      download(`${base}.json`, JSON.stringify({
        format: 'prostats-v2/verlauf', version: 1,
        spiel: { datum: game.datum, heim: game.heim, gast: game.gast, halle: game.halle, video: game.video_name },
        hinweis: 'videozeit_s = Sekunden im Video; spieluhr = Restzeit im Viertel; spielzeit_s = gespielte Sekunden seit Spielbeginn (FIBA 4 x 10 min)',
        zeilen: rows,
      }, null, 2));
    } else {
      const cols = Object.keys(rows[0]);
      download(`${base}.csv`, [cols.join(';'), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(';'))].join('\n'), 'text/csv;charset=utf-8');
    }
    toast(`Verlauf mit ${rows.length} Zeilen exportiert.`, 'ok');
  }

  function check() {
    const f = game.calibration?.fields || {};
    if (!ctx.url) { toast('Bitte zuerst das Video auswählen.', 'err'); return false; }
    if (!f.home || !f.away) { toast('Bitte zuerst unter „Anzeigetafel“ die Boxen für Heim und Gast setzen.', 'err'); return false; }
    return true;
  }

  // Noch zu scannende Abschnitte: bei "Fortsetzen" aus dem gesicherten Stand, sonst der ganze Bereich
  function todoOf(prev, from, to, step) {
    if (prev?.todo) return prev.todo.map(([a, b]) => [a, b]).filter(([a, b]) => b - a > step * 0.5);
    if (prev?.doneUntil !== undefined) return prev.doneUntil + step <= to ? [[prev.doneUntil + step, to]] : [];
    return [[from, to]];
  }
  // Abschnitte auf n Spuren verteilen (etwa gleich lang)
  function splitTodo(todo, n) {
    const total = todo.reduce((s, [a, b]) => s + (b - a), 0), per = total / n, out = Array.from({ length: n }, () => []);
    let k = 0, acc = 0;
    for (let [a, b] of todo) {
      while (b - a > 1e-6) {
        const room = per - acc, take = k === n - 1 ? b - a : Math.min(room, b - a);
        out[k].push([a, a + take]); a += take; acc += take;
        if (acc >= per - 1e-6 && k < n - 1) { k++; acc = 0; }
      }
    }
    return out.filter((x) => x.length);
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
    const todo = todoOf(resume ? prev : null, from, to, step);
    if (!todo.length) return toast('Scan ist schon fertig.', 'ok');
    const fast = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
    const nTracks = fast ? Math.max(1, Number(trackSel.value) || 1) : 1;
    const plan = splitTodo(todo, nTracks);
    const totalTodo = todo.reduce((s, [a, b]) => s + (b - a), 0);

    running = true; stopFlag = false; updateButtons();
    const calibration = structuredClone(game.calibration);
    const t0 = performance.now();
    let lastSave = performance.now(), lastSmooth = 0, smooth = null, processed = 0;
    const badge = h('div', { class: 'live-badge num' }, 'Scan startet …');
    const strip = h('div', { class: 'track-strip' });
    ctx.stage.append(badge, strip);
    const wasMuted = video.muted;
    // sortiert, doppelte Ablesungen (Spur-Grenzen, Nachlesen) zusammengefasst
    const sorted = () => {
      const out = [];
      for (const x of [...samples].sort((p, q) => p[0] - q[0])) if (!out.length || x[0] - out[out.length - 1][0] >= step * 0.6) out.push(x);
      return out;
    };

    // Jede Spur: eigenes Video (Spur 1 = das grosse sichtbare), spielt mit 16-facher Geschwindigkeit,
    // liest in jedem passenden Bild die Tafel. Mehrere Spuren laufen gleichzeitig -> 32x, 48x, 64x.
    // Zweitmeinung vorbereiten (Modell laden, laeuft parallel zum Scan)
    let paddle = null, pumping = false, pDone = 0;
    const pq = [];
    if (paddleBox.checked) {
      status.textContent = 'Lade Zweitmeinungs-Modell (PaddleOCR) …';
      try { await loadPaddle(); paddle = true; } catch (err) { toast(`Zweitmeinung nicht verfügbar: ${err.message}. Scan läuft ohne.`, 'info'); }
    }
    async function pump() {
      if (pumping) return;
      pumping = true;
      try {
        while (pq.length && !stopFlag) {
          const job = pq.pop();                     // neueste zuerst (passt zur Live-Anzeige)
          try { const q = await paddleRead(job.img); if (q.txt) job.smp[5][job.short] = `${q.txt}|${q.conf.toFixed(2)}`; pDone++; } catch { /* einzelne Fehler egal */ }
        }
      } finally { pumping = false; }
    }
    // Kamera-Ausgleich: Referenzbild der Tafel an der Stelle, an der sie eingerichtet wurde
    let stab = null;
    if (stabBox.checked) {
      try {
        const refT = Number.isFinite(calibration.refT) ? calibration.refT : video.currentTime;
        if (Math.abs(video.currentTime - refT) > 0.3) await seekTo(video, refT);
        stab = createStabilizer(video, calibration.fields);
      } catch { stab = null; }
    }
    const tracks = plan.map((chunks, i) => {
      let v = video;
      if (i > 0) {
        v = document.createElement('video');
        v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = ctx.url;
        strip.append(h('div', { class: 'track' }, v, h('span', { class: 'small' }, `Spur ${i + 1}`)));
      }
      return { v, chunks, pos: chunks[0][0], reader: createReader(calibration.fields, { learn: false, stab }), last: null, rate: 16 };
    });

    const onSample = (tr, t) => {
      const { row: r, res: rr, crops, shift } = tr.reader.read(tr.v);
      if (shift && (Math.abs(shift.dx) > 0.002 || Math.abs(shift.dy) > 0.002)) tr.shift = shift; else tr.shift = null;
      const smp = [Math.round(t * 100) / 100, ...r];
      samples.push(smp);
      if (paddle && smp[5] && pq.length < 6000) {
        for (const [k, short] of [['home', 'oh'], ['away', 'oa'], ['clock', 'oc']]) {
          if (crops[k] && rr[k] && (rr[k].conf ?? 0) < 0.9) pq.push({ smp, short, img: crops[k] });
        }
        pump();
      }
      processed += step;
      tr.last = r;
      const done = processed / (totalTodo || 1);
      bar.style.width = `${Math.min(100, done * 100).toFixed(1)}%`;
      const rate = processed / ((performance.now() - t0) / 1000);
      const eta = rate > 0 ? (totalTodo - processed) / rate : 0;
      status.textContent = `${Math.round(done * 100)} % · noch ca. ${fmtTime(eta)} · ${rate.toFixed(0)}× Echtzeit · ${tracks.length} ${tracks.length === 1 ? 'Spur' : 'Spuren'}`;
      if (tr !== tracks[0]) return;
      const clock = rawClock(r[2]);
      const fh = readValue(smp, 'foulsHome'), fa = readValue(smp, 'foulsAway');
      const fouls = fh !== null || fa !== null ? `  ·  Fouls ${fh ?? '?'}:${fa ?? '?'}` : '';
      const mv = tr.shift ? `  ·  Kamera verrutscht ${(tr.shift.dx * 100).toFixed(1)} % / ${(tr.shift.dy * 100).toFixed(1)} % – ausgeglichen` : '';
      live.textContent = `Spur 1 bei ${fmtTime(t)} · gelesen: Heim ${r[0] ?? '?'} · Gast ${r[1] ?? '?'}${clock ? ` · Uhr ${clock}` : ''}${fouls}${mv}`;
      if (performance.now() - lastSmooth > 1000) {
        const ss = sorted().filter((x) => x[0] <= t + 1);
        smooth = ss.length ? scoreChanges(ss, scoreOpts(game)) : null; lastSmooth = performance.now();
      }
      const last = (side) => (smooth ? (smooth[side].changes.at(-1)?.to ?? smooth[side].start) : null);
      badge.textContent = `${fmtTime(t)}  ·  gelesen ${r[0] ?? '?'}:${r[1] ?? '?'}${clock ? `  ${clock}` : ''}  ·  Stand ${last('home') ?? '–'}:${last('away') ?? '–'}${fouls}`;
    };
    const remaining = () => tracks.flatMap((tr) => tr.chunks.length ? [[tr.pos, tr.chunks[0][1]], ...tr.chunks.slice(1)] : []).filter(([a, b]) => b - a > step * 0.5);
    const saver = setInterval(() => {                       // Zwischenstand sichern (Fortsetzen moeglich)
      if (!running) return;
      ctx.save({ scan: { step, from, to, samples: sorted(), todo: remaining() } });
      renderResult();
    }, 15000);

    async function runTrack(tr) {
      const v = tr.v;
      if (v !== video) await new Promise((res) => { if (v.readyState >= 2) res(); else { v.onloadeddata = res; v.onerror = res; } });
      while (tr.chunks.length && !stopFlag) {
        const [a, b] = tr.chunks[0];
        let nextT = Math.max(a, tr.pos);
        if (fast) {
          v.pause();
          await seekTo(v, nextT);
          v.playbackRate = tr.rate;
          await new Promise((resolve) => {
            let late = 0, n = 0;
            const tick = (now, meta) => {
              const mt = meta.mediaTime ?? v.currentTime;
              if (stopFlag || mt >= b - 1e-3 || v.ended) { resolve(); return; }
              if (mt + 1e-3 >= nextT) {
                // Kommt der Rechner nicht hinterher (Bilder fallen aus), Tempo dieser Spur etwas senken
                n++; if (mt > nextT + step * 1.2) late++;
                if (n >= 20) { if (late / n > 0.1 && tr.rate > 4) { tr.rate = Math.max(4, Math.round(tr.rate * 0.75)); v.playbackRate = tr.rate; } else if (late === 0 && tr.rate < 16) { tr.rate = Math.min(16, tr.rate + 2); v.playbackRate = tr.rate; } n = 0; late = 0; }
                onSample(tr, mt);
                nextT = Math.max(nextT + step, Math.floor(mt / step) * step + step);
                tr.pos = nextT;
              }
              v.requestVideoFrameCallback(tick);
            };
            v.requestVideoFrameCallback(tick);
            v.addEventListener('ended', () => resolve(), { once: true });
            const guard = setInterval(() => {
              if (!running || stopFlag) { clearInterval(guard); return; }
              if (v.paused && !v.ended) v.play().catch(() => {});
            }, 1000);
            v.play().catch((err) => { toast(`Video startet nicht: ${err.message}`, 'err'); resolve(); });
          });
          v.pause();
        } else {
          for (; nextT <= b + 1e-6 && !stopFlag; nextT += step) { await seekTo(v, nextT); onSample(tr, nextT); tr.pos = nextT + step; }
        }
        if (!stopFlag) { tr.chunks.shift(); if (tr.chunks.length) tr.pos = tr.chunks[0][0]; }
      }
    }

    try {
      video.pause(); video.muted = true;
      await Promise.all(tracks.map(runTrack));
      // Luecken (ausgefallene Bilder) gezielt nachlesen
      if (!stopFlag && fast) {
        const ts = sorted().map((x) => x[0]);
        const miss = [];
        for (let i = 1; i < ts.length; i++) for (let t = ts[i - 1] + step; t < ts[i] - step * 0.5; t += step) miss.push(t);
        let k = 0;
        for (const t of miss) {
          if (stopFlag) break;
          await seekTo(video, t); onSample(tracks[0], t);
          if (++k % 10 === 0) status.textContent = `Lücken nachlesen: ${k} von ${miss.length}`;
        }
      }
      // Zweitmeinung fuer die restlichen unsicheren Stellen abwarten
      while (paddle && !stopFlag && (pq.length || pumping)) {
        status.textContent = `Zweitmeinung (PaddleOCR): noch ${pq.length} unsichere Stellen …`;
        pump();
        await new Promise((res) => setTimeout(res, 250));
      }
    } catch (err) {
      toast(`Scan unterbrochen: ${err.message}`, 'err');
    }
    clearInterval(saver);
    video.playbackRate = 1; video.muted = wasMuted; badge.remove();
    for (const tr of tracks) if (tr.v !== video) { tr.v.pause(); tr.v.removeAttribute('src'); tr.v.load(); }
    strip.remove();
    const left = remaining();
    const finished = !left.length;
    ctx.save({ scan: { step, from, to, samples: sorted(), todo: left, doneUntil: finished ? to : undefined, finished } }, true);
    running = false;
    updateButtons(); renderResult(); ctx.refreshTabs();
    toast(stopFlag ? 'Scan pausiert und gesichert.' : `Scan fertig.${pDone ? ` Zweitmeinung an ${pDone} unsicheren Stellen.` : ''}`, 'ok');
  }

  function updateButtons() {
    const s = game.scan;
    startBtn.disabled = running;
    resumeBtn.style.display = !running && s?.samples?.length && !s.finished ? '' : 'none';
    stopBtn.style.display = running ? '' : 'none';
    if (!running && s) {
      const open = s.finished ? 0 : s.todo ? s.todo.reduce((a, [x, y]) => a + (y - x), 0) : s.to - (s.doneUntil ?? s.from);
      bar.style.width = `${Math.min(100, (1 - open / ((s.to - s.from) || 1)) * 100)}%`;
      status.textContent = s.finished ? `Fertig: ${s.samples.length} Ablesungen von ${fmtTime(s.from)} bis ${fmtTime(s.to)}.` : `Pausiert, noch ${fmtTime(open)} Video offen.`;
    }
  }

  function renderResult() {
    const s = game.scan;
    clear(stats);
    if (!s?.samples?.length) { drawChart(); return; }
    const ch = scoreChanges(s.samples, scoreOpts(game));
    clear(oldHint);
    if (!s.samples.some((x) => x[5])) oldHint.append(h('p', { class: 'hint', style: { color: 'var(--warn)' } }, 'Dieser Scan stammt von einer älteren Version (ohne Wahrscheinlichkeiten je Ziffer). Bitte einmal neu scannen – die Erkennung ist seitdem deutlich besser.'));
    // lesbar = Bilder, zu denen der gefundene Stand passt (verdeckte/verschobene Tafel zaehlt nicht)
    const bl = (side) => ch[side].blocked || [];
    const readable = s.samples.filter((x, i) => !bl('home')[i] && !bl('away')[i]).length / s.samples.length;
    const last = (side) => (ch[side].changes.length ? ch[side].changes[ch[side].changes.length - 1].to : ch[side].start);
    stats.append(
      h('div', { class: 'stat' }, h('div', { class: 'v' }, `${last('home') ?? '–'}:${last('away') ?? '–'}`), h('div', { class: 'l' }, 'Letzter Stand')),
      h('div', { class: 'stat' }, h('div', { class: 'v' }, `${ch.home.changes.length + ch.away.changes.length}`), h('div', { class: 'l' }, 'Stand-Änderungen')),
      h('div', { class: 'stat' }, h('div', { class: 'v' }, `${Math.round(readable * 100)} %`), h('div', { class: 'l' }, 'Lesbar')));
    // Echte Genauigkeit: gegen das Play-by-Play (falls vorhanden)
    const acc = accuracy(s.samples, scoreOpts(game));
    const pct = (v) => (v === null || v === undefined ? '–' : `${Math.round(v * 100)} %`);
    if (acc) {
      stats.append(h('div', { class: 'stat', title: `Geprüft an ${acc.n} Bildern mit lesbarer Uhr: passt der Stand zum Play-by-Play an dieser Spielzeit (±8 s)?` },
        h('div', { class: 'v' }, pct(acc.both)), h('div', { class: 'l' }, 'Genauigkeit (vs. Play-by-Play)')));
      stats.append(h('p', { class: 'hint small', style: { gridColumn: '1 / -1' } },
        `Gemessen an ${acc.n} Bildern: Verlauf Heim ${pct(acc.home)}, Gast ${pct(acc.away)} · einzelne Ablesung ohne Verlauf: Heim ${pct(acc.rawHome)}, Gast ${pct(acc.rawAway)}. `,
        acc.both < 0.95 ? 'Unter 95 %: unter „Körbe“ falsche Stellen korrigieren und „Trainingsdaten exportieren“ – damit wird das Netz nachtrainiert.' : ''));
    } else if (game.report?.actions) {
      stats.append(h('p', { class: 'hint small', style: { gridColumn: '1 / -1' } }, 'Genauigkeit lässt sich messen, sobald die Spieluhr im Scan lesbar ist.'));
    } else {
      stats.append(h('p', { class: 'hint small', style: { gridColumn: '1 / -1' } }, 'Tipp: Play-by-Play hochladen (Tab „Spielbericht“) – dann misst die App hier die echte Genauigkeit des Scans.'));
    }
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
      g.fillStyle = '#7D8088'; g.font = '12px Inter, sans-serif'; g.fillText('Noch kein Scan.', 12, 24);
      return;
    }
    const t0 = s.from, t1 = Math.max(s.to, t0 + 1);
    const maxScore = Math.max(10, ...[...ch.home.changes, ...ch.away.changes].map((c) => c.to));
    const a = analyse(s.samples, scoreOpts(game));
    const hasFouls = a.foulsHome.some((v) => v !== null) || a.foulsAway.some((v) => v !== null);
    const LANE = hasFouls ? 34 : 0;
    const X = (t) => 8 + ((t - t0) / (t1 - t0)) * (W - 16);
    const Y = (v) => H - 10 - LANE - (v / maxScore) * (H - 22 - LANE);
    // Auszeiten, Pausen und Viertelanfaenge (aus der Spieluhr)
    g.font = '600 10px Inter, sans-serif';
    for (const b of a.breaks) {
      const x0 = X(b.from), x1 = Math.max(X(b.to), x0 + 2);
      g.fillStyle = b.kind === 'auszeit' ? 'rgba(245,185,74,0.22)' : 'rgba(125,139,132,0.18)';
      g.fillRect(x0, 2, x1 - x0, H - 4);
      g.fillStyle = b.kind === 'auszeit' ? '#F5B94A' : '#7D8088';
      if (x1 - x0 > 8 || b.kind === 'auszeit') g.fillText(b.kind === 'auszeit' ? 'TO' : 'Pause', x0 + 2, 12);
    }
    for (const i of a.starts) {
      const x = X(s.samples[i][0]);
      g.strokeStyle = 'rgba(195,166,255,0.6)'; g.lineWidth = 1; g.setLineDash([3, 3]);
      g.beginPath(); g.moveTo(x, 2); g.lineTo(x, H - 2); g.stroke(); g.setLineDash([]);
      g.fillStyle = '#C3A6FF'; g.fillText(`V${a.period[i] ?? ''}`, x + 3, H - 4);
    }
    for (const [side, color] of [['home', '#ECEDEF'], ['away', '#8D95A3']]) {
      g.strokeStyle = color; g.lineWidth = 2; g.beginPath();
      let v = ch[side].start ?? 0;
      g.moveTo(X(t0), Y(v));
      for (const c of ch[side].changes) { g.lineTo(X(c.t), Y(v)); v = c.to; g.lineTo(X(c.t), Y(v)); }
      g.lineTo(X(s.finished ? t1 : (s.samples.at(-1)?.[0] ?? t1)), Y(v));
      g.stroke();
    }
    if (hasFouls) {
      // Teamfouls: zwei schmale Spuren, Zahl bei jeder Aenderung, rot ab 5 (Bonus)
      const yTop = H - LANE + 2;
      g.fillStyle = 'rgba(255,255,255,0.04)'; g.fillRect(0, yTop - 3, W, LANE);
      g.font = '600 10px Inter, sans-serif';
      [['foulsHome', '#ECEDEF', yTop + 9], ['foulsAway', '#8D95A3', yTop + 23]].forEach(([k, color, y]) => {
        const arr = a[k];
        let prev = null, lastX = -99;
        for (let i = 0; i < arr.length; i++) {
          const v = arr[i];
          if (v === null) continue;
          const x = X(s.samples[i][0]);
          const x2 = i + 1 < arr.length ? X(s.samples[i + 1][0]) : x + 1;
          g.fillStyle = v >= 5 ? 'rgba(240,96,96,0.55)' : `${color}${['22', '33', '44', '66', '88'][Math.min(4, v)]}`;
          g.fillRect(x, y - 7, Math.max(1, x2 - x), 9);
          if (v !== prev && v > 0 && x - lastX > 9) { g.fillStyle = v >= 5 ? '#F06060' : color; g.fillText(String(v), x + 1, y + 1); lastX = x; }
          prev = v;
        }
      });
    }
    const cur = ctx.video.currentTime;
    if (cur >= t0 && cur <= t1) { g.strokeStyle = 'rgba(236,237,239,0.5)'; g.lineWidth = 1; g.beginPath(); g.moveTo(X(cur), 4); g.lineTo(X(cur), H - 4); g.stroke(); }
  }
  chart.addEventListener('click', (e) => {
    const s = game.scan;
    if (!s) return;
    const r = chart.getBoundingClientRect();
    const t = s.from + ((e.clientX - r.left - 8) / (r.width - 16)) * (s.to - s.from);
    ctx.video.pause(); ctx.seek(t);
  });
  // Was an der aktuellen Videostelle gilt: Stand, Uhr, Viertel, Teamfouls
  let lastNow = '';
  function renderNow() {
    const s = game.scan;
    if (!s?.samples?.length) { if (lastNow) { clear(nowBox); lastNow = ''; } return; }
    const a = analyse(s.samples, scoreOpts(game));
    const t = ctx.video.currentTime, S = s.samples;
    let lo = 0, hi = S.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (S[m][0] < t) lo = m + 1; else hi = m; }
    if (lo > 0 && Math.abs(S[lo - 1][0] - t) < Math.abs(S[lo][0] - t)) lo--;
    // echte Spielzeit; laeuft auf der Tafel gerade ein Auszeit-/Pausen-Zaehler, steht er in Klammern dabei
    const c = a.clock.game?.[lo] ?? a.clock.text[lo], fh = a.foulsHome[lo], fa = a.foulsAway[lo];
    const fmtC = (x) => (x ? `${x.slice(0, -2) || '0'}:${x.slice(-2)}` : '–');
    const clock = fmtC(c) + (a.clock.detour?.[lo] && a.clock.text[lo] && a.clock.mode[lo] !== 'aus-dunkel' ? ` (Zähler ${fmtC(a.clock.text[lo])})` : '');
    const mode = { run: 'läuft', stop: 'steht', korr: 'korrigiert', 'aus-up': 'Pause/Auszeit', 'aus-down': 'Pause/Auszeit', 'aus-stop': 'Pause/Auszeit', 'aus-dunkel': 'Pause/Auszeit (Tafel aus)', unlesbar: 'Tafel unlesbar', jump: '' }[a.clock.mode[lo]] || '';
    const key = `${a.score.home.path[lo]}|${a.score.away.path[lo]}|${clock}|${mode}|${a.period[lo]}|${fh}|${fa}`;
    if (key === lastNow) return;
    lastNow = key;
    clear(nowBox);
    const foul = (v) => h('span', { class: v >= 5 ? 'foul bonus' : 'foul' }, v ?? '–', v >= 5 ? ' Bonus' : '');
    nowBox.append(
      h('div', { class: 'now-item' }, h('div', { class: 'l' }, 'Stand hier'), h('div', { class: 'v num' }, `${a.score.home.path[lo] ?? '–'} : ${a.score.away.path[lo] ?? '–'}`)),
      h('div', { class: 'now-item' }, h('div', { class: 'l' }, `Uhr${mode ? ` (${mode})` : ''}`), h('div', { class: 'v num' }, clock)),
      h('div', { class: 'now-item' }, h('div', { class: 'l' }, 'Viertel'), h('div', { class: 'v num' }, a.period[lo] ?? '–')),
      ...(fh !== null || fa !== null ? [h('div', { class: 'now-item' }, h('div', { class: 'l' }, `Teamfouls ${game.heim || 'Heim'} : ${game.gast || 'Gast'}`), h('div', { class: 'v num' }, foul(fh), ' : ', foul(fa)))] : []));
  }
  const off = ctx.onFrame(() => { const opts = scoreOpts(game); drawChart(game.scan?.samples?.length ? scoreChanges(game.scan.samples, opts) : null); renderNow(); });

  updateButtons();
  requestAnimationFrame(renderResult);
  return { el, destroy() { stopFlag = true; off(); } };
}
