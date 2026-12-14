// Vorgaben fuer die Auswertung der Tafel aus dem Spielbericht / Play-by-Play eines Spiels.
// Heim/Gast: Im Bericht ist Team A die linke Zahl im Stand; report_swap = Team A ist der Gast.

export function scoreOpts(game) {
  // Spielbeginn (aus der Einrichtung, Uhr laeuft von der vollen Viertel-Laenge an) und gescannter Bereich:
  // fuer den Verlauf (Anfang) und die Meldung unlesbarer/nicht gescannter Abschnitte
  const base = {};
  const sb = game?.calibration?.spielbeginn;
  if (Number.isFinite(sb?.t)) base.beginn = sb.t;
  if (Number.isFinite(game?.scan?.from)) base.von = game.scan.from;
  if (Number.isFinite(game?.scan?.to)) base.bis = game.scan.to;
  if (Number.isFinite(game?.scan?.step)) base.schritt = game.scan.step;
  const r = game?.report;
  if (!r?.teams) return base;
  const [h, a] = game.report_swap ? ['B', 'A'] : ['A', 'B'];
  const made = (tk) => (r.teams[tk]?.events || []).filter((e) => !e.missed && Number.isFinite(e.stand));
  const opts = { ...base };
  const sh = made(h).map((e) => e.stand), sa = made(a).map((e) => e.stand);
  if (sh.length && sa.length) { opts.allowedHome = sh; opts.allowedAway = sa; }
  const timed = (tk) => made(tk).filter((e) => e.sec !== null && e.sec !== undefined && e.viertel);
  if (timed(h).length && timed(a).length) { opts.pbpHome = timed(h); opts.pbpAway = timed(a); }
  return opts;
}
