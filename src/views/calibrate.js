// Schritt 1: Boxen um die Ziffern der Anzeigetafel ziehen und die Erkennung einstellen.
import * as store from '../store.js';
import { h, clear, toast } from '../ui/dom.js';
import { DEFAULT_PARAMS, SEGMENT_BOXES, formatClock } from '../core/sevenseg.js';
import { FIELD_DEFS, readField } from './frame.js';

export function calibratePanel(ctx) {
  const { game, video } = ctx;
  const calib = () => game.calibration || { fields: {} };
  let activeKey = 'home';

  const fieldsEl = h('div', { class: 'fields' });
  const editor = h('div', { class: 'stack' });
  const presetsEl = h('div', { class: 'stack' });
  const el = h('div', { class: 'panel' },
    h('h2', {}, 'Anzeigetafel einrichten'),
    h('p', { class: 'hint' }, 'Spule an eine Stelle, an der die Tafel gut zu sehen ist, und pausiere. Wähle ein Feld und ziehe im Video eine Box eng um dessen Ziffern. Heim und Gast sind Pflicht, Uhr und Viertel optional.'),
    fieldsEl, editor, h('hr', { style: { border: 0, borderTop: '1px solid var(--line)', margin: 0, width: '100%' } }), presetsEl);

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
        const old = calib().fields?.[activeKey];
        setField(activeKey, { ...rect, params: old?.params || { ...DEFAULT_PARAMS, ...FIELD_DEFS[activeKey].defaults } });
        ctx.stage.classList.remove('drawing');
        ctx.draw = null;
        render();
      },
    };
    toast(`Jetzt im Video eine Box um „${FIELD_DEFS[activeKey].label}“ ziehen.`);
  }

  // Vorschau: Ausschnitt in Farbe und als Schwarz-Weiss mit Segment-Rastern
  const cropCanvas = h('canvas', { width: 10, height: 10, 'aria-label': 'Ausschnitt aus dem Video' });
  const binCanvas = h('canvas', { width: 10, height: 10, 'aria-label': 'Erkennung' });
  const bigValue = h('div', { class: 'big' }, '–');

  function drawPreview() {
    const f = calib().fields?.[activeKey];
    if (!f || !video.videoWidth) { bigValue.textContent = '–'; return; }
    const { img, res } = readField(video, f);
    if (!img) return;
    const scale = Math.min(3, 300 / img.width);
    for (const cv of [cropCanvas, binCanvas]) { cv.width = img.width; cv.height = img.height; cv.style.width = `${img.width * scale}px`; }
    cropCanvas.getContext('2d').putImageData(img, 0, 0);
    const bctx = binCanvas.getContext('2d');
    const out = bctx.createImageData(img.width, img.height);
    res.bin.bin.forEach((v, i) => { const c = v ? 235 : 20; out.data[i * 4] = c; out.data[i * 4 + 1] = c; out.data[i * 4 + 2] = c; out.data[i * 4 + 3] = 255; });
    bctx.putImageData(out, 0, 0);
    if (res.ext) {
      const [ty, by] = res.ext;
      const skew = f.params?.skew ?? DEFAULT_PARAMS.skew;
      for (const d of res.digits) {
        const [x0, x1] = d.cell, cw = x1 - x0, ch = by - ty;
        SEGMENT_BOXES.forEach((s, k) => {
          const on = d.bits[k] === '1';
          bctx.strokeStyle = on ? '#6EE7B7' : 'rgba(240,122,110,0.8)';
          bctx.lineWidth = 1;
          const ymid = ty + ((s[2] + s[3]) / 2) * ch;
          const shift = skew * (0.5 - (ymid - ty) / ch) * cw;
          bctx.strokeRect(x0 + s[0] * cw + shift, ty + s[2] * ch, (s[1] - s[0]) * cw, (s[3] - s[2]) * ch);
        });
      }
    }
    const shown = activeKey === 'clock' ? (formatClock(res.text) || res.text || '–') : (res.ok ? res.text : (res.text || '–'));
    bigValue.textContent = shown;
    bigValue.style.color = res.ok ? 'var(--text)' : 'var(--warn)';
    updateFieldValues();
  }

  const valueEls = {};
  function updateFieldValues() {
    const fields = calib().fields || {};
    for (const k of Object.keys(FIELD_DEFS)) {
      if (!valueEls[k]) continue;
      if (!fields[k] || !video.videoWidth) { valueEls[k].textContent = fields[k] ? 'gesetzt' : 'fehlt'; continue; }
      const { res } = readField(video, fields[k]);
      valueEls[k].textContent = !res ? '–' : (k === 'clock' ? (formatClock(res.text) || '?') : (res.ok ? res.text : '?'));
    }
  }

  function slider(label, key, min, max, stepV, fmt = (v) => v) {
    const f = calib().fields[activeKey];
    const val = f.params?.[key] ?? DEFAULT_PARAMS[key];
    const out = h('b', {}, fmt(val));
    const input = h('input', { type: 'range', min, max, step: stepV, value: val, onInput: () => {
      const v = Number(input.value);
      out.textContent = fmt(v);
      setField(activeKey, { params: { ...calib().fields[activeKey].params, [key]: v } });
      drawPreview();
    } });
    return h('label', {}, h('span', {}, `${label}: `, out), input);
  }
  function check(label, key) {
    const f = calib().fields[activeKey];
    return h('label', { class: 'row', style: { flexDirection: 'row', alignItems: 'center', gap: '8px' } },
      h('input', { type: 'checkbox', checked: !!f.params?.[key], onChange: (e) => {
        setField(activeKey, { params: { ...calib().fields[activeKey].params, [key]: e.target.checked } });
        drawPreview();
      } }), label);
  }

  function render() {
    clear(fieldsEl);
    const fields = calib().fields || {};
    for (const [k, def] of Object.entries(FIELD_DEFS)) {
      valueEls[k] = h('span', { class: 'v' }, fields[k] ? '…' : 'fehlt');
      fieldsEl.append(h('button', {
        class: 'field-btn', 'aria-pressed': String(k === activeKey), style: { borderLeft: `4px solid ${def.color}` },
        onClick: () => { activeKey = k; render(); },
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
      editor.append(
        h('div', { class: 'preview' }, h('div', { class: 'stack', style: { gap: '6px' } }, cropCanvas, binCanvas), bigValue),
        h('p', { class: 'hint' }, 'Grün umrandet = Segment erkannt als „an“. Passt die Zahl nicht, regle Neigung und Rand nach, bis die Raster auf den Segmenten liegen.'),
        h('div', { class: 'sliders' },
          slider('Ziffernstellen', 'digits', 1, 4, 1),
          slider('Helligkeits-Schwelle', 'threshold', 0, 255, 1, (v) => (v ? v : 'auto')),
          slider('Neigung', 'skew', -0.3, 0.4, 0.01, (v) => v.toFixed(2)),
          slider('Rand je Ziffer', 'gap', 0, 0.25, 0.01, (v) => v.toFixed(2)),
          slider('Segment-Schwelle', 'segFill', 0.15, 0.7, 0.01, (v) => v.toFixed(2)),
          h('div', { class: 'stack', style: { gap: '8px' } }, check('Dunkle Ziffern auf hellem Grund', 'invert'), check('Doppelpunkt in der Mitte', 'colon'))));
      drawPreview();
    }
    updateFieldValues();
    renderPresets();
  }

  // Hallen-Vorlagen: Boxen einmal einrichten, fuer jedes Spiel aus derselben Halle wiederverwenden
  async function renderPresets() {
    clear(presetsEl);
    const name = h('input', { type: 'text', placeholder: 'z. B. Halle Peiting, Stativ links', value: game.halle || '' });
    const sel = h('select', {}, h('option', { value: '' }, 'Vorlage wählen …'));
    let presets = [];
    try { presets = await store.db.listPresets(); } catch { /* ohne Vorlagen weiter */ }
    presets.forEach((p) => sel.append(h('option', { value: p.id }, p.name)));
    presetsEl.append(
      h('h3', {}, 'Hallen-Vorlage'),
      h('p', { class: 'hint' }, 'Steht das Stativ immer gleich, richtest du die Boxen nur einmal ein und lädst sie bei jedem Spiel.'),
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
  return { el, destroy() { off(); ctx.draw = null; ctx.stage.classList.remove('drawing'); } };
}
