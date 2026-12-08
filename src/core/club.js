// Verein, Mannschaften, Hallen, Gegner – Logik ohne Oberfläche (mit node testbar).
//
// Grundidee: Einmal anlegen, bei jedem Spiel automatisch dabei.
//   Verein → Mannschaft (Jahrgang, Liga, Saison) → Spieler mit FESTER Nummer.
//   Halle → Anzeigetafel-Vorlage + Spielfeld/Kamera (gleiche Werte bei jedem Spiel dort).
//   Gegner → "frei" (nur Name, Kader je Spiel aus dem Bericht) oder "kader" (Kader wird gemerkt).
// Im Spielbericht steht nur die Nummer – über die Nummer wird der Korb dem eigenen Spieler zugeordnet.

export const POSITIONS = ['Aufbau', 'Flügel', 'Forward', 'Center'];
export const COURT_DEFAULT = { laenge: 28, breite: 15, dreier: 6.75 };

/** Trikotnummer als Zahl (0–99) oder null. "07" → 7, "#10" → 10. */
export function normNr(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = parseInt(String(v).replace(/[^\d]/g, ''), 10);
  return Number.isFinite(n) && n >= 0 && n <= 99 ? n : null;
}

/** Voller Mannschaftsname aus Verein + Bezeichnung: ("TSV Peiting", "U16") → "TSV Peiting U16".
 *  Steht der Verein schon in der Bezeichnung, bleibt sie, wie sie ist. */
export function teamFullName(club, short) {
  const s = (short || '').trim();
  const c = (club?.name || '').trim();
  if (!c) return s;
  if (!s) return c;
  const low = s.toLowerCase();
  if (low.includes(c.toLowerCase()) || (club.short && low.startsWith(club.short.toLowerCase() + ' '))) return s;
  return `${c} ${s}`;
}

/** Kurzbezeichnung einer Mannschaft (U16) – aus team.short oder aus dem Namen ohne Vereinsnamen. */
export function teamShort(team, club) {
  if (team?.short) return team.short;
  const n = (team?.name || '').trim();
  const c = (club?.name || '').trim();
  return c && n.toLowerCase().startsWith(c.toLowerCase() + ' ') ? n.slice(c.length + 1) : n;
}

/** Kürzel aus einem Namen: "SC Beispiel" → "SCB", "TV Test" → "TVT". */
export function initials(name, max = 3) {
  const w = (name || '').trim().split(/\s+/).filter(Boolean);
  if (!w.length) return '?';
  if (w.length === 1) return w[0].slice(0, max).toUpperCase();
  return w.map((x) => (/^[A-ZÄÖÜ]{2,4}$/.test(x) ? x : x[0])).join('').slice(0, max).toUpperCase();   // "SC Beispiel" → SCB
}

/** Spieler-Liste aufräumen: Nummern als Zahl, jede Nummer nur einmal (erste gewinnt), sortiert. */
export function cleanRoster(players) {
  const seen = new Set(), out = [];
  for (const p of players || []) {
    const nr = normNr(p.nr);
    if (nr === null || seen.has(nr)) continue;
    seen.add(nr);
    const q = { nr, name: (p.name || '').trim() };
    if (p.pos) q.pos = p.pos;
    if (p.jahrgang) q.jahrgang = String(p.jahrgang).trim();
    if (Array.isArray(p.spiele) && p.spiele.length) q.spiele = [...new Set(p.spiele)];
    out.push(q);
  }
  return out.sort((a, b) => a.nr - b.nr);
}

