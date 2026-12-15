// KI-Scan der Anzeigetafel (ohne Bildschirm, mit node testbar).
// Die App schickt kleine Ausschnitte der Tafel (je Stelle mehrere Bilder zusammengefasst, gegen das Flackern) an ein
// KI-Modell (Claude Haiku) und bekommt je Bild eine Zeile zurück: Heim | Gast | Uhr | Viertel | Fouls Heim | Fouls Gast.
// Jede Ablesung wird eine Zeile im Scan (samples) mit Wahrscheinlichkeiten je Ziffernplatz – der Verlauf (timeline.js)
// entscheidet dann über viele Ablesungen hinweg mit den Spielregeln (Mehrheit + Punkte steigen, Uhr läuft runter …).
import { encodeProbs } from './net.js';
import { REGELN } from './regeln.js';

/** Modelle und Preise (US-Dollar je 1 Million Token, Stand Dezember 2026, Anfragen unter 100.000 Token). */
export const MODELLE = {
  'claude-haiku-5-5': { name: 'Claude Haiku 5.5', in: 0.10, out: 0.50 },
};
export const STANDARD_MODELL = 'claude-haiku-5-5';
export const API_URL = 'https://api.anthropic.com/v1/messages';
/** Bilder je Anfrage (kleine Anfragen: schnelle Antworten, wenig verloren bei Fehlern). */
export const BILDER_JE_ANFRAGE = 10;
/** Höhe, auf die ein Tafel-Ausschnitt gebracht wird (Bildpunkte). Klein = billig, groß genug zum Lesen. */
export const ZIEL_HOEHE = 220;

/** Geschätzte Token eines Bilds bei Claude (Breite × Höhe / 750). */
export const bildToken = (w, h) => Math.ceil((w * h) / 750);

/**
 * Kosten schätzen: n Bilder der Größe w×h. Rückgabe { usd, tokIn, tokOut }.
 * Je Anfrage kommt der Text-Teil (Regeln, ~450 Token) einmal dazu, je Bild eine kurze Beschriftung und eine Antwortzeile.
 */
export function kostenSchaetzung(n, w, h, modell = STANDARD_MODELL) {
  const p = MODELLE[modell] || MODELLE[STANDARD_MODELL];
  const anfragen = Math.ceil(n / BILDER_JE_ANFRAGE);
  const tokIn = n * (bildToken(w, h) + 12) + anfragen * 450;
  const tokOut = n * 16 + anfragen * 10;
  return { usd: (tokIn * p.in + tokOut * p.out) / 1e6, tokIn, tokOut, anfragen };
}
/** Tatsächliche Kosten aus den Zählern der Antworten. */
export function kostenAus(tokIn, tokOut, modell = STANDARD_MODELL) {
  const p = MODELLE[modell] || MODELLE[STANDARD_MODELL];
  return (tokIn * p.in + tokOut * p.out) / 1e6;
}

/** Zeitpunkte für den Scan: pro Sekunde `jeSek` Ablesungen, gleichmäßig versetzt. */
export function kiZeiten(von, bis, jeSek = 2) {
  const step = 1 / jeSek, out = [];
  for (let t = von + step / 2; t < bis; t += step) out.push(Math.round(t * 100) / 100);
  return out;
}

// ---------------------------------------------------------------- Prompt

const NAMEN = { home: 'Punkte HEIM', away: 'Punkte GAST', clock: 'Spielzeit (Uhr)', period: 'Viertel', foulsHome: 'Teamfouls HEIM', foulsAway: 'Teamfouls GAST' };

/** Wo stehen die Felder im Ausschnitt? (Felder normiert im Video, box = Ausschnitt normiert) → Textzeilen. */
export function lageText(fields, box) {
  const out = [];
  for (const k of Object.keys(NAMEN)) {
    const f = fields?.[k];
    if (!f || !box) continue;
    const pct = (v) => Math.round(Math.max(0, Math.min(1, v)) * 100);
    const x0 = pct((f.x - box.x) / box.w), x1 = pct((f.x + f.w - box.x) / box.w), y0 = pct((f.y - box.y) / box.h), y1 = pct((f.y + f.h - box.y) / box.h);
    out.push(`- ${NAMEN[k]}: etwa ${x0}–${x1} % von links, ${y0}–${y1} % von oben`);
  }
  return out;
}

