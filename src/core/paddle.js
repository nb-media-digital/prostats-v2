// Zweitmeinung mit einem fertigen, grossen Texterkennungs-Modell: PaddleOCR PP-OCRv5 (Englisch, "mobile").
// Trainiert von Baidu auf Millionen Textbildern, Apache-2.0, ~8 MB. Laeuft komplett im Browser
// (onnxruntime-web, WebAssembly) – kein Upload, keine Kosten. Wird nur fuer unsichere Stellen gefragt.
// Quelle: https://huggingface.co/PaddlePaddle/en_PP-OCRv5_mobile_rec_onnx

import { loadLib } from './cdn.js';

const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
// Feste Modell-Version (Commit) + Prüfsummen: ein verändertes Modell wird nicht geladen
const MODEL = 'https://huggingface.co/PaddlePaddle/en_PP-OCRv5_mobile_rec_onnx/resolve/3fafbc3b5dcf93dd72add9f48368be8a3a2cd33b/';
const HASH = {
  'inference.yml': 'dWpAErUQwReQwGRJctbeqDYwoHKly86CTTfasU+fkUXcNFaDYfXo0PmYX9F2KdGO',
  'inference.onnx': 'k7La6P9WckkTmG0b2/39aLsk77LNRYTHiGKjrLdHrKb57939c7zu5YdqLXYrolJo',
};
const CACHE = 'ps2-models-v2';

let loading = null;

async function sha384(buf) {
  const d = await crypto.subtle.digest('SHA-384', buf);
  let s = ''; for (const b of new Uint8Array(d)) s += String.fromCharCode(b);
  return btoa(s);
}

async function cachedFetch(url, type) {
  const name = url.slice(url.lastIndexOf('/') + 1);
  let cache = null;
  try { cache = await caches.open(CACHE); } catch { /* ohne Cache-API */ }
  let res = cache ? await cache.match(url) : null;
  if (!res) {
    res = await fetch(url);
    if (!res.ok) throw new Error(`Modell nicht ladbar (${res.status})`);
    if (cache) { try { await cache.put(url, res.clone()); } catch { /* voll */ } }
  }
  const buf = await res.arrayBuffer();
  if (HASH[name] && (await sha384(buf)) !== HASH[name]) {
    try { await cache?.delete(url); } catch { /* egal */ }
    throw new Error('Modell-Prüfsumme stimmt nicht – Datei wird nicht verwendet');
  }
  return type === 'text' ? new TextDecoder().decode(buf) : buf;
}

function parseDict(yml) {
  const out = [];
  const lines = yml.slice(yml.indexOf('character_dict:')).split('\n').slice(1);
  for (const l of lines) {
    const m = l.match(/^\s*-\s*(.*)$/);
    if (!m) break;
    let v = m[1];
    if (/^'.*'$/.test(v)) v = v.slice(1, -1).replace(/''/g, "'");
    else if (/^".*"$/.test(v)) v = v.slice(1, -1);
    out.push(v);
  }
  return out;
}

/** Modell laden (einmal, danach aus dem Browser-Cache). */
export function loadPaddle() {
  if (!loading) {
    loading = (async () => {
      await loadLib('ort');
      window.ort.env.wasm.wasmPaths = ORT;
      window.ort.env.wasm.numThreads = Math.min(4, navigator.hardwareConcurrency || 2);
      const [yml, buf] = await Promise.all([cachedFetch(`${MODEL}inference.yml`, 'text'), cachedFetch(`${MODEL}inference.onnx`)]);
      const session = await window.ort.InferenceSession.create(buf, { executionProviders: ['wasm'] });
      return { session, dict: parseDict(yml) };
    })();
    loading.catch(() => { loading = null; });
  }
  return loading;
}

const cv = document.createElement('canvas');
const cx = cv.getContext('2d', { willReadFrequently: true });
const src = document.createElement('canvas');
const sx = src.getContext('2d');

/**
 * Text in einem Bildausschnitt (ImageData) lesen.
 * Rueckgabe: { txt, conf } – conf = kleinste Sicherheit ueber alle Zeichen (0..1).
 */
export async function paddleRead(img) {
  const { session, dict } = await loadPaddle();
  const H = 48;
  const W = Math.max(48, Math.min(320, Math.ceil(((img.width / img.height) * H) / 8) * 8));
  src.width = img.width; src.height = img.height; sx.putImageData(img, 0, 0);
  cv.width = W; cv.height = H;
  cx.imageSmoothingQuality = 'high';
  cx.drawImage(src, 0, 0, W, H);
  const d = cx.getImageData(0, 0, W, H).data, N = H * W, x = new Float32Array(3 * N);
  for (let i = 0; i < N; i++) {                         // BGR, auf -1..1 normiert (wie PaddleOCR)
    x[i] = d[i * 4 + 2] / 127.5 - 1; x[N + i] = d[i * 4 + 1] / 127.5 - 1; x[2 * N + i] = d[i * 4] / 127.5 - 1;
  }
  const out = await session.run({ x: new window.ort.Tensor('float32', x, [1, 3, H, W]) });
  const o = out[session.outputNames[0]], T = o.dims[1], C = o.dims[2], p = o.data;
  let txt = '', last = 0, conf = 1;
  for (let t = 0; t < T; t++) {                         // CTC: Wiederholungen und "leer" (0) entfernen
    let bi = 0, bv = -1;
    for (let k = 0; k < C; k++) if (p[t * C + k] > bv) { bv = p[t * C + k]; bi = k; }
    if (bi && bi !== last) { txt += dict[bi - 1] ?? ' '; conf = Math.min(conf, bv); }
    last = bi;
  }
  // Typische Verwechslungen auf Anzeigetafeln (Buchstaben statt Ziffern)
  txt = txt.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').replace(/[Ss]/g, '5').replace(/B/g, '8').replace(/Z/g, '2').replace(/[gq]/g, '9').replace(/\s+/g, '');
  return { txt, conf: txt ? conf : 0 };
}
