// Play-by-Play aus einer Bildschirmaufnahme der Spiel-App lesen (im Browser, ohne Server und ohne KI-Schluessel).
// Ablauf: Aufnahme abspielen -> in jedem Bild die Karten finden -> beim Scrollen wiedererkennen (jede Karte einmal)
// -> Text jeder neuen Karte mit Tesseract (Texterkennung, laeuft im Browser) lesen -> Spielverlauf bauen.
import { segmentFrame, fingerprint, Stitcher, parseCard, buildPbp } from '../core/pbp.js';

const TESS_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
let tessLoading = null;
function loadTesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (!tessLoading) {
    tessLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = TESS_URL; s.async = true;
      s.onload = () => (window.Tesseract ? resolve(window.Tesseract) : reject(new Error('Texterkennung nicht geladen')));
      s.onerror = () => reject(new Error('Texterkennung (Tesseract) konnte nicht geladen werden – Internet?'));
      document.head.append(s);
    });
  }
  return tessLoading;
}

/**
 * file: Video-Datei (MP4/MOV). onProgress({ phase, done, total, cards, text }). preview: Element fuer die kleine Vorschau.
 * Rueckgabe: Ergebnis von buildPbp + { datei }.
 */
export async function readPbpVideo(file, { onProgress = () => {}, preview = null, signal = {} } = {}) {
  const T = await loadTesseract();
  onProgress({ phase: 'Texterkennung wird geladen …' });
  const [txt, num] = await Promise.all([T.createWorker('deu'), T.createWorker('eng')]);
  await txt.setParameters({ tessedit_pageseg_mode: '6' });
  await num.setParameters({ tessedit_pageseg_mode: '6', tessedit_char_whitelist: '0123456789:-.' });

  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true; video.playsInline = true; video.preload = 'auto'; video.src = url;
  video.style.width = '160px'; video.style.borderRadius = '8px';
  if (preview) preview.append(video);
  await new Promise((resolve, reject) => {
    video.onloadeddata = resolve;
    video.onerror = () => reject(new Error('Das Video kann der Browser nicht abspielen (Format). Tipp: in Chrome oder Safari auf dem Mac öffnen.'));
  });
  const VW = video.videoWidth, VH = video.videoHeight;
  const sc = Math.min(1, 700 / VW);                         // Zerlegen in ~700 px Breite reicht
  const W = Math.round(VW * sc), H = Math.round(VH * sc);
  const work = document.createElement('canvas'); work.width = W; work.height = H;
  const wctx = work.getContext('2d', { willReadFrequently: true });
  const big = document.createElement('canvas'); big.width = VW; big.height = VH;
  const bctx = big.getContext('2d', { willReadFrequently: true });

  const st = new Stitcher();
  const results = [];                                       // je Listeneintrag: { left, right } bzw. { sep }
  const queue = [];
  let ocrDone = 0, ocrTotal = 0;
  // Karte ausschneiden (volle Aufloesung, auf ~1000 px Breite begrenzt) -> Leinwand fuer die Texterkennung
  const crop = (x0, y0, x1, y1) => {
    const f = Math.min(1, 1000 / VW);
    const c = document.createElement('canvas');
    c.width = Math.max(4, Math.round((x1 - x0) * f)); c.height = Math.max(4, Math.round((y1 - y0) * f));
    c.getContext('2d').drawImage(big, x0, y0, x1 - x0, y1 - y0, 0, 0, c.width, c.height);
    return c;
  };
  const runOcr = async () => {
    while (queue.length) {
      const job = queue.shift();
      if (job.kind === 'sep') {
        const r = await txt.recognize(job.c);
        results[job.index] = { kind: 'sep', text: r.data.text.replace(/\n/g, ' ') };
      } else {
        const [l, r] = await Promise.all([txt.recognize(job.l), num.recognize(job.r)]);
        results[job.index] = { kind: 'card', team: job.team, left: l.data.text.split('\n'), right: r.data.text.split('\n') };
      }
      ocrDone++;
      onProgress({ phase: 'Lese Karten …', done: ocrDone, total: ocrTotal, cards: st.list.length });
    }
  };
  let ocrRunning = null;
  const kick = () => { if (!ocrRunning) ocrRunning = runOcr().finally(() => { ocrRunning = null; if (queue.length) kick(); }); };

  const onFrame = () => {
    // erst das ganze Bild in voller Aufloesung festhalten, dann daraus verkleinern: so passen Zerlegung und
    // Ausschnitte immer zum selben Bild (das Video laeuft waehrenddessen weiter)
    bctx.drawImage(video, 0, 0, VW, VH);
    wctx.drawImage(big, 0, 0, W, H);
    const img = wctx.getImageData(0, 0, W, H);
    const seg = segmentFrame(img);
    const items = seg.items
      .filter((it) => !it.cut && !(it.kind === 'sep' && (it.y0 <= seg.list[0] + 3 || it.y1 >= seg.list[1] - 3)))
      .map((it) => ({ ...it, fp: fingerprint(img, it.y0, it.y1) }));
    const neu = st.add(items);
    if (!neu.length) return;
    for (const { index, item } of neu) {
      const y0 = item.y0 / sc, y1 = item.y1 / sc;
      if (item.kind === 'sep') queue.push({ index, kind: 'sep', c: crop(VW * 0.1, y0, VW * 0.9, y1) });
      else queue.push({ index, kind: 'card', team: item.team, l: crop(VW * 0.02, y0, VW * 0.66, y1), r: crop(VW * 0.72, y0, VW * 0.99, y1) });
      ocrTotal++;
    }
    kick();
  };

  onProgress({ phase: 'Spiele die Aufnahme ab …' });
  video.playbackRate = 1;
  await new Promise((resolve) => {
    const tick = () => {
      if (signal.stop || video.ended) { resolve(); return; }
      try { onFrame(); } catch (err) { console.error(err); }
      onProgress({ phase: 'Spiele die Aufnahme ab …', done: ocrDone, total: ocrTotal, cards: st.list.length, t: video.currentTime, dur: video.duration });
      video.requestVideoFrameCallback(tick);
    };
    video.requestVideoFrameCallback(tick);
    video.addEventListener('ended', () => resolve(), { once: true });
    video.play().catch(resolve);
  });
  // letztes Bild noch einmal (Ende der Liste)
  try { onFrame(); } catch { /* egal */ }
  while (queue.length || ocrRunning) { kick(); await ocrRunning; }
  await Promise.all([txt.terminate(), num.terminate()]);
  video.pause(); video.removeAttribute('src'); video.load(); video.remove();
  URL.revokeObjectURL(url);

  const entries = results.map((r) => (r?.kind === 'sep' ? { kind: 'sep', text: r.text } : r ? { kind: 'card', team: r.team, card: parseCard(r.left, r.right) } : null)).filter(Boolean);
  const out = buildPbp(entries);
  out.datei = file.name;
  out.stitchWarnings = st.bad;
  return out;
}