/** Schnell-Eingabe "7 Max Muster" / "#13 Tom, 2010" je Zeile → Spieler. */
export function parseRosterText(text) {
  const out = [];
  for (const line of (text || '').split('\n')) {
    const m = line.trim().match(/^#?(\d{1,2})[\s.,:-]+(.+?)(?:[\s,;]+((?:19|20)\d{2}))?$/);
    if (m) out.push({ nr: Number(m[1]), name: m[2].trim().replace(/[,;]$/, ''), ...(m[3] ? { jahrgang: m[3] } : {}) });
  }
  return out;
}

// ---------- Namen vergleichen ----------
const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss');
const tokens = (s) => norm(s).split(/[^a-z]+/).filter((t) => t.length >= 3);

/** Ist das wohl derselbe Mensch? "Huber, Jonas" ~ "J. Huber" ~ "Jonas Huber". Leer/"?" passt immer. */
export function sameName(a, b) {
  const A = tokens(a), B = tokens(b);
  if (!A.length || !B.length) return true;
  return A.some((t) => B.includes(t));
}

/** "Berger, Nils" (so steht es im Spielbericht) → "Nils Berger". */
export function niceName(n) {
  const m = (n || '').trim().match(/^([^,]+),\s*(.+)$/);
  return m ? `${m[2].trim()} ${m[1].trim()}` : (n || '').trim();
}

/** Spieler aus einem Bericht/Play-by-Play (spieler: [{ nr, name }]) → [{ nr, name }] */
export function reportPlayers(team) {
  return (team?.spieler || []).map((s) => ({ nr: normNr(s.nr), name: s.name && s.name !== '?' ? s.name : '' })).filter((p) => p.nr !== null);
}

/** Welches Team im Bericht ist "wir"? side = 'home'|'away' (welche Seite des Spiels wir sind),
 *  swap = Team A im Bericht ist der Gast. Rückgabe 'A' | 'B'. */
export function ourReportKey(side, swap) {
  const weHome = side !== 'away';
  return weHome !== !!swap ? 'A' : 'B';
}

/**
 * Kader mit den Spielern aus dem Bericht abgleichen (über die Nummer).
 * Rückgabe: rows [{ nr, kader, bericht, status }] mit status
 *   'gleich' – Nummer im Kader, Name passt (oder fehlt auf einer Seite)
 *   'anders' – Nummer im Kader, aber anderer Name (z. B. Trikot getauscht – gilt nur für dieses Spiel)
 *   'neu'    – Nummer nur im Bericht
 *   'fehlt'  – Nummer nur im Kader (hat nicht gespielt)
 */
export function rosterSync(roster, players) {
  const R = new Map(cleanRoster(roster).map((p) => [p.nr, p]));
  const P = new Map(players.map((p) => [p.nr, p]));
  const nrs = [...new Set([...R.keys(), ...P.keys()])].sort((a, b) => a - b);
  return nrs.map((nr) => {
    const k = R.get(nr), b = P.get(nr);
    const status = k && b ? (sameName(k.name, b.name) ? 'gleich' : 'anders') : b ? 'neu' : 'fehlt';
    return { nr, kader: k?.name ?? null, bericht: b?.name ?? null, status };
  });
}

/**
 * Bericht in den Kader übernehmen: neue Nummern hinzufügen (mit Namen aus dem Bericht), fehlende Namen
 * ergänzen, und bei jedem Spieler, der im Spiel stand, die Spiel-ID merken (für "Spiele"-Zähler).
 * 'anders' bleibt im Kader unverändert (Trikottausch gilt nur für dieses Spiel).
 */
export function mergeRoster(roster, players, gameId = null, { addNew = true } = {}) {
  const out = cleanRoster(roster).map((p) => ({ ...p }));
  const byNr = new Map(out.map((p) => [p.nr, p]));
  for (const b of players) {
    let k = byNr.get(b.nr);
    if (!k) {
      if (!addNew) continue;
      k = { nr: b.nr, name: niceName(b.name) };
      out.push(k); byNr.set(b.nr, k);
    } else if (!k.name && b.name) k.name = niceName(b.name);
    if (gameId && (k === byNr.get(b.nr)) && (sameName(k.name, b.name))) k.spiele = [...new Set([...(k.spiele || []), gameId])];
  }
  return cleanRoster(out);
}

/** Namen für ein Spiel: Nummer → Name. Eigener Kader zuerst, bei Abweichung gewinnt der Bericht (Tausch). */
export function namesForGame(roster, players) {
  const map = new Map(cleanRoster(roster).map((p) => [p.nr, p.name]));
  for (const b of players) if (b.name && (!map.get(b.nr) || !sameName(map.get(b.nr), b.name))) map.set(b.nr, b.name);
  return map;
}

/** Tafel-Teil einer Kalibrierung (für Hallen-Vorlage): ohne Spiel-eigene Daten. */
export function boardOf(calibration) {
  if (!calibration?.fields) return null;
  const { setup, live, wurf, pruefung, preset, ...rest } = calibration;
  return structuredClone(rest);
}

/** Kalibrierung eines Spiels aus der Halle vorbelegen, ohne Spiel-eigene Daten zu verlieren. */
export function withBoard(calibration, board) {
  if (!board) return calibration || {};
  const keep = {};
  for (const k of ['setup', 'live', 'wurf', 'pruefung', 'preset']) if (calibration?.[k]) keep[k] = calibration[k];
  return { ...structuredClone(board), ...keep };
}

/** Spielfeldmaße prüfen/vorbelegen (Meter). */
export function cleanCourt(c) {
  const num = (v, d) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : d; };
  return { laenge: num(c?.laenge, COURT_DEFAULT.laenge), breite: num(c?.breite, COURT_DEFAULT.breite), dreier: num(c?.dreier, COURT_DEFAULT.dreier) };
}

