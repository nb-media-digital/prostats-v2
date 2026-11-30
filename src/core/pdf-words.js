// Holt Woerter mit Position aus Seite 1 eines PDFs (im Browser, mit pdf.js).
// Ausgabeformat wie `pdftotext -bbox`: y = Oberkante von oben gemessen, h = Hoehe.

// Feste Version (ES-Modul, daher ohne Prüfsumme möglich – nur von diesem CDN erlaubt, siehe _headers)
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs';
const WORKER = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';

let pdfjsPromise = null;
function loadPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import(PDFJS).then((m) => {
      m.GlobalWorkerOptions.workerSrc = WORKER;
      return m;
    });
  }
  return pdfjsPromise;
}

const ASCENT = 0.718, DESCENT = 0.207; // typische Werte (Helvetica), wie poppler sie nutzt

export async function pdfWords(file) {
  const pdfjs = await loadPdfjs();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const page = await doc.getPage(1);
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  const words = [];
  for (const it of tc.items) {
    const str = it.str || '';
    if (!str.trim()) continue;
    const [a, b, c, d, e, f] = it.transform;
    const size = Math.hypot(c, d) || Math.hypot(a, b) || it.height || 8;
    const total = it.width || size * 0.5 * str.length;
    const yTop = vp.height - f - size * ASCENT;
    const h = size * (ASCENT + DESCENT);
    for (const m of str.matchAll(/\S+/g)) {
      const x0 = e + (total * m.index) / str.length;
      const x1 = e + (total * (m.index + m[0].length)) / str.length;
      words.push({ t: m[0], x0, x1, y: yTop, h, cx: (x0 + x1) / 2 });
    }
  }
  return { words, width: vp.width, height: vp.height };
}
