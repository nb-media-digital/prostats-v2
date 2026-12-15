// Ablauf des schnellen Scans (WebCodecs): Grobdurchgang → Feindurchgang → PaddleOCR (nur wo nötig) → Verlauf.
// Pausieren/Fortsetzen: Zwischenstand liegt im Spiel (scan.phase, scan.todo, scan.fein, scan.samples).
import { createPool, decodeFeed, grabFrameField } from '../core/wcscan.js';
import { coarsePlan, finePlan, framesPlan, burstPlan, changeWindows, mergeRows, thin, paddleTargets, tempo, restzeit, usOf, FEIN_RAND, FEIN_ALLE_LESEN, MEHRBILD } from '../core/scanplan.js';
import { scoreChanges, analyse } from '../core/timeline.js';
import { scoreOpts } from '../core/gameopts.js';
import { loadPaddle, paddleRead } from '../core/paddle.js';
import { stabSetup, seekTo } from './frame.js';
import { shiftedField } from '../core/fieldread.js';
import { fieldSets, setIndexAt } from '../core/tafel.js';
import { fmtTime } from '../ui/dom.js';

const sum = (iv) => iv.reduce((s, [a, b]) => s + Math.max(0, b - a), 0);

/** Bild an den Pool geben: Mehrbild-Stellen (LED-Flackern) zusammen, sonst einzeln; nicht gebrauchte schließen. */
export const frameRouter = (pool, bp) => (f) => {
  const b = bp.burst?.get(f.timestamp);
  if (b) pool.dispatch(f, b.key / 1e6, b);
  else if (bp.want.has(f.timestamp)) pool.dispatch(f, f.timestamp / 1e6);
  else f.close();
};

/**
 * opts: { ctx, probe, calibration, from, to, step, resume, prev, useStab, usePaddle, timer, report(text, frac), shouldStop, save(partial) }
 * Rückgabe { samples, finished, phase, todo, fein, stats }.
 */
