// Prüfung der Tafel-Einrichtung vor dem Scan (Reiter „Anzeigetafel“, läuft nach „Stimmt – übernehmen“ von selbst):
// 1. Spielbeginn finden (Uhr läuft von 10:00 herunter, Stand 0:0) → „Scan ab“ darauf setzen, Aufwärmen überspringen
// 2. Lage der Tafel im ganzen Video prüfen (alle 2 Minuten): Kamera bewegt? → Stelle melden, dort neu einrichten
// Bestätigt werden die Felder in der Zoom-Ansicht des Tafel-Menüs („Stimmt – übernehmen“).
// Liest mit einem eigenen, unsichtbaren Video-Element (geht für beide Scan-Wege).
import { h, clear, toast, fmtTime, parseTime } from '../ui/dom.js';
import { createReader, seekTo, stabSetup, measureAt, findBoardWide, optsFor } from './frame.js';
import { prepare, teachSlots } from '../core/net.js';
import { recognize, addSamples } from '../core/digits.js';
import {
  fieldSets, setIndexAt, confirmState, withConfirm, fieldSig, PFLICHT, rowsFromSamples, findGameStart,
  judgePosition, findMoves, moveText, mmss,
} from '../core/tafel.js';


/** Bereich, in dem gescannt wird: Von (Spielbeginn oder Eingabe) bis Ende. */
export function scanRange(game, duration) {
  const c = game.calibration || {};
  const von = Number.isFinite(game.scan?.from) && game.scan?.samples?.length ? game.scan.from
    : Number.isFinite(c.spielbeginn?.von) ? c.spielbeginn.von : 0;
  const bis = game.scan?.to || duration || game.video_duration || von + 1;
  return { von, bis: Math.max(bis, von + 1) };
}

/** Unsichtbares Video zum Springen und Lesen. */
export async function openVideo(url) {
  const v = document.createElement('video');
  v.muted = true; v.preload = 'auto'; v.src = url;
  await new Promise((res) => { v.onloadeddata = res; v.onerror = res; });
  return v;
}

/** Container der Felder für einen Abschnitt (-1 = Grundfelder) in einer Kopie der Einrichtung. */
export function secOf(c, si) { return si < 0 ? c : c.abschnitte[si]; }

/** Gelesenes in Ablesungen [t, heim, gast, uhr, viertel, P] (wie im Scan). */
export async function readTimes(v2, calib, times, { onProgress = () => {}, shouldStop = () => false, crops = false } = {}) {
  const sets = fieldSets(calib), readers = {};
  const out = [];
  for (let i = 0; i < times.length && !shouldStop(); i++) {
    const t = times[i];
    await seekTo(v2, t);
    const si = setIndexAt(sets, t);
    if (!readers[si]) readers[si] = createReader(sets[si].fields, { learn: false });
    const r = readers[si].read(v2);
    out.push({ t, sample: [t, ...r.row], crops: crops ? r.crops : null, res: r.res, si });
    onProgress(i + 1, times.length);
  }
  return out;
}

/**
 * Spielbeginn suchen: grob alle 30 s ab `von`, beim ersten Treffer dicht (1 s) nachlesen.
 * Rückgabe { t, len, sicher } oder null.
 */
export async function searchGameStart(v2, calib, von, bis, { onProgress = () => {}, shouldStop = () => false } = {}) {
  const STEP = 30, rows = [];
  const end = Math.min(bis, von + 90 * 60);
  for (let a = von; a < end && !shouldStop(); a += STEP * 10) {
    const times = [];
    for (let t = a; t < Math.min(end, a + STEP * 10); t += STEP) times.push(t);
    for (const r of await readTimes(v2, calib, times, { shouldStop })) rows.push(r.sample);
    onProgress(`Suche den Spielbeginn … ${fmtTime(Math.min(end, a + STEP * 10))}`);
    const g = findGameStart(rowsFromSamples(rows));
    // Treffer erst glauben, wenn danach genug gelesen ist (Aufwärm-Uhr läuft ohne Halt weiter)
    if (!g || (g.t + 270 > rows[rows.length - 1][0] && a + STEP * 10 < end)) continue;
    // dicht nachlesen: Uhr stand auf der vollen Länge, dann läuft sie
    const lo = Math.max(von, g.t - (g.sicher ? 8 : 150)), hi = Math.min(bis, g.t + (g.sicher ? 25 : 40));
    const dense = [];
    for (let t = lo; t <= hi; t += g.sicher ? 1 : 2) dense.push(t);
    onProgress('Spielbeginn gefunden – lese die Sekunden genau …');
    const fine = (await readTimes(v2, calib, dense, { shouldStop })).map((r) => r.sample);
    const all = [...rows.filter((x) => x[0] < lo || x[0] > hi), ...fine].sort((p, q) => p[0] - q[0]);
    const g2 = findGameStart(rowsFromSamples(all));
    return g2 && Math.abs(g2.t - g.t) < 300 ? { ...g2, sicher: true } : { ...g, sicher: false };
  }
  return null;
}