/** System-Text für das Modell. */
export function systemText({ fields = null, box = null, viertelSek = REGELN.viertelSek } = {}) {
  const lage = lageText(fields, box);
  const mm = Math.floor(viertelSek / 60);
  return [
    'Du liest die LED-Anzeigetafel eines Basketballspiels von Bildern ab. Jedes Bild ist ein kleiner Ausschnitt der Tafel aus einem Hallenvideo (oft unscharf und klein).',
    'Auf der Tafel stehen: Punkte HEIM und Punkte GAST (große Zahlen), die Spielzeit, das Viertel und die Teamfouls je Mannschaft. Beschriftungen wie HEIM, GÄSTE, FOULS, VIERTEL, SPIELZEIT sind keine Zahlen.',
    ...(lage.length ? ['Lage der Zahlen auf diesen Bildern:', ...lage] : []),
    `Regeln: ${REGELN.viertel} Viertel à ${mm} Minuten. Die Uhr zählt von ${mm}:00 auf 0:00 herunter; in der letzten Minute zeigt sie oft Sekunden mit Zehnteln (z. B. 55.2). Punkte sind 0–${REGELN.punkteMax}. Teamfouls 0–${REGELN.foulsMax}. Viertel 1–${REGELN.viertel}.`,
    'Antworte NUR mit den Zeilen – keine Einleitung, keine Erklärung, keine Tabelle, kein Markdown. Je Bild genau eine Zeile in diesem Format:',
    'Nummer|Heim|Gast|Uhr|Viertel|FoulsHeim|FoulsGast',
    'Beispiel: 3|47|52|7:15|2|3|4   oder in der letzten Minute: 4|60|58|55.2|4|5|2',
    'Die LED-Tafel flackert im Video: einzelne Ziffern oder Segmente sind oft dunkel. Punkte haben zwei Ziffernplätze (Zehner links, Einer rechts), die Uhr hat Minuten:Sekunden.',
    'Ist an einem Platz eine Ziffer zu erwarten, aber sie ist dunkel oder unklar, schreib dort "?" – z. B. "3?" (Einer dunkel), "?1" (Zehner dunkel), "?:45", "6:?3". Schreib NICHT einfach die eine sichtbare Ziffer allein, wenn daneben eine dunkle Ziffer stehen müsste.',
    'Schreib "-" nur, wenn ein ganzer Wert nicht zu erkennen ist (Tafel aus, verdeckt). Erfinde keine Ziffern.',
  ].join('\n');
}

/** Nachricht (content) für eine Anfrage: Bilder mit Nummer und Videozeit, dann die Aufforderung. */
export function nachricht(bilder) {
  const content = [];
  bilder.forEach((b, i) => {
    content.push({ type: 'text', text: `Bild ${i + 1} (Videozeit ${b.t.toFixed(2)} s):` });
    content.push({ type: 'image', source: { type: 'base64', media_type: b.mime || 'image/jpeg', data: b.data } });
  });
  content.push({ type: 'text', text: `Gib jetzt genau ${bilder.length} Zeilen zurück, Bild 1 bis ${bilder.length}.` });
  return content;
}

/** Anfrage-Körper für die Messages-API. */
export function anfrage(bilder, opts = {}) {
  return {
    model: opts.modell || STANDARD_MODELL,
    max_tokens: 200 + bilder.length * 30,
    // Haiku 5.5 denkt sonst von selbst nach („adaptive thinking“): das kostet Token und frisst max_tokens auf,
    // bevor die Antwort kommt (15.12.: alle Antworten leer). Ablesen braucht kein Nachdenken → aus.
    // Kein `temperature`: Haiku 5.5 lehnt den Parameter ab (Fehler 400).
    ...(opts.denken ? {} : { thinking: { type: 'disabled' } }),
    system: systemText(opts),
    messages: [{ role: 'user', content: nachricht(bilder) }],
  };
}

// ---------------------------------------------------------------- Antwort lesen

