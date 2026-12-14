// Prüfung der Tafel-Einrichtung vor dem Scan (Reiter „Anzeigetafel“):
// 1. Spielbeginn finden (Uhr läuft von 10:00 herunter, Stand 0:0) → „Von“ darauf setzen, Aufwärmen überspringen
// 2. Heim, Gast und Uhr an 3 Stellen (Anfang, Mitte, Ende) zeigen – bestätigen oder echten Wert eintippen
// 3. Lage der Tafel im ganzen Video prüfen (alle 2 Minuten): Kamera bewegt? → Stelle melden, dort neu markieren
// Liest mit einem eigenen, unsichtbaren Video-Element (geht für beide Scan-Wege, wie der 20-Stellen-Check).
import { h, clear, toast, fmtTime, parseTime } from '../ui/dom.js';
import { FIELD_DEFS, grab, readImage, createReader, seekTo, stabSetup, measureAt, findBoardWide, shownValue, optsFor } from './frame.js';
import { prepare, teachSlots } from '../core/net.js';
import { recognize, addSamples } from '../core/digits.js';
import {
  fieldSets, setIndexAt, confirmState, withConfirm, fieldSig, PFLICHT, rowsFromSamples, findGameStart,
  judgePosition, findMoves, moveText, mmss,
} from '../core/tafel.js';

const STELLEN = ['Anfang', 'Mitte', 'Ende'];
const KEYS = ['home', 'away', 'clock'];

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

/** Anzeige-Text eines Felds in der Form, die man eintippen würde (Uhr ohne Doppelpunkt: 915 = 9:15). */
const typed = (key, res) => {
  if (!res) return '';
  if (FIELD_DEFS[key].clock) {
    const m = res.raw?.match(/^x?(\d{1,2})(\d)x+$/);
    if (m) return `${m[1]}.${m[2]}`;
    return (res.text || '').replace(/\D/g, '');
  }
  return res.ok ? res.text : '';
};

/**
 * Prüf-Karte. ctx wie in calibrate.js; hooks: { onSection(si) – Abschnitt zum Bearbeiten wählen, onChange() }.
 */
