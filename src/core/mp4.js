// Kleiner MP4/MOV-Zerleger für den schnellen Scan (WebCodecs): liest nur die Inhaltstabelle (moov),
// nie das Video selbst. Ergebnis: Codec (für VideoDecoder), Größe, Bildrate, Rotation und je Bild
// Lage in der Datei, Größe, Zeit und ob es ein Schlüsselbild ist.
// Unterstützt: normales MP4/MOV (iPhone, Android, Kameras, ffmpeg), H.264 (avc1/avc3) und HEVC (hvc1/hev1),
// moov vorne oder hinten, 32- und 64-Bit-Offsets, B-Frames (ctts), Edit-Liste. Nicht: fragmentiertes MP4.

const td = new TextDecoder('latin1');
const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'edts', 'dinf']);

/** Liest eine Box-Folge aus einem Puffer: [{ type, start, size, body }] (body = Inhalt ohne Kopf). */
function boxes(buf, start = 0, end = buf.length) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const out = [];
  let p = start;
  while (p + 8 <= end) {
    let size = dv.getUint32(p);
    const type = td.decode(buf.subarray(p + 4, p + 8));
    let head = 8;
    if (size === 1) { size = Number(dv.getBigUint64(p + 8)); head = 16; }
    else if (size === 0) size = end - p;
    if (size < head || p + size > end) break;
    out.push({ type, start: p, size, body: buf.subarray(p + head, p + size) });
    p += size;
  }
  return out;
}
const child = (list, type) => list.find((b) => b.type === type) || null;
const kids = (b) => boxes(b.body);
const dvOf = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);

/** Codec-String für WebCodecs aus avcC (z. B. "avc1.64001F"). */
export function avcCodec(type, avcC) {
  const hx = (v) => v.toString(16).padStart(2, '0').toUpperCase();
  return `${type}.${hx(avcC[1])}${hx(avcC[2])}${hx(avcC[3])}`;
}

/** Codec-String für WebCodecs aus hvcC (ISO/IEC 14496-15 Anhang E, z. B. "hvc1.1.6.L120.B0"). */
export function hevcCodec(type, hvcC) {
  const b1 = hvcC[1];
  const space = ['', 'A', 'B', 'C'][b1 >> 6];
  const tier = (b1 >> 5) & 1 ? 'H' : 'L';
  const profile = b1 & 0x1f;
  let flags = ((hvcC[2] << 24) | (hvcC[3] << 16) | (hvcC[4] << 8) | hvcC[5]) >>> 0;
  let rev = 0;
  for (let i = 0; i < 32; i++) { rev = ((rev << 1) | (flags & 1)) >>> 0; flags >>>= 1; }
  const level = hvcC[12];
  const cons = [...hvcC.subarray(6, 12)];
  while (cons.length && cons[cons.length - 1] === 0) cons.pop();
  const parts = [`${type}`, `${space}${profile}`, rev.toString(16).toUpperCase(), `${tier}${level}`, ...cons.map((c) => c.toString(16).toUpperCase())];
  if (!cons.length) parts.push('0');
  return parts.join('.');
}

function parseTkhd(b) {
  const d = dvOf(b.body), v = b.body[0];
  const m = v === 1 ? 52 : 40;                                   // Matrix-Beginn (nach version/flags)
  const fx = (o) => d.getInt32(o) / 65536;
  const a = fx(m), bb = fx(m + 4), c = fx(m + 12), dd = fx(m + 16);
  let rot = Math.round((Math.atan2(bb, a) * 180) / Math.PI);
  if (rot < 0) rot += 360;
  const w = d.getUint32(m + 36) / 65536, h = d.getUint32(m + 40) / 65536;
  return { rotation: rot, width: w, height: h, flip: a * dd - bb * c < 0 };
}

function parseMdhd(b) {
  const d = dvOf(b.body), v = b.body[0];
  return v === 1 ? { timescale: d.getUint32(20), duration: Number(d.getBigUint64(24)) } : { timescale: d.getUint32(12), duration: d.getUint32(16) };
}

function parseElst(b, movieScale) {
  const d = dvOf(b.body), v = b.body[0], n = d.getUint32(4);
  let p = 8, emptyS = 0;
  for (let i = 0; i < n; i++) {
    const dur = v === 1 ? Number(d.getBigUint64(p)) : d.getUint32(p);
    const mt = v === 1 ? Number(d.getBigInt64(p + 8)) : d.getInt32(p + 4);
    p += v === 1 ? 20 : 12;
    if (mt === -1) { emptyS += dur / movieScale; continue; }   // leere Strecke am Anfang
    return { mediaTime: mt, emptyS };
  }
  return { mediaTime: 0, emptyS };
}