/**
 * Lage der Tafel über das Video prüfen: alle 2 Minuten ein Bild; schlechte Stellen mit 2 Nachbarbildern bestätigen,
 * dann die Stelle der Bewegung auf ~2 s genau suchen. Rückgabe { geprueft, moves: [{ t, art, vorschlag?: {dx, dy} }] }.
 */
export async function checkPositions(v2, video, calib, von, bis, { onProgress = () => {}, shouldStop = () => false } = {}) {
  const sets = fieldSets(calib);
  // Referenz je Abschnitt aus dem Bild an der Einrichtungsstelle
  const setups = [];
  for (const s of sets) {
    if (!Object.keys(s.fields || {}).length) { setups.push(null); continue; }
    const refT = Number.isFinite(s.refT) ? s.refT : s.ab + 2;
    await seekTo(v2, refT);
    setups.push(stabSetup(v2, s.fields));
  }
  const judge = async (t) => {
    await seekTo(v2, t);
    const si = setIndexAt(sets, t), su = setups[si];
    if (!su) return { ok: !Object.keys(sets[si].fields || {}).length ? false : true, art: 'weg' };
    return judgePosition(measureAt(v2, su), su.geo);
  };
  const STEP = 120, pts = [];
  const times = [];
  for (let t = von + 20; t < bis - 5; t += STEP) times.push(t);
  for (let i = 0; i < times.length && !shouldStop(); i++) {
    let j = await judge(times[i]);
    if (!j.ok) {
      // Spieler vor der Kamera? Zwei Nachbarbilder entscheiden mit
      const more = [await judge(times[i] + 4), await judge(times[i] + 9)];
      const bad = [j, ...more].filter((x) => !x.ok).length;
      if (bad < 2) j = { ...j, ok: true };
    }
    pts.push({ t: times[i], ...j });
    onProgress(`Prüfe die Lage der Tafel … ${i + 1}/${times.length}`);
  }
  const moves = findMoves(pts);
  const out = [];
  for (const mv of moves) {
    if (shouldStop()) break;
    // genaue Stelle: zwischen letzter guter und erster schlechter Stelle halbieren
    let a = mv.von ?? von, b = mv.bis;
    while (b - a > 2 && !shouldStop()) {
      const m = (a + b) / 2;
      const j = await judge(m);
      if (j.ok) a = m; else b = m;
    }
    // neue Lage im ganzen Bild suchen (nur Verschiebung): Vorschlag für die neuen Felder
    await seekTo(v2, Math.min(bis - 1, b + 3));
    const su = setups[setIndexAt(sets, b - 0.5)];
    const w = su ? findBoardWide(v2, su) : null;
    out.push({ t: Math.round(b), art: mv.art, vorschlag: w && w.ratio < 0.6 ? { dx: w.dx, dy: w.dy } : null });
  }
  return { geprueft: pts.length, moves: out };
}

/** Felder um eine Verschiebung versetzt (neue Lage nach Kamera-Bewegung), Gelerntes bleibt. */
export function shiftFields(fields, d) {
  const out = {};
  for (const [k, f] of Object.entries(fields || {})) out[k] = { ...structuredClone(f), x: f.x + d.dx, y: f.y + d.dy };
  return out;
}

/**
 * Einen echten Wert beibringen (Ziffernplätze bekannt: teachSlots, sonst die Formerkennung). Ändert f.samples.
 * Rückgabe true, wenn gelernt.
 */
export function teachField(f, key, img, text) {
  text = String(text ?? '').replace(/[^\d.]/g, '');
  if (!f || !img || !text) return false;
  if (f.layout?.slots?.length) {
    const r = teachSlots(prepare(img), f.layout, text, f.samples || []);
    if (!r.ok) return false;
    f.samples = r.samples;
    return true;
  }
  const t2 = text.replace(/\D/g, ''), res = recognize(img, optsFor(key, f, { target: t2, prefer: null }));
  if (!res.matched) return false;
  f.samples = addSamples(f.samples, res.digits, t2, 8); f.prefer = res.variant;
  return true;
}