export function checkCard(ctx, hooks = {}) {
  const { game } = ctx;
  const calib = () => game.calibration || { fields: {} };
  let busy = false, stop = false, spots = null, pos = calib().positionen || null, msg = '', rereadSpots = false;
  const el = h('div', { class: 'card stack tafelcheck' });

  const save = (c) => { ctx.save({ calibration: c }); ctx.redraw(); ctx.refreshTabs(); hooks.onChange?.(); };

  async function withVideo(fn) {
    if (!ctx.url) { toast('Bitte zuerst das Video auswählen.', 'err'); return; }
    if (busy) return;
    busy = true; stop = false; render();
    const v2 = await openVideo(ctx.url);
    try { return await fn(v2); } catch (err) { toast(`Prüfung abgebrochen: ${err.message}`, 'err'); } finally {
      v2.removeAttribute('src'); v2.load(); busy = false; msg = ''; render();
      // während der Prüfung kam ein neuer Abschnitt dazu: die 3 Stellen danach neu lesen
      if (rereadSpots && !stop) { rereadSpots = false; setTimeout(() => withVideo(readSpots), 0); }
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

  // ---------- 2. Drei Stellen ----------
  async function readSpots(v2) {
    const { von, bis } = scanRange(game, ctx.video.duration || v2.duration);
    const pad = Math.min(30, (bis - von) / 10);
    const times = [von + pad, (von + bis) / 2, bis - pad];
    progress('Lese die Tafel an 3 Stellen …');
    const rows = await readTimes(v2, calib(), times, { crops: true });
    spots = rows.map((r, i) => ({ name: STELLEN[i], t: r.t, si: r.si, crops: r.crops, res: r.res }));
  }

  function confirmSpot(sp, inputs) {
    const c = structuredClone(calib());
    const sets = fieldSets(c), set = sets[sp.si];
    const box = set.i < 0 ? c : c.abschnitte[set.i];
    let n = 0, taught = 0;
    for (const k of KEYS) {
      const f = box.fields?.[k];
      if (!f || !sp.crops?.[k]) continue;
      const want = inputs[k].value.trim();
      if (!want) continue;
      const read = typed(k, sp.res?.[k]);
      if (want.replace(/\D/g, '') !== read.replace(/\D/g, '')) {
        if (!teachField(f, k, sp.crops[k], want)) { toast(`${FIELD_DEFS[k].label}: ${want} passt nicht in die Box (zu viele Stellen?).`, 'err'); continue; }
        taught++;
      }
      box.bestaetigt = withConfirm(box.bestaetigt, k, f, sp.t, want);
      n++;
    }
    save(c);
    if (n) {
      // neu lesen, damit man sieht, ob das Beigebrachte greift
      for (const k of KEYS) { const f = box.fields?.[k]; if (f && sp.crops?.[k]) sp.res[k] = readImage(sp.crops[k], k, f); }
      toast(`${n} ${n === 1 ? 'Feld' : 'Felder'} bestätigt${taught ? `, ${taught} davon neu beigebracht` : ''}.`, 'ok');
      // Spielbeginn noch nicht gefunden? Mit den beigebrachten Ziffern liest die App die Uhr jetzt besser: noch einmal suchen
      const sb = calib().spielbeginn;
      if (taught && sb?.gesucht && sb.t == null && !sb.manuell && !busy) {
        render();
        withVideo(findStart);
        return;
      }
    }
    render();
  }

  // ---------- 3. Lage der Tafel ----------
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
    // die 3 Stellen neu lesen: hinter der Kamerabewegung gelten jetzt die neuen Felder
    if (spots) { if (busy) rereadSpots = true; else withVideo(readSpots); }
    toast(mv.vorschlag ? `Ab ${fmtTime(mv.t)} gelten verschobene Felder (Tafel automatisch wiedergefunden). Bitte unten an einer Stelle bestätigen.` : `Ab ${fmtTime(mv.t)}: Tafel jetzt neu markieren („Ganze Tafel markieren“ oder Boxen ziehen).`, 'ok');
  }
  const video = () => ctx.video;

  /** Alles nacheinander: Spielbeginn → 3 Stellen → Lage (nach „Ganze Tafel markieren“). */
  async function runAll({ start = true } = {}) {
    await withVideo(async (v2) => {
      if (start) await findStart(v2);
      if (stop) return;
      await readSpots(v2);
      if (stop) return;
      await checkPos(v2);
    });
  }

  // ---------- Anzeige ----------
  const msgEl = h('div', { class: 'small muted' });
  function renderMsg() { msgEl.textContent = msg; }
  const thumb = (img, height = 34) => {
    if (!img) return h('span', { class: 'small dim' }, '–');
    const cv = h('canvas', { width: img.width, height: img.height });
    cv.getContext('2d').putImageData(img, 0, 0);
    cv.style.height = `${height}px`; cv.style.width = 'auto';
    return cv;
  };

  function render() {
    clear(el);
    const c = calib();
    const st = confirmState(c);
    el.append(h('h3', {}, 'Vor dem Scan prüfen'),
      h('p', { class: 'hint', style: { margin: 0 } }, 'Damit kein Teil des Spiels still verloren geht: Spielbeginn finden, Heim, Gast und Uhr an 3 Stellen bestätigen, Lage der Tafel im ganzen Video prüfen. Der Scan startet erst, wenn Heim, Gast und Uhr an mindestens einer Stelle bestätigt sind.'),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', disabled: busy, onClick: () => runAll() }, busy ? 'Prüfe …' : 'Alles prüfen'),
        busy ? h('button', { class: 'btn ghost', onClick: () => { stop = true; } }, 'Abbrechen') : null),
      msgEl);
    renderMsg();

    // 1. Spielbeginn
    const sb = c.spielbeginn;
    const vonIn = h('input', { type: 'text', value: fmtTime(sb?.von ?? 0), style: { width: '80px' }, 'aria-label': 'Von (Scan-Beginn)' });
    el.append(h('div', { class: 'check-step' },
      h('div', { class: 'small' }, h('b', {}, '1. Spielbeginn  '),
        sb?.t != null ? `bei ${fmtTime(sb.t)} (Uhr ${mmss(sb.len || 600)} läuft an, Stand 0:0)${sb.sicher === false ? ' – ungefähr' : ''}. Aufwärmen davor wird übersprungen.`
          : sb?.gesucht ? (sb.manuell ? 'nicht gefunden – „Von“ selbst gesetzt.' : 'nicht gefunden. Nach dem Bestätigen der Felder (unten) sucht die App noch einmal – oder „Von“ selbst setzen.') : 'noch nicht gesucht.'),
      h('div', { class: 'row' },
        h('span', { class: 'small muted' }, 'Scan ab'), vonIn,
        h('button', { class: 'btn sm', onClick: () => {
          const v = parseTime(vonIn.value);
          if (v === null || !Number.isFinite(v)) return toast('Zeit bitte als m:ss oder h:mm:ss.', 'err');
          const c2 = structuredClone(calib());
          c2.spielbeginn = { ...(c2.spielbeginn || {}), von: v, manuell: true };
          save(c2); toast(`Scan beginnt bei ${fmtTime(v)}.`, 'ok'); render();
        } }, 'Übernehmen'),
        sb?.t != null ? h('button', { class: 'btn sm ghost', onClick: () => { video().pause(); ctx.seek(sb.t); } }, 'Hin') : null,
        h('button', { class: 'btn sm ghost', disabled: busy, onClick: () => withVideo(findStart) }, 'Neu suchen'))));

    // 2. Drei Stellen
    const step2 = h('div', { class: 'check-step stack' },
      h('div', { class: 'small' }, h('b', {}, '2. Felder bestätigen  '),
        ...KEYS.map((k) => {
          const ok = !st.fehlt.some((x) => x.keys.includes(k));
          return h('span', { class: `chip ${ok ? 'ok' : 'warn'}`, style: { marginRight: '6px' } }, `${ok ? '✓' : '○'} ${FIELD_DEFS[k].label}`);
        })),
      h('p', { class: 'hint small', style: { margin: 0 } }, 'Stimmt der gelesene Wert, „Bestätigen“. Sonst den echten Wert eintragen (Uhr ohne Doppelpunkt, z. B. 915 für 9:15) – die App lernt ihn dazu.'));
    if (!spots) step2.append(h('button', { class: 'btn sm', disabled: busy, onClick: () => withVideo(readSpots) }, '3 Stellen lesen'));
    else {
      const grid = h('div', { class: 'spot-grid' });
      for (const sp of spots) {
        const inputs = {};
        const card = h('div', { class: 'spot card stack' },
          h('div', { class: 'small' }, h('b', {}, sp.name), ` · ${fmtTime(sp.t)}`, h('button', { class: 'btn sm ghost', style: { marginLeft: '6px' }, onClick: () => { video().pause(); ctx.seek(sp.t); } }, 'Hin')));
        for (const k of KEYS) {
          if (!sp.crops?.[k]) { card.append(h('div', { class: 'small dim' }, `${FIELD_DEFS[k].label}: Box fehlt`)); continue; }
          const res = sp.res?.[k];
          inputs[k] = h('input', { type: 'text', inputmode: 'numeric', value: typed(k, res), style: { width: '70px' }, 'aria-label': `${FIELD_DEFS[k].label} bei ${sp.name}`, onKeydown: (e) => { if (e.key === 'Enter') confirmSpot(sp, inputs); } });
          const unsure = !res?.ok && !(FIELD_DEFS[k].clock && res?.text);
          card.append(h('label', { class: 'spot-field small' }, h('span', { class: 'muted' }, FIELD_DEFS[k].label), thumb(sp.crops[k]),
            h('span', { class: `num ${unsure ? 'warn-text' : ''}` }, shownValue(k, res) ?? '?'), inputs[k]));
        }
        card.append(h('button', { class: 'btn sm primary', onClick: () => confirmSpot(sp, inputs) }, 'Bestätigen'));
        grid.append(card);
      }
      step2.append(grid, h('button', { class: 'btn sm ghost', disabled: busy, onClick: () => withVideo(readSpots) }, 'Neu lesen'));
    }
    el.append(step2);

    // 3. Lage der Tafel
    const step3 = h('div', { class: 'check-step stack' }, h('div', { class: 'small' }, h('b', {}, '3. Lage der Tafel im ganzen Video  '),
      pos ? (pos.moves?.filter((m) => !m.erledigt).length ? `${pos.moves.filter((m) => !m.erledigt).length} Stelle(n), an denen die Kamera sich bewegt hat:` : `Tafel überall gefunden (${pos.geprueft} Stellen, alle 2 Minuten).`) : 'noch nicht geprüft.'));
    for (const mv of pos?.moves || []) {
      if (mv.erledigt) continue;
      step3.append(h('div', { class: 'row warn-box' },
        h('span', { class: 'small' }, moveText({ bis: mv.t }), mv.vorschlag ? ' (neue Lage gefunden)' : ''),
        h('button', { class: 'btn sm', onClick: () => { video().pause(); ctx.seek(mv.t + 2); } }, 'Hin'),
        h('button', { class: 'btn sm primary', onClick: () => newSection(mv) }, mv.vorschlag ? 'Neue Lage übernehmen' : 'Dort neu markieren')));
    }
    step3.append(h('button', { class: 'btn sm ghost', disabled: busy, onClick: () => withVideo(checkPos) }, pos ? 'Noch mal prüfen' : 'Lage prüfen'));
    el.append(step3);

    // Ergebnis
    const sets = fieldSets(c);
    el.append(h('div', { class: `check-status ${st.ok ? 'ok' : 'warn'}` },
      st.ok ? `✓ Bereit zum Scan${sets.length > 1 ? ` (${sets.length} Abschnitte mit eigenen Feldern)` : ''}.`
        : `Noch offen: ${st.fehlt.map((f) => (sets.length > 1 ? `Abschnitt ab ${fmtTime(f.ab)}: ${f.text}` : f.text)).join(' · ')} bestätigen.`));
  }
  render();
  return { el, render, runAll, destroy() { stop = true; } };
}

export { PFLICHT, fieldSig };