/** Ziffern-Text mit „?“ für dunkle Stellen ("3?", "?1", "47") oder null. */
const ziffern = (s, len = 3) => { const v = String(s ?? '').trim(); return new RegExp(`^[\\d?]{1,${len}}$`).test(v) && /\d/.test(v) ? v : null; };
const zahl = (s, max) => {
  const v = String(s ?? '').trim();
  if (!/^\d{1,3}$/.test(v)) return null;
  const n = parseInt(v, 10);
  return n <= max ? n : null;
};

/** Uhr-Text der KI → Sekunden ("7:15" → 435, "55.2" → 55.2, "10:00" → 600) oder null. */
export function uhrSek(s, max = REGELN.viertelSek) {
  const v = String(s ?? '').trim().replace(',', '.');
  let m = v.match(/^(\d{1,2}):(\d{2})$/);
  if (m) { const ss = +m[2]; if (ss >= 60) return null; const x = +m[1] * 60 + ss; return x <= max ? x : null; }
  m = v.match(/^(\d{1,2})\.(\d)$/);
  if (m) return +m[1] < 60 ? +m[1] + +m[2] / 10 : null;
  m = v.match(/^(\d{1,2})$/);                                 // nur Sekunden (letzte Minute ohne Zehntel)
  if (m) return +m[1] < 60 ? +m[1] : null;
  return null;
}

/** Uhr-Text der KI → Rohtext wie beim Scan (4 Ziffernplätze): "7:15" → "x715", "10:00" → "1000", "55.2" → "552x". */
export function uhrRoh(s) {
  const v = String(s ?? '').trim().replace(',', '.');
  if (!/\d/.test(v)) return null;
  let m = v.match(/^([\d?]{1,2}):([\d?]{2})$/);
  if (m) return `${m[1]}${m[2]}`.padStart(4, 'x');
  m = v.match(/^([\d?]{1,2})\.([\d?])$/);
  if (m) return `${m[1]}${m[2]}`.padStart(3, 'x') + 'x';
  m = v.match(/^([\d?]{1,2})$/);
  if (m) return `${m[1]}`.padStart(2, 'x') + 'xx';
  return null;
}
/** Uhr-Text gültig? Mit „?“ reicht die Form, ohne muss die Zeit passen (≤ 10:00). */
const uhrOk = (s) => (String(s ?? '').includes('?') ? uhrRoh(s) !== null : uhrSek(s) !== null);

/** Eine Antwortzeile zerlegen → { nr (1-basiert oder null), werte: [6 Texte] } oder null. Verträgt viele Formen:
 *  "3|47|52|7:15|2|3|4", "| 3 | 47 | 52 | 7:15 | 2 | 3 | 4 |" (Markdown-Tabelle), "Bild 3: 47|52|7:15|2|3|4",
 *  "3. 47 | 52 | …", "**3**|…", "Bild 3 (Videozeit 12.50 s): 47|52|…", ohne Nummer "47|52|7:15|2|3|4". */
