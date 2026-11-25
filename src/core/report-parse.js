// Liest einen TeamSL-Spielbericht (FIBA-Bogen) aus einer Wortliste mit Positionen.
// Portierung von spielbericht.py aus dem Skill "spielbericht-teamsl",
// erweitert um die Liste aller Koerbe in Reihenfolge (fuer den Video-Abgleich).
//
// Wort: { t: Text, x0, x1, y (Oberkante, von oben gemessen), cx, h (Hoehe) }

const ZELLE = /^(\d+|-)$/;
const MMB_NR = /^\((\d+)\)$/;
const isDigits = (s) => /^\d+$/.test(s);

/** Woerter zu Zeilen gruppieren (nach y). */
export function zeilen(ws, tol = 5.0) {
  const sorted = [...ws].sort((a, b) => a.y - b.y || a.x0 - b.x0);
  const out = [];
  let cur = [], y0 = null;
  for (const w of sorted) {
    if (y0 === null || w.y - y0 > tol) {
      if (cur.length) out.push(cur);
      cur = []; y0 = w.y;
    }
    cur.push(w);
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Schwelle fuer "grosse" Schrift (Viertel- und Endstand-Kaesten). */
export function estimateGross(ws) {
  const hs = ws.filter((w) => isDigits(w.t)).map((w) => w.h).sort((a, b) => a - b);
  if (!hs.length) return 15;
  const median = hs[Math.floor(hs.length / 2)];
  return median * 1.6;
}

// ---- Laufendes Ergebnis --------------------------------------------------

function raster(ws, G) {
  const kopfW = ws.filter((w) => ['A', 'M', 'B'].includes(w.t) && w.h < G);
  const lines = zeilen(kopfW);
  if (!lines.length) throw new Error('A|M|B-Kopfzeile des Laufenden Ergebnisses nicht gefunden');
  const kopf = lines.reduce((a, b) => (b.length > a.length ? b : a));
  const m = kopf.filter((w) => w.t === 'M').map((w) => w.cx).sort((a, b) => a - b);
  if (m.length < 2) throw new Error('A|M|B-Kopfzeile des Laufenden Ergebnisses nicht gefunden');
  const breite = (m[m.length - 1] - m[0]) / (m.length - 1);
  const spalte = breite / 5;   // A-Nr | A-Stand | Minute | B-Nr | B-Stand
  return { links: m[0] - 2.5 * spalte, spalte, n: m.length, ykopf: Math.max(...kopf.map((w) => w.y + w.h)) };
}

function laufendesErgebnis(ws, G) {
  const r = raster(ws, G);
  const sel = ws.filter((w) => w.y > r.ykopf && w.h < G && ZELLE.test(w.t)
    && (w.cx - r.links) / r.spalte >= 0 && (w.cx - r.links) / r.spalte < 5 * r.n);
  const reihen = zeilen(sel).map((zl) => {
    const z = {};
    for (const w of zl) z[Math.floor((w.cx - r.links) / r.spalte)] = w.t;
    return z;
  });
  return { reihen, n: r.n, links: r.links };
}

/** team 0 = Heim/A (Spalten 0/1), 1 = Gast/B (Spalten 3/4). */
function auswerten(reihen, n, team) {
  const [pcol, scol] = team === 0 ? [0, 1] : [3, 4];
  let stand = 0, letzteNr = null;
  const stats = {}, viertel = {}, warn = [], events = [];
  const st = (nr) => (stats[nr] ??= { pkt: 0, fw_v: 0, fw_t: 0, zweier: 0, dreier: 0 });
  for (let b = 0; b < n; b++) {
    for (const z of reihen) {
      const nr = z[b * 5 + pcol], val = z[b * 5 + scol];
      if (val === undefined) continue;
      if (nr) letzteNr = nr;
      if (letzteNr === null) {
        warn.push(`Eintrag ohne Trikotnummer (Viertel ${b + 1}, Wert ${val})`);
        continue;
      }
      const minute = z[b * 5 + 2] !== undefined && isDigits(z[b * 5 + 2]) ? parseInt(z[b * 5 + 2], 10) : null;
      if (val === '-') {                       // Freiwurf daneben
        st(letzteNr).fw_v++;
        events.push({ nr: letzteNr, viertel: b + 1, minute, pts: 0, stand, missed: true });
        continue;
      }
      const sprung = parseInt(val, 10) - stand;
      if (![1, 2, 3].includes(sprung)) continue; // kein Korb: Stand nicht fortschreiben
      stand = parseInt(val, 10);
      viertel[b + 1] = (viertel[b + 1] || 0) + sprung;
      const s = st(letzteNr);
      s.pkt += sprung;
      if (sprung === 1) { s.fw_v++; s.fw_t++; } else if (sprung === 2) s.zweier++; else s.dreier++;
      events.push({ nr: letzteNr, viertel: b + 1, minute, pts: sprung, stand, missed: false });
    }
  }
  return { stats, viertel, stand, warn, events };
}

// ---- Mannschaftsbloecke ---------------------------------------------------

function foulspalten(ws, kopfY, rechts) {
  const anker = ws.find((w) => w.t === 'Fouls' && w.y > kopfY - 8 && w.y < kopfY + 12);
  if (!anker) return null;
  const kand = ws.filter((w) => w.t.length === 1 && '12345'.includes(w.t) && w.cx < rechts
    && w.y > anker.y && w.y < anker.y + 20).map((w) => w.cx);
  const kopf = kand.sort((a, b) => Math.abs(a - anker.cx) - Math.abs(b - anker.cx)).slice(0, 5).sort((a, b) => a - b);
  if (kopf.length < 5) return null;
  const schritt = (kopf[4] - kopf[0]) / 4;
  return [0, 1, 2, 3, 4, 5].map((i) => kopf[0] - schritt / 2 + i * schritt);
}

function kader(ws, rechts) {
  const koepfe = ws.filter((w) => w.t === 'MMB').map((w) => w.y).sort((a, b) => a - b);
  const nrCands = ws.filter((w) => w.t === 'Nr.' && w.x0 > 100).map((w) => w.x0);
  const nrX = nrCands.length ? Math.min(...nrCands) : 118.0;
  const grenzen = koepfe.map((y) => foulspalten(ws, y, rechts));
  const out = { A: [], B: [] };
  for (const zl of zeilen(ws)) {
    const mmb = zl.find((w) => MMB_NR.test(w.t));
    if (!mmb || mmb.x0 > nrX) continue;
    const nr = zl.find((w) => w.x0 > nrX - 6 && w.x0 < nrX + 14 && isDigits(w.t));
    if (!nr) continue;
    const vor = koepfe.map((y, k) => (y < mmb.y ? k : -1)).filter((k) => k >= 0);
    if (!vor.length) continue;
    const i = Math.max(...vor);
    const gr = grenzen[i];
    const name = zl.filter((w) => w.x0 > mmb.x1 && w.x0 < nrX - 4).map((w) => w.t).join(' ');
    const fouls = new Set();
    if (gr) {
      for (const w of zl) {
        if (w.x0 >= gr[0] && w.x0 < gr[5]) fouls.add(gr.slice(1, 5).filter((g) => w.x0 >= g).length);
      }
    }
    out[i === 0 ? 'A' : 'B'].push({
      nr: nr.t,
      name: name.replace(' (CAP)', '').replace(/,$/, ''),
      mmb: mmb.t.match(MMB_NR)[1],
      fouls: fouls.size,
    });
  }
  return out;
}

// ---- Amtliche Staende aus den Ergebniskaesten ----------------------------

function amtlich(ws, G) {
  const gross = ws.filter((w) => w.h >= G && w.h < G * 1.34 && isDigits(w.t));
  const bander = zeilen(gross).map((z) => [...z].sort((a, b) => a.x0 - b.x0));
  if (bander.length < 4) return null;
  const zahlen = (band, zusammen) => {
    if (zusammen) return [parseInt(band.map((w) => w.t).join(''), 10)];
    const werte = [];
    let cur = [band[0]];
    for (const w of band.slice(1)) {
      if (w.x0 - cur[cur.length - 1].x1 < 20) cur.push(w); else { werte.push(cur); cur = [w]; }
    }
    werte.push(cur);
    return werte.map((g) => parseInt(g.map((x) => x.t).join(''), 10));
  };
  return {
    viertel_a: zahlen(bander[0], false), viertel_b: zahlen(bander[1], false),
    end_a: zahlen(bander[bander.length - 2], true)[0], end_b: zahlen(bander[bander.length - 1], true)[0],
  };
}

// ---- Kopf -----------------------------------------------------------------

function kopfdaten(ws) {
  const band = (y0, y1, x0, x1) => ws.filter((w) => w.y >= y0 && w.y <= y1 && w.x0 >= x0 && w.x0 < x1)
    .sort((a, b) => a.x0 - b.x0).map((w) => w.t).join(' ');
  const nach = (label, breite = 120) => {
    const w = ws.find((x) => x.t === label);
    return w ? band(w.y - 3, w.y + 3, w.x1 + 2, w.x1 + breite) : '';
  };
  return {
    team_a: band(41, 53, 55, 300), team_b: band(41, 53, 350, 596),
    spielklasse: nach('Spielklasse'), datum: nach('Datum', 45), zeit: nach('Zeit', 45),
    ort: nach('Ort', 60), spiel_nr: nach('Spiel-Nr.', 40),
  };
}

// ---- Zusammenbauen --------------------------------------------------------

/**
 * Wertet die Woerter der ersten Berichtsseite aus.
 * Rueckgabe: { kopf, amtlich, teams: { A: {...}, B: {...} }, probleme }
 * Jedes Team: spieler (Kader mit Statistik), viertel, endstand, events (jeder Korb in Reihenfolge).
 */
export function parseReport(ws, { gross } = {}) {
  const G = gross ?? estimateGross(ws);
  const { reihen, n, links } = laufendesErgebnis(ws, G);
  const kad = kader(ws, links);
  const res = { kopf: kopfdaten(ws), amtlich: amtlich(ws, G), teams: {} };
  [[0, 'A'], [1, 'B']].forEach(([ti, tk]) => {
    const { stats, viertel, stand, warn, events } = auswerten(reihen, n, ti);
    const spieler = [];
    for (const p of kad[tk]) {
      const s = stats[p.nr] || { pkt: 0, fw_v: 0, fw_t: 0, zweier: 0, dreier: 0 };
      delete stats[p.nr];
      spieler.push({ ...p, ...s });
    }
    for (const [nr, s] of Object.entries(stats)) {
      warn.push(`Trikotnummer ${nr} punktet, steht aber nicht im Kader`);
      spieler.push({ nr, name: '?', mmb: '', fouls: 0, ...s });
    }
    spieler.sort((a, b) => parseInt(a.nr, 10) - parseInt(b.nr, 10));
    const names = Object.fromEntries(spieler.map((p) => [p.nr, p.name]));
    res.teams[tk] = {
      spieler, viertel, endstand: stand,
      summe_spieler: spieler.reduce((a, p) => a + p.pkt, 0),
      warnungen: warn,
      events: events.map((e) => ({ ...e, name: names[e.nr] || '' })),
    };
  });
  res.probleme = pruefe(res);
  return res;
}

/** Eigenprobe (Spieler = Viertel = Endstand) plus Abgleich mit den gedruckten Kaesten. */
export function pruefe(res) {
  const p = [], amt = res.amtlich;
  for (const [tk, t] of Object.entries(res.teams)) {
    const vs = Object.values(t.viertel).reduce((a, b) => a + b, 0);
    if (!(t.summe_spieler === t.endstand && t.endstand === vs)) {
      p.push(`Team ${tk}: Spieler ${t.summe_spieler}, Viertel ${vs}, Endstand ${t.endstand}`);
    }
    for (const s of t.spieler) {
      if (s.pkt !== s.fw_t + 2 * s.zweier + 3 * s.dreier) p.push(`Team ${tk} Nr. ${s.nr}: Punkte passen nicht zu den Wuerfen`);
    }
    p.push(...t.warnungen);
    if (amt) {
      const sollV = amt[`viertel_${tk.toLowerCase()}`], sollE = amt[`end_${tk.toLowerCase()}`];
      const istV = Object.values(t.viertel);
      if (JSON.stringify(istV) !== JSON.stringify(sollV.slice(0, istV.length))) p.push(`Team ${tk}: Viertel ${istV} weichen vom Bogen ${sollV} ab`);
      if (t.endstand !== sollE) p.push(`Team ${tk}: Endstand ${t.endstand} weicht vom Bogen ${sollE} ab`);
    }
  }
  if (!amt) p.push('Hinweis: Ergebniskaesten nicht lesbar, nur Eigenprobe moeglich');
  return p;
}
