// Schritt 2: Das ganze Video durchgehen und die Anzeigetafel in festen Abstaenden ablesen.
// Laeuft lokal im Browser. Zwei Wege: schneller Scan (WebCodecs, scanfast.js: Bilder direkt dekodieren, in Workern lesen)
// oder – wenn das nicht geht – der alte Weg: das Video spielt mit bis zu 16-facher Geschwindigkeit, du siehst den Stand live.
import { h, clear, toast, fmtTime, parseTime, download, csvCell } from '../ui/dom.js';
import { createReader, seekTo, createStabilizer } from './frame.js';
import { scoreChanges, analyse, readValue, accuracy, verlauf } from '../core/timeline.js';
import { scoreOpts } from '../core/gameopts.js';
import { loadPaddle, paddleRead } from '../core/paddle.js';
import { correctionCard, exportTraining } from './correct.js';
import { probeVideo } from '../core/wcscan.js';
import { phaseTimer } from '../core/scanplan.js';
import { fastScan, fastProbe } from './scanfast.js';
import { fieldSets, setIndexAt, splitAtSets, confirmState, probeSummary, mmss } from '../core/tafel.js';
import { openVideo, readTimes } from './tafelcheck.js';
import { kiScanCard } from './kiscan.js';

/** Namen der Messphasen (Anzeige). */
const PHASEN = { laden: 'Laden', grob: 'Grobdurchgang (Schlüsselbilder)', fein: 'Feindurchgang (±3 s um Änderungen)', zweit: 'PaddleOCR', zweit_rechenzeit: 'PaddleOCR (parallel zum Lesen)', lesen: 'Abspielen + Lesen', nachlesen: 'Lücken nachlesen', verlauf: 'Verlauf berechnen' };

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

  // Von: gescannter Bereich oder – vor dem ersten Scan – der gefundene Spielbeginn (Aufwärmen wird übersprungen)
  const sb = game.calibration?.spielbeginn;
  const fromInput = h('input', { type: 'text', value: fmtTime(game.scan?.samples?.length ? (game.scan.from ?? 0) : (sb?.von ?? game.scan?.from ?? 0)), style: { width: '90px' }, 'aria-label': 'Start' });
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
  // Schneller Scan (WebCodecs): Bilder per Hardware dekodieren, nur Schlüsselbilder + Stellen mit Änderungen lesen
  const fastBox = h('input', { type: 'checkbox', checked: localStorage.getItem('ps2:fast') !== '0',
    onChange: () => { try { localStorage.setItem('ps2:fast', fastBox.checked ? '1' : '0'); } catch { /* egal */ } updateWay(); } });
  const fastLabel = h('label', { class: 'row small', style: { gap: '6px' }, title: 'Dekodiert das Video direkt (Hardware, WebCodecs) statt es abzuspielen. Liest erst die Schlüsselbilder, dann jedes Bild ±3 s um jede Änderung.' },
    fastBox, 'Schneller Scan (WebCodecs, Hardware-Dekodierung)');
  const wayLine = h('div', { class: 'small muted scan-way' });
  const measureBox = h('div', { class: 'scan-measure' });
  async function updateWay() {
    clear(wayLine);
    if (!ctx.file) return;
    const pr = await probeVideo(ctx.file);
    clear(wayLine);
    const i = pr.info;
    const vid = i ? `${i.codec} ${i.breite}×${i.hoehe}, ${String(i.fps).replace('.', ',')} Bilder/s, Schlüsselbild alle ${String(i.schluesselbild_abstand_s).replace('.', ',')} s` : '';
    trackSel.style.display = fastBox.checked && pr.ok ? 'none' : '';
    if (!fastBox.checked) { wayLine.append(`Alter Weg (Video abspielen). ${vid}`); return; }
    if (pr.ok) { wayLine.append(h('b', {}, 'Schneller Scan möglich'), ` · ${vid}${pr.hw ? ' · Hardware' : ''}`); return; }
    wayLine.append(h('span', { style: { color: 'var(--warn)' } }, `Schneller Scan nicht möglich: ${pr.reason}. Es läuft der alte Weg (Video abspielen).`), vid ? ` ${vid}.` : '',
      pr.hint ? h('div', {}, `Tipp: ${pr.hint}.`) : null);
  }
  // auch bei Videos, die der Browser nicht abspielen kann (z. B. HEVC): Weg und Tipp sofort zeigen
  for (const ev of ['loadstart', 'loadedmetadata', 'error']) ctx.video.addEventListener(ev, updateWay);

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
  const gateEl = h('div');
  const probeEl = h('div', { class: 'stack' });
  const gapEl = h('div');
  const beginLine = h('div', { class: 'small muted' },
    sb?.t != null && sb.sprungball ? `Sprungball bei ${fmtTime(sb.t)} markiert – der Scan beginnt kurz davor, das Aufwärmen wird übersprungen.`
      : sb?.t != null ? `Spielbeginn bei ${fmtTime(sb.t)} (Uhr läuft von ${mmss(sb.len || 600)} an, Stand 0:0) – „Von“ steht kurz davor, Aufwärmen wird übersprungen.`
      : sb?.gesucht ? 'Spielbeginn nicht gefunden – „Von“ bitte selbst auf den Sprungball setzen.' : 'Spielbeginn noch nicht gesucht (Reiter „Anzeigetafel“ → „Alles prüfen“).');
  const probeBtn = h('button', { class: 'btn', onClick: () => probeOnly() }, '60-s-Probe');

  const paketBtn = h('button', { class: 'btn', onClick: () => exportPaket() }, 'Tafel-Testpaket exportieren');
  const paketStop = h('button', { class: 'btn ghost', style: 'display:none' }, 'Abbrechen');
  const paketStatus = h('p', { class: 'small muted' });
  // KI-Scan (empfohlen) und Scan ohne KI (lokal) – Bereich Von/Bis gilt für beide
  const range = () => {
    const d = ctx.video?.duration || 0;
    const from = Math.max(0, parseTime(fromInput.value) ?? 0), to = Math.min(d || Infinity, parseTime(toInput.value) || d);
    return { from, to: Number.isFinite(to) ? to : from };
  };
  const ki = kiScanCard(ctx, { range, onDone: () => { renderResult(); updateButtons(); renderMeasure(); ctx.refreshTabs(); } });
  for (const inp of [fromInput, toInput]) inp.addEventListener('change', () => ki.renderCost());
  const protoBtn = h('button', { class: 'btn', onClick: () => lernProtokoll() }, 'Lern-Protokoll herunterladen');
  const protoStatus = h('span', { class: 'small muted' });
  const lokal = h('details', { class: 'card faq', open: game.scan?.samples?.length && game.scan.weg !== 'ki' && !game.scan.finished ? true : undefined },
    h('summary', {}, 'Ohne KI scannen (kostenlos, auf deinem Rechner)'),
    h('div', { class: 'faq-body stack' },
      h('p', { class: 'hint small', style: { margin: 0 } }, 'Liest die Tafel mit dem eingebauten Ziffern-Netz. Kostet nichts, ist aber bei kleinen oder flackernden Tafeln schwächer als der KI-Scan. Das Video wird direkt dekodiert (Hardware) und in mehreren Rechenkernen gelesen; geht das nicht (z. B. HEVC), spielt die App das Video schnell ab. Du kannst pausieren und später fortsetzen.'),
      h('div', { class: 'row' }, stepSel, trackSel),
      h('div', { class: 'row' }, fastLabel), wayLine,
      h('div', { class: 'row' }, paddleLabel),
      h('div', { class: 'row' }, stabLabel),
      h('div', { class: 'row' }, startBtn, resumeBtn, stopBtn, probeBtn),
      progress, status, live, probeEl, measureBox));
  const el = h('div', { class: 'panel' },
    h('h2', {}, 'Video scannen'),
    h('p', { class: 'hint' }, 'Hier wird die Anzeigetafel im ganzen Video abgelesen. Daraus entstehen Spielstand-Verlauf, Uhr, Viertel und Teamfouls – die Grundlage für Körbe und Highlights.'),
    h('div', { class: 'row' }, h('span', { class: 'small muted' }, 'Von'), fromInput, h('span', { class: 'small muted' }, 'bis'), toInput,
      h('button', { class: 'btn sm', title: 'Video an den Sprungball spulen, dann klicken', onClick: () => sprungball() }, '🏀 Sprungball ist jetzt'),
      Number.isFinite(sb?.t) ? h('button', { class: 'btn sm ghost', onClick: () => { ctx.video.pause(); ctx.seek(sb.t); } }, 'Hin') : null),
    beginLine,
    gateEl,
    ki.el,
    lokal,
    oldHint, stats, gapEl,
    h('h3', {}, 'Spielstand-Verlauf'),
    nowBox,
    chart,
    h('p', { class: 'hint small' }, 'Oben: weiß = Heim, grau = Gast. Unten: Teamfouls je Viertel (rot ab dem 5. Foul = Bonus/Freiwürfe). Orange = Auszeit (TO), grau = Pause, lila Linie = neues Viertel. Klick in den Verlauf springt an die Stelle im Video.'),
    h('div', { class: 'row' },
      h('button', { class: 'btn', onClick: () => { clear(fixHost); fixHost.append(correctionCard(ctx, { onDone: () => { clear(fixHost); renderResult(); } })); } }, 'Stand an dieser Videostelle falsch?'),
      h('button', { class: 'btn ghost', onClick: () => { const n = exportTraining(game); toast(n ? `${n} Korrekturen exportiert.` : 'Noch keine Korrekturen.', n ? 'ok' : 'info'); } }, 'Korrekturen exportieren')),
    h('div', { class: 'card stack', style: { background: 'var(--panel2)' } },
      h('h3', { style: { margin: 0 } }, 'Lern-Protokoll'),
      h('p', { class: 'hint small', style: { margin: 0 } }, 'Eine ZIP-Datei mit den kniffligen Stellen dieses Scans: Bild der Tafel, was gelesen wurde, was der Verlauf daraus gemacht hat und warum die Stelle schwierig war (z. B. Ablesungen uneinig, Wert gegen die Regeln, nichts erkannt). Lade sie im Chat hoch – damit wird die Erkennung im nächsten Update besser. Nur die Tafel, keine Personen, keine Namen.'),
      h('div', { class: 'row' }, protoBtn, protoStatus)),
    h('details', { class: 'card faq' },
      h('summary', {}, 'Mehr: Verlauf exportieren · Tafel-Testpaket'),
      h('div', { class: 'faq-body stack' },
        h('h3', {}, 'Verlauf zum Synchronisieren'),
        h('p', { class: 'hint small' }, 'Eine Zeile je Ereignis mit Videozeit, Viertel, Spieluhr, gespielter Zeit und Stand: Start, jeder Korb, Korrekturen des Kampfgerichts, Auszeiten und Pausen (Beginn/Ende), Viertelbeginn, Uhr-Korrekturen, unlesbare Stellen und jede volle Minute.'),
        h('div', { class: 'row' },
          h('button', { class: 'btn', onClick: () => exportVerlauf('csv') }, 'Verlauf als CSV'),
          h('button', { class: 'btn ghost', onClick: () => exportVerlauf('json') }, 'Verlauf als JSON')),
        h('h3', {}, 'Tafel-Testpaket'),
        h('p', { class: 'hint small' }, 'Zum Verbessern der Tafel-Erkennung an echten Spielen: eine ZIP-Datei mit Ausschnitten der Anzeigetafel (2 Bilder pro Sekunde je Feld, nur die Tafel, keine Personen), den Feld-Boxen und – falls geladen – dem Spielbericht ohne Namen. Bereich: Von/Bis oben. Etwa 40 MB pro Stunde.'),
        h('div', { class: 'row' }, paketBtn, paketStop), paketStatus)),
    fixHost);

  /** Sprungball an der aktuellen Videostelle markieren: Spielbeginn = jetzt, „Von“ 3 s davor. */
  function sprungball() {
    if (!ctx.url || !Number.isFinite(ctx.video?.currentTime)) return toast('Erst das Video laden und an den Sprungball spulen.', 'err');
    const t = Math.round(ctx.video.currentTime * 10) / 10, von = Math.max(0, Math.round((t - 3) * 10) / 10);
    const c = structuredClone(game.calibration || {});
    c.spielbeginn = { ...(c.spielbeginn || {}), t, von, len: 600, auto: false, sicher: true, manuell: true, sprungball: true, gesucht: c.spielbeginn?.gesucht || new Date().toISOString() };
    ctx.save({ calibration: c }, true);
    fromInput.value = fmtTime(von);
    clear(beginLine); beginLine.append(`Sprungball bei ${fmtTime(t)} markiert – der Scan beginnt bei ${fmtTime(von)}, das Aufwärmen wird übersprungen.`);
    ki.renderCost();
    toast(`Sprungball bei ${fmtTime(t)} – Scan ab ${fmtTime(von)}.`, 'ok');
  }

  async function lernProtokoll() {
    if (!game.scan?.samples?.length) return toast('Erst scannen – dann gibt es ein Protokoll.', 'err');
    if (!ctx.url) return toast('Bitte zuerst das Video auswählen (für die Bilder der Tafel).', 'err');
    protoBtn.disabled = true; protoStatus.textContent = 'Suche knifflige Stellen …';
    try {
      const { baueProtokoll } = await import('./protokoll.js');
      const res = await baueProtokoll(ctx, { onProgress: (txt) => { protoStatus.textContent = txt; } });
      download(res.name, res.blob, 'application/zip');
      protoStatus.textContent = `Fertig: ${res.stellen} Stellen, ${String(res.mb).replace('.', ',')} MB – Datei ${res.name}. Lade sie im Chat hoch.`;
    } catch (e) { protoStatus.textContent = `Nicht fertig: ${e.message}`; toast(e.message, 'err'); }
    finally { protoBtn.disabled = false; }
  }

  async function exportPaket() {
    if (!ctx.url) { toast('Bitte zuerst das Video auswählen.', 'err'); return; }
    if (!Object.keys(game.calibration?.fields || {}).length) { toast('Erst die Anzeigetafel einrichten (Reiter Anzeigetafel).', 'err'); return; }
    const from = Math.max(0, parseTime(fromInput.value) ?? 0), to = Math.min(ctx.video.duration, parseTime(toInput.value) || ctx.video.duration);
    if (!(to > from)) { toast('Bereich Von/Bis prüfen.', 'err'); return; }
    let stopPaket = false;
    paketStop.onclick = () => { stopPaket = true; };
    paketBtn.disabled = true; paketStop.style.display = '';
    paketStatus.textContent = 'Starte …';
    try {
      const { exportTestpaket } = await import('./testpaket.js');
      const res = await exportTestpaket({ ctx, game, from, to, useStab: stabBox.checked, preferFast: fastBox.checked, shouldStop: () => stopPaket,
        onProgress: (txt, p) => { paketStatus.textContent = `${txt} (${Math.round(p * 100)} %)`; } });
      download(res.name, res.blob, 'application/zip');
      paketStatus.textContent = `Fertig: ${res.info.bilder} Zeitpunkte, ${res.info.flimmer} Flimmer-Stellen, ${String(res.info.mb).replace('.', ',')} MB, ${Math.round(res.info.ms / 1000)} s (${res.info.weg === 'webcodecs' ? 'schneller Weg' : 'alter Weg'}). Datei: ${res.name}`;
      toast('Tafel-Testpaket gespeichert.', 'ok');
    } catch (err) {
      paketStatus.textContent = `Nicht fertig: ${err.message}`;
      toast(`Tafel-Testpaket: ${err.message}`, 'err');
    } finally { paketBtn.disabled = false; paketStop.style.display = 'none'; }
  }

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
    if (!f.home || !f.away) { toast('Bitte zuerst unter „Anzeigetafel“ die Tafel einrichten.', 'err'); return false; }
    return true;
  }
  /** Neuer Scan erst, wenn Heim, Gast und Uhr an mindestens einer Stelle bestätigt sind (je Abschnitt). */
  function gateOk({ quiet = false } = {}) {
    const st = confirmState(game.calibration);
    if (!st.ok && !quiet) toast('Erst unter „Anzeigetafel“ die Tafel einrichten und „Stimmt – übernehmen“ klicken (Heim, Gast, Uhr).', 'err');
    return st.ok;
  }
  function renderGate() {
    clear(gateEl);
    const st = confirmState(game.calibration);
    const sets = fieldSets(game.calibration);
    if (st.ok) return;
    gateEl.append(h('div', { class: 'card warn-box stack' },
      h('div', { class: 'small' }, h('b', {}, 'Scan noch gesperrt: '), `Unter „Anzeigetafel“ fehlt noch ${st.fehlt.map((x) => (sets.length > 1 ? `ab ${fmtTime(x.ab)}: ${x.text}` : x.text)).join(' · ')}. Dort die Tafel einrichten oder ansehen und „Stimmt – übernehmen“ klicken – so scannt die App keine Stunde mit falschen Feldern.`),
      h('div', { class: 'row' }, h('button', { class: 'btn sm primary', onClick: () => ctx.showTab('calib') }, 'Zur Anzeigetafel'))));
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

  async function start(resume, { forceOld = false, asked = false, skipProbe = false } = {}) {
    if (running || !check()) return;
    if (!resume && !gateOk()) { renderGate(); return; }
    const prev = game.scan;
    if (!resume && !asked && prev?.samples?.length && !confirm('Vorhandenen Scan verwerfen und neu starten?')) return;
    // Weg wählen: schnell (WebCodecs), wenn möglich – beim Fortsetzen derselbe Weg wie vorher
    const pr = await probeVideo(ctx.file);
    // 60-Sekunden-Probe vor dem großen Scan: unter 90 % lesbar → erst einrichten
    if (!resume && !skipProbe) {
      const from0 = Math.max(0, parseTime(fromInput.value) ?? 0), to0 = Math.min(ctx.video.duration, parseTime(toInput.value) || ctx.video.duration);
      const sum = await runProbe(pr, from0, to0, Number(stepSel.value), { forceOld });
      if (!sum) return;
      if (!sum.ok) { renderProbe(sum, true); return; }
    }
    const fastOk = !forceOld && fastBox.checked && pr.ok;
    if (resume ? prev?.weg === 'webcodecs' && fastOk : fastOk) return startFast(resume, pr);
    if (!forceOld && fastBox.checked && !pr.ok) toast(`Schneller Scan nicht möglich: ${pr.reason}. Es läuft der alte Weg.${pr.hint ? ` Tipp: ${pr.hint}.` : ''}`, 'info');
    const timer = phaseTimer();
    timer.start('laden');
    const video = ctx.video, duration = video.duration;
    const step = resume && prev ? prev.step : Number(stepSel.value);
    const from = resume && prev ? prev.from : Math.max(0, parseTime(fromInput.value) ?? 0);
    const to = resume && prev ? prev.to : Math.min(duration, parseTime(toInput.value) || duration);
    const samples = resume && prev ? [...prev.samples] : [];
    const todo = todoOf(resume ? prev : null, from, to, step);
    if (!todo.length) return toast('Scan ist schon fertig.', 'ok');
    const fast = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
    const nTracks = fast ? Math.max(1, Number(trackSel.value) || 1) : 1;
    // Feld-Abschnitte (Kamera bewegt): Stücke an den Grenzen teilen, jedes Stück liest mit den Feldern seines Abschnitts
    const sets = fieldSets(game.calibration);
    const plan = splitTodo(splitAtSets(todo, sets).map(([a, b]) => [a, b]), nTracks);
    const totalTodo = todo.reduce((s, [a, b]) => s + (b - a), 0);

    running = true; stopFlag = false; updateButtons();
    // Scan-Dauer messen (Prüfbericht): jeder Lauf von Start bis Ende, auch Pausieren/Fortsetzen
    const runStart = Date.now();
    const prevRuns = resume && prev?.runs ? prev.runs : [];
    const runInfo = () => ({
      ab: new Date(runStart).toISOString(), ms: Date.now() - runStart, video_s: Math.round(processed),
      spuren: tracks?.length || 1, ausgleich: !!stab, zweitmeinung: !!paddle,
      aufloesung: video.videoWidth ? [video.videoWidth, video.videoHeight] : null, schritt_s: step,
    });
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
          const tp = performance.now();
          try { const q = await paddleRead(job.img); if (q.txt) job.smp[5][job.short] = `${q.txt}|${q.conf.toFixed(2)}`; pDone++; } catch { /* einzelne Fehler egal */ }
          timer.add('zweit_rechenzeit', performance.now() - tp);
        }
      } finally { pumping = false; }
    }
    // Kamera-Ausgleich je Feld-Abschnitt: Referenzbild der Tafel an der Stelle, an der sie eingerichtet wurde
    const csets = fieldSets(calibration);
    const stabs = [];
    for (const s of csets) {
      let st = null;
      if (stabBox.checked && Object.keys(s.fields || {}).length) {
        try {
          const refT = Number.isFinite(s.refT) ? s.refT : s.ab > 0 ? s.ab + 2 : video.currentTime;
          if (Math.abs(video.currentTime - refT) > 0.3) await seekTo(video, refT);
          st = createStabilizer(video, s.fields);
        } catch { st = null; }
      }
      stabs.push(st);
    }
    const stab = stabs.some(Boolean) ? stabs : null;
    const tracks = plan.map((chunks, i) => {
      let v = video;
      if (i > 0) {
        v = document.createElement('video');
        v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = ctx.url;
        strip.append(h('div', { class: 'track' }, v, h('span', { class: 'small' }, `Spur ${i + 1}`)));
      }
      return { v, chunks, pos: chunks[0][0], readers: {}, last: null, rate: 16 };
    });
    // Leser je Feld-Abschnitt (eigene Felder, eigener Kamera-Ausgleich)
    const readerFor = (tr, tt) => {
      const si = setIndexAt(csets, tt);
      if (!tr.readers[si]) tr.readers[si] = createReader(csets[si].fields, { learn: false, stab: stabs[si] });
      return tr.readers[si];
    };

    const onSample = (tr, t) => {
      const { row: r, res: rr, crops, shift } = readerFor(tr, t).read(tr.v);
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
      ctx.save({ scan: { step, from, to, samples: sorted(), todo: remaining(), runs: [...prevRuns, { ...runInfo(), offen: true }] } });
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

    let missCount = 0, reread = 0;
    try {
      video.pause(); video.muted = true;
      timer.start('lesen');
      await Promise.all(tracks.map(runTrack));
      timer.start('nachlesen');
      // Luecken (ausgefallene Bilder) gezielt nachlesen
      if (!stopFlag && fast) {
        const ts = sorted().map((x) => x[0]);
        const miss = [];
        for (let i = 1; i < ts.length; i++) for (let t = ts[i - 1] + step; t < ts[i] - step * 0.5; t += step) miss.push(t);
        missCount = miss.length;
        let k = 0;
        for (const t of miss) {
          if (stopFlag) break;
          await seekTo(video, t); onSample(tracks[0], t);
          if (++k % 10 === 0) status.textContent = `Lücken nachlesen: ${k} von ${miss.length}`;
        }
        reread = k;
      }
      timer.start('zweit');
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
    const final = sorted();
    timer.start('verlauf');
    try { if (final.length) { scoreChanges(final, scoreOpts(game)); analyse(final, scoreOpts(game)); } } catch { /* Messung egal */ }
    const phasen = timer.result();
    const run = { ...runInfo(), weg: 'video', phasen };
    const scanStats = {
      weg: 'video', phasen_ms: phasen, gesamt_ms: run.ms, tempo: run.ms ? Math.round(((to - from) / (run.ms / 1000)) * 10) / 10 : null,
      ablesungen: final.length, ausgefallen: missCount, nachgelesen: reread, zweit_aufrufe: pDone, zweit_warteschlange_max: 6000,
      spuren: tracks.length, kamera_ausgleich: !!stab, video: pr.info || null,
    };
    ctx.save({ scan: { weg: 'video', step, from, to, samples: final, todo: left, doneUntil: finished ? to : undefined, finished, runs: [...prevRuns, run], stats: scanStats } }, true);
    running = false;
    updateButtons(); renderResult(); renderMeasure(); ctx.refreshTabs();
    toast(stopFlag ? 'Scan pausiert und gesichert.' : `Scan fertig.${pDone ? ` Zweitmeinung an ${pDone} unsicheren Stellen.` : ''}`, 'ok');
  }

  /**
   * 60-Sekunden-Probe: liest die erste Minute ab Spielbeginn (schneller Weg, sonst Video springen) und wertet aus,
   * wie viel lesbar war. Ergebnis in calibration.probe (Prüfbericht) und als Kasten über dem Ergebnis.
   */
  async function runProbe(pr, from, to, step, { forceOld = false } = {}) {
    if (running) return null;
    const c = game.calibration || {};
    const beginn = c.spielbeginn?.t;
    const a = Number.isFinite(beginn) && beginn >= from - 1 && beginn < to - 10 ? beginn : from;
    const b = Math.min(to, a + 60);
    running = true; updateButtons();
    status.textContent = `60-Sekunden-Probe ab ${fmtTime(a)} …`;
    const t0 = performance.now();
    let samples = null, shifts = [], weg = 'video';
    try {
      if (!forceOld && fastBox.checked && pr.ok) {
        try { ({ samples, shifts } = await fastProbe({ ctx, probe: pr, calibration: structuredClone(c), from: a, to: b, step: Math.min(step, 1), useStab: stabBox.checked })); weg = 'webcodecs'; } catch { samples = null; }
      }
      if (!samples) {
        const v2 = await openVideo(ctx.url);
        try {
          const times = [];
          for (let t = a; t <= b; t += Math.max(1, step)) times.push(t);
          samples = (await readTimes(v2, structuredClone(c), times, { onProgress: (i, n) => { status.textContent = `60-Sekunden-Probe: ${i}/${n} …`; } })).map((r) => r.sample);
        } finally { v2.removeAttribute('src'); v2.load(); }
      }
    } finally { running = false; updateButtons(); }
    const sum = probeSummary(samples, { shifts });
    sum.von = a; sum.bis = b; sum.weg = weg; sum.ms = Math.round(performance.now() - t0);
    const c2 = structuredClone(game.calibration || {});
    c2.probe = { am: new Date().toISOString(), von: a, bis: b, weg, n: sum.n, gesamt: Math.round(sum.gesamt * 1000) / 1000, felder: sum.felder, hinweise: sum.hinweise, ms: sum.ms };
    ctx.save({ calibration: c2 });
    status.textContent = '';
    renderProbe(sum, false);
    return sum;
  }
  async function probeOnly() {
    if (running || !check()) return;
    const pr = await probeVideo(ctx.file);
    await runProbe(pr, Math.max(0, parseTime(fromInput.value) ?? 0), Math.min(ctx.video.duration, parseTime(toInput.value) || ctx.video.duration), Number(stepSel.value));
  }
  function renderProbe(sum, blocked) {
    clear(probeEl);
    if (!sum) return;
    const pct = (v) => `${Math.round((v || 0) * 100)} %`;
    const f = sum.felder || {};
    probeEl.append(h('div', { class: `card stack ${sum.ok ? '' : 'warn-box'}` },
      h('div', { class: 'small' }, h('b', {}, `60-Sekunden-Probe (${fmtTime(sum.von)}–${fmtTime(sum.bis)}): ${pct(sum.gesamt)} lesbar`),
        ` · Heim ${pct(f.home?.lesbar)} · Gast ${pct(f.away?.lesbar)} · Uhr ${pct(f.clock?.lesbar)} · ${sum.n} Bilder in ${(sum.ms / 1000).toFixed(1).replace('.', ',')} s`),
      sum.ok ? h('div', { class: 'small muted' }, 'Gut – der große Scan lohnt sich.')
        : h('div', { class: 'stack' },
          h('div', { class: 'small' }, 'Unter 90 % – bitte erst einrichten, bevor eine Stunde gescannt wird:'),
          h('ul', { class: 'small', style: { margin: 0, paddingLeft: '18px' } }, ...sum.hinweise.map((x) => h('li', {}, x))),
          h('div', { class: 'row' },
            h('button', { class: 'btn sm primary', onClick: () => ctx.showTab('calib') }, 'Zur Anzeigetafel'),
            blocked ? h('button', { class: 'btn sm ghost', onClick: () => { clear(probeEl); start(false, { asked: true, skipProbe: true }); } }, 'Trotzdem scannen') : null))));
  }

  /** Schneller Scan (WebCodecs). Bei einem Fehler unterwegs: Hinweis und alter Weg. */
  async function startFast(resume, pr) {
    const prev = game.scan;
    const video = ctx.video, duration = video.duration;
    const step = resume && prev ? prev.step : Number(stepSel.value);
    const from = resume && prev ? prev.from : Math.max(0, parseTime(fromInput.value) ?? 0);
    const to = resume && prev ? prev.to : Math.min(duration, parseTime(toInput.value) || duration);
    running = true; stopFlag = false; updateButtons();
    const timer = phaseTimer();
    const runStart = Date.now();
    const prevRuns = resume && prev?.runs ? prev.runs : [];
    const calibration = structuredClone(game.calibration);
    video.pause();
    const report = (txt, frac) => { status.textContent = txt; bar.style.width = `${Math.min(100, Math.max(0, frac * 100)).toFixed(1)}%`; };
    report('Schneller Scan startet …', 0);
    let res;
    try {
      res = await fastScan({
        ctx, probe: pr, calibration, from, to, step, resume, prev, timer, report,
        useStab: stabBox.checked, usePaddle: paddleBox.checked, shouldStop: () => stopFlag,
        save: (part) => ctx.save({ scan: { weg: 'webcodecs', step, from, to, finished: false, runs: prevRuns, ...part } }),
      });
    } catch (err) {
      running = false; updateButtons();
      toast(`Schneller Scan abgebrochen (${err.message}). Es läuft der alte Weg.`, 'err');
      return start(false, { forceOld: true, asked: true, skipProbe: true });
    }
    const phasen = timer.result();
    const ms = Date.now() - runStart;
    const run = { ab: new Date(runStart).toISOString(), ms, weg: 'webcodecs', video_s: Math.round(to - from), phasen, spuren: res.stats.worker, ausgleich: res.stats.kamera_ausgleich, zweitmeinung: !!res.stats.zweit_aufrufe, aufloesung: pr.info ? [pr.info.breite, pr.info.hoehe] : null, schritt_s: step };
    const runs = [...prevRuns, run];
    const totalMs = runs.filter((r) => r.weg === 'webcodecs').reduce((s, r) => s + (r.ms || 0), 0);
    const scanStats = { ...res.stats, phasen_ms: phasen, gesamt_ms: ms, tempo: res.finished && totalMs ? Math.round(((to - from) / (totalMs / 1000)) * 10) / 10 : null };
    ctx.save({ scan: { weg: 'webcodecs', step, from, to, samples: res.samples, finished: res.finished, phase: res.phase, todo: res.todo, fein: res.fein, doneUntil: res.finished ? to : undefined, runs, stats: scanStats } }, true);
    running = false;
    updateButtons(); renderResult(); renderMeasure(); ctx.refreshTabs();
    toast(res.finished ? `Scan fertig in ${fmtTime(totalMs / 1000)}${scanStats.tempo ? ` (${scanStats.tempo}× Echtzeit)` : ''}.` : 'Scan pausiert und gesichert.', 'ok');
  }

  /** Messung des letzten Scans: Zeit je Phase, Zähler, Video-Daten. */
  function renderMeasure() {
    clear(measureBox);
    const st = game.scan?.stats;
    if (!st?.phasen_ms) return;
    const tot = Object.entries(st.phasen_ms).filter(([k]) => k !== 'zweit_rechenzeit').reduce((s, [, v]) => s + v, 0) || 1;
    const sec = (ms) => `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0).replace('.', ',')} s`;
    const v = st.video || {};
    const facts = [
      st.ablesungen != null ? `${st.ablesungen} Ablesungen` : null,
      st.grob_bilder != null ? `Grob ${st.grob_gelesen ?? st.grob_bilder} gelesen / ${st.grob_dekodiert ?? '–'} dekodiert (${st.grob_modus === 'schluessel' ? 'Schlüsselbilder' : '1 pro Sekunde'})` : null,
      st.fein_bilder != null ? `Fein ${st.fein_gelesen ?? st.fein_bilder} gelesen / ${st.fein_dekodiert ?? '–'} dekodiert in ${st.fein_fenster} Stellen (${st.fein_sekunden} s; Anlass Punkte ${st.fein_anlass?.punkte ?? 0}, Uhr ${st.fein_anlass?.uhr ?? 0}, Viertel ${st.fein_anlass?.viertel ?? 0})` : null,
      st.ausgefallen != null ? `ausgefallene Bilder ${st.ausgefallen}, nachgelesen ${st.nachgelesen}` : null,
      st.zweit_aufrufe != null ? `PaddleOCR-Aufrufe ${st.zweit_aufrufe}` : null,
      st.worker ? `${st.worker} Worker, ${st.decoder} Decoder${st.hw ? ', Hardware' : ''}` : st.spuren ? `${st.spuren} Spuren` : null,
      st.lesefehler ? `Lesefehler ${st.lesefehler}` : null,
    ].filter(Boolean);
    measureBox.append(h('details', { class: 'card faq', open: true },
      h('summary', {}, `Messung: ${st.weg === 'webcodecs' ? 'schneller Scan' : 'alter Weg'} · ${sec(st.gesamt_ms || tot)}${st.tempo ? ` · ${String(st.tempo).replace('.', ',')}× Echtzeit` : ''}`),
      h('div', { class: 'faq-body stack' },
        h('table', { class: 'measure-table' }, h('tbody', {},
          ...Object.entries(st.phasen_ms).map(([k, ms]) => h('tr', {}, h('td', {}, PHASEN[k] || k), h('td', { class: 'num' }, sec(ms)), h('td', { class: 'num dim' }, k === 'zweit_rechenzeit' ? '' : `${Math.round((ms / tot) * 100)} %`))))),
        h('p', { class: 'small muted', style: { margin: 0 } }, facts.join(' · ')),
        v.codec ? h('p', { class: 'small muted', style: { margin: 0 } }, `Video: ${v.codec}${v.codec_string ? ` (${v.codec_string})` : ''}, ${v.breite}×${v.hoehe}, ${String(v.fps).replace('.', ',')} Bilder/s, ${v.dauer_s ? fmtTime(v.dauer_s) : ''}, Schlüsselbild alle ${String(v.schluesselbild_abstand_s).replace('.', ',')} s (längster Abstand ${String(v.schluesselbild_max_s).replace('.', ',')} s)`) : null)));
  }

  function updateButtons() {
    const s = game.scan;
    startBtn.disabled = running || ki.running || !gateOk({ quiet: true });
    probeBtn.disabled = running || ki.running;
    resumeBtn.style.display = !running && s?.samples?.length && !s.finished && s.weg !== 'ki' ? '' : 'none';
    ki.updateButtons();
    if (s?.weg === 'ki') { if (!running) { bar.style.width = '0%'; status.textContent = ''; } return; }
    stopBtn.style.display = running ? '' : 'none';
    if (!running && s && s.weg === 'webcodecs' && !s.finished) {
      bar.style.width = s.phase === 'grob' ? '30%' : '75%';
      status.textContent = `Pausiert im ${s.phase === 'grob' ? 'Grobdurchgang' : s.phase === 'fein' ? 'Feindurchgang' : 'letzten Schritt'} – „Fortsetzen“ macht dort weiter.`;
    } else if (!running && s) {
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
    if (readable < 0.6) stats.append(h('p', { class: 'hint', style: { gridColumn: '1 / -1', color: 'var(--warn)' } }, 'Viele Ablesungen sind unlesbar. Öffne unter „Anzeigetafel“ „Ansehen / korrigieren“: Sitzen die Rahmen? Liest ein Feld falsch, dort „Liest falsch? – Merken“.'));
    renderGaps();
    drawChart(ch);
  }

  /** Abschnitte ohne sichere Ablesungen – ausdrücklich zeigen, nie still überspringen. */
  function renderGaps() {
    clear(gapEl);
    const s = game.scan;
    if (!s?.samples?.length) return;
    const a = analyse(s.samples, scoreOpts(game));
    const L = a.luecken || [];
    const info = a.beginn != null && !Number.isFinite(game.calibration?.spielbeginn?.t) ? h('div', { class: 'small muted' }, `Spielbeginn laut Uhr: ${fmtTime(a.beginn)} (davor zählt der Verlauf nicht).`) : null;
    if (!L.length) { if (info) gapEl.append(info); if (s.finished) gapEl.append(h('div', { class: 'small muted' }, '✓ Keine Lücken: überall sichere Ablesungen.')); return; }
    const sum = Math.round(L.reduce((x, g) => x + (g.bis - g.von), 0));
    gapEl.append(h('div', { class: 'card warn-box stack' },
      h('div', { class: 'small' }, h('b', {}, `Achtung: ${L.length} ${L.length === 1 ? 'Abschnitt' : 'Abschnitte'} ohne sichere Ablesungen (${fmtTime(sum)} Video)`), ' – dort fehlen Körbe oder ihre Zeit ist unsicher.'),
      ...L.map((g) => h('div', { class: 'row' },
        h('span', { class: 'small' }, g.text),
        h('button', { class: 'btn sm ghost', onClick: () => { ctx.video.pause(); ctx.seek(g.von + 2); } }, 'Hin'))),
      h('div', { class: 'small muted' }, 'Tipp: Ist die Tafel dort verschoben, unter „Anzeigetafel“ → „Lage prüfen“ und dort neu markieren; danach den Abschnitt neu scannen.'),
      info));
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
  renderMeasure(); updateWay(); renderGate();
  if (game.calibration?.probe && !game.scan?.samples?.length) renderProbe({ ...game.calibration.probe, ok: game.calibration.probe.gesamt >= 0.9 }, false);
  const off = ctx.onFrame(() => { const opts = scoreOpts(game); drawChart(game.scan?.samples?.length ? scoreChanges(game.scan.samples, opts) : null); renderNow(); });

  updateButtons();
  requestAnimationFrame(renderResult);
  return { el, destroy() { stopFlag = true; ki.destroy(); off(); for (const ev of ['loadstart', 'loadedmetadata', 'error']) ctx.video.removeEventListener(ev, updateWay); } };
}