/**
 * Prüf-Karte. ctx wie in calibrate.js; hooks: { onSection(si) – Abschnitt zum Bearbeiten wählen, onChange() }.
 */
export function checkCard(ctx, hooks = {}) {
  const { game } = ctx;
  const calib = () => game.calibration || { fields: {} };
  let busy = false, stop = false, pos = calib().positionen || null, msg = '';
  const el = h('div', { class: 'card stack tafelcheck' });

  const save = (c) => { ctx.save({ calibration: c }); ctx.redraw(); ctx.refreshTabs(); hooks.onChange?.(); };

  async function withVideo(fn) {
    if (!ctx.url) { toast('Bitte zuerst das Video auswählen.', 'err'); return; }
    if (busy) return;
    busy = true; stop = false; render();
    const v2 = await openVideo(ctx.url);
    try { return await fn(v2); } catch (err) { toast(`Prüfung abgebrochen: ${err.message}`, 'err'); } finally {
      v2.removeAttribute('src'); v2.load(); busy = false; msg = ''; render();
    }
  }
  const progress = (txt) => { msg = txt; renderMsg(); };

  // ---------- 1. Spielbeginn ----------
  async function findStart(v2) {
    const dur = ctx.video.duration || v2.duration;
    const g = await searchGameStart(v2, calib(), 0, game.scan?.to || dur, { onProgress: progress, shouldStop: () => stop });
    const c = structuredClone(calib());
    if (!g) {
      c.spielbeginn = { t: null, von: c.spielbeginn?.manuell ? c.spielbeginn.von : 0, auto: false, gesucht: new Date().toISOString() };
      save(c);
      toast('Spielbeginn nicht gefunden (Uhr bei 10:00 und Stand 0:0 nicht gesehen). Bitte „Von“ selbst setzen.', 'info');
      return null;
    }
    const von = Math.max(0, Math.floor(g.t - 5));
    c.spielbeginn = { t: Math.round(g.t * 10) / 10, von, len: g.len, auto: true, sicher: g.sicher, gesucht: new Date().toISOString() };
    save(c);
    toast(`Spielbeginn bei ${fmtTime(g.t)} gefunden – der Scan beginnt dort, Aufwärmen davor wird übersprungen.`, 'ok');
    return g;
  }

  // ---------- 2. Lage der Tafel ----------
  async function checkPos(v2) {
    const { von, bis } = scanRange(game, ctx.video.duration || v2.duration);
    const r = await checkPositions(v2, ctx.video, calib(), von, bis, { onProgress: progress, shouldStop: () => stop });
    pos = { ...r, am: new Date().toISOString() };
    const c = structuredClone(calib());
    c.positionen = pos;
    save(c);
  }

  /** Neuen Abschnitt ab t anlegen (eigene Felder), optional mit der gefundenen neuen Lage vorbelegt. */
  function newSection(mv) {
    const c = structuredClone(calib());
    c.abschnitte = c.abschnitte || [];
    const sets = fieldSets(c), prev = sets[setIndexAt(sets, mv.t - 1)];
    const fields = mv.vorschlag ? shiftFields(prev.fields, mv.vorschlag) : {};
    c.abschnitte.push({ ab: mv.t, fields, refT: mv.t + 3, bestaetigt: null });
    c.abschnitte.sort((a, b) => a.ab - b.ab);
    const si = c.abschnitte.findIndex((s) => s.ab === mv.t);
    if (c.positionen?.moves) c.positionen.moves = c.positionen.moves.map((m) => (m.t === mv.t ? { ...m, erledigt: true } : m));
    pos = c.positionen || pos;
    save(c);
    video().pause(); ctx.seek(mv.t + 3);
    hooks.onSection?.(si);
    toast(mv.vorschlag ? `Ab ${fmtTime(mv.t)} gilt die verschobene Tafel (automatisch wiedergefunden). Bitte oben „Ansehen / korrigieren“ und übernehmen.` : `Ab ${fmtTime(mv.t)}: Tafel jetzt oben neu einrichten (automatisch oder von Hand).`, 'ok');
  }
  const video = () => ctx.video;

  /** Alles nacheinander: Spielbeginn → Lage der Tafel (nach „Stimmt – übernehmen“ im Tafel-Menü). */
  async function runAll({ start = true } = {}) {
    await withVideo(async (v2) => {
      if (start) await findStart(v2);
      if (stop) return;
      await checkPos(v2);
    });
  }

  // ---------- Anzeige ----------
  const msgEl = h('div', { class: 'small muted' });
  function renderMsg() { msgEl.textContent = msg; }
  function render() {
    clear(el);
    const c = calib();
    const st = confirmState(c);
    const hasFields = !!(c.fields?.home && c.fields?.away);
    if (!hasFields) { el.style.display = 'none'; return; }
    el.style.display = '';
    el.append(h('div', { class: 'row', style: { justifyContent: 'space-between' } },
      h('h3', {}, 'Vor dem Scan'),
      h('span', { class: 'row' },
        h('button', { class: 'btn sm', disabled: busy, onClick: () => runAll() }, busy ? 'Prüfe …' : 'Neu prüfen'),
        busy ? h('button', { class: 'btn sm ghost', onClick: () => { stop = true; } }, 'Abbrechen') : null)),
    msgEl);
    renderMsg();

    // 1. Spielbeginn
    const sb = c.spielbeginn;
    const vonIn = h('input', { type: 'text', value: fmtTime(sb?.von ?? 0), style: { width: '80px' }, 'aria-label': 'Scan ab (Videozeit)' });
    el.append(h('div', { class: 'check-step' },
      h('div', { class: 'small' }, h('b', {}, 'Spielbeginn  '),
        sb?.t != null ? `bei ${fmtTime(sb.t)} gefunden (Uhr läuft von ${mmss(sb.len || 600)} los, Stand 0:0)${sb.sicher === false ? ' – ungefähr' : ''}. Das Aufwärmen davor wird übersprungen.`
          : sb?.gesucht ? (sb.manuell ? 'nicht gefunden – „Scan ab“ selbst gesetzt.' : 'nicht gefunden. Der Scan beginnt am Anfang des Videos – oder „Scan ab“ selbst setzen.') : 'noch nicht gesucht.'),
      h('div', { class: 'row' },
        h('span', { class: 'small muted' }, 'Scan ab'), vonIn,
        h('button', { class: 'btn sm', onClick: () => {
          const v = parseTime(vonIn.value);
          if (v === null || !Number.isFinite(v)) return toast('Zeit bitte als m:ss oder h:mm:ss.', 'err');
          const c2 = structuredClone(calib());
          c2.spielbeginn = { ...(c2.spielbeginn || {}), von: v, manuell: true };
          save(c2); toast(`Scan beginnt bei ${fmtTime(v)}.`, 'ok'); render();
        } }, 'Setzen'),
        sb?.t != null ? h('button', { class: 'btn sm ghost', onClick: () => { video().pause(); ctx.seek(sb.t); } }, 'Hin') : null)));

    // 2. Lage der Tafel
    const offen = pos?.moves?.filter((m) => !m.erledigt) || [];
    const step3 = h('div', { class: 'check-step stack' }, h('div', { class: 'small' }, h('b', {}, 'Kamera  '),
      pos ? (offen.length ? `Die Kamera hat sich an ${offen.length} ${offen.length === 1 ? 'Stelle' : 'Stellen'} bewegt:` : `Die Tafel bleibt im ganzen Video an ihrem Platz (${pos.geprueft} Stellen geprüft).`) : 'noch nicht geprüft.'));
    for (const mv of offen) {
      step3.append(h('div', { class: 'row warn-box' },
        h('span', { class: 'small' }, moveText({ bis: mv.t }), mv.vorschlag ? ' (neue Lage gefunden)' : ''),
        h('button', { class: 'btn sm', onClick: () => { video().pause(); ctx.seek(mv.t + 2); } }, 'Hin'),
        h('button', { class: 'btn sm primary', onClick: () => newSection(mv) }, mv.vorschlag ? 'Neue Lage übernehmen' : 'Dort neu einrichten')));
    }
    el.append(step3);

    // Ergebnis
    const sets = fieldSets(c);
    el.append(h('div', { class: `check-status ${st.ok ? 'ok' : 'warn'}` },
      st.ok ? `✓ Bereit zum Scan${sets.length > 1 ? ` (${sets.length} Abschnitte mit eigener Tafel)` : ''}.`
        : `Noch offen: ${st.fehlt.map((f) => (sets.length > 1 ? `Abschnitt ab ${fmtTime(f.ab)}: ` : '') + 'Tafel oben ansehen und „Stimmt – übernehmen“').join(' · ')}.`),
    st.ok ? h('div', { class: 'row' }, h('button', { class: 'btn primary', onClick: () => ctx.showTab?.('scan') }, 'Weiter zum Scan')) : null);
  }
  render();
  return { el, render, runAll, destroy() { stop = true; } };
}

export { PFLICHT, fieldSig };
