// Kader automatisch erstellen lassen – statt jeden Spieler abzutippen:
//   📄 Spielbericht (TeamSL-PDF): beide Teams werden gelesen, das eigene erkannt
//   📷 Foto / Screenshot: Spielerliste, Verbandsseite oder Spielberichtsbogen – Texterkennung im Browser (Tesseract)
//   📋 Liste einfügen: z. B. von basketball-bund.net / aus dem Teammanager kopiert
// Alles läuft auf dem Gerät, nichts wird hochgeladen. Ergebnis: onPlayers(players, info) mit players [{ nr|null, name, jahrgang? }].
import { h, clear, toast } from '../ui/dom.js';
import { pdfWords } from '../core/pdf-words.js';
import { parseReport } from '../core/report-parse.js';
import { loadLib } from '../core/cdn.js';
import { teamsFromReport, guessOwnKey, reportClass, parseRosterSmart, ocrToLines } from '../core/club.js';
import { ocrScale, cleanForOcr, rosterScore } from '../core/ocrprep.js';

/** names: Vereins-/Mannschaftsnamen, um im Spielbericht das eigene Team zu finden. */
export function kaderImport({ names = [], onPlayers, onSwap = null, compact = false }) {
  const pdf = h('input', { type: 'file', accept: 'application/pdf,.pdf', style: { display: 'none' } });
  const img = h('input', { type: 'file', accept: 'image/*', multiple: true, style: { display: 'none' } });
  const status = h('div', { class: 'small muted', role: 'status', 'aria-live': 'polite' });
  const swapHost = h('div');
  let last = [];
  const choose = h('div', { class: 'stack' });
  const pasteBox = h('div', { class: 'stack', style: { display: 'none' } });
  const ta = h('textarea', { rows: 6, placeholder: 'Liste hier einfügen, z. B. von basketball-bund.net kopiert:\nMuster, Max   12.03.2010\n7 Tom Beispiel\n#13 | Huber, Jonas | 2011' });
  pasteBox.append(ta, h('div', { class: 'row' },
    h('button', { class: 'btn primary', type: 'button', onClick: () => {
      const ps = parseRosterSmart(ta.value);
      if (!ps.length) return toast('In der Liste wurden keine Namen erkannt.', 'err');
      done(ps, { source: 'liste' });
      ta.value = ''; pasteBox.style.display = 'none';
    } }, 'Spieler erkennen'),
    h('button', { class: 'btn ghost', type: 'button', onClick: () => { pasteBox.style.display = 'none'; } }, 'Abbrechen')));

  function done(players, info) {
    const without = players.filter((p) => p.nr === null).length;
    status.textContent = `${players.length} Spieler erkannt${without ? ` – ${without} ohne Nummer (Nummer eintragen oder sie kommt mit dem ersten Spielbericht)` : ''}. Bitte kurz prüfen.`;
    last = players;
    onPlayers(players, info);
    // Vor-/Nachname vertauscht? (Liste ohne Kopfzeile: "Huber Jonas" lässt sich nicht sicher zuordnen)
    clear(swapHost);
    if (onSwap && info.source !== 'bericht' && players.some((p) => p.name.includes(' '))) {
      swapHost.append(h('button', { class: 'btn sm', type: 'button', onClick: () => {
        const pairs = last.map((p) => ({ from: p.name, to: swapName(p) }));
        last = last.map((p) => ({ ...p, name: swapName(p), vor: p.nach, nach: p.vor }));
        onSwap(pairs);
        toast('Vor- und Nachname getauscht.', 'ok');
      } }, '↔ Vor- und Nachname tauschen'));
    }
  }

  // ---- Spielbericht / Liste als PDF ----
  pdf.addEventListener('change', async () => {
    const file = pdf.files[0]; pdf.value = '';
    if (!file) return;
    clear(choose); status.textContent = 'Lese PDF …';
    try {
      const { words } = await pdfWords(file);
      let report = null;
      try { report = parseReport(words); } catch { report = null; }
      const teams = report ? teamsFromReport(report).filter((t) => t.players.length) : [];
      if (!teams.length) {
        // Kein Spielbericht: als Liste lesen (z. B. Kaderliste vom Verband als PDF)
        const ps = parseRosterSmart(pdfLines(words).join('\n'));
        if (!ps.length) { status.textContent = 'In diesem PDF wurden keine Spieler gefunden.'; return; }
        done(ps, { source: 'pdf-liste' });
        return;
      }
      const klasse = reportClass(report);
      const guess = guessOwnKey(report, names);
      const pick = (t) => { clear(choose); done(t.players, { source: 'bericht', klasse, teamName: t.name }); };
      if (guess) { pick(teams.find((t) => t.key === guess) || teams[0]); return; }
      status.textContent = 'Welche Mannschaft seid ihr?';
      choose.append(h('div', { class: 'row' }, ...teams.map((t) => h('button', { class: 'btn', type: 'button', onClick: () => pick(t) }, `${t.name} (${t.players.length} Spieler)`))));
    } catch (err) {
      console.error(err);
      status.textContent = `PDF konnte nicht gelesen werden: ${err.message}`;
    }
  });

  // ---- Foto / Screenshot (Texterkennung) ----
  img.addEventListener('change', async () => {
    const files = [...img.files]; img.value = '';
    if (!files.length) return;
    clear(choose);
    let worker = null;
    try {
      status.textContent = 'Lade Texterkennung (einmalig ~10 MB) …';
      const T = await loadLib('tesseract');
      worker = await T.createWorker('deu');
      const ps = [];
      for (let i = 0; i < files.length; i++) {
        status.textContent = `Lese Bild ${i + 1}/${files.length} …`;
        ps.push(...await readRosterImage(worker, files[i], (n) => { status.textContent = `Lese Bild ${i + 1}/${files.length} (Versuch ${n}) …`; }));
      }
      if (!ps.length) { status.textContent = 'Auf dem Bild wurden keine Namen erkannt. Tipp: Liste gerade und formatfüllend fotografieren oder einen Screenshot nehmen.'; return; }
      done(ps, { source: 'foto' });
    } catch (err) {
      console.error(err);
      status.textContent = `Texterkennung nicht möglich: ${err.message}`;
    } finally { try { await worker?.terminate(); } catch { /* egal */ } }
  });

  const btn = (icon, label, sub, onClick) => h('button', { class: 'import-btn', type: 'button', onClick },
    h('span', { class: 'import-ico', 'aria-hidden': 'true' }, icon), h('span', {}, h('b', {}, label), compact ? null : h('span', { class: 'small muted', style: { display: 'block' } }, sub)));
  return h('div', { class: 'stack kader-import' },
    h('div', { class: 'import-row' },
      btn('📄', 'Aus Spielbericht', 'TeamSL-PDF – beide Teams werden gelesen', () => pdf.click()),
      btn('📷', 'Foto / Screenshot', 'Kaderliste, Verbandsseite, Bogen', () => img.click()),
      btn('📋', 'Liste einfügen', 'z. B. von basketball-bund.net kopiert', () => { pasteBox.style.display = ''; ta.focus(); })),
    pdf, img, pasteBox, choose, status, swapHost);
}

