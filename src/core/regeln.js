// Spielregeln, die die Tafel-Erkennung fest kennt (ohne Bildschirm, mit node testbar).
// Standard: 4 Viertel à 10 Minuten. Die Uhr läuft von 10:00 auf 0:00 herunter und springt zum nächsten Viertel
// wieder auf 10:00. Punkte steigen nur. Teamfouls zeigen 0–5 und springen zu jedem Viertel auf 0 zurück.
// Das Viertel zeigt 1–4 und wird nie kleiner.

export const REGELN = {
  viertel: 4,           // Anzahl Viertel
  viertelSek: 600,      // Länge eines Viertels in Sekunden (10:00)
  foulsMax: 5,          // Teamfouls: die Tafel zeigt höchstens 5
  punkteMax: 199,
};

/** Ziffern, die ein einstelliges Feld laut Regeln zeigen kann (alles andere ist eine Fehllesung). */
export const ERLAUBT = { period: '1234', foulsHome: '012345', foulsAway: '012345' };

/**
 * Eine zeitlich sortierte Folge von Ablesungen eines Felds gegen die Regeln prüfen.
 * werte: Zahlen (Punkte, Fouls, Viertel; Uhr in Sekunden) oder null (nicht gelesen).
 * Rückgabe { n, gelesen, verstoesse, text } – text = kurzer Hinweis für die Oberfläche ('' = alles in Ordnung).
 */
export function pruefeFeld(key, werte) {
  const n = werte.length;
  const gelesen = werte.filter((v) => v !== null && v !== undefined).length;
  let verstoesse = 0, text = '';
  const v = werte.filter((x) => x !== null && x !== undefined);
  // Längste nicht fallende Teilfolge: ein einzelner Ausreißer nach oben würde sonst alle späteren Werte „fallen“ lassen.
  const steigend = (arr) => {
    const tails = [];
    for (const x of arr) {
      let lo = 0, hi = tails.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (tails[m] <= x) lo = m + 1; else hi = m; }
      tails[lo] = x;
    }
    return tails.length;
  };
  const mal = (k) => `${k} ${k === 1 ? 'Stelle' : 'Stellen'}`;
  if (key === 'home' || key === 'away') {
    const ok = v.filter((x) => x <= REGELN.punkteMax);
    verstoesse = v.length - steigend(ok);
    if (verstoesse) text = `Punkte fallen an ${mal(verstoesse)}`;
  } else if (key === 'clock') {
    verstoesse = v.filter((x) => x > REGELN.viertelSek).length;
    if (verstoesse) text = `Uhr über 10:00 an ${mal(verstoesse)}`;
  } else if (key === 'period') {
    const ok = v.filter((x) => x >= 1 && x <= REGELN.viertel);
    verstoesse = v.length - steigend(ok);
    if (verstoesse) text = `Viertel nicht 1–4 oder rückwärts an ${mal(verstoesse)}`;
  } else if (key === 'foulsHome' || key === 'foulsAway') {
    verstoesse = v.filter((x) => x > REGELN.foulsMax).length;
    if (verstoesse) text = `Fouls über 5 an ${mal(verstoesse)}`;
  }
  return { n, gelesen, verstoesse, text };
}

/** Anteil der Ablesungen, die gelesen wurden und zu den Regeln passen (0..1). */
export function regelTreue(key, werte) {
  const p = pruefeFeld(key, werte);
  return p.n ? Math.max(0, p.gelesen - p.verstoesse) / p.n : 0;
}
