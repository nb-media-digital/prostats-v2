// "Hier stimmt der Stand nicht": an der aktuellen Videostelle den echten Stand eintragen.
// Das wirkt dreifach:
// 1) Der Verlauf wird an dieser Stelle festgenagelt (sofort richtig, ohne neuen Scan).
// 2) Die Erkennung lernt die Ziffern dieses Bilds (gilt fuer alle weiteren Scans dieser Tafel/Hallen-Vorlage).
// 3) Das Bild wird als Trainingsbeispiel gesammelt – exportieren und schicken, dann kommt es ins naechste Netz-Update.
import { h, toast, fmtTime } from '../ui/dom.js';
import { grab, FIELD_DEFS } from './frame.js';
import { prepare, teachSlots } from '../core/net.js';
import { smoothSamples } from '../core/timeline.js';
import { scoreOpts } from '../core/gameopts.js';
import { fieldSets, setIndexAt } from '../core/tafel.js';

const KEYS = ['home', 'away', 'clock', 'foulsHome', 'foulsAway'];
const SHORT = { home: 'h', away: 'a', clock: 'c', foulsHome: 'fh', foulsAway: 'fa', shot: 's' };

function toDataUrl(img) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  c.getContext('2d').putImageData(img, 0, 0);
  return c.toDataURL('image/png');
}

/** Formular fuer die aktuelle Videostelle. onDone() nach dem Speichern. */
export function correctionCard(ctx, { onDone = () => {} } = {}) {
  const { game, video } = ctx;
  const t = video.currentTime;
  // Felder des Abschnitts an dieser Stelle (Kamera bewegt: ab dort eigene Felder)
  const sets0 = fieldSets(game.calibration), si = setIndexAt(sets0, t);
  const fields = sets0[si].fields || {};
  const samples = game.scan?.samples || [];
  const sm = samples.length ? smoothSamples(samples, scoreOpts(ctx.game)) : null;
  let idx = -1;
  if (samples.length) { let bd = Infinity; samples.forEach((s, i) => { const d = Math.abs(s[0] - t); if (d < bd) { bd = d; idx = i; } }); }
  const cur = sm && idx >= 0 ? sm[idx] : null;
  const curVal = { home: cur?.[1], away: cur?.[2], clock: cur?.[3] ? `${cur[3].slice(0, -2)}:${cur[3].slice(-2)}` : '', foulsHome: cur?.[6], foulsAway: cur?.[7], shot: cur?.[8] };
  const inputs = {}, imgs = {};
  const row = h('div', { class: 'row', style: { alignItems: 'flex-end' } });
  for (const k of KEYS) {
    if (!fields[k]) continue;
    const img = grab(video, fields[k]);
    if (!img) continue;
    imgs[k] = img;
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').putImageData(img, 0, 0);
    c.style.height = '44px'; c.style.imageRendering = 'pixelated'; c.style.borderRadius = '4px';
    inputs[k] = h('input', { type: 'text', inputmode: 'numeric', value: curVal[k] ?? '', style: { width: '80px' }, 'aria-label': FIELD_DEFS[k].label,
      onKeydown: (e) => { if (e.key === 'Enter') save(); } });
    row.append(h('label', { class: 'small muted', style: { display: 'flex', flexDirection: 'column', gap: '4px' } }, FIELD_DEFS[k].label, c, inputs[k]));
  }
  const save = () => {
    const calib = structuredClone(game.calibration);
    const train = [...(calib.training || [])];
    const anchor = {};
    let taught = 0;
    for (const k of Object.keys(inputs)) {
      const raw = inputs[k].value.trim();
      if (raw === '' || String(curVal[k] ?? '') === raw) continue;          // unveraendert = stimmt schon
      const set = fieldSets(calib)[si], f = (set.i < 0 ? calib.fields : calib.abschnitte[set.i].fields)?.[k];
      const text = raw.replace(/[^\d.]/g, '');
      if (f?.layout?.slots?.length && text) {
        const r = teachSlots(prepare(imgs[k]), f.layout, text, f.samples || []);
        if (r.ok) { f.samples = r.samples; taught++; }
      }
      train.push({ field: k, label: raw, t: Math.round(t * 10) / 10, png: toDataUrl(imgs[k]), layout: f?.layout || null });
      if (k === 'clock') { const m = raw.match(/^(\d{1,2})[:.]?(\d{2})$/); if (m) anchor.c = `${+m[1]}${m[2]}`; }
      else if (/^\d+$/.test(raw)) anchor[SHORT[k]] = +raw;
    }
    calib.training = train.slice(-300);
    const patch = { calibration: calib };
    if (idx >= 0 && Object.keys(anchor).length) {
      // Stand im Verlauf festnageln (Bild an dieser Stelle und die Nachbarn)
      const s2 = samples.map((s) => [...s]);
      for (let i = Math.max(0, idx - 1); i <= Math.min(s2.length - 1, idx + 1); i++) s2[i][6] = { ...(s2[i][6] || {}), ...anchor };
      patch.scan = { ...game.scan, samples: s2 };
    }
    ctx.save(patch, true);
    toast(`Gemerkt (${fmtTime(t)}). ${taught ? 'Die Erkennung hat die Ziffern gelernt. ' : ''}Verlauf neu berechnet.`, 'ok');
    onDone();
  };
  return h('div', { class: 'card stack', style: { background: 'var(--panel2)' } },
    h('div', { class: 'small' }, `Stelle ${fmtTime(t)}: echten Stand eintragen (nur was falsch ist). Die App merkt sich das: sofort im Verlauf, beim nächsten Scan in der Erkennung und als Trainingsbeispiel fürs nächste Update.`),
    row,
    h('div', { class: 'row' }, h('button', { class: 'btn primary', onClick: save }, 'Merken (Enter)')));
}

/** Gesammelte Korrekturen als Datei (zum Schicken fuers naechste Netz-Update). */
export function exportTraining(game) {
  const items = game.calibration?.training || [];
  const blob = new Blob([JSON.stringify({ format: 'prostats-v2/training', version: 1, halle: game.halle || null, spiel: `${game.heim}-${game.gast}`, items }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `prostats-training-${(game.halle || game.heim || 'spiel').replace(/[^\w.-]+/g, '_')}.json`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return items.length;
}
