// Tafel-Menü (Reiter „Anzeigetafel“): ein Ort für alles rund um die Anzeigetafel.
//   1. „Automatisch erkennen“ – die App sucht die Tafel im ganzen Bild und ordnet Heim, Gast, Uhr, Viertel, Fouls zu.
//   2. „Von Hand einrichten“ – Tafel im Video grob markieren, dann die Felder in der Zoom-Ansicht einzeichnen.
//   3. „Ansehen / korrigieren“ – dieselbe Zoom-Ansicht für eine vorhandene Einrichtung.
// Die Zoom-Ansicht (Editor) zeigt die Tafel groß: Mausrad/Finger zoomen, dünne Rahmen mit Griffen, Pfeiltasten
// verschieben um 1 Bildpunkt. Rechts steht je Feld, was die App dort liest – an jeder von bis zu 24 Stellen im Video.
// Regeln (regeln.js) prüfen mit: Punkte fallen nie, Uhr höchstens 10:00, Fouls 0–5, Viertel 1–4.
import { h, clear, toast, fmtTime } from '../ui/dom.js';
import { findBoard, autoAssign, fieldFor, joinNumbers, layoutFromGeo, readLed, tuneField, clockSeconds, defaultGeo, setDigits } from '../core/led.js';
import { prepare, readSlots, teachSlots } from '../core/net.js';
import { FIELD_DEFS, CROP_H, readImage, nachRegeln } from '../core/fieldread.js';
import { pruefeFeld } from '../core/regeln.js';
import { grabBursts } from './burst.js';

export const ROLES = ['home', 'away', 'clock', 'period', 'foulsHome', 'foulsAway'];
const SHORT = { home: 'Heim', away: 'Gast', clock: 'Uhr', period: 'Viertel', foulsHome: 'Fouls Heim', foulsAway: 'Fouls Gast' };
const MAX_STELLEN = { home: 3, away: 3, clock: 4, period: 1, foulsHome: 2, foulsAway: 2 };

/** Ausschnitt auf CROP_H Höhe bringen (wie im Scan). */
function toCropH(img, b) {
  const sw = Math.max(2, b.x1 - b.x0), sh = Math.max(2, b.y1 - b.y0), H = CROP_H, W = Math.max(8, Math.round((sw / sh) * H));
  const c = new OffscreenCanvas(img.width, img.height);
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  const o = new OffscreenCanvas(W, H), g = o.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(c, b.x0, b.y0, sw, sh, 0, 0, W, H);
  return g.getImageData(0, 0, W, H);
}

/** Anzeige-Text einer Ablesung. */
function shown(key, res) {
  if (!res) return '?';
  if (key === 'clock') {
    const raw = res.raw || res.text || '';
    const m = raw.match(/^x?(\d{1,2})(\d)x+$/);
    if (m) return `${m[1]}.${m[2]}`;
    const s = raw.replace(/\D/g, '');
    return s.length >= 3 ? `${s.slice(0, -2)}:${s.slice(-2)}` : s || '–';
  }
  return res.ok ? res.text : res.text ? `${res.text}?` : '–';
}
/** Zahl für die Regel-Prüfung (Uhr in Sekunden). */
function numOf(key, res) {
  if (!res) return null;
  if (key === 'clock') { const raw = res.raw || ''; return clockSeconds(raw.length === 4 ? raw : (res.text || '').replace(/\D/g, '')); }
  return res.ok ? res.value : null;
}

/**
 * opts: { range() → { from, to }, fields() → eingerichtete Felder (normiert), tafelBox() → Tafel-Box (normiert) oder null,
 *         bestaetigt() → bool, drawBoard(cb) (Box im Video ziehen lassen), apply(fields, meta), onConfirmed() }
 */
