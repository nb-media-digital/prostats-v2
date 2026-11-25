// Schritt 1: Boxen um die Ziffern der Anzeigetafel ziehen. Den Rest stellt die Erkennung selbst ein:
// Anzahl Ziffern, Helligkeit, Neigung, Strichstaerke. Mit "20-Stellen-Check" und "Merken" lernt sie dazu.
import * as store from '../store.js';
import { h, clear, toast, fmtTime } from '../ui/dom.js';
import { recognize, addSamples, VARIANTS } from '../core/digits.js';
import { FIELD_DEFS, readField, shownValue, grab, optsFor, seekTo } from './frame.js';

export function calibratePanel(ctx) {
  const { game, video } = ctx;
  const calib = () => game.calibration || { fields: {} };
  let activeKey = 'home', lastRes = null, lastImg = null, checking = false, checkResult = null;

  const fieldsEl = h('div', { class: 'fields' });
  const editor = h('div', { class: 'stack' });
  const checkEl = h('div', { class: 'stack' });
  const presetsEl = h('div', { class: 'stack' });
  const el = h('div', { class: 'panel' },
    h('h2', {}, 'Anzeigetafel einrichten'),
    h('p', { class: 'hint' }, 'Spule an eine Stelle, an der die Tafel gut zu sehen ist. Wähle ein Feld und ziehe im Video eine Box um dessen Ziffern, gern mit etwas Rand. Wie viele Ziffern leuchten, wie hell und wie schräg sie sind, erkennt die App selbst.'),
    fieldsEl, editor, checkEl, h('hr', { style: { border: 0, borderTop: '1px solid var(--line)', margin: 0, width: '100%' } }), presetsEl);

  function setField(key, patch) {
    const c = structuredClone(calib());
    c.fields = c.fields || {};
    c.fields[key] = { ...(c.fields[key] || {}), ...patch };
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
        const old = calib().fields?.[activeKey] || {};
        // neue Box: gelernte Beispiele bleiben (gleiche Tafel), bewaehrte Einstellung wird neu gesucht
        setField(activeKey, { x: rect.x, y: rect.y, w: rect.w, h: rect.h, samples: old.samples || [], prefer: null, maxDigits: old.maxDigits || null });
        ctx.stage.classList.remove('drawing');
        ctx.draw = null;
        render();
      },
    };
    toast(`Jetzt im Video eine Box um „${FIELD_DEFS[activeKey].label}“ ziehen.`);
  }

  // ---------- Vorschau ----------
  const cropCanvas = h('canvas', { width: 10, height: 10, 'aria-label': 'Ausschnitt aus dem Video mit erkannten Ziffern' });
  const binCanvas = h('canvas', { width: 10, height: 10, 'aria-label': 'So sieht die Erkennung das Bild' });
  const bigValue = h('div', { class: 'big' }, '–');
  const statusLine = h('div', { class: 'small muted' }, '');

  function drawPreview() {
    const f = calib().fields?.[activeKey];
    if (!f || !video.videoWidth) { bigValue.textContent = '–'; statusLine.textContent = ''; return; }
    const { img, res } = readField(video, activeKey, f);
    if (!img) return;
    lastRes = res; lastImg = img;
    const scale = Math.min(4, 320 / img.width);
    for (const cv of [cropCanvas, binCanvas]) { cv.width = img.width; cv.height = img.height; cv.style.width = `${img.width * scale}px`; cv.style.imageRendering = 'pixelated'; }
    const cctx = cropCanvas.getContext('2d');
    cctx.putImageData(img, 0, 0);
    const bctx = binCanvas.getContext('2d');
    const out = bctx.createImageData(img.width, img.height);
    if (res.bin) res.bin.forEach((v, i) => { const c = v ? 235 : 20; out.data[i * 4] = c; out.data[i * 4 + 1] = c; out.data[i * 4 + 2] = c; out.data[i * 4 + 3] = 255; });
    bctx.putImageData(out, 0, 0);
    for (const d of res.digits || []) {
      const sure = d.ch !== '?' && d.score >= 0.8;
      for (const g of [cctx, bctx]) {
        g.strokeStyle = sure ? '#6EE7B7' : '#F5B94A'; g.lineWidth = 1;
        g.strokeRect(d.box.x0 + 0.5, d.box.y0 + 0.5, d.box.x1 - d.box.x0 - 1, d.box.y1 - d.box.y0 - 1);
      }
    }
    const shown = shownValue(activeKey, res) ?? (res.text || '–');
    bigValue.textContent = shown;
    bigValue.style.color = res.ok && res.conf >= 0.6 ? 'var(--text)' : 'var(--warn)';
    const n = res.digits?.length || 0;
    const v = VARIANTS[res.variant];
    statusLine.textContent = res.empty ? 'Tafel aus oder kein Kontrast in der Box.'
      : `${n} ${n === 1 ? 'Ziffer' : 'Ziffern'} gefunden · ${res.tried} Einstellungen geprüft · Sicherheit ${Math.round((res.conf || 0) * 100)} %`
        + (v ? ` · ${v.inv ? 'dunkel auf hell' : 'hell auf dunkel'}` : '') + (f.samples?.length ? ` · ${f.samples.length} gelernte Beispiele` : '')
        + (res.digits?.some((d) => d.learned) ? ' · aus Gelerntem erkannt' : '');
    updateFieldValues();
  }

  const valueEls = {};
  function updateFieldValues() {
    const fields = calib().fields || {};
    for (const k of Object.keys(FIELD_DEFS)) {
      if (!valueEls[k]) continue;
      if (!fields[k] || !video.videoWidth) { valueEls[k].textContent = fields[k] ? 'gesetzt' : 'fehlt'; continue; }
      const { res } = k === activeKey && lastRes ? { res: lastRes } : readField(video, k, fields[k], { fast: true });
      valueEls[k].textContent = shownValue(k, res) ?? '?';
    }
  }

  // ---------- Beibringen ----------
  function teach(input) {
    const f = calib().fields?.[activeKey];
    const want = input.value.replace(/\D/g, '');
    if (!f || !lastImg) return;
    if (!want) return toast('Bitte die richtige Zahl eintragen (bei der Uhr ohne Doppelpunkt, z. B. 216 für 2:16).', 'err');
    // Gibt es eine Einstellung, mit der genau dieser Wert herauskommt?
    const res = recognize(lastImg, optsFor(activeKey, f, { target: want, prefer: null }));
    if (!res.matched) {
      // Keine passt: wenigstens die Anzahl der Stellen festhalten
      setField(activeKey, { maxDigits: Math.max(want.length, 1) });
      drawPreview();
      return toast(`Mit keiner Einstellung kommt ${want} heraus. Zieh die Box enger um die Ziffern (etwas Rand lassen) und versuch es noch mal.`, 'err');
    }
    const samples = addSamples(f.samples, res.digits, want, 8);
    setField(activeKey, { prefer: res.variant, samples });
    input.value = '';
    drawPreview();
    toast(`Gemerkt: ${want}. Die Erkennung nutzt das ab jetzt für diese Tafel.`, 'ok');
  }

  // ---------- 20-Stellen-Check ----------
  async function runCheck() {
    const fields = calib().fields || {};
    if (!fields.home || !fields.away) return toast('Erst Heim- und Gast-Box setzen.', 'err');
    if (!ctx.url || checking) return;
    checking = true; renderCheck();
    const v2 = document.createElement('video');
    v2.muted = true; v2.preload = 'auto'; v2.src = ctx.url;
    await new Promise((res) => { v2.onloadeddata = res; v2.onerror = res; });
    const from = game.scan?.from ?? 0, to = game.scan?.to || video.duration || v2.duration;
    const N = 20, points = [];
    const keys = Object.keys(FIELD_DEFS).filter((k) => fields[k]);
    const votes = Object.fromEntries(keys.map((k) => [k, {}]));
    for (let i = 0; i < N && checking; i++) {
      const t = from + ((i + 0.5) / N) * (to - from);
      await seekTo(v2, t);
      const p = { t, read: {}, thumbs: {} };
      for (const k of keys) {
        const img = grab(v2, fields[k]);
        if (!img) continue;
        const res = recognize(img, optsFor(k, fields[k], { prefer: null }));
        p.read[k] = res; p.thumbs[k] = img;
        if (res.ok && res.conf >= 0.6) votes[k][res.variant] = (votes[k][res.variant] || 0) + res.conf;
      }
      points.push(p);
      checkResult = { points, done: false };
      renderCheck();
    }
    v2.removeAttribute('src');
    // Bewaehrte Einstellung je Feld uebernehmen (die bei den sicheren Lesungen am haeufigsten gewann)
    const c = structuredClone(calib());
    for (const k of keys) {
      const best = Object.entries(votes[k]).sort((a, b) => b[1] - a[1])[0];
      if (best) c.fields[k].prefer = Number(best[0]);
    }
    ctx.save({ calibration: c });
    checking = false;
    checkResult = { points, done: true };
    renderCheck();
  }

  function renderCheck() {
    clear(checkEl);
    checkEl.append(h('h3', {}, '20-Stellen-Check'),
      h('p', { class: 'hint' }, 'Liest die Tafel an 20 Stellen quer durchs Video und übernimmt die Einstellung, die am zuverlässigsten ist. Tippe auf eine Stelle, um dorthin zu springen. Liest sie falsch, trag oben bei „Richtig ist“ den echten Wert ein und tippe auf „Merken“.'),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', disabled: checking, onClick: runCheck }, checking ? 'Prüfe …' : (checkResult ? 'Noch mal prüfen' : '20 Stellen prüfen')),
        checking ? h('button', { class: 'btn ghost', onClick: () => { checking = false; } }, 'Abbrechen') : null));
    if (!checkResult) return;
    const pts = checkResult.points;
    let sure = 0, prev = { home: -1, away: -1 };
    const grid = h('div', { class: 'check-grid' });
    for (const p of pts) {
      const hv = p.read.home, av = p.read.away;
      const okH = hv?.ok && hv.conf >= 0.6, okA = av?.ok && av.conf >= 0.6;
      // Punkte duerfen im Spiel nicht weniger werden: Ruecksprung = verdaechtig
      const dropped = (okH && hv.value < prev.home) || (okA && av.value < prev.away);
      if (okH) prev.home = hv.value; if (okA) prev.away = av.value;
      const good = okH && okA && !dropped;
      if (good) sure++;
      const thumb = (img) => {
        if (!img) return h('span');
        const cv = h('canvas', { width: img.width, height: img.height });
        cv.getContext('2d').putImageData(img, 0, 0);
        cv.style.height = '28px'; cv.style.width = 'auto';
        return cv;
      };
      grid.append(h('button', {
        class: `check-item ${good ? 'good' : 'bad'}`, title: dropped ? 'Stand springt zurück – bitte prüfen' : '',
        onClick: () => { video.pause(); ctx.seek(p.t); },
      },
      h('div', { class: 'thumbs' }, thumb(p.thumbs.home), thumb(p.thumbs.away)),
      h('div', { class: 'num' }, `${shownValue('home', hv) ?? '?'} : ${shownValue('away', av) ?? '?'}`),
      h('div', { class: 'small muted num' }, fmtTime(p.t))));
    }
    checkEl.append(h('div', { class: `small ${sure >= pts.length * 0.8 ? '' : 'warn-text'}` },
      `${sure} von ${pts.length} Stellen sicher gelesen${checkResult.done ? ' · beste Einstellung übernommen' : ' …'}`), grid);
  }

  // ---------- Aufbau ----------
  function render() {
    clear(fieldsEl);
    const fields = calib().fields || {};
    for (const [k, def] of Object.entries(FIELD_DEFS)) {
      valueEls[k] = h('span', { class: 'v' }, fields[k] ? '…' : 'fehlt');
      fieldsEl.append(h('button', {
        class: 'field-btn', 'aria-pressed': String(k === activeKey), style: { borderLeft: `4px solid ${def.color}` },
        onClick: () => { activeKey = k; lastRes = null; render(); },
      }, h('span', { class: 'small muted' }, def.label + (def.required ? '' : ' (optional)')), valueEls[k]));
    }

    clear(editor);
    const f = fields[activeKey];
    editor.append(h('div', { class: 'row' },
      h('button', { class: 'btn primary', onClick: startDraw }, f ? 'Box neu ziehen' : 'Box ziehen'),
      f ? h('button', { class: 'btn ghost', onClick: () => {
        const c = structuredClone(calib()); delete c.fields[activeKey];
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
        h('p', { class: 'hint' }, 'Grüner Rahmen = sicher erkannte Ziffer, gelb = unsicher. Unten siehst du, wie die Erkennung das Bild sieht.'),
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
    renderPresets();
  }

  // Hallen-Vorlagen: Boxen und Gelerntes einmal einrichten, fuer jedes Spiel aus derselben Halle wiederverwenden
  async function renderPresets() {
    clear(presetsEl);
    const name = h('input', { type: 'text', placeholder: 'z. B. Halle Peiting, Stativ links', value: game.halle || '' });
    const sel = h('select', {}, h('option', { value: '' }, 'Vorlage wählen …'));
    let presets = [];
    try { presets = await store.db.listPresets(); } catch { /* ohne Vorlagen weiter */ }
    presets.forEach((p) => sel.append(h('option', { value: p.id }, p.name)));
    presetsEl.append(
      h('h3', {}, 'Hallen-Vorlage'),
      h('p', { class: 'hint' }, 'Steht das Stativ immer gleich, richtest du die Boxen nur einmal ein. Die Vorlage nimmt auch alles mit, was die Erkennung über diese Tafel gelernt hat.'),
      h('div', { class: 'row' }, sel, h('button', { class: 'btn', onClick: () => {
        const p = presets.find((x) => x.id === sel.value);
        if (!p) return;
        ctx.save({ calibration: structuredClone(p.calibration) }); ctx.redraw(); ctx.refreshTabs(); render();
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
  return { el, destroy() { off(); checking = false; ctx.draw = null; ctx.stage.classList.remove('drawing'); } };
}