/** Bild-Tabelle aus stbl: Lage, Größe, Zeiten, Schlüsselbilder. */
function parseStbl(stbl, timescale, shiftS) {
  const k = kids(stbl);
  const stsz = child(k, 'stsz'), stz2 = child(k, 'stz2');
  const stco = child(k, 'stco'), co64 = child(k, 'co64'), stsc = child(k, 'stsc'), stts = child(k, 'stts');
  if (!(stsz || stz2) || !(stco || co64) || !stsc || !stts) return null;
  // Größen
  let sizes;
  if (stsz) {
    const d = dvOf(stsz.body), fixed = d.getUint32(4), n = d.getUint32(8);
    sizes = new Uint32Array(n);
    for (let i = 0; i < n; i++) sizes[i] = fixed || d.getUint32(12 + i * 4);
  } else {
    const d = dvOf(stz2.body), fs = stz2.body[7], n = d.getUint32(8);
    sizes = new Uint32Array(n);
    for (let i = 0; i < n; i++) sizes[i] = fs === 16 ? d.getUint16(12 + i * 2) : fs === 8 ? stz2.body[12 + i] : (stz2.body[12 + (i >> 1)] >> (i & 1 ? 0 : 4)) & 15;
  }
  const N = sizes.length;
  // Chunk-Offsets
  const cb = co64 || stco, cd = dvOf(cb.body), nc = cd.getUint32(4);
  const chunkOff = new Float64Array(nc);
  for (let i = 0; i < nc; i++) chunkOff[i] = co64 ? Number(cd.getBigUint64(8 + i * 8)) : cd.getUint32(8 + i * 4);
  // Bild -> Chunk
  const sd = dvOf(stsc.body), ns = sd.getUint32(4);
  const offset = new Float64Array(N);
  let s = 0;
  for (let e = 0; e < ns; e++) {
    const first = sd.getUint32(8 + e * 12) - 1, per = sd.getUint32(12 + e * 12);
    const next = e + 1 < ns ? sd.getUint32(8 + (e + 1) * 12) - 1 : nc;
    for (let c = first; c < next && s < N; c++) {
      let o = chunkOff[c];
      for (let j = 0; j < per && s < N; j++) { offset[s] = o; o += sizes[s]; s++; }
    }
  }
  // Zeiten (dts aus stts, cts = dts + ctts)
  const dts = new Float64Array(N), dur = new Float64Array(N);
  {
    const d = dvOf(stts.body), n = d.getUint32(4);
    let i = 0, t = 0;
    for (let e = 0; e < n; e++) {
      const cnt = d.getUint32(8 + e * 8), delta = d.getUint32(12 + e * 8);
      for (let j = 0; j < cnt && i < N; j++) { dts[i] = t; dur[i] = delta; t += delta; i++; }
    }
  }
  const cts = Float64Array.from(dts);
  const ctts = child(k, 'ctts');
  if (ctts) {
    const d = dvOf(ctts.body), v = ctts.body[0], n = d.getUint32(4);
    let i = 0;
    for (let e = 0; e < n; e++) {
      const cnt = d.getUint32(8 + e * 8), off = v === 1 ? d.getInt32(12 + e * 8) : d.getUint32(12 + e * 8);
      for (let j = 0; j < cnt && i < N; j++) { cts[i] += off; i++; }
    }
  }
  // Schlüsselbilder (ohne stss: alle)
  const sync = new Uint8Array(N);
  const stss = child(k, 'stss');
  if (stss) { const d = dvOf(stss.body), n = d.getUint32(4); for (let e = 0; e < n; e++) { const x = d.getUint32(8 + e * 4) - 1; if (x < N) sync[x] = 1; } }
  else sync.fill(1);
  // In Sekunden, Edit-Liste berücksichtigt (wie das Video-Element)
  const time = new Float64Array(N), dtsS = new Float64Array(N);
  for (let i = 0; i < N; i++) { time[i] = cts[i] / timescale - shiftS; dtsS[i] = dts[i] / timescale - shiftS; }
  return { count: N, offset, size: sizes, time, dts: dtsS, dur: Float64Array.from(dur, (x) => x / timescale), sync };
}

/**
 * Zerlegt eine MP4/MOV-Datei. read(offset, length) → Promise<Uint8Array>, size = Dateigröße.
 * Rückgabe: { ok, reason?, video?: {...} }.
 */
