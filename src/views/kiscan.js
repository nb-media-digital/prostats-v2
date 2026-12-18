// KI-Scan (Reiter „Scan“): die Anzeigetafel mit Claude Haiku ablesen lassen – günstig, genau, für ein ganzes Spiel.
// Ablauf: Schlüssel eintragen (bleibt nur in diesem Browser) → „An 20 Stellen testen“ → „Ganzes Spiel scannen“.
// Geschickt werden nur kleine Ausschnitte der Tafel (je Ablesung 3 Bilder zusammengefasst, gegen das Flackern),
// nie das Video. Jede Ablesung wird eine Zeile im Scan; der Verlauf entscheidet über alle Ablesungen mit den Spielregeln.
import { h, clear, toast, fmtTime } from '../ui/dom.js';
import { probeVideo } from '../core/wcscan.js';
import { fieldSets, setIndexAt, confirmState } from '../core/tafel.js';
import {
  kostenSchaetzung, kostenAus, kiZeiten, anfrage, leseAntwort, zeileAus, MODELLE, STANDARD_MODELL, API_URL,
  BILDER_JE_ANFRAGE, ZIEL_HOEHE,
} from '../core/kiscan.js';
import { grabKI } from './burst.js';

const KEY = 'ps2:ki-key';
const STUECK_S = 30;          // so viele Sekunden Video werden auf einmal geholt (wenig Speicher)
const GLEICHZEITIG = 3;       // Anfragen gleichzeitig
const EUR = 0.95;             // grob: 1 $ ≈ 0,95 €

const ls = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* egal */ } } };
export const kiSchluessel = () => ls.get(KEY) || '';
/** Adresse der KI (nur für Tests umstellbar: localStorage ps2:ki-url). */
const apiUrl = () => ls.get('ps2:ki-url') || API_URL;
const geld = (usd) => `${usd < 0.1 ? (usd * 100).toFixed(usd < 0.01 ? 2 : 1).replace('.', ',') + ' Cent' : usd.toFixed(2).replace('.', ',') + ' $'}`;

