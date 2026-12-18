// Lern-Protokoll: knifflige Stellen eines Scans als ZIP zum Herunterladen (und im Chat hochladen).
// Inhalt: protokoll.json (Einstellungen, Kosten, Trefferquote je Feld, jede Stelle mit Grund, Ablesung und Ergebnis),
// bilder/*.jpg (der Tafel-Ausschnitt, so wie ihn die KI bzw. das Netz gesehen hat) und LIESMICH.txt.
// Keine Personen (nur die Tafel), keine Spielernamen.
import { analyse, readValue } from '../core/timeline.js';
import { scoreOpts } from '../core/gameopts.js';
import { schwierigeStellen, treffer } from '../core/kiscan.js';
import { fieldSets, setIndexAt } from '../core/tafel.js';
import { zipParts } from '../core/zip.js';
import { APP_VERSION } from '../version.js';
import { fmtTime } from '../ui/dom.js';
import { grabKI } from './burst.js';
import { tafelBox, uhrIn } from './kiscan.js';

const mmss = (t) => fmtTime(t).replace(/:/g, 'm') + 's';
const lesbar = (txt) => (txt ? String(txt).replace(/x/g, '') : null);

async function jpeg(img) {
  const c = new OffscreenCanvas(img.width, img.height);
  c.getContext('2d').putImageData(img instanceof ImageData ? img : new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  return new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 })).arrayBuffer());
}