export function tafelMenu(ctx, opts) {
  const el = h('div', { class: 'card stack tm-card' });
  let st = { phase: 'start' };
  let stop = false;
  let ed = null;                    // Zustand der Zoom-Ansicht
  let cleanup = null;               // Listener der Zoom-Ansicht

  const spots = () => {
    const { from, to } = opts.range();
    const len = Math.max(1, to - from);
    const n = len < 120 ? 12 : 24;
    return Array.from({ length: n }, (_, i) => from + ((i + 0.5) / n) * len);
  };
  const tick = () => new Promise((r) => setTimeout(r, 20));
  const progress = (msg, p) => { st = { phase: 'suche', msg, p }; render(); };

  // ------------------------------------------------------------------ Wege in die Zoom-Ansicht
  async function auto() {
    if (!ctx.url) return toast('Bitte zuerst das Video auswählen.', 'err');
    ctx.video.pause(); stop = false;
    progress('Suche die Tafel im ganzen Bild …', 0);
    try {
      const times = spots();
      const wide = await grabBursts(ctx, times, { maxW: 1920, onProgress: (p) => progress('Suche die Tafel im ganzen Bild …', p * 0.45), shouldStop: () => stop });
      if (stop) return reset();
      const fb = findBoard(wide.map((x) => x.img).filter(Boolean));
      if (!fb) { st = { phase: 'nichts', msg: 'Keine Tafel gefunden (nichts Leuchtendes, das sich im Spiel ändert).' }; return render(); }
      await openEditor(fb.box, { quelle: 'auto', vorschlag: true, times });
    } catch (e) { console.error(e); st = { phase: 'nichts', msg: `Suche ging nicht: ${e.message}` }; render(); }
  }

  function manual() {
    if (!ctx.url) return toast('Bitte zuerst das Video auswählen.', 'err');
    opts.drawBoard(async (rect) => {
      // etwas Rand dazu, falls knapp gezogen
      const m = 0.08;
      const r = { x: Math.max(0, rect.x - rect.w * m), y: Math.max(0, rect.y - rect.h * m), w: rect.w * (1 + 2 * m), h: rect.h * (1 + 2 * m) };
      r.w = Math.min(r.w, 1 - r.x); r.h = Math.min(r.h, 1 - r.y);
      stop = false;
      try { await openEditor(r, { quelle: 'markiert', vorschlag: false }); } catch (e) { console.error(e); st = { phase: 'nichts', msg: `Das ging nicht: ${e.message}` }; render(); }
    });
  }

  async function edit() {
    if (!ctx.url) return toast('Bitte zuerst das Video auswählen.', 'err');
    const fields = opts.fields();
    let rect = opts.tafelBox();
    if (!rect) {
      // Tafel-Box aus den Feldern: alles umschließen, mit Rand
      const fs = Object.values(fields);
      const x0 = Math.min(...fs.map((f) => f.x)), y0 = Math.min(...fs.map((f) => f.y));
      const x1 = Math.max(...fs.map((f) => f.x + f.w)), y1 = Math.max(...fs.map((f) => f.y + f.h));
      const mx = (x1 - x0) * 0.15, my = (y1 - y0) * 0.2;
      rect = { x: Math.max(0, x0 - mx), y: Math.max(0, y0 - my), w: 0, h: 0 };
      rect.w = Math.min(1, x1 + mx) - rect.x; rect.h = Math.min(1, y1 + my) - rect.y;
    }
    stop = false;
    try { await openEditor(rect, { quelle: 'bearbeitet', vorschlag: false, vorhandene: fields }); } catch (e) { console.error(e); st = { phase: 'nichts', msg: `Das ging nicht: ${e.message}` }; render(); }
  }

  function reset() { ed = null; st = { phase: 'start' }; render(); }

  /** Bilder der Tafel holen, Zahlen suchen, Zoom-Ansicht öffnen. */
  async function openEditor(rect, { quelle, vorschlag, vorhandene = null, times = spots() }) {
    ctx.video.pause();
    progress('Hole die Tafel an mehreren Stellen (je 3 Bilder gegen das Flackern) …', 0.45);
    const crops = await grabBursts(ctx, times, { rect, maxW: 900, maxH: 420, minH: 150, onProgress: (p) => progress('Hole die Tafel an mehreren Stellen (je 3 Bilder gegen das Flackern) …', 0.45 + p * 0.4), shouldStop: () => stop });
    if (stop) return reset();
    const ok = crops.filter((c) => c.img);
    if (!ok.length) { st = { phase: 'nichts', msg: 'Keine Bilder bekommen.' }; return render(); }
    progress('Suche die Zahlen auf der Tafel …', 0.87); await tick();
    const imgs = ok.map((c) => c.img);
    const as = autoAssign(imgs, ok.map((c) => c.t), { tune: false });
    const w = imgs[0].width, hh = imgs[0].height;
    ed = { rect, quelle, w, h: hh, stellen: ok, imgs, idx: 0, numbers: as.numbers || [], as, fields: {}, sel: null, draw: null, view: null, stats: {}, pending: new Set(), gruende: as.gruende || [] };
    if (vorhandene) {
      for (const k of ROLES) if (vorhandene[k]) ed.fields[k] = fromCalib(k, vorhandene[k]);
    } else if (vorschlag) {
      const keys = Object.keys(as.fields);
      for (let i = 0; i < keys.length && !stop; i++) {
        progress(`Prüfe, wie sich ${SHORT[keys[i]]} am sichersten lesen lässt …`, 0.88 + (0.12 * i) / keys.length); await tick();
        ed.fields[keys[i]] = tuned(keys[i], { box: { ...as.fields[keys[i]].box }, geo: as.fields[keys[i]].geo, changed: true });
      }
      if (stop) return reset();
    }
    ed.idx = bestIndex();
    ed.sel = ROLES.find((k) => ed.fields[k]) || null;
    if (!Object.keys(ed.fields).length) ed.draw = 'home';
    for (const k of Object.keys(ed.fields)) calcStats(k);
    if (typeof window !== 'undefined') window.__tafelMenu = { get ed() { return ed; } };
    st = { phase: 'editor' };
    render();
  }

  /** Feld aus der gespeicherten Einrichtung (normiert → Bildpunkte im Tafelbild). */
  function fromCalib(key, F) {
    const { rect, w, h: hh } = ed;
    const box = { x0: ((F.x - rect.x) / rect.w) * w, y0: ((F.y - rect.y) / rect.h) * hh, x1: ((F.x + F.w - rect.x) / rect.w) * w, y1: ((F.y + F.h - rect.y) / rect.h) * hh };
    const geo = F.led?.cells?.length ? { cells: F.led.cells, slant: F.led.slant || 0, on: F.led.on || 200 }
      : F.layout?.slots?.length ? { cells: F.layout.slots.map(([a, b]) => [a, b, F.layout.band?.[0] ?? 0.08, F.layout.band?.[1] ?? 0.92]), slant: 0, on: 200 }
        : defaultGeo(key);
    return { box, geo, leser: F.led?.leser || 'netz', layout: F.layout || null, samples: F.samples || [], orig: F, changed: false };
  }

  /** Besten Leser für ein Feld an allen Stellen prüfen (Netz auf den Plätzen, nachjustiert, eigene Platzsuche, Segmente). */
  function tuned(key, f) {
    try { const t = tuneField(key, ed.imgs, f); return { ...f, leser: t.leser, layout: t.layout }; } catch (e) { console.warn('tuneField', key, e); return { ...f, leser: 'netz', layout: layoutFromGeo(f.geo) }; }
  }

  function readEd(img, key, f) {
    const c = toCropH(img, f.box);
    // unverändertes Feld ohne Ziffernplätze (alte Einrichtung): lesen wie der Scan
    if (!f.changed && f.orig && !f.orig.layout && !f.orig.led) return readImage(c, key, f.orig);
    const r = f.leser === 'led' ? readLed(c, f.geo) : readSlots(prepare(c), f.layout || layoutFromGeo(f.geo), { samples: f.samples });
    return nachRegeln(key, r);
  }

  /** Ablesungen eines Felds an allen Stellen + Regel-Prüfung. */
  function calcStats(key) {
    const f = ed.fields[key];
    if (!f) { delete ed.stats[key]; return; }
    const res = ed.imgs.map((img) => readEd(img, key, f));
    ed.stats[key] = { res, regel: pruefeFeld(key, res.map((r) => numOf(key, r))) };
  }

  /** Stelle mit den meisten lesbaren Feldern (und Ziffern) – zum Anzeigen und als Bezugsbild. */
  function bestIndex() {
    let best = 0, bs = -1;
    ed.imgs.forEach((img, i) => {
      let n = 0, digits = 0;
      for (const [k, f] of Object.entries(ed.fields)) { const v = shown(k, readEd(img, k, f)); if (!/[?–]/.test(v)) { n++; digits += v.replace(/\D/g, '').length; } }
      if (n * 100 + digits > bs) { bs = n * 100 + digits; best = i; }
    });
    return best;
  }

  /** Nach einer Änderung: Leser neu prüfen (kurz verzögert, damit Ziehen flüssig bleibt). */
  const timers = {};
  function retune(key) {
    clearTimeout(timers[key]);
    ed.pending.add(key);
    timers[key] = setTimeout(() => {
      if (!ed || !ed.fields[key]) { ed?.pending.delete(key); return; }
      ed.fields[key] = tuned(key, ed.fields[key]);
      ed.pending.delete(key);
      calcStats(key);
      renderSide(); paint();
    }, 1200);
  }
  function changed(key, f) { ed.fields[key] = { ...f, changed: true, leser: null, layout: null, samples: [] }; retune(key); }

  /** Echten Wert an der gezeigten Stelle beibringen: die App merkt sich, wie diese Ziffern auf dieser Tafel aussehen. */
  function teach(key, text) {
    const f = ed.fields[key];
    const want = String(text || '').replace(/[^\d.]/g, '');
    if (!f || !want) return toast('Bitte die richtige Zahl eintragen (Uhr ohne Doppelpunkt, z. B. 915 für 9:15).', 'err');
    if (ed.pending.has(key)) return toast('Einen Moment – das Feld wird noch geprüft.', 'info');
    const layout = f.layout || layoutFromGeo(f.geo);
    const r = teachSlots(prepare(toCropH(ed.imgs[ed.idx], f.box)), layout, want, f.samples || []);
    if (!r.ok) return toast(`${want} hat mehr Stellen als das Feld (${layout.slots.length}). Erst „+“ für eine Stelle mehr.`, 'err');
    ed.fields[key] = { ...f, layout, leser: 'netz', samples: r.samples, gelernt: true };
    calcStats(key); renderSide(); paint();
    toast(`Gemerkt: ${SHORT[key]} = ${want}. Alle Stellen neu gelesen.`, 'ok');
  }

  // ------------------------------------------------------------------ Übernehmen
  async function confirm() {
    const fehlt = ['home', 'away', 'clock'].filter((k) => !ed.fields[k]);
    if (fehlt.length) { ed.draw = fehlt[0]; ed.sel = null; renderSide(); paint(); return toast(`${fehlt.map((k) => SHORT[k]).join(', ')} ${fehlt.length === 1 ? 'fehlt' : 'fehlen'} noch – jetzt im Bild einzeichnen.`, 'err'); }
    // ausstehende Prüfungen abschließen
    for (const k of [...ed.pending]) { clearTimeout(timers[k]); ed.fields[k] = tuned(k, ed.fields[k]); ed.pending.delete(k); calcStats(k); }
    const { rect, w, h: hh } = ed;
    const out = {}, werte = {};
    const bi = bestIndex();
    for (const k of ROLES) {
      const f = ed.fields[k];
      if (!f) continue;
      if (!f.changed && f.orig) out[k] = f.gelernt ? { ...f.orig, samples: f.samples, layout: f.layout, led: { ...(f.orig.led || f.geo), leser: 'netz' } } : f.orig;
      else {
        const b = f.box;
        out[k] = {
          x: rect.x + (b.x0 / w) * rect.w, y: rect.y + (b.y0 / hh) * rect.h, w: ((b.x1 - b.x0) / w) * rect.w, h: ((b.y1 - b.y0) / hh) * rect.h,
          samples: f.samples || [], prefer: null, maxDigits: null,
          led: { ...f.geo, leser: f.leser || 'netz' }, layout: f.layout || layoutFromGeo(f.geo),
        };
      }
      werte[k] = shown(k, ed.stats[k]?.res?.[bi] || readEd(ed.imgs[bi], k, f));
    }
    opts.apply(out, { quelle: ed.quelle, box: rect, refT: ed.stellen[bi].t, werte, am: new Date().toISOString() });
    toast(`Übernommen: ${Object.keys(out).map((k) => SHORT[k]).join(', ')}.`, 'ok');
    reset();
    opts.onConfirmed?.();
  }

  // ------------------------------------------------------------------ Zoom-Ansicht: Zeichnen
  let canvas = null, sideEl = null, hintEl = null, posEl = null, bmp = null, bmpIdx = -1, overlay = null;

  function fit() {
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    const z = Math.min(cw / ed.w, ch / ed.h);
    ed.view = { z, ox: -(cw / z - ed.w) / 2, oy: -(ch / z - ed.h) / 2, fit: z };
  }
  function zoomTo(b, pad = 1.6) {
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    const bw = (b.x1 - b.x0), bh = (b.y1 - b.y0);
    const z = Math.max(ed.view.fit, Math.min(24, Math.min(cw / (bw * (1 + pad)), ch / (bh * (1 + pad * 1.4)))));
    ed.view.z = z; ed.view.ox = (b.x0 + b.x1) / 2 - cw / z / 2; ed.view.oy = (b.y0 + b.y1) / 2 - ch / z / 2;
  }
  function zoomAt(px, py, factor) {
    const v = ed.view, x = v.ox + px / v.z, y = v.oy + py / v.z;
    v.z = Math.max(v.fit * 0.8, Math.min(32, v.z * factor));
    v.ox = x - px / v.z; v.oy = y - py / v.z;
  }
  const toScreen = (x, y) => [(x - ed.view.ox) * ed.view.z, (y - ed.view.oy) * ed.view.z];
  const toImg = (px, py) => ({ x: ed.view.ox + px / ed.view.z, y: ed.view.oy + py / ed.view.z });

  function paint() {
    if (!canvas || !ed) return;
    const dpr = window.devicePixelRatio || 1, cw = canvas.clientWidth, ch = canvas.clientHeight;
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) { canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr); }
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#000'; g.fillRect(0, 0, cw, ch);
    if (bmpIdx !== ed.idx) {
      const img = ed.imgs[ed.idx];
      bmp = new OffscreenCanvas(img.width, img.height);
      bmp.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
      bmpIdx = ed.idx;
    }
    const v = ed.view;
    g.imageSmoothingEnabled = v.z < 3;
    g.drawImage(bmp, -v.ox * v.z, -v.oy * v.z, ed.w * v.z, ed.h * v.z);
    // erkannte Zahlen ohne Rolle: fein gestrichelt (antippen = nehmen)
    const used = Object.values(ed.fields);
    g.lineWidth = 1; g.setLineDash([3, 3]); g.strokeStyle = 'rgba(236,237,239,0.55)';
    for (const n of ed.numbers) {
      const cx = (n.x0 + n.x1) / 2, cy = (n.y0 + n.y1) / 2;
      if (used.some((f) => cx >= f.box.x0 && cx <= f.box.x1 && cy >= f.box.y0 && cy <= f.box.y1)) continue;
      const [x, y] = toScreen(n.x0 - 1.5, n.y0 - 1.5);
      g.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, (n.x1 - n.x0 + 4) * v.z, (n.y1 - n.y0 + 4) * v.z);
    }
    g.setLineDash([]);
    canvas.dataset.zahlen = JSON.stringify(ed.numbers.map((n) => [+((n.x0 + n.x1) / 2).toFixed(1), +((n.y0 + n.y1) / 2).toFixed(1), n.farbe]));
    for (const k of ROLES) {
      const f = ed.fields[k];
      if (!f) continue;
      const col = FIELD_DEFS[k].color, sel = k === ed.sel;
      const [x0, y0] = toScreen(f.box.x0, f.box.y0), [x1, y1] = toScreen(f.box.x1, f.box.y1);
      // Ziffernplätze: feine Linien
      g.lineWidth = 1; g.strokeStyle = sel ? 'rgba(255,255,255,0.5)' : 'rgba(255,255,255,0.22)';
      for (const [u0, u1, v0, v1] of f.geo.cells) {
        const ax = x0 + u0 * (x1 - x0), bx = x0 + u1 * (x1 - x0), ay = y0 + v0 * (y1 - y0), by = y0 + v1 * (y1 - y0);
        g.strokeRect(Math.round(ax) + 0.5, Math.round(ay) + 0.5, Math.round(bx - ax), Math.round(by - ay));
      }
      g.lineWidth = sel ? 1.5 : 1; g.strokeStyle = col;
      g.strokeRect(Math.round(x0) + 0.5, Math.round(y0) + 0.5, Math.round(x1 - x0), Math.round(y1 - y0));
      if (sel) {
        g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 1;
        for (const [hx, hy] of handles(f.box)) { const [sx, sy] = toScreen(hx, hy); g.fillRect(sx - 3.5, sy - 3.5, 7, 7); g.strokeRect(sx - 3.5, sy - 3.5, 7, 7); }
      }
      const val = shown(k, ed.stats[k]?.res?.[ed.idx]);
      const label = `${SHORT[k]} ${val}`;
      g.font = '600 12px system-ui, sans-serif';
      const tw = g.measureText(label).width + 8, th = 17;
      const ly = y0 - th - 3 >= 0 ? y0 - th - 3 : y1 + 3, lx = Math.max(0, Math.min(x0, cw - tw));
      g.fillStyle = 'rgba(11,12,14,0.88)'; g.fillRect(lx, ly, tw, th);
      g.fillStyle = col; g.fillText(label, lx + 4, ly + 12.5);
    }
    if (drag?.type === 'draw' && drag.b) {
      const [x0, y0] = toScreen(Math.min(drag.a.x, drag.b.x), Math.min(drag.a.y, drag.b.y)), [x1, y1] = toScreen(Math.max(drag.a.x, drag.b.x), Math.max(drag.a.y, drag.b.y));
      g.strokeStyle = FIELD_DEFS[ed.draw]?.color || '#fff'; g.lineWidth = 1; g.setLineDash([5, 3]);
      g.strokeRect(Math.round(x0) + 0.5, Math.round(y0) + 0.5, x1 - x0, y1 - y0); g.setLineDash([]);
    }
  }
  /** Griffe einer Box: 4 Ecken + 4 Kantenmitten → [x, y, kx, ky] (kx/ky: -1 links/oben, 0 Mitte, 1 rechts/unten). */
  function handles(b) {
    const mx = (b.x0 + b.x1) / 2, my = (b.y0 + b.y1) / 2;
    return [[b.x0, b.y0, -1, -1], [mx, b.y0, 0, -1], [b.x1, b.y0, 1, -1], [b.x1, my, 1, 0], [b.x1, b.y1, 1, 1], [mx, b.y1, 0, 1], [b.x0, b.y1, -1, 1], [b.x0, my, -1, 0]];
  }

  // ------------------------------------------------------------------ Zoom-Ansicht: Bedienen
  let drag = null;
  const pointers = new Map();
  let pinch = null;

  function fieldAt(p) {
    // ausgewähltes Feld zuerst, sonst das kleinste unter dem Zeiger
    const hit = ROLES.filter((k) => { const b = ed.fields[k]?.box; return b && p.x >= b.x0 && p.x <= b.x1 && p.y >= b.y0 && p.y <= b.y1; });
    if (hit.includes(ed.sel)) return ed.sel;
    return hit.sort((a, b) => { const A = ed.fields[a].box, B = ed.fields[b].box; return (A.x1 - A.x0) * (A.y1 - A.y0) - (B.x1 - B.x0) * (B.y1 - B.y0); })[0] || null;
  }
  function handleAt(px, py) {
    const f = ed.fields[ed.sel];
    if (!f) return null;
    for (const [hx, hy, kx, ky] of handles(f.box)) { const [sx, sy] = toScreen(hx, hy); if (Math.abs(px - sx) <= 9 && Math.abs(py - sy) <= 9) return { kx, ky }; }
    return null;
  }
  const clampBox = (b) => ({ x0: Math.max(0, Math.min(b.x0, ed.w - 2)), y0: Math.max(0, Math.min(b.y0, ed.h - 2)), x1: Math.min(ed.w, Math.max(b.x1, 2)), y1: Math.min(ed.h, Math.max(b.y1, 2)) });

  /** Rahmen gezogen (oder getippt) für die Rolle ed.draw. */
  function placeField(a, b, tap) {
    const key = ed.draw;
    let f = null, snapped = false;
    if (tap) {
      let best = null, bd = Infinity;
      for (const n of ed.numbers) {
        const dx = Math.max(n.x0 - a.x, 0, a.x - n.x1), dy = Math.max(n.y0 - a.y, 0, a.y - n.y1), d = Math.hypot(dx, dy) / n.dh;
        if (d < bd) { bd = d; best = n; }
      }
      if (!best || bd > 0.8) return toast('Dort ist keine erkannte Zahl. Zieh einen Rahmen eng um die Ziffern.', 'err');
      f = fieldFor(key, best, ed.w, ed.h); snapped = true;
    } else {
      const R = clampBox({ x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) });
      if (R.x1 - R.x0 < 4 || R.y1 - R.y0 < 4) return;
      const inside = ed.numbers.filter((n) => { const cx = (n.x0 + n.x1) / 2, cy = (n.y0 + n.y1) / 2; return cx >= R.x0 && cx <= R.x1 && cy >= R.y0 && cy <= R.y1; });
      const num = joinNumbers(inside);
      if (num && !ed.noSnap) { f = fieldFor(key, num, ed.w, ed.h); snapped = true; }
      else f = { box: R, geo: defaultGeo(key) };
    }
    // eine Zahl hat nur eine Rolle: andere Felder an derselben Stelle weg
    const c = { x: (f.box.x0 + f.box.x1) / 2, y: (f.box.y0 + f.box.y1) / 2 };
    for (const k of ROLES) { const o = ed.fields[k]?.box; if (k !== key && o && c.x >= o.x0 && c.x <= o.x1 && c.y >= o.y0 && c.y <= o.y1) { delete ed.fields[k]; delete ed.stats[k]; } }
    ed.sel = key;
    changed(key, { box: { ...f.box }, geo: f.geo });
    calcStats(key);
    // weiter zum nächsten fehlenden Feld
    ed.draw = ROLES.slice(ROLES.indexOf(key) + 1).find((k) => !ed.fields[k]) || null;
    if (snapped) toast(`${SHORT[key]}: an den erkannten Ziffern eingerastet.`, 'ok');
    renderSide(); paint();
  }

  function bindCanvas() {
    const pos = (e) => { const r = canvas.getBoundingClientRect(); return { px: e.clientX - r.left, py: e.clientY - r.top }; };
    const down = (e) => {
      canvas.focus({ preventScroll: true });
      const { px, py } = pos(e);
      pointers.set(e.pointerId, { px, py });
      canvas.setPointerCapture(e.pointerId);
      if (pointers.size === 2) {
        const [p1, p2] = [...pointers.values()];
        pinch = { d: Math.hypot(p1.px - p2.px, p1.py - p2.py), z: ed.view.z }; drag = null; return;
      }
      const p = toImg(px, py);
      if (ed.draw) { drag = { type: 'draw', a: p, b: null, px, py }; return; }
      const hd = handleAt(px, py);
      if (hd) { drag = { type: 'resize', ...hd, start: p, box: { ...ed.fields[ed.sel].box } }; return; }
      const k = fieldAt(p);
      if (k) {
        if (k !== ed.sel) { ed.sel = k; renderSide(); paint(); }
        drag = { type: 'move', start: p, box: { ...ed.fields[k].box }, moved: false };
        return;
      }
      drag = { type: 'pan', px, py, ox: ed.view.ox, oy: ed.view.oy };
    };
    const move = (e) => {
      const { px, py } = pos(e);
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { px, py });
      if (pinch && pointers.size === 2) {
        const [p1, p2] = [...pointers.values()];
        const d = Math.hypot(p1.px - p2.px, p1.py - p2.py), mx = (p1.px + p2.px) / 2, my = (p1.py + p2.py) / 2;
        zoomAt(mx, my, (pinch.z * d / pinch.d) / ed.view.z); paint(); return;
      }
      if (!drag) { canvas.style.cursor = ed.draw ? 'crosshair' : handleAt(px, py) ? 'nwse-resize' : fieldAt(toImg(px, py)) ? 'move' : 'grab'; return; }
      const p = toImg(px, py);
      if (drag.type === 'draw') { drag.b = p; paint(); return; }
      if (drag.type === 'pan') { ed.view.ox = drag.ox - (px - drag.px) / ed.view.z; ed.view.oy = drag.oy - (py - drag.py) / ed.view.z; paint(); return; }
      const f = ed.fields[ed.sel];
      if (!f) return;
      const dx = p.x - drag.start.x, dy = p.y - drag.start.y, b = { ...drag.box };
      if (drag.type === 'move') {
        if (Math.abs(dx) + Math.abs(dy) < 0.6 && !drag.moved) return;
        drag.moved = true;
        const w = b.x1 - b.x0, hh2 = b.y1 - b.y0;
        b.x0 = Math.max(0, Math.min(ed.w - w, b.x0 + dx)); b.y0 = Math.max(0, Math.min(ed.h - hh2, b.y0 + dy)); b.x1 = b.x0 + w; b.y1 = b.y0 + hh2;
      } else {
        if (drag.kx < 0) b.x0 = Math.min(b.x1 - 3, b.x0 + dx); if (drag.kx > 0) b.x1 = Math.max(b.x0 + 3, b.x1 + dx);
        if (drag.ky < 0) b.y0 = Math.min(b.y1 - 3, b.y0 + dy); if (drag.ky > 0) b.y1 = Math.max(b.y0 + 3, b.y1 + dy);
      }
      ed.fields[ed.sel] = { ...f, box: clampBox(b), changed: true, leser: null, layout: null, samples: [] };
      drag.dirty = true;
      paint();
    };
    const up = (e) => {
      const { px, py } = pos(e);
      pointers.delete(e.pointerId);
      if (pinch) { if (pointers.size < 2) pinch = null; return; }
      const d = drag; drag = null;
      if (!d) return;
      if (d.type === 'draw') {
        const tap = !d.b || Math.hypot(px - d.px, py - d.py) < 6;
        placeField(d.a, d.b || d.a, tap);
      } else if (d.dirty) { calcStats(ed.sel); retune(ed.sel); renderSide(); }
      paint();
    };
    const wheel = (e) => { e.preventDefault(); const { px, py } = pos(e); zoomAt(px, py, Math.exp(-e.deltaY * 0.0022)); paint(); };
    const key = (e) => {
      if (e.key === 'Escape' && ed.draw) { ed.draw = null; renderSide(); paint(); return; }
      if (e.key === '+' || e.key === '=') { zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, 1.3); paint(); e.preventDefault(); return; }
      if (e.key === '-') { zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, 1 / 1.3); paint(); e.preventDefault(); return; }
      const dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (!dirs[e.key] || !ed.fields[ed.sel]) return;
      e.preventDefault();
      nudge(dirs[e.key][0] * (e.shiftKey ? 5 : 1), dirs[e.key][1] * (e.shiftKey ? 5 : 1), e.altKey);
    };
    const dbl = (e) => { const { px, py } = pos(e); const k = fieldAt(toImg(px, py)); if (k) { ed.sel = k; zoomTo(ed.fields[k].box); } else fit(); renderSide(); paint(); };
    canvas.addEventListener('pointerdown', down); canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', wheel, { passive: false }); canvas.addEventListener('keydown', key); canvas.addEventListener('dblclick', dbl);
    const ro = new ResizeObserver(() => { if (!ed) return; const old = ed.view; fit(); if (old && old.z > old.fit * 1.05) { ed.view.z = old.z; ed.view.ox = old.ox; ed.view.oy = old.oy; } paint(); });
    ro.observe(canvas);
    cleanup = () => { ro.disconnect(); pointers.clear(); drag = null; pinch = null; };
  }

  /** Ausgewähltes Feld um Bildpunkte verschieben (size = true: rechte/untere Kante, also Größe ändern). */
  function nudge(dx, dy, size = false) {
    const f = ed.fields[ed.sel];
    if (!f) return;
    const b = { ...f.box };
    if (size) { b.x1 = Math.max(b.x0 + 3, b.x1 + dx); b.y1 = Math.max(b.y0 + 3, b.y1 + dy); }
    else { b.x0 += dx; b.x1 += dx; b.y0 += dy; b.y1 += dy; }
    ed.fields[ed.sel] = { ...f, box: clampBox(b), changed: true, leser: null, layout: null, samples: [] };
    calcStats(ed.sel); retune(ed.sel); renderSide(); paint();
  }

  // ------------------------------------------------------------------ Zoom-Ansicht: Feldliste
  function renderSide() {
    if (!sideEl || !ed) return;
    clear(sideEl);
    for (const k of ROLES) {
      const f = ed.fields[k], stt = ed.stats[k], col = FIELD_DEFS[k].color, sel = k === ed.sel, drawing = ed.draw === k;
      const val = f ? shown(k, stt?.res?.[ed.idx]) : '';
      const info = !f ? (drawing ? 'jetzt im Bild einzeichnen' : 'nicht eingerichtet')
        : ed.pending.has(k) ? 'prüfe …'
          : stt ? (stt.regel.text ? `⚠ ${stt.regel.text}` : `liest an ${stt.regel.gelesen} von ${stt.regel.n} Stellen`) : '';
      const pick = () => { if (f) { ed.sel = k; ed.draw = null; zoomTo(f.box); } else { ed.draw = k; ed.sel = null; } renderSide(); paint(); };
      const row = h('div', { class: `tm-row${sel ? ' sel' : ''}${drawing ? ' drawing' : ''}`, style: { borderLeftColor: col }, onClick: pick },
        h('button', { class: 'tm-name', 'aria-pressed': String(sel || drawing), onClick: (e) => { e.stopPropagation(); pick(); } },
          h('b', {}, SHORT[k]), k === 'home' || k === 'away' || k === 'clock' ? '' : h('span', { class: 'dim small' }, ' optional'),
          h('span', { class: `small tm-info ${stt?.regel?.text ? 'warn-text' : 'muted'}` }, info)),
        h('div', { class: 'tm-val num' }, val));
      if (f && sel) {
        const n = f.geo.cells.length;
        row.append(h('div', { class: 'tm-tools', onClick: (e) => e.stopPropagation() },
          MAX_STELLEN[k] > 1 ? h('span', { class: 'tm-step' },
            h('button', { class: 'btn sm', disabled: n <= 1, title: 'Eine Stelle weniger', 'aria-label': 'Eine Stelle weniger', onClick: () => { ed.fields[k] = setDigits(f, n - 1); calcStats(k); retune(k); renderSide(); paint(); } }, '−'),
            h('span', { class: 'small' }, `${n} ${n === 1 ? 'Stelle' : 'Stellen'}`),
            h('button', { class: 'btn sm', disabled: n >= MAX_STELLEN[k], title: 'Eine Stelle mehr (links)', 'aria-label': 'Eine Stelle mehr', onClick: () => { ed.fields[k] = setDigits(f, n + 1); calcStats(k); retune(k); renderSide(); paint(); } }, '+')) : null,
          h('button', { class: 'btn sm', onClick: () => { ed.draw = k; renderSide(); paint(); } }, 'Neu einzeichnen'),
          h('button', { class: 'btn sm ghost danger', onClick: () => { delete ed.fields[k]; delete ed.stats[k]; ed.sel = null; renderSide(); paint(); } }, 'Entfernen')));
        // Liest die App hier falsch, obwohl der Rahmen sitzt: echten Wert eintragen – sie lernt die Ziffern dieser Tafel
        const inp = h('input', { type: 'text', inputmode: 'numeric', placeholder: k === 'clock' ? 'z. B. 915' : 'richtig ist …', 'aria-label': `${SHORT[k]}: richtiger Wert an dieser Stelle`, style: { width: '104px', minHeight: '32px' },
          onKeydown: (e) => { e.stopPropagation(); if (e.key === 'Enter') teach(k, inp.value); } });
        row.append(h('div', { class: 'tm-tools', onClick: (e) => e.stopPropagation() },
          h('span', { class: 'small muted' }, 'Liest falsch?'), inp, h('button', { class: 'btn sm', onClick: () => teach(k, inp.value) }, 'Merken'),
          f.samples?.length ? h('span', { class: 'small dim' }, `${new Set(f.samples.map((x) => x.c)).size} Ziffern gelernt`) : null));
      }
      sideEl.append(row);
    }
    if (hintEl) {
      hintEl.textContent = ed.draw
        ? `${SHORT[ed.draw]}: im Bild auf die Zahl tippen (gestrichelt = erkannt) oder einen Rahmen eng um die Ziffern ziehen. Esc bricht ab.`
        : ed.sel ? `${SHORT[ed.sel]} gewählt: Rahmen ziehen oder an den Griffen anpassen. Pfeiltasten = 1 Bildpunkt (Umschalt = 5, Alt = Größe).`
          : 'Feld rechts wählen. Mausrad oder zwei Finger = zoomen, leere Stelle ziehen = verschieben, Doppelklick = auf das Feld zoomen.';
    }
    if (posEl) posEl.textContent = `Stelle ${ed.idx + 1}/${ed.imgs.length} · ${fmtTime(ed.stellen[ed.idx].t)}`;
  }

  function renderEditor() {
    canvas = h('canvas', { class: 'tm-canvas', tabindex: '0', 'aria-label': 'Anzeigetafel, vergrößert, mit den Feldern' });
    canvas.style.touchAction = 'none';
    sideEl = h('div', { class: 'tm-side' });
    hintEl = h('div', { class: 'small muted tm-hint' });
    posEl = h('span', { class: 'small num' });
    bmpIdx = -1;
    const go = (d) => { ed.idx = (ed.idx + d + ed.imgs.length) % ed.imgs.length; renderSide(); paint(); };
    const nb = (label, title, fn) => h('button', { class: 'btn sm', title, 'aria-label': title, onClick: fn }, label);
    const snap = h('input', { type: 'checkbox', checked: !ed.noSnap, onChange: () => { ed.noSnap = !snap.checked; } });
    const hasAny = Object.keys(ed.fields).length > 0;
    el.append(h('div', { class: 'small muted' }, 'Die Zoom-Ansicht ist geöffnet.'));
    const win = h('div', { class: 'tm-window', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Anzeigetafel einrichten' });
    overlay = h('div', { class: 'tm-overlay' }, win);
    document.body.append(overlay);
    win.append(
      h('div', { class: 'tm-head' },
        h('b', {}, ed.quelle === 'auto' ? (hasAny ? 'Erkannt – stimmt das?' : 'Tafel gefunden, aber keine Felder erkannt') : ed.quelle === 'bearbeitet' ? 'Tafel ansehen / korrigieren' : 'Felder von Hand einzeichnen'),
        h('span', { class: 'small muted' }, ' Die Werte sind das, was die App an dieser Stelle liest.')),
      ...(ed.gruende.length && ed.quelle === 'auto' ? [h('div', { class: 'small warn-text' }, ed.gruende.join(' '))] : []),
      h('div', { class: 'tm-bar' },
        h('span', { class: 'tm-group' }, nb('−', 'Kleiner', () => { zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, 1 / 1.4); paint(); }), nb('+', 'Größer', () => { zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, 1.4); paint(); }), nb('Ganze Tafel', 'Ganze Tafel zeigen', () => { fit(); paint(); })),
        h('span', { class: 'tm-group' }, nb('◀', 'Vorige Stelle im Video', () => go(-1)), posEl, nb('▶', 'Nächste Stelle im Video', () => go(1))),
        h('span', { class: 'tm-group' }, h('span', { class: 'small muted' }, 'Feld:'), nb('←', 'Feld 1 Bildpunkt nach links', () => nudge(-1, 0)), nb('↑', 'Feld 1 Bildpunkt nach oben', () => nudge(0, -1)), nb('↓', 'Feld 1 Bildpunkt nach unten', () => nudge(0, 1)), nb('→', 'Feld 1 Bildpunkt nach rechts', () => nudge(1, 0)),
          nb('schmaler', 'Feld schmaler', () => nudge(-1, 0, true)), nb('breiter', 'Feld breiter', () => nudge(1, 0, true)), nb('flacher', 'Feld flacher', () => nudge(0, -1, true)), nb('höher', 'Feld höher', () => nudge(0, 1, true)))),
      h('div', { class: 'tm-main' }, canvas, sideEl),
      hintEl,
      h('label', { class: 'small muted tm-snap' }, snap, ' Beim Einzeichnen an erkannten Ziffern einrasten'),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onClick: confirm }, 'Stimmt – übernehmen'),
        ed.as?.fields && Object.keys(ed.as.fields).length ? h('button', { class: 'btn', onClick: applySuggestion }, 'Vorschlag der App') : null,
        hasAny ? h('button', { class: 'btn ghost', onClick: () => { ed.fields = {}; ed.stats = {}; ed.sel = null; ed.draw = 'home'; renderSide(); paint(); } }, 'Alle Felder leeren') : null,
        h('button', { class: 'btn ghost', onClick: reset }, 'Abbrechen')));
    bindCanvas();
    requestAnimationFrame(() => { if (!ed) return; fit(); renderSide(); paint(); });
  }

  /** Zuordnung der App übernehmen (alle erkannten Felder). */
  async function applySuggestion() {
    const keys = Object.keys(ed.as.fields);
    ed.fields = {}; ed.stats = {};
    for (const k of keys) { ed.fields[k] = { box: { ...ed.as.fields[k].box }, geo: ed.as.fields[k].geo, changed: true, leser: null, layout: null }; ed.pending.add(k); }
    ed.sel = keys[0] || null; ed.draw = null;
    renderSide(); paint();
    for (const k of keys) { await tick(); if (!ed) return; ed.fields[k] = tuned(k, ed.fields[k]); ed.pending.delete(k); calcStats(k); renderSide(); paint(); }
    ed.idx = bestIndex(); renderSide(); paint();
  }

  // ------------------------------------------------------------------ Aufbau
  function render() {
    cleanup?.(); cleanup = null; canvas = null; sideEl = null; hintEl = null; posEl = null;
    overlay?.remove(); overlay = null;
    clear(el);
    if (st.phase === 'editor' && ed) return renderEditor();
    if (st.phase === 'suche') {
      el.append(h('div', { class: 'small' }, st.msg || 'Suche …'),
        h('div', { class: 'progress' }, h('div', { style: { width: `${Math.round((st.p || 0) * 100)}%` } })),
        h('div', { class: 'row' }, h('button', { class: 'btn ghost sm', onClick: () => { stop = true; } }, 'Abbrechen')));
      return;
    }
    const fields = opts.fields() || {};
    const have = ROLES.filter((k) => fields[k]);
    if (st.phase === 'nichts') el.append(h('div', { class: 'msg' }, st.msg || 'Nichts gefunden.'));
    if (have.length) {
      const ok = opts.bestaetigt();
      el.append(
        h('div', { class: 'tm-status' }, h('b', {}, ok ? '✓ Tafel eingerichtet' : 'Tafel eingerichtet – bitte einmal ansehen'),
          h('div', { class: 'tm-chips' }, ...ROLES.map((k) => h('span', { class: `chip ${fields[k] ? 'ok' : ''}`, style: { borderLeft: `3px solid ${FIELD_DEFS[k].color}`, opacity: fields[k] ? 1 : 0.45 } }, `${fields[k] ? '✓' : '–'} ${SHORT[k]}`)))),
        ok ? null : h('p', { class: 'hint', style: { margin: 0 } }, 'Sieh dir kurz an, ob die Rahmen sitzen und die Werte stimmen, und klick „Stimmt – übernehmen“. Erst dann startet der Scan.'),
        h('div', { class: 'row' },
          h('button', { class: `btn ${ok ? '' : 'primary'}`, onClick: edit }, 'Ansehen / korrigieren'),
          h('button', { class: 'btn', onClick: auto }, 'Neu automatisch erkennen'),
          h('button', { class: 'btn ghost', onClick: manual }, 'Neu von Hand')));
      return;
    }
    el.append(
      h('div', { class: 'tm-choices' },
        h('button', { class: 'tm-choice primary', onClick: auto }, h('b', {}, 'Automatisch erkennen'), h('span', {}, 'Die App sucht die Tafel im Video und findet Heim, Gast, Spielzeit, Viertel und Teamfouls selbst. Du schaust nur noch drüber.')),
        h('button', { class: 'tm-choice', onClick: manual }, h('b', {}, 'Von Hand einrichten'), h('span', {}, 'Du markierst die Tafel grob im Video. Dann zeichnest du die Felder in einer großen Zoom-Ansicht genau ein.'))),
      h('p', { class: 'hint small', style: { margin: 0 } }, 'Die App kennt die Regeln: 4 × 10 Minuten, Punkte steigen nur, Teamfouls 0–5 (jedes Viertel neu), Viertel 1–4. Flackernde LEDs gleicht sie aus (je Stelle 3 Bilder).'));
  }

  render();
  return { el, render, auto, destroy() { stop = true; cleanup?.(); overlay?.remove(); for (const k of Object.keys(timers)) clearTimeout(timers[k]); ed = null; } };
}