export function zerlegeZeile(line) {
  let l = String(line || '').replace(/[*`_]/g, '').trim();
  if (!l.includes('|')) return null;
  if (/^\|?\s*:?-{2,}/.test(l)) return null;                                  // Trennzeile einer Tabelle
  l = l.replace(/^\|/, '').replace(/\|\s*$/, '').trim();                      // Rand-Striche einer Tabelle
  let nr = null;
  const lab = l.match(/^(?:bild|image|nr\.?|#)?\s*(\d{1,3})\s*(?:\([^)]*\))?\s*[:.)\-–]\s*(?=[^|]*\|)/i);
  if (lab) { nr = +lab[1]; l = l.slice(lab[0].length); }
  const p = l.split('|').map((x) => x.trim());
  if (nr === null && p.length >= 7) {                                           // erste Spalte = Nummer
    const m = p[0].match(/(\d{1,3})\s*(?:\(.*\))?$/) || p[0].match(/^(?:bild\s*)?(\d{1,3})/i);
    if (!m) return null;
    nr = +m[1]; p.shift();
  }
  if (p.length < 6) return null;
  if (/heim|gast|uhr|viertel|home|away/i.test(p.slice(0, 3).join(' '))) return null;   // Kopfzeile
  return { nr, werte: p.slice(0, 6) };
}

/**
 * Antwort-Text → je Bild { home, away, clock (Text der KI), clockRaw, period, foulsHome, foulsAway, zeile } (null = nicht gelesen).
 * Zeilen werden über die Nummer zugeordnet; Zeilen ohne Nummer der Reihe nach. Fehlt eine Zeile, ist der Eintrag null.
 */
export function leseAntwort(text, n) {
  const out = new Array(n).fill(null);
  let folge = 0;
  for (const line of String(text || '').split(/\r?\n/)) {
    const z = zerlegeZeile(line);
    if (!z) continue;
    const i = z.nr !== null ? z.nr - 1 : folge;
    folge = i + 1;
    if (!(i >= 0 && i < n) || out[i]) continue;
    const p = ['', ...z.werte.map((x) => x.replace(/^[–—]$/, '-'))];
    const ok = uhrOk(p[3]);
    out[i] = {
      home: zahl(p[1], REGELN.punkteMax), away: zahl(p[2], REGELN.punkteMax),
      homeTxt: ziffern(p[1]), awayTxt: ziffern(p[2]),
      clock: ok ? p[3] : null, clockRaw: ok ? uhrRoh(p[3]) : null,
      period: (() => { const v = zahl(p[4], 9); return v >= 1 && v <= REGELN.viertel ? v : null; })(),
      foulsHome: (() => { const v = zahl(p[5], 9); return v !== null && v <= REGELN.foulsMax ? v : null; })(),
      foulsAway: (() => { const v = zahl(p[6], 9); return v !== null && v <= REGELN.foulsMax ? v : null; })(),
      zeile: p.slice(1, 7).join('|'),
    };
  }
  return out;
}

// ---------------------------------------------------------------- Ablesung → Scan-Zeile

/** Wahrscheinlichkeiten je Ziffernplatz für einen Text mit fester Platzzahl ("x47"): gelesene Ziffer sehr wahrscheinlich. */
/**
 * Wahrscheinlichkeiten je Ziffernplatz. Ziffer → sicher; „?“ (dunkel, aber da) → irgendeine Ziffer;
 * führende Leerstellen (aufgefüllt) → nur schwach leer, weil bei flackernden LEDs oft die Zehner fehlen.
 */
function probsFor(text, sicher = 0.9, { leerSchwach = true } = {}) {
  const rest = (1 - sicher) / 10;
  let fuehrend = true;
  return [...text].map((ch) => {
    if (ch !== 'x') fuehrend = false;
    if (ch === '?') return Array.from({ length: 11 }, (_, k) => (k === 10 ? 0.01 : 0.099));
    if (ch === 'x' && fuehrend && leerSchwach) return Array.from({ length: 11 }, (_, k) => (k === 10 ? 0.55 : 0.045));
    const i = ch === 'x' ? 10 : +ch;
    return Array.from({ length: 11 }, (_, k) => (k === i ? sicher : rest));
  });
}
const pad = (v, n) => String(v).padStart(n, 'x');

/**
 * Eine KI-Ablesung als Scan-Zeile: [t, heim, gast, uhrRoh, viertel, P] wie beim lokalen Scan.
 * P enthält je gelesenem Feld die Wahrscheinlichkeiten (h, a, c, p, fh, fa) und die Rohzeile der KI (k).
 * Nicht gelesene Felder fehlen in P – sie zählen im Verlauf wie „nicht lesbar“.
 */
export function zeileAus(t, r) {
  if (!r) return [t, null, null, null, null, { k: '-' }];
  const P = { k: r.zeile };
  // eine einzelne gelesene Ziffer ist bei Punkten unsicherer (vielleicht fehlt eine dunkle Ziffer daneben)
  const punkte = (txt) => encodeProbs(probsFor(pad(txt, 3), txt.length === 1 ? 0.7 : 0.88));
  const hT = r.homeTxt ?? (r.home !== null ? String(r.home) : null), aT = r.awayTxt ?? (r.away !== null ? String(r.away) : null);
  if (hT) P.h = punkte(hT);
  if (aT) P.a = punkte(aT);
  if (r.clockRaw) P.c = encodeProbs(probsFor(r.clockRaw, 0.85));
  if (r.period !== null) P.p = encodeProbs(probsFor(String(r.period)));
  if (r.foulsHome !== null) P.fh = encodeProbs(probsFor(String(r.foulsHome), 0.85));
  if (r.foulsAway !== null) P.fa = encodeProbs(probsFor(String(r.foulsAway), 0.85));
  return [t, r.home, r.away, r.clockRaw, r.period, P];
}

// ---------------------------------------------------------------- Schwierige Stellen (Lern-Protokoll)

/**
 * Stellen, an denen die Ablesung nicht zum Ergebnis passt oder nichts gelesen wurde.
 * samples: Scan-Zeilen; a: analyse(samples) (score.home.path, score.away.path, period, foulsHome, foulsAway, clock.text).
 * Rückgabe [{ i, t, gruende: [...], gelesen: {...}, ergebnis: {...} }], höchstens `max`, über das Spiel verteilt.
 */
export function schwierigeStellen(samples, a, { max = 60, wert = (s, k) => null } = {}) {
  const fall = [];
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i], g = [];
    const ergebnis = {
      home: a.score?.home?.path?.[i] ?? null, away: a.score?.away?.path?.[i] ?? null,
      clock: a.clock?.text?.[i] ?? null, period: a.period?.[i] ?? null, foulsHome: a.foulsHome?.[i] ?? null, foulsAway: a.foulsAway?.[i] ?? null,
    };
    const gelesen = { home: wert(s, 'home'), away: wert(s, 'away'), clock: s[3] ?? null, period: wert(s, 'period'), foulsHome: wert(s, 'foulsHome'), foulsAway: wert(s, 'foulsAway'), ki: s[5]?.k ?? null };
    for (const k of ['home', 'away']) {
      if (gelesen[k] === null) g.push(`${k === 'home' ? 'Heim' : 'Gast'} nicht gelesen`);
      else if (ergebnis[k] !== null && gelesen[k] !== ergebnis[k]) g.push(`${k === 'home' ? 'Heim' : 'Gast'} gelesen ${gelesen[k]}, Verlauf sagt ${ergebnis[k]}`);
    }
    if (gelesen.period !== null && ergebnis.period !== null && gelesen.period !== ergebnis.period) g.push(`Viertel gelesen ${gelesen.period}, Verlauf sagt ${ergebnis.period}`);
    for (const k of ['foulsHome', 'foulsAway']) if (gelesen[k] !== null && ergebnis[k] !== null && gelesen[k] !== ergebnis[k]) g.push(`${k === 'foulsHome' ? 'Fouls Heim' : 'Fouls Gast'} gelesen ${gelesen[k]}, Verlauf sagt ${ergebnis[k]}`);
    const cRead = s[3] ? String(s[3]).replace(/x/g, '') : '', cRes = ergebnis.clock ? String(ergebnis.clock).replace(/x/g, '') : '';
    if (cRead && cRes && cRead !== cRes) g.push(`Uhr gelesen ${cRead}, Verlauf sagt ${cRes}`);
    if (g.length) fall.push({ i, t: s[0], gruende: g, gelesen, ergebnis, gewicht: g.length });
  }
  if (fall.length <= max) return fall;
  // über das Spiel verteilt auswählen: je Abschnitt die Stelle mit den meisten Gründen
  const out = [], step = fall.length / max;
  for (let k = 0; k < max; k++) {
    const part = fall.slice(Math.floor(k * step), Math.floor((k + 1) * step));
    if (part.length) out.push(part.reduce((b, x) => (x.gewicht > b.gewicht ? x : b), part[0]));
  }
  return out;
}

/** Zusammenfassung je Feld: Anteil der Ablesungen, die zum Ergebnis passen. */
export function treffer(samples, a, wert = (s, k) => null) {
  const out = {};
  for (const k of ['home', 'away', 'period', 'foulsHome', 'foulsAway']) {
    const res = k === 'home' || k === 'away' ? a.score?.[k]?.path : a[k];
    let n = 0, ok = 0, leer = 0;
    samples.forEach((s, i) => {
      const r = res?.[i];
      if (r === null || r === undefined) return;
      n++;
      const v = wert(s, k);
      if (v === null) leer++; else if (v === r) ok++;
    });
    out[k] = { n, ok, leer, anteil: n ? ok / n : null };
  }
  return out;
}
