// Fertige Bild-KI von Google (MediaPipe Tasks Vision, Apache-2.0), läuft komplett im Browser – kein Upload, keine Kosten.
//  - Ball-Erkennung: EfficientDet-Lite (COCO-Klasse „sports ball“)
//  - Skelett: Pose Landmarker (33 Körperpunkte, wie die Hand-Punkte im Instagram-Video, nur für den ganzen Körper)
// Bibliothek mit fester Version, Modelle mit fester Version + SHA-384-Prüfsumme: verändertes Modell wird nicht geladen.
// Neue Version: URL ändern, Datei laden, Prüfsumme neu berechnen:
//   curl -s URL | openssl dgst -sha384 -binary | openssl base64 -A

const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3';
const GCS = 'https://storage.googleapis.com/mediapipe-models/';
export const MODELS = {
  ball: { url: `${GCS}object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite`, sha: 'Ula++jzRzw/UsbIWF63X/R/wqXyb+wE8WmhZVyCFrut3azX49iYMp5pkfv7Or/1z', mb: 7.3 },
  ballGenau: { url: `${GCS}object_detector/efficientdet_lite2/float16/1/efficientdet_lite2.tflite`, sha: 'v+MyITdZNbCm39ZzXThqwbOa90EY68LRQ724JY2S5buCoRipoODg3lGOoaV2Ma6L', mb: 12.1 },
  pose: { url: `${GCS}pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task`, sha: '3Wk9dvRYo36b3Nc9xVjKamb4wCKt9FwiPjcHKfrvyJL/jXoGs+uRLnii6yjWLKul', mb: 5.8 },
  poseGenau: { url: `${GCS}pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task`, sha: 'rCbh7FQOlfPSNaUIFE+77OZnvdP73KwV1c87AAxFvDCc/IwQVjeYcH/5AwdbX7Vw', mb: 9.4 },
};
const CACHE = 'ps2-models-v3';

async function sha384(buf) {
  const d = await crypto.subtle.digest('SHA-384', buf);
  let s = ''; for (const b of new Uint8Array(d)) s += String.fromCharCode(b);
  return btoa(s);
}

/** Modell laden (einmal aus dem Netz, danach aus dem Browser-Cache) und Prüfsumme kontrollieren. */
async function loadModel(m) {
  let cache = null;
  try { cache = await caches.open(CACHE); } catch { /* ohne Cache-API */ }
  let res = cache ? await cache.match(m.url) : null;
  if (!res) {
    res = await fetch(m.url, { referrerPolicy: 'no-referrer' });
    if (!res.ok) throw new Error(`Modell nicht ladbar (${res.status})`);
    if (cache) { try { await cache.put(m.url, res.clone()); } catch { /* Speicher voll */ } }
  }
  const buf = await res.arrayBuffer();
  if ((await sha384(buf)) !== m.sha) {
    try { await cache?.delete(m.url); } catch { /* egal */ }
    throw new Error('Modell-Prüfsumme stimmt nicht – Datei wird nicht verwendet');
  }
  return new Uint8Array(buf);
}

let lib = null;
function loadLibrary() {
  if (!lib) lib = import(`${MP}/vision_bundle.mjs`).then(async (mp) => ({ mp, files: await mp.FilesetResolver.forVisionTasks(`${MP}/wasm`) }));
  return lib;
}

async function make(create, opts) {
  // Erst Grafikkarte (schnell), sonst Prozessor
  try { return await create({ ...opts, baseOptions: { ...opts.baseOptions, delegate: 'GPU' } }); }
  catch { return create({ ...opts, baseOptions: { ...opts.baseOptions, delegate: 'CPU' } }); }
}

/**
 * Ball-Erkennung + Skelett laden. onStep(text) meldet den Fortschritt.
 * Rückgabe: { ball(source) → [{x,y,w,h,score}] in Pixeln der Quelle, pose(source, ms) → 33 Punkte {x,y,v} (0..1) | null, close() }
 */
export async function loadVision({ genau = false, mitSkelett = true, skelettGenau = false, onStep = () => {} } = {}) {
  onStep('KI-Bibliothek laden …');
  const { mp, files } = await loadLibrary();
  const bm = genau ? MODELS.ballGenau : MODELS.ball;
  onStep(`Ball-Erkennung laden (${bm.mb} MB, nur beim ersten Mal) …`);
  const ballBuf = await loadModel(bm);
  const detector = await make((o) => mp.ObjectDetector.createFromOptions(files, o), {
    baseOptions: { modelAssetBuffer: ballBuf },
    runningMode: 'IMAGE', scoreThreshold: 0.2, maxResults: 4, categoryAllowlist: ['sports ball'],
  });
  let poser = null;
  if (mitSkelett) {
    const pm = skelettGenau ? MODELS.poseGenau : MODELS.pose;
    onStep(`Skelett-Erkennung laden (${pm.mb} MB) …`);
    const poseBuf = await loadModel(pm);
    poser = await make((o) => mp.PoseLandmarker.createFromOptions(files, o), {
      baseOptions: { modelAssetBuffer: poseBuf },
      runningMode: 'VIDEO', numPoses: 3, minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
    });
  }
  let lastTs = -1;
  return {
    connections: mp.PoseLandmarker.POSE_CONNECTIONS.map((c) => [c.start, c.end]),
    ball(source) {
      const r = detector.detect(source);
      return (r.detections || []).map((d) => ({ x: d.boundingBox.originX, y: d.boundingBox.originY, w: d.boundingBox.width, h: d.boundingBox.height, score: d.categories?.[0]?.score || 0 }));
    },
    /** Alle erkannten Personen (bis 3): [[33 Punkte {x,y,v} (0..1)], …] */
    poses(source, ms) {
      if (!poser) return [];
      const ts = Math.max(lastTs + 1, Math.round(ms));   // Zeitstempel muss steigen
      lastTs = ts;
      const r = poser.detectForVideo(source, ts);
      return (r.landmarks || []).map((lm) => lm.map((p) => ({ x: p.x, y: p.y, v: p.visibility ?? 1 })));
    },
    pose(source, ms) { return this.poses(source, ms)[0] || null; },
    close() { try { detector.close(); } catch { /* egal */ } try { poser?.close(); } catch { /* egal */ } },
  };
}
