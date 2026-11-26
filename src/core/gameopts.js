// Vorgaben fuer die Auswertung der Tafel aus dem Spielbericht / Play-by-Play eines Spiels.
// Heim/Gast: Im Bericht ist Team A die linke Zahl im Stand; report_swap = Team A ist der Gast.

export function scoreOpts(game) {
  const r = game?.report;
  if (!r?.teams) return {};
  const [h, a] = game.report_swap ? ['B', 'A'] : ['A', 'B'];
  const made = (tk) => (r.teams[tk]?.events || []).filter((e) => !e.missed && Number.isFinite(e.stand));
  const opts = {};
  const sh = made(h).map((e) => e.stand), sa = made(a).map((e) => e.stand);
  if (sh.length && sa.length) { opts.allowedHome = sh; opts.allowedAway = sa; }
  const timed = (tk) => made(tk).filter((e) => e.sec !== null && e.sec !== undefined && e.viertel);
  if (timed(h).length && timed(a).length) { opts.pbpHome = timed(h); opts.pbpAway = timed(a); }
  return opts;
}
