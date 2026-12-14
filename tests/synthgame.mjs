// Künstlicher Spielverlauf für Tests (ohne Video): Ablesungen wie aus dem Scan, mit Wahrscheinlichkeiten je Ziffer.
// Optionen für die Fälle, die im ersten echten Test schiefgingen:
//   warmup: Sekunden Aufwärmen vor dem Spiel; warmupScore: was die Tafel dabei zeigt ([h, a], z. B. Endstand vom Vorspiel)
//   warmupClock: 'stand' (10:00 steht) | 'countdown' (Aufwärm-Uhr läuft ohne Pause herunter, z. B. ab 15:00)
//   outliers: [{ t, h, a }] einzelne falsche Ablesungen (Spielzeit-Sekunden ab Spielbeginn)
//   unreadable: [[von, bis]] Spielzeit-Abschnitte (Sekunden ab Spielbeginn), in denen die Tafel Unsinn zeigt
//   periods: Anzahl Viertel (Standard 4), len: Viertel-Länge in s (600)
export function makeGame(o = {}) {
  let seed = o.seed ?? 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const CH = '0123456789x';
  const enc = (chars, conf) => chars.map((c) => [...CH].map((d) => Math.min(35, Math.round(-Math.log(d === c ? conf : (1 - conf) / 10) / 0.35)).toString(36)).join('')).join('');
  const NOISE = o.noise ?? 0.08;
  const noisy = (txt, p) => txt.split('').map((c) => (rnd() < p ? CH[Math.floor(rnd() * 11)] : c));
  const clockTxt = (c) => `${Math.floor(c / 60)}${String(c % 60).padStart(2, '0')}`.padStart(4, 'x');
  const len = o.len ?? 600, periods = o.periods ?? 4;
  const samples = [], truth = [];
  let t = 0, hs = 0, as = 0, gameT = null;
  const bad = (gt) => gt !== null && (o.unreadable || []).some(([a, b]) => gt >= a && gt < b);
  const push = (shown, extra = {}) => {
    const gt = gameT;
    const out = (o.outliers || []).find((x) => gameT !== null && x.t === gameT);
    let P;
    if (extra.board) {
      P = { h: enc(String(extra.board[0]).padStart(2, 'x').split(''), 0.9), a: enc(String(extra.board[1]).padStart(2, 'x').split(''), 0.9), c: enc(clockTxt(shown).split(''), 0.9), p: enc(['1'], 0.9) };
    } else if (bad(gt)) {
      // Tafel verdeckt/verschoben: die Felder zeigen irgendwas (kein Zusammenhang mit dem Spiel)
      const g = () => CH[Math.floor(rnd() * 11)];
      P = { h: enc([g(), g()], 0.55), a: enc([g(), g()], 0.55), c: enc([g(), g(), g(), g()], 0.55), p: enc([g()], 0.55) };
    } else {
      const H = out ? out.h : hs, A = out ? out.a : as;
      P = {
        h: enc(noisy(String(H).padStart(2, 'x'), NOISE), 0.85), a: enc(noisy(String(A).padStart(2, 'x'), NOISE), 0.85),
        c: enc(noisy(clockTxt(shown), NOISE), 0.85), p: enc([String(extra.q ?? 1)], 0.85),
      };
    }
    samples.push([t, null, null, null, null, P]);
    truth.push({ t, hs, as, gameT: gt, clock: shown, q: extra.q ?? null, warmup: !!extra.warm });
    t++;
    if (gameT !== null) gameT++;
  };
  // Aufwärmen
  const W = o.warmup ?? 0;
  for (let i = 0; i < W; i++) {
    const shown = o.warmupClock === 'countdown' ? Math.max(0, (o.warmupFrom ?? 900) - i) : len;
    push(shown, { board: o.warmupScore || [0, 0], warm: true });
  }
  const start = t;
  gameT = 0;
  for (let q = 1; q <= periods; q++) {
    let c = len;
    for (let i = 0; i < 8; i++) push(c, { q });                       // Uhr steht vor dem Sprungball
    while (c > 0) {
      if (rnd() < 0.05) { const n = 4 + Math.floor(rnd() * 12); for (let i = 0; i < n; i++) push(c, { q }); }
      c--;
      if (rnd() < 0.035) { if (rnd() < 0.5) hs += [1, 2, 2, 3][Math.floor(rnd() * 4)]; else as += [1, 2, 2, 3][Math.floor(rnd() * 4)]; }
      push(c, { q });
    }
    if (q < periods) for (let i = 0; i < 90; i++) push(0, { q });
  }
  return { samples, truth, start, end: t };
}