/** Tafel-Ausschnitt (normiert) eines Abschnitts: die Tafel-Box aus der Einrichtung, sonst alle Felder mit Rand. */
export function tafelBox(calib, i = -1) {
  const src = i >= 0 ? calib?.abschnitte?.[i] : calib;
  if (src?.tafel?.box?.w > 0) return src.tafel.box;
  const fs = Object.values(src?.fields || {}).filter((f) => f && f.w > 0);
  if (!fs.length) return null;
  let x0 = Math.min(...fs.map((f) => f.x)), y0 = Math.min(...fs.map((f) => f.y));
  let x1 = Math.max(...fs.map((f) => f.x + f.w)), y1 = Math.max(...fs.map((f) => f.y + f.h));
  const px = (x1 - x0) * 0.12 + 0.004, py = (y1 - y0) * 0.15 + 0.004;
  x0 = Math.max(0, x0 - px); y0 = Math.max(0, y0 - py); x1 = Math.min(1, x1 + px); y1 = Math.min(1, y1 + py);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Lage der Uhr im Tafel-Ausschnitt (0..1), mit etwas Rand – dort kommt die kurze Zusammenfassung hin. */
export function uhrIn(fields, box) {
  const f = fields?.clock;
  if (!f || !box?.w) return null;
  const px = f.w * 0.08, py = f.h * 0.15;
  const x = (f.x - px - box.x) / box.w, y = (f.y - py - box.y) / box.h, w = (f.w + 2 * px) / box.w, hh = (f.h + 2 * py) / box.h;
  return { x: Math.max(0, x), y: Math.max(0, y), w: Math.min(1, w), h: Math.min(1, hh) };
}

/** Größe eines Ausschnitts in Bildpunkten, wie er an die KI geht (Höhe ZIEL_HOEHE). */
function bildGroesse(ctx, box) {
  const vw = ctx.video?.videoWidth || 1920, vh = ctx.video?.videoHeight || 1080;
  const sw = box.w * vw, sh = box.h * vh;
  let s = Math.min(1, 640 / sw, ZIEL_HOEHE / sh);
  if (sh * s < ZIEL_HOEHE) s = Math.min(ZIEL_HOEHE / sh, (640 / sw) * 2);
  return { w: Math.round(sw * s), h: Math.round(sh * s) };
}

async function alsJpeg(img) {
  const c = new OffscreenCanvas(img.width, img.height);
  c.getContext('2d').putImageData(img instanceof ImageData ? img : new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
  const b = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return { data: btoa(s), blob };
}

const warte = (ms, stop) => new Promise((res) => { const t0 = Date.now(); const iv = setInterval(() => { if (stop?.() || Date.now() - t0 >= ms) { clearInterval(iv); res(); } }, 200); });

/** Eine Anfrage an die KI. Wiederholt bei „zu viele Anfragen“ / Überlastung. Rückgabe { text, tokIn, tokOut }. */
async function frageKI(key, body0, { stop = () => false, onWait = () => {} } = {}) {
  let body = body0;
  for (let versuch = 1; ; versuch++) {
    let res;
    try {
      res = await fetch(apiUrl(), {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
        body: JSON.stringify(body),
      });
    } catch (e) {
      if (versuch >= 4) throw new Error(`Keine Verbindung zur KI (${e.message})`);
      onWait(`Keine Verbindung – neuer Versuch in ${5 * versuch} s`); await warte(5000 * versuch, stop); continue;
    }
    if (res.ok) {
      const j = await res.json();
      const text = (j.content || []).filter((c) => c.type === 'text').map((c) => c.text || '').join('\n');
      return { text: text || `[keine Textantwort – stop_reason: ${j.stop_reason}, Blöcke: ${(j.content || []).map((c) => c.type).join(', ') || 'keine'}]`, tokIn: j.usage?.input_tokens || 0, tokOut: j.usage?.output_tokens || 0 };
    }
    let msg = '';
    try { const j = await res.json(); msg = j.error?.message || ''; } catch { /* egal */ }
    // Falls ein Modell „thinking: disabled“ nicht annimmt: einmal ohne diese Angabe und mit mehr Platz neu fragen
    if (res.status === 400 && /thinking/i.test(msg) && body.thinking) {
      body = { ...body, max_tokens: body.max_tokens + 3000 }; delete body.thinking;
      onWait('Modell will nachdenken – frage ohne Abschalten neu'); continue;
    }
    if (res.status === 401) throw new Error('Der KI-Schlüssel stimmt nicht (abgelehnt). Bitte neu eintragen.');
    if (res.status === 403) throw new Error(`Kein Zugriff mit diesem Schlüssel${msg ? `: ${msg}` : ''}.`);
    if (res.status === 400 && /credit|balance|billing/i.test(msg)) throw new Error('Kein Guthaben mehr auf dem KI-Konto (console.anthropic.com → Billing).');
    if ((res.status === 429 || res.status === 529 || res.status >= 500) && versuch < 8) {
      const ra = Number(res.headers.get('retry-after'));
      const s = Number.isFinite(ra) && ra > 0 ? Math.min(90, ra) : Math.min(60, 10 * versuch);
      onWait(res.status === 429 ? `Zu viele Anfragen auf einmal – kurz warten (${s} s)` : `KI überlastet – neuer Versuch in ${s} s`);
      await warte(s * 1000, stop);
      if (stop()) throw new Error('angehalten');
      continue;
    }
    throw new Error(`KI-Fehler ${res.status}${msg ? `: ${msg}` : ''}`);
  }
}

/** Viele Aufgaben, höchstens n gleichzeitig. */
async function parallel(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
  return out;
}

/**
 * Karte „KI-Scan“. opts: { range() → { from, to }, onDone() } (nach Scan oder Pause: Ergebnis neu zeichnen).
 */
export function kiScanCard(ctx, { range, onDone = () => {} } = {}) {
  const { game } = ctx;
  let running = false, stopFlag = false;
  const modell = STANDARD_MODELL;

  const keyHost = h('div', { class: 'stack' });
  const rateSel = h('select', { 'aria-label': 'KI-Ablesungen pro Sekunde', onChange: () => { ls.set('ps2:ki-rate', rateSel.value); renderCost(); } },
    h('option', { value: '1' }, '1 pro Sekunde (am günstigsten, ungenauer)'),
    h('option', { value: '2' }, '2 pro Sekunde (empfohlen)'),
    h('option', { value: '3' }, '3 pro Sekunde'),
    h('option', { value: '4' }, '4 pro Sekunde (am genauesten)'));
  rateSel.value = ls.get('ps2:ki-rate') || '2';
  const costLine = h('div', { class: 'small' });
  const testBtn = h('button', { class: 'btn', onClick: () => testen() }, 'An 20 Stellen testen');
  const startBtn = h('button', { class: 'btn primary', onClick: () => scannen(false) }, 'Ganzes Spiel scannen');
  const resumeBtn = h('button', { class: 'btn', onClick: () => scannen(true) }, 'Fortsetzen');
  const stopBtn = h('button', { class: 'btn', onClick: () => { stopFlag = true; status.textContent = 'Halte an …'; } }, 'Pause');
  const bar = h('div');
  const progress = h('div', { class: 'progress' }, bar);
  const status = h('div', { class: 'small muted' });
  const testHost = h('div', { class: 'stack' });
  const el = h('div', { class: 'card stack ki-card' },
    h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h3', { style: { margin: 0 } }, 'KI-Scan'), h('span', { class: 'badge ok' }, MODELLE[modell].name)),
    h('p', { class: 'hint small', style: { margin: 0 } }, 'Die KI liest die Anzeigetafel: Punkte, Spielzeit, Viertel und Teamfouls. Jede Stelle wird mehrmals gelesen; am Ende zählt die Mehrheit mit den Spielregeln (Punkte steigen nur, die Uhr läuft runter, Fouls 0–5). Geschickt werden nur kleine Ausschnitte der Tafel – nie das Video.'),
    keyHost,
    h('div', { class: 'row' }, h('span', { class: 'small muted' }, 'Ablesungen'), rateSel),
    costLine,
    h('div', { class: 'row' }, testBtn, startBtn, resumeBtn, stopBtn),
    progress, status, testHost);

  // ---------- Schlüssel ----------
  function renderKey() {
    clear(keyHost);
    const k = kiSchluessel();
    if (k) {
      keyHost.append(h('div', { class: 'row small' }, h('span', {}, `✓ KI-Schlüssel gespeichert (…${k.slice(-4)}) – nur in diesem Browser.`),
        h('button', { class: 'btn sm ghost', onClick: () => { ls.set(KEY, null); renderKey(); updateButtons(); } }, 'Entfernen')));
      return;
    }
    const inp = h('input', { type: 'password', placeholder: 'sk-ant-…', autocomplete: 'off', style: { flex: '1', minWidth: '180px' }, 'aria-label': 'KI-Schlüssel' });
    const save = () => {
      const v = inp.value.trim();
      if (!/^sk-ant-/.test(v)) return toast('Das sieht nicht wie ein Claude-Schlüssel aus (beginnt mit sk-ant-).', 'err');
      ls.set(KEY, v); renderKey(); updateButtons(); toast('Schlüssel gespeichert – nur in diesem Browser.', 'ok');
    };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
    keyHost.append(
      h('div', { class: 'row' }, inp, h('button', { class: 'btn sm primary', onClick: save }, 'Speichern')),
      h('div', { class: 'small muted' }, 'Einmalig: auf ', h('a', { href: 'https://console.anthropic.com/settings/keys', target: '_blank', rel: 'noopener' }, 'console.anthropic.com'),
        ' einen API-Schlüssel anlegen und etwas Guthaben aufladen (5 $ reichen für viele Spiele). Der Schlüssel bleibt nur in diesem Browser, er geht nicht in die Cloud und nicht ins Spiel.'));
  }

  // ---------- Bereich, Ausschnitt, Kosten ----------
  function teile(from, to) {
    // Zeiten in Stücke zu STUECK_S Sekunden, nie über eine Abschnittsgrenze der Tafel-Einrichtung
    const c = game.calibration, sets = fieldSets(c), jeSek = Number(rateSel.value);
    const out = [];
    for (let a = from; a < to - 1e-6;) {
      const si = setIndexAt(sets, a + 1e-3), set = sets[si];
      const b = Math.min(to, a + STUECK_S, Number.isFinite(set.bis) ? set.bis : Infinity);
      const times = kiZeiten(a, b, jeSek);
      if (times.length) out.push({ von: a, bis: b, times, jeSek, box: tafelBox(c, set.i), fields: set.fields });
      a = b;
    }
    return out;
  }
  function renderCost() {
    clear(costLine);
    const box = tafelBox(game.calibration);
    if (!box || !ctx.video?.duration) { costLine.append(h('span', { class: 'muted' }, 'Erst die Anzeigetafel einrichten, dann steht hier, was der Scan kostet.')); return; }
    const { from, to } = range();
    const n = kiZeiten(from, to, Number(rateSel.value)).length;
    const { w, h: hh } = bildGroesse(ctx, box);
    const k = kostenSchaetzung(n, w, hh, modell);
    costLine.append(`Für ${fmtTime(to - from)} Video: ${n.toLocaleString('de-DE')} Ablesungen ≈ `, h('b', {}, geld(k.usd)), ` (≈ ${(k.usd * EUR).toFixed(2).replace('.', ',')} €)`);
    const ki = game.scan?.weg === 'ki' ? game.scan.ki : null;
    if (ki?.usd) costLine.append(h('span', { class: 'muted' }, ` · letzter KI-Scan: ${geld(ki.usd)}`));
  }

  function updateButtons() {
    const s = game.scan, key = !!kiSchluessel(), box = !!tafelBox(game.calibration);
    testBtn.disabled = running || !key || !box || !ctx.url;
    startBtn.disabled = running || !key || !box || !ctx.url;
    resumeBtn.style.display = !running && s?.weg === 'ki' && !s.finished && s.samples?.length ? '' : 'none';
    resumeBtn.disabled = !key || !ctx.url;
    stopBtn.style.display = running ? '' : 'none';
  }

  // ---------- Bilder holen und lesen ----------
  let probe = null;
  async function holen(stueck, onProgress = () => {}) {
    if (!probe) probe = await probeVideo(ctx.file).catch(() => ({ ok: false }));
    // Punkte/Viertel/Fouls: 16 Bilder über 3 s zusammengefasst (Niclas' Tafel flackert so langsam, dass ganze Ziffern
    // auch über 0,2 s dunkel bleiben – Lern-Protokolle 15.12.); die Uhr nur über 0,3 s (sie ändert sich jede Sekunde).
    return grabKI(ctx, stueck.times, { rect: stueck.box, uhr: uhrIn(stueck.fields, stueck.box), maxW: 640, maxH: ZIEL_HOEHE, minH: ZIEL_HOEHE, probe, onProgress, shouldStop: () => stopFlag });
  }
  /** Bilder [{ t, img }] lesen lassen → { zeilen: [sample], tokIn, tokOut, anfragen, fehler, roh: [{ t, zeile }] } */
  async function lesen(bilder, stueck, onWait) {
    const gruppen = [];
    for (let i = 0; i < bilder.length; i += BILDER_JE_ANFRAGE) gruppen.push(bilder.slice(i, i + BILDER_JE_ANFRAGE));
    let tokIn = 0, tokOut = 0, fehler = 0, gelesen = 0;
    const roh = [];
    const ohneBild = bilder.filter((b) => !b.img).length;
    const key = kiSchluessel();
    const res = await parallel(gruppen, GLEICHZEITIG, async (g) => {
      const ok = g.filter((b) => b.img);
      if (!ok.length) return g.map((b) => zeileAus(b.t, null));
      const jpg = await Promise.all(ok.map((b) => alsJpeg(b.img)));
      const body = anfrage(ok.map((b, i) => ({ t: b.t, data: jpg[i].data })), { modell, fields: stueck.fields, box: stueck.box });
      const r = await frageKI(key, body, { stop: () => stopFlag, onWait });
      tokIn += r.tokIn; tokOut += r.tokOut;
      const gel = leseAntwort(r.text, ok.length);
      fehler += gel.filter((x) => !x).length; gelesen += gel.filter(Boolean).length;
      if (roh.length < 3) roh.push(r.text.slice(0, 800));
      const map = new Map(ok.map((b, i) => [b, gel[i]]));
      return g.map((b) => zeileAus(b.t, map.get(b) || null));
    });
    return { zeilen: res.flat(), tokIn, tokOut, anfragen: gruppen.length, fehler, gelesen, ohneBild, roh };
  }

  // ---------- Test an 20 Stellen ----------
  async function testen() {
    if (running) return;
    const { from, to } = range();
    const box = tafelBox(game.calibration);
    if (!box) return toast('Erst die Anzeigetafel einrichten.', 'err');
    running = true; stopFlag = false; updateButtons();
    clear(testHost);
    status.textContent = 'Hole 20 Stellen aus dem Video …'; bar.style.width = '5%';
    try {
      // 20 Stellen über den Bereich verteilt, je Abschnitt der passende Ausschnitt
      const ts = Array.from({ length: 20 }, (_, i) => Math.round((from + ((i + 0.5) * (to - from)) / 20) * 100) / 100);
      const sets = fieldSets(game.calibration), grp = new Map();
      for (const t of ts) { const si = setIndexAt(sets, t); if (!grp.has(si)) grp.set(si, []); grp.get(si).push(t); }
      const bilder = [], zeilen = [], roh = [];
      let tokIn = 0, tokOut = 0, gelesen = 0;
      for (const [si, times] of grp) {
        const st = { times, box: tafelBox(game.calibration, sets[si].i), fields: sets[si].fields };
        const b = await holen(st, (p) => { bar.style.width = `${5 + p * 45}%`; });
        status.textContent = 'Frage die KI …'; bar.style.width = '60%';
        const r = await lesen(b, st, (m) => { status.textContent = m; });
        bilder.push(...b); zeilen.push(...r.zeilen); tokIn += r.tokIn; tokOut += r.tokOut; gelesen += r.gelesen; roh.push(...r.roh);
      }
      const usd = kostenAus(tokIn, tokOut, modell);
      bar.style.width = '100%';
      status.textContent = `Test fertig: 20 Stellen für ${geld(usd)}. Stimmen die Werte unter den Bildern? Dann „Ganzes Spiel scannen“.`;
      const grid = h('div', { class: 'ki-grid' });
      for (let i = 0; i < bilder.length; i++) {
        const b = bilder[i], z = zeilen[i];
        const url = b.img ? URL.createObjectURL((await alsJpeg(b.img)).blob) : '';
        const line = z[5]?.k && z[5].k !== '-' ? z[5].k.split('|') : null;
        const txt = line ? `${line[0]}:${line[1]} · ${line[2]} · V${line[3]} · F ${line[4]}/${line[5]}` : 'nichts erkannt';
        grid.append(h('button', { class: 'ki-cell', title: 'Im Video hinspringen', onClick: () => { ctx.video.pause(); ctx.seek(b.t); } },
          url ? h('img', { src: url, alt: `Tafel bei ${fmtTime(b.t)}` }) : h('div', { class: 'muted small' }, 'kein Bild'),
          h('div', { class: 'num small' }, h('span', { class: 'dim' }, fmtTime(b.t), ' '), txt.replace(/-/g, '–'))));
      }
      if (!gelesen && roh.length) {
        status.textContent = `Die KI hat geantwortet, aber die App versteht die Antwort nicht (${geld(usd)}). Bitte einen Screenshot davon an Claude schicken.`;
        testHost.append(h('div', { class: 'small' }, 'So hat die KI geantwortet:'), h('pre', { class: 'small', style: { whiteSpace: 'pre-wrap', maxHeight: '220px', overflow: 'auto', background: 'var(--panel2)', padding: '8px', borderRadius: '8px' } }, roh[0]));
      }
      testHost.append(h('div', { class: 'small muted' }, 'Gelesen als Heim:Gast · Uhr · Viertel · Teamfouls Heim/Gast („–“ = nicht erkannt). Klick springt ins Video.'), grid);
    } catch (e) {
      status.textContent = `Test abgebrochen: ${e.message}`;
      toast(e.message, 'err');
    } finally { running = false; updateButtons(); }
  }

  // ---------- ganzes Spiel ----------
  async function scannen(resume) {
    if (running) return;
    const prev = game.scan;
    if (!resume && !confirmState(game.calibration).ok) return toast('Erst unter „Anzeigetafel“ die Tafel einrichten und „Stimmt – übernehmen“ klicken (Heim, Gast, Uhr).', 'err');
    if (!resume && prev?.samples?.length && !confirm('Vorhandenen Scan verwerfen und mit der KI neu scannen?')) return;
    const jeSek = resume ? prev.ki?.jeSek || Number(rateSel.value) : Number(rateSel.value);
    rateSel.value = String(jeSek);
    const from = resume ? prev.from : range().from, to = resume ? prev.to : range().to;
    const ab = resume && Number.isFinite(prev.doneUntil) ? prev.doneUntil : from;
    const samples = resume ? [...prev.samples] : [];
    const ki = resume && prev.ki ? { ...prev.ki } : { modell, jeSek, tokIn: 0, tokOut: 0, usd: 0, anfragen: 0, fehler: 0, ms: 0, am: new Date().toISOString() };
    const stuecke = teile(ab, to);
    if (!stuecke.length) return toast('Scan ist schon fertig.', 'ok');
    running = true; stopFlag = false; updateButtons(); clear(testHost);
    const t0 = Date.now(), gesamt = to - from;
    const zeig = (txt) => {
      const done = (stuecke.done ?? ab) - from;
      bar.style.width = `${Math.min(100, (done / gesamt) * 100).toFixed(1)}%`;
      const rest = done > ab - from + 1 ? ((Date.now() - t0) / (done - (ab - from))) * (to - (stuecke.done ?? ab)) / 1000 : null;
      status.textContent = `${txt} · ${fmtTime(done)} von ${fmtTime(gesamt)} · ${samples.length.toLocaleString('de-DE')} Ablesungen · bisher ${geld(ki.usd)}${rest ? ` · noch etwa ${fmtTime(rest)}` : ''}`;
    };
    const sichern = (finished) => ctx.save({ scan: { weg: 'ki', step: 1 / jeSek, from, to, samples, finished, doneUntil: stuecke.done ?? ab, ki, stats: { weg: 'ki', ablesungen: samples.length } } }, true);
    let fehler = null;
    try {
      let next = holen(stuecke[0]);
      for (let k = 0; k < stuecke.length; k++) {
        const st = stuecke[k];
        zeig('Hole Tafel-Bilder');
        const bilder = await next;
        if (stopFlag) break;
        if (k + 1 < stuecke.length) next = holen(stuecke[k + 1]);      // nächstes Stück schon holen, während die KI liest
        zeig('KI liest');
        const r = await lesen(bilder, st, (m) => zeig(m));
        samples.push(...r.zeilen);
        ki.tokIn += r.tokIn; ki.tokOut += r.tokOut; ki.anfragen += r.anfragen; ki.fehler += r.fehler; ki.ohneBild = (ki.ohneBild || 0) + r.ohneBild;
        ki.gelesen = (ki.gelesen || 0) + r.gelesen;
        if (!ki.beispiele || ki.beispiele.length < 3) ki.beispiele = [...(ki.beispiele || []), ...r.roh].slice(0, 3);
        if (k === 0 && !r.gelesen && r.roh.length) throw new Error('Die KI antwortet, aber die App versteht die Antworten nicht – Scan gestoppt, damit keine Kosten entstehen. Bitte „An 20 Stellen testen“ und einen Screenshot an Claude schicken.');
        ki.usd = kostenAus(ki.tokIn, ki.tokOut, modell);
        stuecke.done = st.bis;
        zeig('KI liest');
        if (k % 6 === 5) sichern(false);
        if (stopFlag) break;
      }
    } catch (e) { fehler = e; }
    ki.ms += Date.now() - t0;
    samples.sort((a, b) => a[0] - b[0]);
    const finished = !fehler && !stopFlag && (stuecke.done ?? ab) >= to - 1e-6;
    sichern(finished);
    running = false; updateButtons(); renderCost();
    if (fehler && fehler.message !== 'angehalten') { status.textContent = `Angehalten: ${fehler.message} – „Fortsetzen“ macht an dieser Stelle weiter.`; toast(fehler.message, 'err'); }
    else if (finished) {
      bar.style.width = '100%';
      const quote = ki.gelesen !== undefined && samples.length ? ki.gelesen / samples.length : 1;
      const leer = (ki.ohneBild ? ` Achtung: ${ki.ohneBild} Stellen ohne Bild aus dem Video.` : '') + (quote < 0.7 ? ` Achtung: nur ${Math.round(quote * 100)} % der KI-Antworten verstanden – bitte Lern-Protokoll an Claude.` : '');
      status.textContent = `Fertig: ${samples.length.toLocaleString('de-DE')} Ablesungen in ${fmtTime(ki.ms / 1000)} für ${geld(ki.usd)}.${leer}`;
      toast(`KI-Scan fertig (${geld(ki.usd)}).`, 'ok');
    }
    else status.textContent = `Pausiert bei ${fmtTime((stuecke.done ?? ab) - from)} – „Fortsetzen“ macht dort weiter. Bisher ${geld(ki.usd)}.`;
    onDone();
  }

  renderKey(); renderCost(); updateButtons();
  if (game.scan?.weg === 'ki' && game.scan.samples?.length) {
    const s = game.scan;
    bar.style.width = s.finished ? '100%' : `${Math.min(100, (((s.doneUntil ?? s.from) - s.from) / ((s.to - s.from) || 1)) * 100)}%`;
    status.textContent = s.finished ? `Letzter KI-Scan: ${s.samples.length.toLocaleString('de-DE')} Ablesungen für ${geld(s.ki?.usd || 0)}.` : `KI-Scan pausiert bei ${fmtTime((s.doneUntil ?? s.from) - s.from)} – „Fortsetzen“ macht dort weiter.`;
  }
  const onMeta = () => { renderCost(); updateButtons(); };
  ctx.video.addEventListener('loadedmetadata', onMeta);
  return { el, renderCost, updateButtons, get running() { return running; }, destroy() { stopFlag = true; ctx.video.removeEventListener('loadedmetadata', onMeta); } };
}