export async function fastScan(o) {
  const { ctx, probe, calibration, from, to, step, timer, report, shouldStop } = o;
  const v = probe.video, s = v.samples, file = ctx.file;
  const game = ctx.game;
  const opts = scoreOpts(game);
  // Feld-Abschnitte: hat sich die Kamera bewegt, gelten ab dort eigene Felder (Einrichtung „Tafel dort neu markieren“)
  const sets = fieldSets(calibration);
  const fieldsAt = (tt) => sets[setIndexAt(sets, tt)].fields;
  const stats = { weg: 'webcodecs', hw: probe.hw, video: probe.info, zerlegen_ms: probe.parseMs, abschnitte: sets.length };
  timer.start('laden');
  let sink = null, readErrors = 0, readCount = 0;
  const { pool, stab } = await startPool(ctx, probe, sets, o.useStab, (m) => { readCount++; if (!m.row) { readErrors++; return; } sink?.set(usOf(m.t), [Math.round(m.t * 1000) / 1000, ...m.row]); });
  const nW = pool.n;
  const segments = Math.max(1, Math.min(3, Math.floor((navigator.hardwareConcurrency || 4) / 4)));
  stats.worker = nW; stats.decoder = segments; stats.kamera_ausgleich = !!stab;
  const busy = () => pool.inflight >= nW * 3;
  const t0 = performance.now();
  const elapsed = () => (performance.now() - t0) / 1000;

  let phase = o.resume && o.prev?.phase ? o.prev.phase : 'grob';
  let samples = o.resume && o.prev?.samples ? o.prev.samples.map((x) => x.slice()) : [];
  let todo = o.resume && o.prev?.todo?.length ? o.prev.todo : [[from, to]];
  let fein = o.resume && o.prev?.fein ? o.prev.fein : null;
  let fed = 0;
  const finish = (extra) => { pool.terminate(); return { samples, ...extra, stats }; };

  try {
    // ---------------------------------------------------------------- Grobdurchgang
    if (phase === 'grob') {
      timer.start('grob');
      const plan = burstPlan(s, coarsePlan(s, { todo, keyInterval: v.keyInterval }), MEHRBILD);
      stats.grob_modus = plan.mode; stats.grob_bilder = plan.n; stats.mehrbild = MEHRBILD;
      const rows = new Map(); sink = rows;
      const span = sum(todo);
      let lastSave = performance.now();
      const res = await decodeFeed({
        file, video: v, config: probe.config, feed: plan.feed, segments, busy, shouldStop,
        onFed: () => {
          fed++;
          if (fed % 25 === 0) {
            const frac = rows.size / (plan.n || 1);
            report(`Grobdurchgang ${Math.round(frac * 100)} % · ${Math.round(tempo(frac * span, elapsed()) || 0)}× Echtzeit · noch ca. ${fmtTime(restzeit(frac, 1, elapsed()))} (danach Feindurchgang)`, frac * 0.7);
            if (performance.now() - lastSave > 15000) { lastSave = performance.now(); o.save({ samples: thin([...samples, ...rows.values()], step), phase: 'grob', todo }); }
          }
        },
        onFrame: frameRouter(pool, plan),
      });
      await pool.flush();
      stats.grob_dekodiert = res.fed;
      stats.grob_gelesen = rows.size;
      samples = thin([...samples, ...rows.values()], step);
      if (res.parts.some((p) => p.stopped)) {
        // offene Abschnitte je Decoder: ab dem zuletzt zugeführten Bild bis zum Ende seines Teils
        todo = res.parts.filter((p) => p.stopped).map((p) => [(p.lastT ?? from) + 1e-3, p.endT]).filter(([a, b]) => b > a);
        return finish({ finished: false, phase: 'grob', todo });
      }
      phase = 'fein';
    }

    // ---------------------------------------------------------------- Feindurchgang (±3 s um Änderungen)
    if (phase === 'fein') {
      timer.start('fein');
      if (!fein) {
        const cw = changeWindows(samples, opts, { pad: FEIN_RAND, from, to });
        fein = { windows: cw.windows, todo: cw.windows, anlass: cw.anlass };
      }
      stats.fein_anlass = fein.anlass; stats.fein_fenster = fein.windows.length; stats.fein_sekunden = Math.round(sum(fein.windows));
      const plan = burstPlan(s, finePlan(s, fein.todo, { step, have: samples.map((x) => x[0]) }), MEHRBILD);
      stats.fein_alle = FEIN_ALLE_LESEN;
      stats.fein_bilder = plan.n;
      const rows = new Map(); sink = rows;
      const span = sum(fein.todo);
      let n0 = 0;
      const tf = performance.now();
      const res = await decodeFeed({
        file, video: v, config: probe.config, feed: plan.feed, segments, busy, shouldStop,
        onFed: () => {
          if (++n0 % 60 === 0) {
            const frac = rows.size / (plan.n || 1);
            report(`Feindurchgang ${Math.round(frac * 100)} % (${fein.todo.length} Stellen, ${Math.round(span)} s) · noch ca. ${fmtTime(restzeit(rows.size, plan.n, (performance.now() - tf) / 1000))}`, 0.7 + frac * 0.25);
          }
        },
        onFrame: frameRouter(pool, plan),
      });
      await pool.flush();
      stats.fein_dekodiert = res.fed; stats.fein_gelesen = rows.size;
      const fine = [...rows.values()];
      // vollständig gelesene Fenster übernehmen, angefangene beim Fortsetzen neu
      const doneW = [], openW = [];
      for (const w of fein.todo) {
        let need = 0, got = 0;
        for (const u of plan.want) { const t = u / 1e6; if (t >= w[0] - 1e-6 && t <= w[1] + 1e-6) { need++; if (rows.has(u)) got++; } }
        (got >= need ? doneW : openW).push(w);
      }
      samples = mergeRows(samples, fine, doneW, step);
      if (res.parts.some((p) => p.stopped) || openW.length) {
        fein = { ...fein, todo: openW };
        if (res.parts.some((p) => p.stopped)) return finish({ finished: false, phase: 'fein', fein });
      }
      phase = 'zweit';
    }

    // ---------------------------------------------------------------- PaddleOCR: nur wo der Verlauf unsicher bleibt
    if (phase === 'zweit') {
      timer.start('zweit');
      let calls = 0;
      if (o.usePaddle) {
        const targets = paddleTargets(samples, opts);
        stats.zweit_ziele = targets.length;
        if (targets.length) {
          report(`Zweitmeinung (PaddleOCR) für ${targets.length} unsichere Stellen …`, 0.96);
          let paddleOk = true;
          try { await loadPaddle(); } catch (e) { paddleOk = false; stats.zweit_fehler = String(e?.message || e); }
          if (paddleOk) {
          const plan = framesPlan(s, targets.map((x) => x.t));
          const byUs = new Map();
          for (const tg of targets) {
            // Zeit der Ablesung ist eine Bildzeit: Bild mit genau dieser Zeit suchen
            let best = null, bd = Infinity;
            for (const u of plan.want) { const d = Math.abs(u / 1e6 - tg.t); if (d < bd) { bd = d; best = u; } }
            if (best !== null) { if (!byUs.has(best)) byUs.set(best, []); byUs.get(best).push(tg); }
          }
          const crops = [];
          await decodeFeed({
            file, video: v, config: probe.config, feed: plan.feed, segments: 1, shouldStop,
            onFrame: (f) => {
              try {
                for (const tg of byUs.get(f.timestamp) || []) {
                  const P = samples[tg.i][5];
                  const d = P?.d ? P.d.split(',').map((x) => Number(x) / 1000) : null;
                  const field = shiftedField(fieldsAt(tg.t)[tg.side], d ? { dx: d[0], dy: d[1] } : null);
                  crops.push({ tg, img: grabFrameField(f, field, probe.video.rotation || 0) });
                }
              } finally { f.close(); }
            },
          });
          for (const { tg, img } of crops) {
            if (shouldStop()) break;
            try {
              const q = await paddleRead(img);
              calls++;
              if (q.txt) {
                const row = samples[tg.i];
                if (!row[5] || typeof row[5] !== 'object') row[5] = {};
                row[5][tg.short] = `${q.txt}|${q.conf.toFixed(2)}`;
              }
            } catch { /* einzelne Fehler egal */ }
          }
          }
        }
      }
      stats.zweit_aufrufe = calls;
      phase = 'fertig';
    }

    // ---------------------------------------------------------------- Verlauf berechnen (Messung)
    timer.start('verlauf');
    scoreChanges(samples, opts);
    if (samples.length) analyse(samples, opts);
    timer.stop();
    stats.ablesungen = samples.length;
    stats.lesefehler = readErrors;
    stats.gelesen = readCount;
    return finish({ finished: true, phase: 'fertig' });
  } catch (e) {
    pool.terminate();
    throw e;
  }
}

