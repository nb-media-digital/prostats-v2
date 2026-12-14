// Kleiner ZIP-Schreiber/-Leser ohne Bibliothek (Methode „stored“, keine Kompression – die Bilder sind schon JPEG).
// zipParts() liefert Teile für einen Blob, damit auch 50 MB nicht in ein einziges Array kopiert werden müssen.

const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();

export function crc32(data) {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const enc = new TextEncoder();
const toBytes = (d) => (typeof d === 'string' ? enc.encode(d) : d instanceof Uint8Array ? d : new Uint8Array(d));

function dosTime(date) {
  const t = ((date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1)) & 0xffff;
  const d = (((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()) & 0xffff;
  return { t, d };
}

/**
 * files: [{ name, data: Uint8Array | ArrayBuffer | string }] → Array von Uint8Array (zusammen eine ZIP-Datei).
 * Bis 4 GB (kein ZIP64). Dateinamen in UTF-8.
 */
export function zipParts(files, date = new Date()) {
  const parts = [], central = [];
  const { t, d } = dosTime(date);
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name), data = toBytes(f.data), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, t, true); h.setUint16(12, d, true); h.setUint32(14, crc, true);
    h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    parts.push(new Uint8Array(h.buffer), name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, t, true); c.setUint16(14, d, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
    c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, cdSize, true); e.setUint32(16, offset, true);
  return [...parts, ...central, new Uint8Array(e.buffer)];
}

/** Ganze ZIP als ein Uint8Array (für Tests und kleine Dateien). */
export function zipBytes(files, date) {
  const parts = zipParts(files, date);
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** ZIP lesen (nur „stored“, wie zipParts schreibt): { name → Uint8Array }. */
export function unzip(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let e = b.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Keine ZIP-Datei');
  const n = v.getUint16(e + 10, true);
  let p = v.getUint32(e + 16, true);
  const out = {};
  const dec = new TextDecoder();
  for (let i = 0; i < n; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('ZIP beschädigt');
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true);
    const xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), lo = v.getUint32(p + 42, true);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nl));
    if (method !== 0) throw new Error(`ZIP-Eintrag ${name} ist komprimiert`);
    const lnl = v.getUint16(lo + 26, true), lxl = v.getUint16(lo + 28, true);
    out[name] = b.subarray(lo + 30 + lnl + lxl, lo + 30 + lnl + lxl + size);
    p += 46 + nl + xl + cl;
  }
  return out;
}