export async function parseMp4(read, size) {
  // moov suchen (oben in der Datei; mdat wird übersprungen, nicht gelesen)
  let p = 0, moov = null, fragmented = false, brand = null;
  while (p + 8 <= size) {
    const head = await read(p, Math.min(16, size - p));
    const d = new DataView(head.buffer, head.byteOffset, head.byteLength);
    let len = d.getUint32(0);
    const type = td.decode(head.subarray(4, 8));
    if (len === 1) len = Number(d.getBigUint64(8));
    else if (len === 0) len = size - p;
    if (len < 8) return { ok: false, reason: 'Datei beschädigt (Box-Größe)' };
    if (type === 'ftyp') brand = td.decode((await read(p + 8, 4)));
    if (type === 'moof') fragmented = true;
    if (type === 'moov') { if (len > 200 * 1024 * 1024) return { ok: false, reason: 'Inhaltstabelle zu groß' }; moov = await read(p, len); }
    if (!/^[\x20-\x7e]{4}$/.test(type)) return { ok: false, reason: 'Kein MP4/MOV' };
    p += len;
  }
  if (!moov) return { ok: false, reason: 'Kein MP4/MOV (keine Inhaltstabelle gefunden)' };
  const top = boxes(moov)[0];
  const mk = kids(top);
  const mvhd = child(mk, 'mvhd');
  const movieScale = mvhd ? (mvhd.body[0] === 1 ? dvOf(mvhd.body).getUint32(20) : dvOf(mvhd.body).getUint32(12)) : 1000;
  if (child(mk, 'mvex')) fragmented = true;
  // Videospur suchen
  for (const trak of mk.filter((b) => b.type === 'trak')) {
    const tk = kids(trak);
    const mdia = child(tk, 'mdia'); if (!mdia) continue;
    const md = kids(mdia);
    const hdlr = child(md, 'hdlr');
    if (!hdlr || td.decode(hdlr.body.subarray(8, 12)) !== 'vide') continue;
    const mdhd = parseMdhd(child(md, 'mdhd'));
    const minf = child(md, 'minf'); const stbl = minf && child(kids(minf), 'stbl');
    if (!stbl) continue;
    const sk = kids(stbl);
    const stsd = child(sk, 'stsd');
    const entry = stsd ? boxes(stsd.body, 8)[0] : null;
    if (!entry) continue;
    const type = entry.type;
    const ev = dvOf(entry.body);
    const codedWidth = ev.getUint16(24), codedHeight = ev.getUint16(26);
    const inner = boxes(entry.body, 78);
    let codec = null, description = null, codecName = type;
    const avcC = child(inner, 'avcC'), hvcC = child(inner, 'hvcC');
    if ((type === 'avc1' || type === 'avc3') && avcC) { codec = avcCodec(type, avcC.body); description = avcC.body.slice(); codecName = 'H.264'; }
    else if ((type === 'hvc1' || type === 'hev1') && hvcC) { codec = hevcCodec(type, hvcC.body); description = hvcC.body.slice(); codecName = 'HEVC'; }
    else if (type === 'vp09') codecName = 'VP9';
    else if (type === 'av01') codecName = 'AV1';
    const tkhd = child(tk, 'tkhd') ? parseTkhd(child(tk, 'tkhd')) : { rotation: 0, width: codedWidth, height: codedHeight };
    const edts = child(tk, 'edts'), elst = edts && child(kids(edts), 'elst');
    const ed = elst ? parseElst(elst, movieScale) : { mediaTime: 0, emptyS: 0 };
    const shiftS = ed.mediaTime / mdhd.timescale - ed.emptyS;
    const samples = parseStbl(stbl, mdhd.timescale, shiftS);
    if (!samples || !samples.count) return { ok: false, reason: fragmented ? 'Fragmentiertes MP4 (nicht unterstützt)' : 'Keine Bilder in der Inhaltstabelle' };
    const durationS = mdhd.duration / mdhd.timescale;
    // Schlüsselbilder in Anzeige-Reihenfolge, Abstand
    const keyIdx = [];
    for (let i = 0; i < samples.count; i++) if (samples.sync[i]) keyIdx.push(i);
    const keyTimes = keyIdx.map((i) => samples.time[i]).sort((a, b) => a - b);
    const gaps = keyTimes.slice(1).map((t, i) => t - keyTimes[i]);
    const keyInterval = gaps.length ? gaps.reduce((s, x) => s + x, 0) / gaps.length : durationS;
    const keyMax = gaps.length ? Math.max(...gaps) : durationS;
    return {
      ok: true, fragmented, brand,
      video: {
        type, codec, codecName, description,
        codedWidth, codedHeight,
        width: Math.round(tkhd.width) || codedWidth, height: Math.round(tkhd.height) || codedHeight,
        rotation: tkhd.rotation || 0, flip: !!tkhd.flip,
        timescale: mdhd.timescale, duration: durationS,
        fps: durationS > 0 ? samples.count / durationS : null,
        keyCount: keyIdx.length, keyInterval, keyMax,
        samples,
      },
    };
  }
  return { ok: false, reason: 'Keine Videospur gefunden' };
}

/** Zerlegt eine Datei (File/Blob im Browser). */
export function parseFile(file) {
  return parseMp4(async (o, n) => new Uint8Array(await file.slice(o, o + n).arrayBuffer()), file.size);
}

/** Rohdaten eines Bildes lesen. */
export async function sampleData(file, s, i) {
  return new Uint8Array(await file.slice(s.offset[i], s.offset[i] + s.size[i]).arrayBuffer());
}