/** Daten für ein neues Spiel aus der Auswahl. side: 'home' = wir sind Heim. */
export function gameSetup({ club, team, opp, hall, side = 'home', oppName = '' }) {
  const us = team ? team.name : (club?.name || 'Heim');
  const them = opp ? opp.name : (oppName.trim() || 'Gegner');
  const weHome = side !== 'away';
  return {
    heim: weHome ? us : them,
    gast: weHome ? them : us,
    halle: hall?.name || null,
    setup: { teamId: team?.id || null, oppId: opp?.id || null, hallId: hall?.id || null, side: weHome ? 'home' : 'away' },
    rosters: {
      home: (weHome ? team?.players : opp?.mode === 'kader' ? opp?.players : null)?.map((p) => ({ nr: p.nr, name: p.name })) || [],
      away: (weHome ? (opp?.mode === 'kader' ? opp?.players : null) : team?.players)?.map((p) => ({ nr: p.nr, name: p.name })) || [],
    },
    colors: { home: weHome ? team?.color : opp?.color, away: weHome ? opp?.color : team?.color },
  };
}

// ---------- Kader automatisch aus einem Spielbericht (TeamSL-PDF / Play-by-Play) ----------
// Allerweltswörter in Vereinsnamen zählen beim Erkennen der eigenen Mannschaft nicht ("TSV", "Basketball" …).
const CLUB_WORDS = new Set(['tsv', 'tsg', 'tus', 'mtv', 'vfl', 'vfb', 'djk', 'spvgg', 'basketball', 'baskets', 'verein', 'gastverein', 'herren', 'damen', 'jugend']);
const keyTokens = (s) => norm(s).split(/[^a-z0-9]+/).filter((t) => t.length >= 3 && !CLUB_WORDS.has(t));

/** Beide Teams aus einem Bericht: [{ key: 'A'|'B', name, players: [{ nr, name }] }] (Namen als "Vorname Nachname"). */
export function teamsFromReport(r) {
  return ['A', 'B'].map((k) => ({
    key: k,
    name: r?.kopf?.[`team_${k.toLowerCase()}`] || `Team ${k}`,
    players: reportPlayers(r?.teams?.[k]).map((p) => ({ nr: p.nr, name: niceName(p.name) })),
  }));
}

/** Welches Team im Bericht sind wir? names = Vereinsname, Mannschaftsname, Ort … → 'A' | 'B' | null (unklar). */
export function guessOwnKey(r, names) {
  const mine = new Set(names.flatMap((n) => keyTokens(n)));
  if (!mine.size) return null;
  const score = (k) => keyTokens(r?.kopf?.[`team_${k.toLowerCase()}`] || '').filter((t) => mine.has(t)).length;
  const a = score('A'), b = score('B');
  return a > b ? 'A' : b > a ? 'B' : null;
}

/** Altersklasse aus dem Berichtskopf ("U16", "Herren") – für die Mannschafts-Bezeichnung. */
export const reportClass = (r) => (r?.kopf?.spielklasse || '').trim();

// ---------- Kader aus beliebiger Liste (kopiert von der Verbandsseite, Spielberichtsbogen, Texterkennung) ----------
const HEADER_RE = /^(nr\.?|trikot|name|spieler(in)?|vorname|nachname|jahrgang|geb|pass|lizenz|position|kader|mannschaft|team|summe|gesamt|trainer|coach)\b/i;