/** "Noah Adler" ↔ "Adler Noah" (mit bekannten Teilen, sonst letztes Wort nach vorn). */
function swapName(p) {
  if (p.vor && p.nach) return `${p.nach} ${p.vor}`;
  const w = p.name.split(' ');
  return w.length < 2 ? p.name : `${w.slice(1).join(' ')} ${w[0]}`;
}

/** PDF-Wörter → Textzeilen (gleiche Höhe = gleiche Zeile, große Lücke = Tab). */
function pdfLines(words) {
  const rows = [];
  for (const w of words.slice().sort((a, b) => a.y - b.y || a.x0 - b.x0)) {
    const r = rows.find((x) => Math.abs(x.y - w.y) <= Math.max(2, w.h * 0.5));
    if (r) r.w.push(w); else rows.push({ y: w.y, w: [w] });
  }
  return rows.map((r) => {
    const ws = r.w.sort((a, b) => a.x0 - b.x0);
    return ws.map((w, i) => (i && w.x0 - ws[i - 1].x1 > 12 ? '\t' : i ? ' ' : '') + w.t).join('');
  });
}

/**
 * Ein Bild lesen → Spieler. Mehrere Versuche (aufbereitet in zwei Größen, dann unbearbeitet), das beste Ergebnis zählt:
 * Screenshots von Tabellen brauchen die Aufbereitung (Linien, farbige Zeilen), Fotos manchmal nicht.
 */
export async function readRosterImage(worker, file, onTry = () => {}) {
  const bmp = await createImageBitmap(file);
  const base = ocrScale(bmp.width, bmp.height);
  const tries = [[base, true], [base * 1.4, true], [base, false], [base * 0.7, true]];
  let best = [], bestScore = -1;
  for (let n = 0; n < tries.length; n++) {
    const [scale, clean] = tries[n];
    onTry(n + 1);
    const c = document.createElement('canvas');
    c.width = Math.max(8, Math.round(bmp.width * scale)); c.height = Math.max(8, Math.round(bmp.height * scale));
    const x = c.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingQuality = 'high';
    x.drawImage(bmp, 0, 0, c.width, c.height);
    if (clean) { const im = x.getImageData(0, 0, c.width, c.height); cleanForOcr(im.data, c.width, c.height); x.putImageData(im, 0, 0); }
    const r = await worker.recognize(c);
    // Mit Wortpositionen: Spalten (z. B. „Nachname | Vorname“) bleiben getrennt, Doppelnamen bleiben zusammen
    const words = r.data.words?.length ? r.data.words : (r.data.blocks || []).flatMap((b) => b.paragraphs || []).flatMap((pa) => pa.lines || []).flatMap((l) => l.words || []);
    const lines = words.length ? ocrToLines(words) : [];
    const players = parseRosterSmart(lines.length ? lines.join('\n') : r.data.text);
    const score = rosterScore(players);
    if (score > bestScore) { best = players; bestScore = score; }
    // gut genug: einige Namen, fast alle mit Vor- und Nachname, sicher gelesen
    if (players.length >= 3 && players.filter((p) => p.name.includes(' ')).length >= players.length * 0.8 && r.data.confidence >= 70) break;
  }
  return best;
}

/** Ein Bild → Textzeilen (Spalten mit Tab), aufbereitet. Für alles, was keine Kaderliste ist (Ergebnisse, Tabellen, Statistik). */
export async function ocrImageText(worker, file) {
  const bmp = await createImageBitmap(file);
  const scale = ocrScale(bmp.width, bmp.height);
  const c = document.createElement('canvas');
  c.width = Math.max(8, Math.round(bmp.width * scale)); c.height = Math.max(8, Math.round(bmp.height * scale));
  const x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high';
  x.drawImage(bmp, 0, 0, c.width, c.height);
  const im = x.getImageData(0, 0, c.width, c.height); cleanForOcr(im.data, c.width, c.height); x.putImageData(im, 0, 0);
  const r = await worker.recognize(c);
  const words = r.data.words?.length ? r.data.words : [];
  const lines = words.length ? ocrToLines(words) : [];
  return lines.length ? lines.join('\n') : r.data.text;
}
export { pdfLines };
