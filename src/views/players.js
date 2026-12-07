// Spieler (#/spieler) und Spieler-Dashboard (#/spieler/<name>) wie im Design-Template:
// Kopf mit Nummer, Zeitraum (Saison/Letztes Spiel) und Ansicht (Würfe/Heatmap), 7 Kennzahlen, Wurfkarte,
// Zonen im Vergleich zum Team, Punkte pro Spiel, Woher die Punkte kommen, Spielerkarte als Bild – darunter das Wurftraining.
import { h, clear, toast, fmtDate } from '../ui/dom.js';
import { shell } from './topbar.js';
import { loadTeamData, de, pctTxt, sign } from './teamdata.js';
import { shotCourt, miniCourt, heatOp } from './court.js';
import { playerSeason, ZONES, zoneCounts, distribution } from '../core/gamestats.js';
import { trainingSummary, trainingHref } from './einzel.js';
import { emptyState, playerKey, playerHref } from './games.js';
import { initials } from '../core/club.js';

const seg = (items, cur, onPick, label) => h('div', { class: 'seg', role: 'group', 'aria-label': label },
  ...items.map(([v, l]) => h('button', { type: 'button', 'aria-pressed': String(cur === v), onClick: () => onPick(v) }, l)));

export async function renderPlayers(root, session) {
  const page = shell(root, session, 'spieler');
  let D;
  try { D = await loadTeamData(); } catch (err) { toast(err.message, 'err'); return {}; }
  const roster = (D.team?.players || []).slice().sort((a, b) => (a.nr ?? 999) - (b.nr ?? 999));
  const card = (p) => {
    const s = playerSeason(D.stats, p.nr, p.name);
    return h('a', { class: 'card pl-card', href: playerHref(p.name) },
      h('span', { class: 'pl-big' }, p.nr ?? '–'),
      h('div', { style: { flex: 1, minWidth: 0 } }, h('div', { class: 'b' }, p.name), h('div', { class: 'small muted' }, [p.pos, p.jahrgang ? `Jg. ${p.jahrgang}` : null].filter(Boolean).join(' · ') || ' ')),
      h('div', { class: 'pl-card-v' }, h('div', { class: 'num b' }, s.tot.n ? de(s.tot.pts / s.tot.n, 1) : '–'), h('div', { class: 'small muted' }, s.tot.n ? `Pkt Ø · ${s.tot.n} Sp.` : 'noch kein Spiel')));
  };
  page.append(
    h('section', { class: 'dash-head' },
      h('div', {}, h('div', { class: 'dash-eyebrow muted' }, D.team ? `${D.team.name} · Kader mit fester Nummer` : 'Spieler'), h('h1', {}, 'Spieler')),
      h('div', { class: 'row' }, h('a', { class: 'btn', href: '#/verein?tab=teams' }, '+ Spieler / Kader'))),
    roster.length ? h('div', { class: 'pl-grid' }, ...roster.map(card))
      : emptyState('👥', 'Noch kein Kader', 'Leg unter „Verein“ eine Mannschaft an – den Kader erstellt die App aus Spielbericht, Foto oder Liste.', h('a', { class: 'btn primary', href: '#/verein?tab=teams' }, 'Kader anlegen')));
  return {};
}