export async function baueProtokoll(ctx, { max = 60, onProgress = () => {} } = {}) {
  const { game } = ctx, s = game.scan;
  const opts = scoreOpts(game);
  onProgress('Berechne den Verlauf …');
  const a = analyse(s.samples, opts);
  const stellen = schwierigeStellen(s.samples, a, { max, wert: readValue });
  const tr = treffer(s.samples, a, readValue);
  // Bilder holen: je Abschnitt der Tafel-Einrichtung mit dem passenden Ausschnitt
  const sets = fieldSets(game.calibration), grp = new Map();
  stellen.forEach((st, i) => { const si = setIndexAt(sets, st.t); if (!grp.has(si)) grp.set(si, []); grp.get(si).push(i); });
  const files = [], bildName = new Array(stellen.length).fill(null);
  let n = 0;
  for (const [si, idx] of grp) {
    const box = tafelBox(game.calibration, sets[si].i);
    if (!box) continue;
    const res = await grabKI(ctx, idx.map((i) => stellen[i].t), { rect: box, uhr: uhrIn(sets[si].fields, box), maxW: 640, maxH: 220, minH: 220,
      onProgress: (p) => onProgress(`Hole Bilder der Tafel … ${Math.round(((n + p * idx.length) / stellen.length) * 100)} %`) });
    for (let k = 0; k < idx.length; k++) {
      const img = res[k]?.img;
      if (!img) continue;
      const name = `bilder/stelle_${String(idx[k] + 1).padStart(3, '0')}_${mmss(stellen[idx[k]].t)}.jpg`;
      files.push({ name, data: await jpeg(img) });
      bildName[idx[k]] = name;
    }
    n += idx.length;
  }
  onProgress('Packe die ZIP-Datei …');
  const ende = s.samples.length - 1;
  const protokoll = {
    format: 'prostats-v2/lernprotokoll', version: 1, app: APP_VERSION, erstellt: new Date().toISOString(),
    hinweis: 'Knifflige Stellen eines Scans. "gelesen" = diese eine Ablesung, "verlauf" = was die App über alle Ablesungen mit den Spielregeln daraus gemacht hat. Uhr als Ziffern ohne Doppelpunkt (715 = 7:15, 552 = 55,2 s).',
    scan: {
      weg: s.weg === 'ki' ? 'KI' : 'lokal', von_s: s.from, bis_s: s.to, fertig: !!s.finished, ablesungen: s.samples.length,
      ablesungen_pro_s: s.step ? Math.round(10 / s.step) / 10 : null,
      ki: s.ki ? { antworten_beispiele: s.ki.beispiele || null, verstanden: s.ki.gelesen ?? null, modell: s.ki.modell, kosten_usd: Math.round(s.ki.usd * 10000) / 10000, anfragen: s.ki.anfragen, token_ein: s.ki.tokIn, token_aus: s.ki.tokOut, fehlende_zeilen: s.ki.fehler, dauer_s: Math.round((s.ki.ms || 0) / 1000) } : null,
      video: { name: game.video_name || null, breite: ctx.video?.videoWidth || null, hoehe: ctx.video?.videoHeight || null },
    },
    tafel: fieldSets(game.calibration).map((x) => ({ ab_s: x.ab, ausschnitt: tafelBox(game.calibration, x.i), felder: Object.fromEntries(Object.entries(x.fields || {}).map(([k, f]) => [k, { x: f.x, y: f.y, w: f.w, h: f.h, stellen: f.geo?.cells?.length ?? null }])) })),
    ergebnis: {
      endstand: `${a.score.home.path[ende] ?? '–'}:${a.score.away.path[ende] ?? '–'}`,
      laut_spielbericht: game.report?.teams ? `${game.report.teams[game.report_swap ? 'B' : 'A']?.endstand ?? '–'}:${game.report.teams[game.report_swap ? 'A' : 'B']?.endstand ?? '–'}` : null,
      koerbe: { heim: a.score.home.changes?.length ?? null, gast: a.score.away.changes?.length ?? null },
      luecken: (a.luecken || []).map((g) => ({ von_s: g.von, bis_s: g.bis, text: g.text })),
    },
    trefferquote: Object.fromEntries(Object.entries(tr).map(([k, v]) => [k, { passend: v.ok, leer: v.leer, von: v.n, anteil: v.anteil === null ? null : Math.round(v.anteil * 1000) / 1000 }])),
    stellen: stellen.map((st, i) => ({
      nr: i + 1, videozeit_s: st.t, videozeit: fmtTime(st.t), bild: bildName[i], gruende: st.gruende,
      gelesen: { ...st.gelesen, clock: lesbar(st.gelesen.clock) }, verlauf: { ...st.ergebnis, clock: lesbar(st.ergebnis.clock) },
    })),
  };
  const liesmich = [
    'ProStats V2 – Lern-Protokoll',
    '',
    `App-Version ${APP_VERSION}, erstellt ${new Date().toLocaleString('de-DE')}.`,
    `Scan: ${protokoll.scan.weg}, ${protokoll.scan.ablesungen} Ablesungen, ${stellen.length} knifflige Stellen.`,
    '',
    'Was ist drin?',
    '- protokoll.json: je Stelle Videozeit, warum sie knifflig war, was gelesen wurde und was der Verlauf daraus gemacht hat.',
    '- bilder/: der Ausschnitt der Anzeigetafel an jeder Stelle (so zusammengefasst wie beim KI-Scan).',
    '- ablesungen.csv: alle Ablesungen des Scans (Videozeit;Werte) – zum Nachrechnen ohne neuen Scan.',
    '- spielbericht_ohne_namen.json: Körbe laut Spielbericht (Viertel, Minute, Punkte, Stand), ohne Spielernamen.',
    '',
    'Wozu? Lade die ZIP-Datei im Chat hoch. Daraus wird die Erkennung (Prompt, Regeln, Ziffern-Netz) verbessert.',
    'Es sind nur Ausschnitte der Tafel enthalten – keine Personen und keine Namen.',
  ].join('\n');
  // Alle Ablesungen (je Zeile: Videozeit;Rohzeile der KI bzw. Werte des Netzes) – damit lässt sich der Verlauf
  // später ohne neuen Scan nachrechnen. Und der Spielbericht ohne Namen (nur Viertel, Minute, Punkte, Stand).
  const roh = s.samples.map((x) => `${x[0]};${x[5]?.k ?? [x[1], x[2], x[3], x[4]].map((v) => v ?? '').join('|')}`).join('\n');
  const bericht = game.report?.teams ? {
    tausch: !!game.report_swap,
    teams: Object.fromEntries(['A', 'B'].map((k) => [k, { endstand: game.report.teams[k].endstand ?? null,
      koerbe: (game.report.teams[k].events || []).map((e) => ({ viertel: e.viertel, minute: e.minute, sec: e.sec ?? null, punkte: e.pts, stand: e.stand, daneben: !!e.missed })) }])),
  } : null;
  files.unshift({ name: 'LIESMICH.txt', data: liesmich }, { name: 'protokoll.json', data: JSON.stringify(protokoll, null, 2) },
    { name: 'ablesungen.csv', data: `videozeit;ablesung\n${roh}` }, ...(bericht ? [{ name: 'spielbericht_ohne_namen.json', data: JSON.stringify(bericht) }] : []));
  const blob = new Blob(zipParts(files), { type: 'application/zip' });
  const name = `prostats-lernprotokoll-${game.datum || 'spiel'}-${new Date().toISOString().slice(0, 10)}.zip`.replace(/[^\w.-]+/g, '_');
  return { blob, name, stellen: stellen.length, mb: Math.round((blob.size / 1e6) * 10) / 10 };
}
