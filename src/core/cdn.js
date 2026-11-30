// Externe Bibliotheken: feste Versionen + Prüfsumme (Subresource Integrity).
// Ändert jemand die Datei auf dem CDN, verweigert der Browser das Laden – kein fremder Code in der App.
// Neue Version: URL ändern und Hash neu berechnen (sha384, base64), z. B.
//   curl -s URL | openssl dgst -sha384 -binary | openssl base64 -A

export const LIBS = {
  supabase: { url: 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/dist/umd/supabase.js', sri: 'sha384-A97u3Qnt9GZHURO9YJZRe7VQgGUeFzcv6I1oIGnUTxQrCxnpQMwR0/G8F2zt9abZ', global: 'supabase' },
  tesseract: { url: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js', sri: 'sha384-GJqSu7vueQ9qN0E9yLPb3Wtpd7OrgK8KmYzC8T1IysG1bcvxvIO4qtYR/D3A991F', global: 'Tesseract' },
  ort: { url: 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/ort.min.js', sri: 'sha384-RPL/K8tc0JVaNWsunkEmCzLeieefvFX2UCRLKLmLVChCI6P+CTKhzqF7VIeCc3Zp', global: 'ort' },
  qrcode: { url: 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js', sri: 'sha384-8FWZA6BGMXhsfO+BLtrJK0We6gg5o1JyO8xQm6peWDEUs17ACA5ziE/NIAkl9z2k', global: 'qrcode' },
};

const pending = new Map();

/** Bibliothek einmal laden (mit Prüfsumme). Rückgabe: das globale Objekt (z. B. window.Tesseract). */
export function loadLib(name) {
  const lib = LIBS[name];
  if (!lib) return Promise.reject(new Error(`Unbekannte Bibliothek ${name}`));
  if (window[lib.global]) return Promise.resolve(window[lib.global]);
  if (!pending.has(name)) {
    pending.set(name, new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = lib.url;
      s.integrity = lib.sri;
      s.crossOrigin = 'anonymous';
      s.referrerPolicy = 'no-referrer';
      s.onload = () => (window[lib.global] ? resolve(window[lib.global]) : reject(new Error(`${name} nicht geladen`)));
      s.onerror = () => { pending.delete(name); reject(new Error(`${name} konnte nicht geladen werden (Internet oder Prüfsumme)`)); };
      document.head.append(s);
    }));
  }
  return pending.get(name);
}