export async function renderPlayerPage(root, session, rawName) {
  const page = shell(root, session, 'spieler');
  const name0 = decodeURIComponent(rawName || '').trim() || 'Ich';
  let D;
  try { D = await loadTeamData(); } catch (err) { toast(err.message, 'err'); return {}; }
  let team = D.team, rp = team?.players?.find((p) => playerKey(p.name) === playerKey(name0));
  if (!rp) { for (const t of D.teams) { const x = (t.players || []).find((p) => playerKey(p.name) === playerKey(name0)); if (x) { team = t; rp = x; break; } } }
  const name = rp?.name || name0;
  const nr = rp?.nr ?? null;
  const season = rp ? playerSeason(D.stats, nr, name) : { games: [], tot: { n: 0 } };
  const tb = trainingSummary(D.games, name);
  const S = { scope: 'season', mode: 'shots' };
  const host = h('div', { class: 'dash' });
  page.append(host);
  const teamShots = D.stats.flatMap((s) => s.shots);
  const teamZ = zoneCounts(teamShots);

  function render() {
    clear(host);
    const G = season.games, n = G.length, last = G[n - 1];
    const lastScope = S.scope === 'last' && last;
    const shots = lastScope ? last.shots : G.flatMap((g) => g.shots);
    const misses = lastScope ? last.misses : G.some((g) => g.misses);
    const head = h('section', { class: 'dash-head' },
      h('div', { class: 'row', style: { gap: '18px', flexWrap: 'nowrap', minWidth: 0 } },
        h('span', { class: 'pl-hero' }, nr ?? initials(name, 2)),
        h('div', { style: { minWidth: 0 } },
          h('div', { class: 'dash-eyebrow' }, h('a', { href: '#/' }, 'Team-Dashboard'), h('span', {}, '/'), h('a', { href: '#/spieler' }, 'Spieler')),
          h('h1', {}, name),
          h('div', { class: 'row', style: { gap: '8px', marginTop: '8px' } }, ...[rp?.pos, team?.name, `${n} ${n === 1 ? 'Spiel' : 'Spiele'}`].filter(Boolean).map((x) => h('span', { class: 'chip' }, x))))),
      n ? h('div', { class: 'row' },
        seg([['season', 'Saison'], ['last', 'Letztes Spiel']], S.scope, (v) => { S.scope = v; render(); }, 'Zeitraum wählen'),
        h('button', { type: 'button', class: 'btn', onClick: () => openCard() }, 'Spielerkarte')) : null);
    host.append(head);

    if (!n) {
      host.append(h('section', { class: 'card' }, h('h2', {}, 'Noch keine Spielstatistik'),
        h('p', { class: 'muted small' }, rp ? `Sobald ein Spiel von ${team?.name || 'der Mannschaft'} ausgewertet ist, erscheinen hier Punkte, Würfe und die Wurfkarte von #${nr}.` : 'Dieser Spieler steht in keinem Kader. Unter „Verein“ mit fester Nummer anlegen, dann werden Spielberichte und Videos automatisch zugeordnet.')));
    } else {
      const T = season.tot;
      const sum = (k) => G.reduce((t, g) => t + (g[k] || 0), 0);
      const known = (k) => G.filter((g) => g[k] !== null && g[k] !== undefined);
      const fgm = lastScope ? last.fgm : sum('fgm'), fga = lastScope ? last.fga : (known('fga').length ? known('fga').reduce((t, g) => t + g.fga, 0) : null);
      const fgmK = lastScope ? last.fgm : known('fga').reduce((t, g) => t + g.fgm, 0);
      const p3m = lastScope ? last.p3m : sum('p3m'), p3a = lastScope ? last.p3a : (known('p3a').length ? known('p3a').reduce((t, g) => t + g.p3a, 0) : null);
      const p3mK = lastScope ? last.p3m : known('p3a').reduce((t, g) => t + g.p3m, 0);
      const ftm = lastScope ? last.ftm : T.ftm, fta = lastScope ? last.fta : T.fta;
      const ext = G.filter((g) => g.extended), subs = G.filter((g) => g.subs);
      const avg = (k, L = G) => (L.length ? L.reduce((t, g) => t + (g[k] || 0), 0) / L.length : null);
      const kpis = lastScope ? [
        ['Punkte', String(last.pts), `Ø ${de(avg('pts'))}`],
        ['Rebounds', last.extended ? String(last.reb) : '–', ext.length ? `Ø ${de(avg('reb', ext))}` : 'nicht erfasst'],
        ['Assists', last.extended ? String(last.ast) : '–', ext.length ? `Ø ${de(avg('ast', ext))}` : 'nicht erfasst'],
        ['Feldwürfe', fga !== null ? pctTxt(fgm, fga) : String(fgm), fga !== null ? `${fgm}/${fga}` : 'Treffer'],
        ['Dreier', p3a !== null ? pctTxt(p3m, p3a) : String(p3m), p3a !== null ? `${p3m}/${p3a}` : 'Treffer'],
        ['Freiwürfe', pctTxt(ftm, fta), `${ftm}/${fta}`],
        ['+/–', last.subs ? sign(last.pm) : '–', last.sec ? `${Math.round(last.sec / 60)} Minuten` : 'ohne Wechsel'],
      ] : [
        ['Punkte Ø', de(T.pts / n), `zuletzt ${last.pts}`],
        ['Rebounds Ø', ext.length ? de(avg('reb', ext)) : '–', ext.length ? `zuletzt ${ext[ext.length - 1].reb}` : 'nicht erfasst'],
        ['Assists Ø', ext.length ? de(avg('ast', ext)) : '–', ext.length ? `zuletzt ${ext[ext.length - 1].ast}` : 'nicht erfasst'],
        ['Feldwürfe', fga !== null ? pctTxt(fgmK, fga, true) : String(fgm), fga !== null ? `${fgmK}/${fga}` : 'Treffer'],
        ['Dreier', p3a !== null ? pctTxt(p3mK, p3a, true) : String(p3m), p3a !== null ? `${p3mK}/${p3a}` : 'Treffer'],
        ['Freiwürfe', pctTxt(ftm, fta, true), `${ftm}/${fta}`],
        ['+/– Ø', subs.length ? sign(avg('pm', subs), 1) : '–', subs.length ? `${de(avg('sec', subs) / 60)} Min Ø` : 'ohne Wechsel'],
      ];
      host.append(h('section', { class: 'kpi-row' }, ...kpis.map(([l, v, s], i) => h('div', { class: 'card kpi-tile' }, h('div', { class: 'small muted' }, l), h('div', { class: `kv num ${i === 6 ? 'hl' : ''}` }, v), h('div', { class: 'small muted num' }, s)))));

      // Wurfkarte + Zonen
      const sm = shots.filter((s) => s.made).length;
      const scopeLabel = lastScope ? 'Letztes Spiel' : 'Saison';
      const placed = shots.filter((s) => s.x !== null);
      const zs = zoneCounts(placed);
      const zoneRows = ZONES.map((z) => {
        const s = zs[z.id], tz = teamZ[z.id];
        const p = s.a ? s.m / s.a : null, tp = tz.a ? tz.m / tz.a : null;
        const d = p !== null && tp !== null ? Math.round((p - tp) * 100) : null;
        return h('div', { class: 'zr' }, h('span', { class: 'zr-n' }, h('i', { style: { opacity: heatOp(s).toFixed(2) } }), z.name), h('span', { class: 'num muted' }, `${s.m}/${s.a}`), h('span', { class: 'num b' }, p === null ? '–' : `${Math.round(p * 100)} %`),
          h('span', { class: `num b ${d !== null && d >= 0 ? '' : 'muted'}` }, d === null ? '–' : d > 0 ? `+${d}` : d < 0 ? `−${Math.abs(d)}` : '±0'));
      });
      host.append(h('section', { class: 'dash-row p1' },
        h('div', { class: 'card parkett' },
          h('div', { class: 'row', style: { justifyContent: 'space-between', alignItems: 'flex-start' } },
            h('div', {}, h('h2', {}, `Wurfkarte · ${scopeLabel}`), h('div', { class: 'small muted num' }, misses ? `${shots.length} Würfe · ${sm} Treffer · ${pctTxt(sm, shots.length)}` : `${sm} Treffer · Fehlwürfe nicht erfasst`)),
            seg([['shots', 'Würfe'], ['heat', 'Heatmap']], S.mode, (v) => { S.mode = v; render(); }, 'Ansicht wählen')),
          shotCourt(shots, { heat: S.mode === 'heat' }),
          S.mode === 'heat' ? h('div', { class: 'legend small muted' }, 'kalt', h('span', { class: 'heat-bar' }), 'heiß') : h('div', { class: 'legend small muted' }, h('span', {}, h('i', { class: 'lg-dot made' }), 'Treffer'), h('span', {}, h('i', { class: 'lg-dot miss' }), 'Fehlwurf')),
          placed.length < shots.length ? h('div', { class: 'small muted' }, `${shots.length - placed.length} Würfe ohne Ort – in der Übersicht des Spiels unter „Wurforte eintragen“ nachtragen.`) : null),
        h('div', { class: 'card zones-card' }, h('h2', {}, 'Zonen im Vergleich'), h('div', { class: 'small muted' }, `${scopeLabel} · Quote gegenüber Team-Schnitt`),
          h('div', { class: 'zr zr-h small dim' }, h('span', { class: 'zr-n' }, 'Zone'), h('span', {}, 'Würfe'), h('span', {}, 'Quote'), h('span', {}, 'vs. Team')),
          ...zoneRows, h('div', { class: 'small dim', style: { marginTop: 'auto', paddingTop: '12px' } }, `Team-Schnitt: alle Würfe von ${team?.name || 'der Mannschaft'} in dieser Zone, Saison`))));

      // Punkte pro Spiel, Woher die Punkte, Spielerkarte
      const gmax = Math.max(1, ...G.map((g) => g.pts));
      const ppg = T.pts / n;
      const maxIdx = G.findIndex((g) => g.pts === gmax);
      const ppgCard = h('div', { class: 'card' }, h('h2', {}, 'Punkte pro Spiel'), h('div', { class: 'small muted' }, `Saison · Linie = Schnitt ${de(ppg)}`),
        h('div', { class: 'ppg-bars' }, h('div', { class: 'ppg-avg', style: { bottom: `${((ppg / gmax) * 80).toFixed(1)}%` } }),
          ...G.slice(-12).map((g, i, arr) => { const on = lastScope ? i === arr.length - 1 : g === G[maxIdx]; return h('a', { href: `#/uebersicht/${g.id}`, title: `${fmtDate(g.datum) || ''} vs ${g.gegner}` }, h('span', { class: 'small num b' }, String(g.pts)), h('div', { class: on ? 'on' : '', style: { height: `${((g.pts / gmax) * 80).toFixed(1)}%` } })); })),
        h('div', { class: 'ppg-lbls small dim' }, ...G.slice(-12).map((g, i, arr) => h('span', {}, `Sp. ${n - arr.length + i + 1}`))));
      const d = distribution(shots);
      const ptsOf = (L) => L.filter((s) => s.made).reduce((t, s) => t + s.pts, 0);
      const parts = (placed.length ? [['Zone', ptsOf(d.in), '#ECEDEF'], ['Mitteldistanz', ptsOf(d.mid), '#A9ADB5'], ['Dreier', ptsOf(d.three), '#666B75']] : [['Zweier', ptsOf(d.two) + ptsOf(d.in) + ptsOf(d.mid), '#ECEDEF'], ['Dreier', ptsOf(d.three), '#666B75']])
        .concat(placed.length && d.two.length ? [['Zweier ohne Ort', ptsOf(d.two), '#8D95A3']] : []).concat([['Freiwürfe', ftm, '#34373E']]);
      const srcTotal = parts.reduce((t, p) => t + p[1], 0);
      const srcCard = h('div', { class: 'card' }, h('h2', {}, 'Woher die Punkte kommen'), h('div', { class: 'small muted' }, `${scopeLabel} · ${srcTotal} Punkte`),
        h('div', { class: 'src-bar' }, ...parts.map(([, p, c]) => h('span', { style: { width: `${srcTotal ? (p / srcTotal) * 100 : 0}%`, background: c } }))),
        h('div', { class: 'src-list' }, ...parts.map(([l, p, c]) => h('div', {}, h('span', { class: 'sw', style: { background: c } }), h('span', { style: { flex: 1 } }, l), h('span', { class: 'muted num' }, `${p} Pkt`), h('span', { class: 'num b', style: { width: '44px', textAlign: 'right' } }, srcTotal ? `${Math.round((p / srcTotal) * 100)} %` : '0 %')))));
      const allShots = G.flatMap((g) => g.shots);
      const a3 = allShots.filter((s) => s.pts === 3), a3m = a3.filter((s) => s.made).length;
      const seasonLabel = team?.saison || D.club?.saison || '';
      const cardData = { nr: nr ?? initials(name, 2), name, team: team?.name || '', pos: rp?.pos || '', season: seasonLabel,
        ppg: de(ppg), rpg: ext.length ? de(avg('reb', ext)) : '–', apg: ext.length ? de(avg('ast', ext)) : '–',
        fg: fga !== null && !lastScope ? pctTxt(fgmK, fga) : (T.fga ? pctTxt(T.fgmKnown, T.fga) : '–'), three: T.p3a ? pctTxt(T.p3mKnown, T.p3a) : `${a3m}`, ft: pctTxt(T.ftm, T.fta), shots: allShots };
      cardRef = cardData;
      const pc = h('div', { class: 'pcard-wrap' },
        h('div', { class: 'pcard' },
          h('div', { class: 'pc-top' }, h('span', {}, 'PROSTATS'), h('span', {}, seasonLabel ? `SAISON ${seasonLabel}` : 'SAISON')),
          h('div', { class: 'pc-id' }, h('span', { class: 'pc-nr' }, String(cardData.nr)), h('div', {}, h('div', { class: 'b' }, name), h('div', { class: 'small muted' }, [cardData.team, cardData.pos].filter(Boolean).join(' · ')))),
          h('div', { class: 'pc-stats' }, ...[[cardData.ppg, 'Punkte'], [cardData.rpg, 'Rebounds'], [cardData.apg, 'Assists']].map(([v, l]) => h('div', {}, h('div', { class: 'pc-v' }, v), h('div', { class: 'small muted' }, l)))),
          h('div', { class: 'pc-court', html: miniCourt(allShots) }),
          h('div', { class: 'pc-foot num' }, h('span', {}, `FG ${cardData.fg}`), h('span', {}, `Dreier ${cardData.three}`), h('span', {}, `FW ${cardData.ft}`))),
        h('button', { type: 'button', class: 'btn primary', onClick: () => shareCard(cardData) }, 'Als Bild teilen'),
        h('div', { class: 'small dim', style: { textAlign: 'center' } }, 'PNG · 1080 × 1350 · für Instagram'));
      cardEl = pc;
      host.append(h('section', { class: 'dash-row p2' }, ppgCard, srcCard));
    }
    // Wurftraining gehört zum Bereich Einzelspieler – hier nur ein Hinweis mit Link
    host.append(h('a', { class: 'card ez-link', href: trainingHref(name) },
      h('span', { class: 'pl-big' }, '🏀'),
      h('div', { style: { flex: 1 } }, h('div', { class: 'b' }, 'Wurftraining'), h('div', { class: 'small muted' }, tb.count ? `${tb.count} ${tb.count === 1 ? 'Training' : 'Trainings'} · ${tb.att ? `${Math.round((100 * tb.made) / tb.att)} % (${tb.made}/${tb.att})` : 'noch keine Würfe'}` : 'Noch kein Training – im Bereich Einzelspieler starten')),
      h('span', { class: 'small muted' }, tb.count ? 'Entwicklung ›' : 'Starten ›')));
  }
  let cardRef = null, cardEl = null;
  function openCard() {
    if (!cardEl) return;
    const wrap = h('div', { class: 'modal-wrap', onClick: (e) => { if (e.target === wrap) wrap.remove(); } },
      h('div', { class: 'modal card' }, h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h2', {}, 'Spielerkarte'), h('button', { class: 'btn sm ghost', onClick: () => wrap.remove() }, 'Schließen')), cardEl));
    document.body.append(wrap);
  }
  render();
  void cardRef;
  return { destroy() { document.querySelector('.modal-wrap')?.remove(); } };
}

// ---------- Spielerkarte als PNG (1080 × 1350) ----------
const ZP = {
  paint: 'M50.5 0 H99.5 V58 H50.5 Z', midL: 'M9 0 H50.5 V78.6 A67.5 67.5 0 0 1 9 29.9 Z', midR: 'M99.5 0 H141 V29.9 A67.5 67.5 0 0 1 99.5 78.6 Z',
  midT: 'M50.5 58 H99.5 V78.6 A67.5 67.5 0 0 1 50.5 78.6 Z', cL: 'M0 0 H9 V29.9 H0 Z', cR: 'M141 0 H150 V29.9 H141 Z',
  wL: 'M0 29.9 H9 A67.5 67.5 0 0 0 50.5 78.6 V112 H0 Z', t3: 'M50.5 78.6 A67.5 67.5 0 0 0 99.5 78.6 V112 H50.5 Z', wR: 'M99.5 78.6 A67.5 67.5 0 0 0 141 29.9 H150 V112 H99.5 Z',
};
async function shareCard(c) {
  const W = 1080, H = 1350, cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  try { await document.fonts?.load?.('700 40px "Space Grotesk"'); } catch { /* egal */ }
  g.fillStyle = '#0B0C0E'; g.fillRect(0, 0, W, H);
  const P = 64;
  g.fillStyle = '#141518'; rr(g, P, P, W - 2 * P, H - 2 * P, 40); g.fill();
  g.strokeStyle = 'rgba(236,237,239,0.12)'; g.lineWidth = 2; g.stroke();
  const x0 = P + 56;
  g.fillStyle = '#A1A4AB'; g.font = '600 26px Inter, system-ui, sans-serif'; g.textBaseline = 'top';
  g.fillText('PROSTATS', x0, P + 52);
  const st = c.season ? `SAISON ${c.season}` : 'SAISON'; g.fillText(st, W - P - 56 - g.measureText(st).width, P + 52);
  g.fillStyle = '#ECEDEF'; g.font = '700 150px "Space Grotesk", Inter, sans-serif'; g.fillText(String(c.nr), x0, P + 110);
  const nx = x0 + g.measureText(String(c.nr)).width + 36;
  g.font = '600 52px Inter, system-ui, sans-serif'; g.fillText(c.name, nx, P + 150);
  g.fillStyle = '#A1A4AB'; g.font = '400 30px Inter, system-ui, sans-serif'; g.fillText([c.team, c.pos].filter(Boolean).join(' · '), nx, P + 220);
  const cols = [[c.ppg, 'Punkte'], [c.rpg, 'Rebounds'], [c.apg, 'Assists']];
  const cw = (W - 2 * P - 112) / 3;
  cols.forEach(([v, l], i) => {
    g.fillStyle = '#ECEDEF'; g.font = '600 72px "Space Grotesk", Inter, sans-serif'; g.fillText(String(v), x0 + i * cw, P + 320);
    g.fillStyle = '#A1A4AB'; g.font = '400 28px Inter, system-ui, sans-serif'; g.fillText(l, x0 + i * cw, P + 410);
  });
  // Mini-Heatmap
  const cx = x0, cy = P + 480, cwid = W - 2 * P - 112, ch = cwid * (112 / 150);
  g.fillStyle = '#131417'; rr(g, cx, cy, cwid, ch, 24); g.fill();
  g.save(); g.translate(cx, cy); g.scale(cwid / 150, ch / 112);
  const counts = zoneCounts(c.shots.filter((s) => s.x !== null));
  for (const z of ZONES) { g.globalAlpha = heatOp(counts[z.id]); g.fillStyle = '#ECEDEF'; g.fill(new Path2D(ZP[z.id])); }
  g.globalAlpha = 0.45; g.strokeStyle = '#ECEDEF'; g.lineWidth = 0.7;
  for (const d of ['M50.5 0 V58 H99.5 V0', 'M57 58 A18 18 0 0 0 93 58', 'M9 0 V29.9 A67.5 67.5 0 0 0 141 29.9 V0']) g.stroke(new Path2D(d));
  g.beginPath(); g.arc(75, 15.75, 2.25, 0, Math.PI * 2); g.stroke();
  g.restore(); g.globalAlpha = 1;
  g.fillStyle = '#C6C9CE'; g.font = '500 30px Inter, system-ui, sans-serif';
  const foot = [`FG ${c.fg}`, `Dreier ${c.three}`, `FW ${c.ft}`];
  const fy = H - P - 90;
  g.fillText(foot[0], x0, fy);
  g.fillText(foot[1], W / 2 - g.measureText(foot[1]).width / 2, fy);
  g.fillText(foot[2], W - P - 56 - g.measureText(foot[2]).width, fy);
  const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
  if (!blob) return toast('Bild konnte nicht erstellt werden.', 'err');
  const file = new File([blob], `Spielerkarte ${c.name}.png`.replace(/[^\p{L}\p{N} ._-]/gu, ''), { type: 'image/png' });
  try {
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: `Spielerkarte ${c.name}` }); return; }
  } catch (err) { if (err?.name === 'AbortError') return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = file.name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('Spielerkarte gespeichert.', 'ok');
}
function rr(g, x, y, w, hh, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + hh, r); g.arcTo(x + w, y + hh, x, y + hh, r); g.arcTo(x, y + hh, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
