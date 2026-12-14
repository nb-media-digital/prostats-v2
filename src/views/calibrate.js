// Schritt 1: Boxen um die Ziffern der Anzeigetafel ziehen. Den Rest stellt die Erkennung selbst ein:
// Anzahl Ziffern, Helligkeit, Neigung, Strichstaerke. Mit "20-Stellen-Check" und "Merken" lernt sie dazu.
import * as store from '../store.js';
import { boardOf, withBoard } from '../core/club.js';
import { h, clear, toast, fmtTime } from '../ui/dom.js';
import { recognize, addSamples, VARIANTS } from '../core/digits.js';
import { FIELD_DEFS, readField, shownValue, grab, optsFor, seekTo, readImage, layoutFrom } from './frame.js';
import { prepare, teachSlots } from '../core/net.js';
import { findFields, sameBoard, boardMajority } from '../core/board.js';
import { fieldSets, plausibility } from '../core/tafel.js';
import { checkCard, scanRange } from './tafelcheck.js';

export function calibratePanel(ctx) {
  const { game, video } = ctx;
  const calib = () => game.calibration || { fields: {} };
  let activeKey = 'home', lastRes = null, lastImg = null, checking = false, checkResult = null;
  // Abschnitt, dessen Felder bearbeitet werden: -1 = Grundfelder, sonst Index in calibration.abschnitte
  // (eigene Felder ab der Stelle, an der sich die Kamera bewegt hat)
  let sec = -1;
  const box = (c) => (sec >= 0 && c.abschnitte?.[sec] ? c.abschnitte[sec] : c);
  const curFields = () => box(calib()).fields || {};
  /** Zeitbereich des bearbeiteten Abschnitts innerhalb des Scan-Bereichs. */
  const secRange = () => {
    const { von, bis } = scanRange(game, video.duration);
    const sets = fieldSets(calib()), s = sets.find((x) => x.i === sec) || sets[0];
    const from = Math.max(von, s.ab), to = Math.min(bis, Number.isFinite(s.bis) ? s.bis : bis);
    return to - from > 5 ? { from, to } : { from: s.ab, to: Number.isFinite(s.bis) ? s.bis : bis };
  };

  const fieldsEl = h('div', { class: 'fields' });
  const editor = h('div', { class: 'stack' });
  const checkEl = h('div', { class: 'stack' });
  const presetsEl = h('div', { class: 'stack' });
  const secEl = h('div', { class: 'row sections' });
  const card = checkCard(ctx, { onSection: (si) => { sec = si; lastRes = null; render(); }, onChange: () => { renderSections(); } });
  const el = h('div', { class: 'panel' },
    h('h2', {}, 'Anzeigetafel einrichten'), secEl,
    h('p', { class: 'hint' }, 'Spule an eine Stelle, an der die Tafel gut zu sehen ist. Entweder die ganze Tafel markieren (die App findet die Felder selbst) oder je Feld eine Box ziehen: oben und unten eng an den Ziffern, links Platz für eine zweite Ziffer. Danach „20 Stellen prüfen“: Die App findet die Ziffernplätze selbst.'),
    fieldsEl, editor, checkEl, card.el, h('hr', { style: { border: 0, borderTop: '1px solid var(--line)', margin: 0, width: '100%' } }), presetsEl);

  function setField(key, patch) {
    const c = structuredClone(calib());
    const b = box(c);
    b.fields = b.fields || {};
    b.fields[key] = { ...(b.fields[key] || {}), ...patch };
    if (patch.x !== undefined && ctx.video?.videoWidth) b.refT = ctx.video.currentTime;   // Referenzbild fuer den Kamera-Ausgleich
    ctx.save({ calibration: c });
    ctx.redraw();
    ctx.refreshTabs();
  }

  function startDraw() {
    if (!ctx.url) return toast('Bitte zuerst das Video auswählen.', 'err');
    video.pause();
    ctx.stage.classList.add('drawing');
    ctx.draw = {
      temp: null,
      onRect: (rect) => {
        const old = curFields()[activeKey] || {};
        // neue Box: gelernte Beispiele bleiben (gleiche Tafel), bewaehrte Einstellung wird neu gesucht
        // neue Box: Ziffernplaetze und Gelerntes passen nicht mehr (andere Lage) -> neu bestimmen
        setField(activeKey, { x: rect.x, y: rect.y, w: rect.w, h: rect.h, samples: [], prefer: null, maxDigits: old.maxDigits || null, layout: null });
        ctx.stage.classList.remove('drawing');
        ctx.draw = null;
        render();
      },
    };
    toast(`Jetzt im Video eine Box um „${FIELD_DEFS[activeKey].label}“ ziehen.`);
  }

  // ---------- Ganze Tafel: Felder automatisch finden ----------
  let finding = false;
  function startBoardDraw() {
    if (!ctx.url) return toast('Bitte zuerst das Video auswählen.', 'err');
    video.pause();
    ctx.stage.classList.add('drawing');
    ctx.draw = {
      temp: null,
      onRect: (rect) => { ctx.stage.classList.remove('drawing'); ctx.draw = null; autoFields(rect); },
    };
    toast('Jetzt im Video eine Box um die ganze Anzeigetafel ziehen.');
  }
  async function autoFields(rect) {
    if (finding) return;
    finding = true; render();
    try {
      const v2 = document.createElement('video');
      v2.muted = true; v2.preload = 'auto'; v2.src = ctx.url;
      await new Promise((res) => { v2.onloadeddata = res; v2.onerror = res; });
      const { from, to } = secRange();
      // Bezug: das Bild, auf dem die Box gezogen wurde. Bilder, in denen an dieser Stelle etwas anderes zu sehen ist
      // (Kamera bewegt, Werbung davor), zaehlen nicht mit – sonst findet die Suche gar nichts.
      const ref = grab(video, rect, 240);
      const refT = video.currentTime;
      const grabAt = async (times) => {
        const out = [];
        for (const t of times) { await seekTo(v2, t); const img = grab(v2, rect, 240); if (img) out.push(img); }
        return out;
      };
      let { keep: imgs, drop } = sameBoard(ref, await grabAt(Array.from({ length: 20 }, (_, i) => from + ((i + 0.5) / 20) * (to - from))));
      if (imgs.length < 10) {
        // zu wenige passende Bilder: dichter um die Stelle suchen, an der die Box gezogen wurde
        const a = Math.max(from, refT - 150), b = Math.min(to, refT + 150);
        const more = sameBoard(ref, await grabAt(Array.from({ length: 16 }, (_, i) => a + ((i + 0.5) / 16) * (b - a))));
        imgs = imgs.concat(more.keep);
      }
      if (ref) imgs.push(ref);
      v2.removeAttribute('src');
      const found = findFields(imgs);
      if (!found || (!found.home && !found.clock)) { toast('Auf der Tafel nichts gefunden, das sich im Spiel ändert. Box größer ziehen oder Felder einzeln setzen.', 'err'); return; }
      const c = structuredClone(calib());
      const bx = box(c);
      bx.fields = bx.fields || {};
      const names = [];
      for (const k of ['home', 'away', 'clock', 'period', 'foulsHome', 'foulsAway']) {
        const b = found[k];
        if (!b) continue;
        bx.fields[k] = { x: rect.x + b.x * rect.w, y: rect.y + b.y * rect.h, w: b.w * rect.w, h: b.h * rect.h, samples: [], prefer: null, maxDigits: null, layout: null };
        names.push(FIELD_DEFS[k].label);
      }
      if (ctx.video?.videoWidth) bx.refT = ctx.video.currentTime;
      ctx.save({ calibration: c }); ctx.redraw(); ctx.refreshTabs();
      toast(`Gefunden: ${names.join(', ')}.${drop.length ? ` ${drop.length} von 20 Bildern zeigten an dieser Stelle keine Tafel (Kamera bewegt?) – die Lage-Prüfung unten zeigt, wo.` : ''} Danach: 20-Stellen-Check, Spielbeginn, 3 Stellen bestätigen, Lage der Tafel.`, 'ok');
      finding = false; render();
      if (bx.fields.home && bx.fields.away) { await runCheck(); card.runAll({ start: sec < 0 }); }
    } finally { finding = false; render(); }
  }

  // ---------- Vorschau ----------
  const cropCanvas = h('canvas', { width: 10, height: 10, 'aria-label': 'Ausschnitt aus dem Video mit erkannten Ziffern' });
  const binCanvas = h('canvas', { width: 10, height: 10, 'aria-label': 'So sieht die Erkennung das Bild' });
  const bigValue = h('div', { class: 'big' }, '–');
  const statusLine = h('div', { class: 'small muted' }, '');

  function drawPreview() {
    const f = curFields()[activeKey];
    if (!f || !video.videoWidth) { bigValue.textContent = '–'; statusLine.textContent = ''; return; }
    const { img, res } = readField(video, activeKey, f);
    if (!img || !res) return;
    lastRes = res; lastImg = img;
    const scale = Math.min(4, 320 / img.width);
    for (const cv of [cropCanvas, binCanvas]) { cv.width = img.width; cv.height = img.height; cv.style.width = `${img.width * scale}px`; cv.style.imageRendering = 'pixelated'; }
    const cctx = cropCanvas.getContext('2d');
    cctx.putImageData(img, 0, 0);
    const bctx = binCanvas.getContext('2d');
    const out = bctx.createImageData(img.width, img.height);
    if (res.bin) res.bin.forEach((v, i) => { const c = v ? 235 : 20; out.data[i * 4] = c; out.data[i * 4 + 1] = c; out.data[i * 4 + 2] = c; out.data[i * 4 + 3] = 255; });
    else out.data.set(img.data);
    bctx.putImageData(out, 0, 0);
    for (const d of res.digits || []) {
      const sure = res.net ? d.p >= 0.6 : (d.ch !== '?' && d.score >= 0.8);
      if (res.net && d.ch === 'x') continue;
      for (const g of [cctx, bctx]) {
        g.strokeStyle = sure ? '#ECEDEF' : '#F5B94A'; g.lineWidth = 1;
        g.strokeRect(d.box.x0 + 0.5, d.box.y0 + 0.5, d.box.x1 - d.box.x0 - 1, d.box.y1 - d.box.y0 - 1);
      }
    }
    const shown = shownValue(activeKey, res) ?? (res.text || '–');
    bigValue.textContent = shown;
    bigValue.style.color = res.ok && res.conf >= 0.6 ? 'var(--text)' : 'var(--warn)';
    const n = res.digits?.length || 0;
    const v = VARIANTS[res.variant];
    statusLine.textContent = res.net ? `Neuronales Netz · ${f.layout.slots.length} Ziffernplätze · Sicherheit ${Math.round((res.conf || 0) * 100)} %` + (f.samples?.length ? ` · ${f.samples.filter((x) => x.f?.startsWith('n:')).length} gelernte Beispiele` : '')
      : res.empty ? 'Tafel aus oder kein Kontrast in der Box.'
      : `${n} ${n === 1 ? 'Ziffer' : 'Ziffern'} gefunden · ${res.tried} Einstellungen geprüft · Sicherheit ${Math.round((res.conf || 0) * 100)} %`
        + (v ? ` · ${v.inv ? 'dunkel auf hell' : 'hell auf dunkel'}` : '') + (f.samples?.length ? ` · ${f.samples.length} gelernte Beispiele` : '')
        + (res.digits?.some((d) => d.learned) ? ' · aus Gelerntem erkannt' : '');
    updateFieldValues();
  }

  const valueEls = {};
  function updateFieldValues() {
    const fields = curFields();
    for (const k of Object.keys(FIELD_DEFS)) {
      if (!valueEls[k]) continue;
      if (!fields[k] || !video.videoWidth) { valueEls[k].textContent = fields[k] ? 'gesetzt' : 'fehlt'; continue; }
      const { res } = k === activeKey && lastRes ? { res: lastRes } : readField(video, k, fields[k], { fast: true });
      valueEls[k].textContent = shownValue(k, res) ?? '?';
    }
  }

  // ---------- Beibringen ----------
  function teach(input) {
    const f = curFields()[activeKey];
    const want = input.value.replace(/[^\d.]/g, '');
    if (!f || !lastImg) return;
    if (!want) return toast('Bitte die richtige Zahl eintragen (bei der Uhr ohne Doppelpunkt, z. B. 216 für 2:16).', 'err');
    if (f.layout?.slots?.length) {
      const r = teachSlots(prepare(lastImg), f.layout, want, f.samples || []);
      if (!r.ok) return toast(`${want} hat mehr Stellen als die Box Ziffernplätze hat.`, 'err');
      setField(activeKey, { samples: r.samples });
      input.value = ''; drawPreview(); rereadAll();
      return toast(`Gemerkt: ${want}.`, 'ok');
    }
    // Gibt es eine Einstellung, mit der genau dieser Wert herauskommt?
    const res = recognize(lastImg, optsFor(activeKey, f, { target: want.replace('.', ''), prefer: null }));
    if (!res.matched) {
      // Keine passt: wenigstens die Anzahl der Stellen festhalten
      setField(activeKey, { maxDigits: Math.max(want.length, 1) });
      drawPreview();
      return toast(`Mit keiner Einstellung kommt ${want} heraus. Zieh die Box enger um die Ziffern (etwas Rand lassen) und versuch es noch mal.`, 'err');
    }
    const samples = addSamples(f.samples, res.digits, want.replace('.', ''), 8);
    setField(activeKey, { prefer: res.variant, samples });
    input.value = '';
    drawPreview();
    toast(`Gemerkt: ${want}. Die Erkennung nutzt das ab jetzt für diese Tafel.`, 'ok');
  }

  // ---------- 20-Stellen-Check ----------
  // 1) Holt die Boxen an 20 Stellen quer durchs Video.
  // 2) Bestimmt daraus die festen Ziffernplaetze je Feld (wo stehen Einer, Zehner, Doppelpunkt).
  // 3) Liest jede Stelle. Falsche Kachel antippen, echten Stand eintragen: die App lernt die Ziffern
  //    deiner Tafel und liest sofort alle Kacheln neu.
  let selected = null;
  async function runCheck() {
    const fields = curFields();
    if (!fields.home || !fields.away) return toast('Erst Heim- und Gast-Box setzen.', 'err');
    if (!ctx.url || checking) return;
    checking = true; selected = null; renderCheck();
    const v2 = document.createElement('video');
    v2.muted = true; v2.preload = 'auto'; v2.src = ctx.url;
    await new Promise((res) => { v2.onloadeddata = res; v2.onerror = res; });
    const { from, to } = secRange();
    const N = 20, points = [];
    const keys = Object.keys(FIELD_DEFS).filter((k) => fields[k]);
    // Umriss aller Felder: daran sieht man, ob an der Stelle ueberhaupt die Tafel steht (Kamera bewegt?)
    const fx = keys.map((k) => fields[k]);
    const ox0 = Math.min(...fx.map((f) => f.x)), oy0 = Math.min(...fx.map((f) => f.y));
    const outer = { x: ox0, y: oy0, w: Math.max(...fx.map((f) => f.x + f.w)) - ox0, h: Math.max(...fx.map((f) => f.y + f.h)) - oy0 };
    for (let i = 0; i < N && checking; i++) {
      const t = from + ((i + 0.5) / N) * (to - from);
      await seekTo(v2, t);
      const p = { t, read: {}, thumbs: {}, tafel: grab(v2, outer, 48) };
      for (const k of keys) { const img = grab(v2, fields[k]); if (img) p.thumbs[k] = img; }
      points.push(p);
      checkResult = { points, done: false };
      renderCheck();
    }
    v2.removeAttribute('src');
    // Stellen ohne Tafel an dieser Stelle markieren; sie zaehlen beim Einmessen nicht mit
    const ok = boardMajority(points.map((p) => p.tafel));
    points.forEach((p, i) => { p.fremd = !ok[i]; });
    // feste Ziffernplaetze je Feld aus allen 20 Bildern (nur die mit Tafel)
    const c = structuredClone(calib());
    const layoutCheck = {};
    for (const k of keys) {
      // Feinsuche dauert ein paar Sekunden je Feld: Hinweis zeigen und dem Browser Zeit zum Zeichnen geben
      checkResult = { points, done: false, status: `Suche die Ziffernplätze: ${FIELD_DEFS[k].label} …` };
      renderCheck();
      await new Promise((r) => setTimeout(r, 30));
      const imgs = points.filter((p) => !p.fremd).map((p) => p.thumbs[k]).filter(Boolean);
      const f = box(c).fields[k];
      const layout = layoutFrom(imgs, k, f);
      // Gegenprobe: feste Ziffernplätze nur, wenn sie in den Stichproben plausibler lesen als ohne
      // (falsch gesetzte Plätze lesen sonst überall dasselbe, z. B. „3“ statt 12, 0, 5, 9 …)
      const reads = (L) => imgs.map((im) => { const r = readImage(im, k, { ...f, layout: L }); return r?.ok || (FIELD_DEFS[k].clock && r?.text) ? r.text : null; });
      const clk = { clock: !!FIELD_DEFS[k].clock };
      const mit = layout?.slots?.length ? plausibility(reads(layout), clk) : -1, ohne = plausibility(reads(null), clk);
      f.layout = mit >= ohne + 2 ? layout : null;
      layoutCheck[k] = { mit, ohne, genommen: !!f.layout };
    }
    ctx.save({ calibration: c });
    checking = false;
    checkResult = { points, done: true, layoutCheck };
    console.info('Ziffernplätze (Gegenprobe mit/ohne):', JSON.stringify(layoutCheck));
    rereadAll();
  }

  function rereadAll() {
    if (!checkResult) return;
    const fields = curFields();
    for (const p of checkResult.points) for (const k of Object.keys(p.thumbs)) if (fields[k]) p.read[k] = readImage(p.thumbs[k], k, fields[k]);
    renderCheck();
    drawPreview();
  }

  function teachPoint(p, values) {
    const c = structuredClone(calib());
    let taught = 0;
    for (const [k, raw] of Object.entries(values)) {
      const f = box(c).fields?.[k], img = p.thumbs[k], text = String(raw ?? '').replace(/[^\d.]/g, '');
      if (!f || !img || !text) continue;
      if (f.layout?.slots?.length) {
        const r = teachSlots(prepare(img), f.layout, text, f.samples || []);
        if (!r.ok) { toast(`${FIELD_DEFS[k].label}: ${text} hat mehr Stellen als die Box Ziffernplätze (${f.layout.slots.length}).`, 'err'); continue; }
        f.samples = r.samples; taught++;
      } else {
        const t2 = text.replace(/\D/g, ''), res = recognize(img, optsFor(k, f, { target: t2, prefer: null }));
        if (res.matched) { f.samples = addSamples(f.samples, res.digits, t2, 8); f.prefer = res.variant; taught++; }
      }
    }
    ctx.save({ calibration: c });
    return taught;
  }

  function renderCheck() {
    clear(checkEl);
    checkEl.append(h('h3', {}, '20-Stellen-Check'),
      h('p', { class: 'hint' }, 'Liest die Tafel an 20 Stellen quer durchs Video und findet dabei selbst heraus, wo in jeder Box die Ziffern stehen. Liest eine Kachel falsch: antippen, den echten Stand eintragen, Enter. Die App lernt so die Ziffern deiner Tafel und liest sofort alle Kacheln neu. Nach 5–10 Korrekturen kennt sie meist alle Ziffern.'),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', disabled: checking, onClick: runCheck }, checking ? 'Prüfe …' : (checkResult ? 'Noch mal prüfen' : '20 Stellen prüfen')),
        checking ? h('button', { class: 'btn ghost', onClick: () => { checking = false; } }, 'Abbrechen') : null));
    if (!checkResult) return;
    const pts = checkResult.points;
    let sure = 0, prev = { home: -1, away: -1 };
    const grid = h('div', { class: 'check-grid' });
    const thumb = (img, height = 28) => {
      if (!img) return h('span');
      const cv = h('canvas', { width: img.width, height: img.height });
      cv.getContext('2d').putImageData(img, 0, 0);
      cv.style.height = `${height}px`; cv.style.width = 'auto';
      return cv;
    };
    const fremd = pts.filter((p) => p.fremd).length;
    pts.forEach((p, idx) => {
      if (p.fremd) {
        grid.append(h('button', { class: `check-item bad ${selected === idx ? 'sel' : ''}`, title: 'An dieser Stelle steht die Tafel nicht in der Box', onClick: () => { selected = null; video.pause(); ctx.seek(p.t); renderCheck(); } },
          h('div', { class: 'thumbs' }, thumb(p.tafel, 28)), h('div', { class: 'small' }, 'keine Tafel'), h('div', { class: 'small muted num' }, fmtTime(p.t))));
        return;
      }
      const hv = p.read.home, av = p.read.away;
      const okH = hv?.ok && hv.conf >= 0.6, okA = av?.ok && av.conf >= 0.6;
      // Punkte duerfen im Spiel nicht weniger werden: Ruecksprung = verdaechtig
      const dropped = (okH && hv.value < prev.home) || (okA && av.value < prev.away);
      if (okH) prev.home = hv.value; if (okA) prev.away = av.value;
      const good = okH && okA && !dropped;
      if (good) sure++;
      grid.append(h('button', {
        class: `check-item ${good ? 'good' : 'bad'} ${selected === idx ? 'sel' : ''}`, title: dropped ? 'Stand springt zurück – bitte prüfen' : '',
        onClick: () => { selected = idx; video.pause(); ctx.seek(p.t); renderCheck(); },
      },
      h('div', { class: 'thumbs' }, thumb(p.thumbs.home), thumb(p.thumbs.away)),
      h('div', { class: 'num' }, `${shownValue('home', hv) ?? '?'} : ${shownValue('away', av) ?? '?'}`),
      h('div', { class: 'small muted num' }, fmtTime(p.t))));
    });
    checkEl.append(h('div', { class: `small ${sure >= (pts.length - fremd) * 0.8 ? '' : 'warn-text'}` },
      checkResult.status || `${sure} von ${pts.length - fremd} Stellen sicher gelesen${checkResult.done ? '' : ' …'}${fremd ? ` · an ${fremd} Stelle(n) steht die Tafel nicht in der Box (Kamera bewegt?) – „Lage der Tafel“ unten zeigt, ab wann` : ''}`), grid);
    // Korrektur-Feld fuer die gewaehlte Kachel
    if (selected !== null && pts[selected] && checkResult.done) {
      const p = pts[selected];
      const keys = Object.keys(p.thumbs);
      const inputs = {};
      const row = h('div', { class: 'row' });
      for (const k of keys) {
        const cur = p.read[k];
        inputs[k] = h('input', { type: 'text', inputmode: 'numeric', value: cur?.text || '', style: { width: '80px' }, 'aria-label': FIELD_DEFS[k].label,
          onKeydown: (e) => { if (e.key === 'Enter') save(); } });
        row.append(h('label', { class: 'small muted', style: { display: 'flex', flexDirection: 'column', gap: '4px' } }, FIELD_DEFS[k].label, thumb(p.thumbs[k], 56), inputs[k]));
      }
      const save = () => {
        const values = Object.fromEntries(keys.map((k) => [k, inputs[k].value]));
        const n = teachPoint(p, values);
        if (!n) return;
        rereadAll();
        // naechste unsichere Kachel waehlen, damit man schnell durchkommt
        const next = pts.findIndex((q, i) => i > selected && !(q.read.home?.ok && q.read.away?.ok && q.read.home.conf >= 0.6 && q.read.away.conf >= 0.6));
        selected = next >= 0 ? next : null;
        if (selected !== null) ctx.seek(pts[selected].t);
        renderCheck();
        toast('Gemerkt. Alle Kacheln neu gelesen.', 'ok');
      };
      checkEl.append(h('div', { class: 'card stack', style: { background: 'var(--panel2)' } },
        h('div', { class: 'small' }, `Stelle ${fmtTime(p.t)}: echten Stand eintragen (bei der Uhr ohne Doppelpunkt, z. B. 915 für 9:15)`),
        row,
        h('div', { class: 'row' }, h('button', { class: 'btn primary', onClick: save }, 'Merken (Enter)'), h('button', { class: 'btn ghost', onClick: () => { selected = null; renderCheck(); } }, 'Schließen'))));
      requestAnimationFrame(() => inputs[keys[0]]?.focus());
    }
  }

  // ---------- Aufbau ----------
  function render() {
    clear(fieldsEl);
    renderSections();
    const fields = curFields();
    for (const [k, def] of Object.entries(FIELD_DEFS)) {
      valueEls[k] = h('span', { class: 'v' }, fields[k] ? '…' : 'fehlt');
      fieldsEl.append(h('button', {
        class: 'field-btn', 'aria-pressed': String(k === activeKey), style: { borderLeft: `4px solid ${def.color}` },
        onClick: () => { activeKey = k; lastRes = null; render(); },
      }, h('span', { class: 'small muted' }, def.label + (def.required ? '' : ' (optional)')), valueEls[k]));
    }

    clear(editor);
    editor.append(h('div', { class: 'card stack', style: { background: 'var(--panel2)' } },
      h('div', { class: 'small' }, 'Am schnellsten: Box um die ganze Tafel ziehen. Die App sucht in 20 Bildern selbst, wo Heim, Gast, Uhr und Viertel stehen (was sich im Spiel ändert, ist eine Anzeige; Beschriftungen bleiben gleich).'),
      h('div', { class: 'row' }, h('button', { class: 'btn primary', disabled: finding, onClick: startBoardDraw }, finding ? 'Suche Felder …' : 'Ganze Tafel markieren'))));
    const f = fields[activeKey];
    editor.append(h('div', { class: 'row' },
      h('button', { class: 'btn', onClick: startDraw }, f ? `${FIELD_DEFS[activeKey].label}: Box neu ziehen` : `${FIELD_DEFS[activeKey].label}: Box ziehen`),
      f ? h('button', { class: 'btn ghost', onClick: () => {
        const c = structuredClone(calib()); delete box(c).fields[activeKey];
        ctx.save({ calibration: c }); ctx.redraw(); ctx.refreshTabs(); render();
      } }, 'Box entfernen') : null));
    if (f) {
      const teachInput = h('input', { type: 'text', inputmode: 'numeric', placeholder: 'z. B. 15', style: { width: '110px' },
        onKeydown: (e) => { if (e.key === 'Enter') teach(teachInput); } });
      const maxSel = h('select', { 'aria-label': 'Höchstens so viele Stellen', onChange: () => { setField(activeKey, { maxDigits: Number(maxSel.value) || null }); drawPreview(); } },
        ...[1, 2, 3, 4].map((n) => h('option', { value: n, selected: (f.maxDigits || FIELD_DEFS[activeKey].maxDigits) === n }, `höchstens ${n} ${n === 1 ? 'Stelle' : 'Stellen'}`)));
      editor.append(
        h('div', { class: 'preview' }, h('div', { class: 'stack', style: { gap: '6px' } }, cropCanvas, binCanvas), bigValue),
        statusLine,
        h('p', { class: 'hint' }, 'Weißer Rahmen = sicher erkannte Ziffer, gelb = unsicher. Unten siehst du, wie die Erkennung das Bild sieht.'),
        h('div', { class: 'row' },
          h('span', { class: 'small muted' }, 'Stimmt nicht? Richtig ist:'), teachInput,
          h('button', { class: 'btn', onClick: () => teach(teachInput) }, 'Merken'),
          f.samples?.length ? h('button', { class: 'btn ghost', title: 'Alle gelernten Beispiele dieses Felds löschen', onClick: () => { setField(activeKey, { samples: [], prefer: null }); drawPreview(); render(); } }, 'Gelerntes löschen') : null),
        h('details', {}, h('summary', { class: 'small muted' }, 'Erweitert'),
          h('div', { class: 'row', style: { marginTop: '8px' } }, maxSel)));
      drawPreview();
    }
    updateFieldValues();
    renderCheck();
    card.render();
    renderPresets();
  }

  // Abschnitte: eigene Felder ab der Stelle, an der sich die Kamera bewegt hat
  function renderSections() {
    clear(secEl);
    const sets = fieldSets(calib());
    if (sets.length < 2) { secEl.style.display = 'none'; return; }
    secEl.style.display = '';
    secEl.append(h('span', { class: 'small muted' }, 'Felder für:'));
    for (const s of sets) {
      secEl.append(h('button', { class: `btn sm ${s.i === sec ? 'primary' : ''}`, 'aria-pressed': String(s.i === sec),
        onClick: () => { sec = s.i; lastRes = null; video.pause(); ctx.seek(Number.isFinite(s.refT) ? s.refT : s.ab + 3); render(); } },
      s.i < 0 ? `Start (ab ${fmtTime(0)})` : `ab ${fmtTime(s.ab)}`));
    }
    if (sec >= 0) secEl.append(h('button', { class: 'btn sm ghost danger', onClick: () => {
      if (!confirm('Diesen Abschnitt löschen? Ab dort gelten dann wieder die Felder davor.')) return;
      const c = structuredClone(calib()); c.abschnitte.splice(sec, 1); sec = -1;
      ctx.save({ calibration: c }); ctx.redraw(); ctx.refreshTabs(); render();
    } }, 'Abschnitt löschen'));
  }

  // Hallen-Vorlagen: Boxen und Gelerntes einmal einrichten, fuer jedes Spiel aus derselben Halle wiederverwenden
  async function renderPresets() {
    clear(presetsEl);
    const name = h('input', { type: 'text', placeholder: 'z. B. Halle Peiting, Stativ links', value: game.halle || '' });
    const sel = h('select', {}, h('option', { value: '' }, 'Vorlage wählen …'));
    let presets = [];
    try { presets = await store.db.listPresets(); } catch { /* ohne Vorlagen weiter */ }
    presets.forEach((p) => sel.append(h('option', { value: p.id }, p.name)));
    // Halle aus „Verein“: Tafel dort speichern und von dort laden
    let halls = [];
    try { halls = await store.halls.list(); } catch { /* ohne */ }
    const hallId = calib().setup?.hallId || null;
    const hall = halls.find((x) => x.id === hallId) || null;
    const hallBox = h('div', { class: 'card stack', style: { background: 'var(--panel2)' } });
    const hasFields = () => !!(calib().fields?.home && calib().fields?.away);
    const saveToHall = async (x) => {
      if (!hasFields()) return toast('Erst Heim- und Gast-Box setzen.', 'err');
      try { await store.halls.save({ ...x, board: boardOf(calib()) }); toast(`Anzeigetafel in „${x.name}“ gespeichert – beim nächsten Spiel dort ist sie schon eingerichtet.`, 'ok'); renderPresets(); } catch (err) { toast(err.message, 'err'); }
    };
    if (hall) {
      const nf = Object.keys(hall.board?.fields || {}).length;
      hallBox.append(h('h3', {}, `Halle: ${hall.name}`),
        h('p', { class: 'hint', style: { margin: 0 } }, nf ? `In der Halle gespeichert: ${nf} Felder.` : 'Für diese Halle ist noch keine Tafel gespeichert.'),
        h('div', { class: 'row' },
          h('button', { class: 'btn primary', onClick: () => saveToHall(hall) }, nf ? 'Halle mit dieser Tafel aktualisieren' : 'In Halle speichern'),
          nf ? h('button', { class: 'btn', onClick: () => { ctx.save({ calibration: { ...withBoard(calib(), hall.board), preset: { name: hall.name, quelle: 'halle' } } }); ctx.redraw(); ctx.refreshTabs(); render(); toast(`Tafel aus „${hall.name}“ geladen.`, 'ok'); } }, 'Aus Halle laden') : null));
    } else if (halls.length) {
      const hs = h('select', { 'aria-label': 'Halle' }, ...halls.map((x) => h('option', { value: x.id }, x.name)));
      hallBox.append(h('h3', {}, 'In einer Halle speichern'),
        h('p', { class: 'hint', style: { margin: 0 } }, 'Dieses Spiel ist keiner Halle zugeordnet. Speichere die Tafel in einer deiner Hallen aus „Verein“.'),
        h('div', { class: 'row' }, hs, h('button', { class: 'btn', onClick: () => { const x = halls.find((y) => y.id === hs.value); if (x) saveToHall(x); } }, 'In Halle speichern')));
    } else {
      hallBox.append(h('p', { class: 'hint', style: { margin: 0 } }, 'Tipp: Lege unter „Verein“ deine Hallen an – dann ist die Tafel beim nächsten Spiel dort automatisch eingerichtet.'), h('a', { class: 'btn sm', href: '#/verein?tab=halls' }, 'Hallen anlegen'));
    }
    presetsEl.append(
      hallBox,
      h('h3', {}, 'Tafel-Vorlage (ohne Halle)'),
      h('p', { class: 'hint' }, 'Steht das Stativ immer gleich, richtest du die Boxen nur einmal ein. Die Vorlage nimmt auch alles mit, was die Erkennung über diese Tafel gelernt hat.'),
      h('div', { class: 'row' }, sel, h('button', { class: 'btn', onClick: () => {
        const p = presets.find((x) => x.id === sel.value);
        if (!p) return;
        ctx.save({ calibration: { ...withBoard(calib(), p.calibration), preset: { name: p.name, quelle: 'vorlage' } } }); ctx.redraw(); ctx.refreshTabs(); render();
        toast(`Vorlage „${p.name}“ geladen.`, 'ok');
      } }, 'Laden')),
      h('div', { class: 'row' }, name, h('button', { class: 'btn', onClick: async () => {
        if (!calib().fields?.home || !calib().fields?.away) return toast('Erst Heim- und Gast-Box setzen.', 'err');
        if (!name.value.trim()) return toast('Bitte einen Namen eingeben.', 'err');
        await store.db.savePreset(name.value.trim(), calib()); toast('Vorlage gespeichert.', 'ok'); renderPresets();
      } }, 'Als Vorlage speichern')));
  }

  const off = ctx.onFrame(() => drawPreview());
  render();
  return { el, destroy() { off(); card.destroy(); checking = false; ctx.draw = null; ctx.stage.classList.remove('drawing'); } };
}