/**
 * Worker-Pool mit allen Feld-Abschnitten starten. Kamera-Ausgleich je Abschnitt: Referenzbild an der Stelle, an der
 * die Felder dieses Abschnitts eingerichtet wurden (refT). Rückgabe { pool, stab: true, wenn mind. ein Ausgleich läuft }.
 */
export async function startPool(ctx, probe, sets, useStab, onRow, { crops = false } = {}) {
  const list = [];
  let any = false;
  for (const s of sets) {
    let stab = null;
    if (useStab && Object.keys(s.fields || {}).length) {
      try {
        const refT = Number.isFinite(s.refT) ? s.refT : s.ab > 0 ? s.ab + 2 : ctx.video.currentTime;
        if (Math.abs(ctx.video.currentTime - refT) > 0.3) await seekTo(ctx.video, refT);
        stab = stabSetup(ctx.video, s.fields);
      } catch { stab = null; }
    }
    if (stab) any = true;
    list.push({ ab: s.ab, fields: s.fields, stab });
  }
  const nW = Math.max(2, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));
  const pool = createPool({ n: nW, sets: list, rot: probe.video.rotation || 0, crops, onRow });
  try { await pool.ready; } catch (e) { pool.terminate(); throw new Error(`Web Worker starten nicht (${e.message})`); }
  return { pool, stab: any };
}

/**
 * 60-Sekunden-Probe über den schnellen Weg: liest im Bereich [from, to] jedes Bild im Abstand `step`.
 * Rückgabe { samples, shifts, ms }.
 */
export async function fastProbe({ ctx, probe, calibration, from, to, step = 0.5, useStab = true, shouldStop = () => false }) {
  const t0 = performance.now();
  const sets = fieldSets(calibration);
  const rows = new Map(), shifts = [];
  const { pool } = await startPool(ctx, probe, sets, useStab, (m) => { if (m.row) rows.set(usOf(m.t), [Math.round(m.t * 1000) / 1000, ...m.row]); if (m.shift) shifts.push(m.shift); });
  try {
    const plan = burstPlan(probe.video.samples, finePlan(probe.video.samples, [[from, to]], { step, have: [] }), MEHRBILD);
    await decodeFeed({
      file: ctx.file, video: probe.video, config: probe.config, feed: plan.feed, segments: 1, shouldStop,
      busy: () => pool.inflight >= pool.n * 3,
      onFrame: frameRouter(pool, plan),
    });
    await pool.flush();
  } finally { pool.terminate(); }
  return { samples: thin([...rows.values()], step), shifts, ms: performance.now() - t0 };
}