/**
 * Eine Zeile → { nr|null, name, jahrgang? } oder null.
 * Versteht u. a.: "7 Max Muster", "#07 | Muster, Max | 2010", "Muster, Max  12.03.2010  123456",
 * "Max Muster (Jg. 2010)", "Muster\tMax\t2010" (Tabelle: Nachname, Vorname), "4 Lindner, S. 12 3 …" (Bogen mit Punkten).
 */
export function parseRosterLine(line, roles = null) {
  let s = (line || '').replace(/ /g, ' ').trim();
  if (headerRoles(s)) return null;
  if (!/[A-Za-zÄÖÜäöüß]{2,}/.test(s)) return null;
  if (HEADER_RE.test(s) && !/^\s*#?\d/.test(s)) return null;
  let jahrgang;
  const date = s.match(/\b\d{1,2}\.\d{1,2}\.((?:19|20)\d{2})\b/);
  if (date) { jahrgang = date[1]; s = s.replace(date[0], ' '); }
  const year = s.match(/\b(19[89]\d|20[0-3]\d)\b/);
  if (year) { jahrgang = jahrgang || year[1]; s = s.replace(year[0], ' '); }
  s = s.replace(/\bJg\.?\s*/gi, ' ').replace(/\b\d{5,}\b/g, ' ').replace(/[()[\]]/g, ' ');
  // Zellen (Tabelle aus der Webseite/Excel: Tab, ";" oder "|")
  const rawCells = s.split(/\t|;|\|/).map((c) => c.trim());
  // Kopfzeile bekannt (z. B. "Nachname | Vorname"): Spalten danach zuordnen
  // (eine einzelne Zelle, die mit der Trikotnummer beginnt – "7 Tom Beispiel" – ist frei geschrieben: ohne Spalten lesen)
  if (roles && (roles.includes('nach') || roles.includes('vor')) && !(rawCells.filter(Boolean).length === 1 && /^#?\d{1,2}[\s.:-]/.test(rawCells.filter(Boolean)[0]))) {
    const byRole = (r) => { const i = roles.indexOf(r); return i >= 0 ? (rawCells[i] || '').trim() : ''; };
    const clean = (x) => x.replace(/(^|\s)#?\d{1,3}(?=\s|$)/g, ' ').replace(/[^A-Za-zÄÖÜäöüßÀ-ÿ' .-]/g, ' ').replace(/\s+/g, ' ').trim();
    let nach = clean(byRole('nach')), vor = clean(byRole('vor'));
    if (rawCells.filter(Boolean).length === 1 && roles.includes('nach') && roles.includes('vor')) {
      // keine Spaltentrenner (Text aus der Texterkennung): erstes Wort = was in der Kopfzeile zuerst steht
      const words = clean(rawCells.filter(Boolean)[0]).split(' ').filter(Boolean);
      if (words.length < 2) return null;
      const nachFirst = roles.indexOf('nach') < roles.indexOf('vor');
      if (nachFirst) { nach = words[0]; vor = words.slice(1).join(' '); } else { vor = words[0]; nach = words.slice(1).join(' '); }
    }
    if (!nach && !vor) return null;
    const nrCell = byRole('nr').match(/\d{1,2}/);
    const nr = nrCell ? Number(nrCell[0]) : null;
    const jg = byRole('jg').match(/(?:19|20)\d{2}/)?.[0];
    return { nr, name: `${vor} ${nach}`.trim(), vor, nach, ...(jahrgang || jg ? { jahrgang: jahrgang || jg } : {}) };
  }
  const cells = rawCells.filter(Boolean);
  let nr = null;
  const lead = cells[0]?.match(/^#?(\d{1,2})(?:[\s.:-]+|$)(.*)$/);
  if (lead) { nr = Number(lead[1]); cells[0] = lead[2].trim(); }
  const letterCells = cells.map((c) => c.replace(/(^|\s)#?\d{1,3}(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim()).filter((c) => /[A-Za-zÄÖÜäöüß]{2,}/.test(c));
  if (nr === null) {
    // Nummer am Ende ("Max Muster 7") oder als eigene Zelle
    const num = cells.find((c) => /^#?\d{1,2}$/.test(c)) || s.match(/(?:^|\s)#?(\d{1,2})\s*$/)?.[1];
    if (num !== undefined) nr = Number(String(num).replace('#', ''));
  }
  let name, vor, nach;
  if (letterCells.length >= 2 && !letterCells[0].includes(',') && letterCells[0].split(' ').length === 1 && letterCells[1].split(' ').length <= 2) {
    nach = letterCells[0]; vor = letterCells[1]; name = `${vor} ${nach}`;   // Spalten "Nachname | Vorname"
  } else {
    const joined = letterCells.join(' ');
    const mm = joined.match(/^([^,]+),\s*(.+)$/);
    if (mm) { nach = mm[1].trim(); vor = mm[2].trim(); }
    name = niceName(joined);
  }
  name = name.replace(/\s*[-–,.:]+\s*$/, '').replace(/^\s*[-–,.:]+\s*/, '').replace(/\s+/g, ' ').trim();
  if (!/[A-Za-zÄÖÜäöüß]{2,}/.test(name) || HEADER_RE.test(name)) return null;
  return { nr: Number.isFinite(nr) && nr <= 99 ? nr : null, name, ...(vor && nach ? { vor, nach } : {}), ...(jahrgang ? { jahrgang } : {}) };
}

// Kopfzeilen erkennen: welche Spalte ist was? ("▲ Nachname ◆ Vorname", "Nr | Name | Vorname | Jahrgang")
const ROLE_WORDS = [
  [/^(nachname|familienname|name)$/, 'nach'], [/^(vorname|rufname)$/, 'vor'],
  [/^(nr|nummer|trikot|trikotnr|trikotnummer|#)$/, 'nr'], [/^(jahrgang|jg|geb|geboren|geburtsdatum|geburtsjahr)$/, 'jg'],
  [/^(pass|passnr|lizenz|lizenznr|position|pos|status)$/, 'x'],
];
/** Kopfzeile → Rollen je Spalte (z. B. ['nach', 'vor']) oder null, wenn es keine Kopfzeile ist. */
export function headerRoles(line) {
  const cells = (line || '').split(/\t|;|\|/).map((c) => norm(c).replace(/[^a-z#]+/g, ' ').trim()).filter(Boolean);
  if (!cells.length) return null;
  const roles = [];
  for (const c of cells) {
    const words = c.split(' ').filter((w) => w.length > 1 || w === '#');
    if (!words.length) continue;
    const rs = words.map((w) => ROLE_WORDS.find(([re]) => re.test(w))?.[1]);
    if (rs.some((r) => !r)) return null;   // ein Wort, das kein Spaltenname ist → keine Kopfzeile
    roles.push(...rs);
  }
  return roles.length && roles.some((r) => r === 'nach' || r === 'vor') ? roles : null;
}

/** Ganze Liste → Spieler (mit oder ohne Nummer), doppelte Namen raus. */
export function parseRosterSmart(text) {
  const out = [], seen = new Set();
  let roles = null, head = [];
  for (const line of (text || '').split(/\r?\n/)) {
    const hr = headerRoles(line);
    if (hr) {
      // Kopfzeile, ggf. auf mehrere Zeilen verteilt ("Nachname" / "Vorname" untereinander)
      head = out.length ? hr : [...head, ...hr];
      // "Name" + "Vorname" = Nachname + Vorname; "Name" allein = voller Name (keine Zuordnung nötig)
      roles = head.includes('vor') ? head : null;
      continue;
    }
    if (!line.trim()) continue;
    const p = parseRosterLine(line, roles);
    if (!p) continue;
    const key = norm(p.name);
    if (seen.has(key)) continue;
    seen.add(key); out.push(p);
  }
  return out;
}

/** Strenger Namensvergleich (für Spieler ohne Nummer): Nachname UND (Vorname oder Initiale) passen. */
export function strictSameName(a, b) {
  const A = norm(niceName(a)).split(/[^a-z]+/).filter(Boolean), B = norm(niceName(b)).split(/[^a-z]+/).filter(Boolean);
  if (!A.length || !B.length) return false;
  const lastA = A[A.length - 1], lastB = B[B.length - 1];
  if (lastA !== lastB) return false;
  if (A.length === 1 || B.length === 1) return true;
  return A[0] === B[0] || A[0][0] === B[0][0] && (A[0].length === 1 || B[0].length === 1);
}

/**
 * Spieler ohne Nummer (aus einer Verbandsliste) bekommen ihre Nummer aus dem Spielbericht:
 * steht ein Name aus "pending" im Kader (mit Nummer aus dem Bericht), wird er dort ergänzt (Jahrgang) und aus pending entfernt.
 */
export function absorbPending(roster, pending) {
  const R = cleanRoster(roster).map((p) => ({ ...p }));
  const rest = [];
  for (const q of pending || []) {
    const hit = R.find((p) => strictSameName(p.name, q.name));
    if (hit) { if (!hit.jahrgang && q.jahrgang) hit.jahrgang = q.jahrgang; if (q.pos && !hit.pos) hit.pos = q.pos; const qn = niceName(q.name); if (qn.length > hit.name.length) hit.name = qn; }
    else rest.push(q);
  }
  return { roster: cleanRoster(R), pending: rest };
}

/**
 * Wörter der Texterkennung (Tesseract: [{ text, confidence, bbox: { x0, y0, x1, y1 } }]) → Textzeilen mit Tab
 * zwischen den Spalten. Zeilen über die Höhe, Spalten über die linken Kanten, an denen nach einer Lücke
 * ein Wort beginnt (so bleiben Doppelnamen wie "Maroto Rodeiro" in ihrer Spalte).
 */
export function ocrToLines(words) {
  // Reste von Tabellenlinien ("|", "/", "—", "[") sind keine Wörter: weg damit, auch am Wortrand
  const tidy = (t) => (t || '').trim().replace(/^[|/\\[\]_—–=~]+|[|/\\[\]_—–=~]+$/g, '');
  const W = (words || []).filter((w) => w?.bbox && /[A-Za-zÀ-ÿ0-9]/.test(tidy(w.text)) && (w.confidence ?? 100) > 25)
    .map((w) => ({ t: tidy(w.text), x0: w.bbox.x0, x1: w.bbox.x1, yc: (w.bbox.y0 + w.bbox.y1) / 2, h: w.bbox.y1 - w.bbox.y0 }));
  if (!W.length) return [];
  const hs = W.map((w) => w.h).sort((a, b) => a - b), H = hs[hs.length >> 1] || 10;
  const rows = [];
  for (const w of W.slice().sort((a, b) => a.yc - b.yc)) {
    const r = rows.find((x) => Math.abs(x.yc - w.yc) < H * 0.6);
    if (r) { r.w.push(w); r.yc = (r.yc * (r.w.length - 1) + w.yc) / r.w.length; } else rows.push({ yc: w.yc, w: [w] });
  }
  rows.sort((a, b) => a.yc - b.yc);
  for (const r of rows) r.w.sort((a, b) => a.x0 - b.x0);
  // Spaltenanfänge: erstes Wort der Zeile oder Wort nach großer Lücke
  const starts = [];
  for (const r of rows) r.w.forEach((w, i) => { if (i === 0 || w.x0 - r.w[i - 1].x1 > H * 1.2) starts.push(w.x0); });
  starts.sort((a, b) => a - b);
  const anchors = [];
  for (const x of starts) { const a = anchors[anchors.length - 1]; if (a && x - a.x <= H * 1.5) { a.n++; a.sum += x; a.x = a.sum / a.n; } else anchors.push({ x, n: 1, sum: x }); }
  const cols = anchors.filter((a) => a.n >= Math.max(2, rows.length * 0.25)).map((a) => a.x);
  if (cols.length < 2) return rows.map((r) => r.w.map((w) => w.t).join(' '));
  const colOf = (x) => { let k = 0; cols.forEach((c, i) => { if (x >= c - H * 1.5) k = i; }); return k; };
  return rows.map((r) => {
    const cells = cols.map(() => []);
    for (const w of r.w) cells[colOf(w.x0)].push(w.t);
    return cells.map((c) => c.join(' ')).join('\t');
  });
}
