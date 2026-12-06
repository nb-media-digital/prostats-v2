// Gegneranalyse (#/gegner/<id>): Daten füttern (Spielberichte, Fotos/Screenshots, Listen, Tabellen, Texte) und den
// Gegner auswerten lassen – bester Spieler, Freiwürfe, Dreier, Punkte pro Spiel, hohe Siege/Niederlagen, Form,
// Stärke je Tabellenregion, Besonderheiten. Alles auf dem Gerät, ohne KI-Schlüssel (feste Regeln, siehe core/scout.js).
import * as store from '../store.js';
import { h, clear, toast } from '../ui/dom.js';
import { shell } from './topbar.js';
import { pdfWords } from '../core/pdf-words.js';
import { parseReport } from '../core/report-parse.js';
import { loadLib } from '../core/cdn.js';
import { initials } from '../core/club.js';
import { gameFromReport, reportKeyFor, readScoutText, mergeScout, analyseOpponent, sameTeam } from '../core/scout.js';
import { ocrImageText, pdfLines } from './kaderimport.js';

export async function renderScout(root, session, id) {
  const page = shell(root, session, 'verein');
  const V = await store.loadVerein();
  let opp = V.opps.find((o) => o.id === id);
  if (!opp) { page.append(h('p', { class: 'muted' }, 'Gegner nicht gefunden.'), h('a', { class: 'btn', href: '#/verein?tab=opps' }, 'Zu den Gegnern')); return {}; }
  const ownName = V.teams[0]?.name || V.club?.name || '';
  let ownTeam = localStorage.getItem('ps2:lastTeam') ? V.teams.find((t) => t.id === localStorage.getItem('ps2:lastTeam')) : null;
  ownTeam = ownTeam || V.teams[0] || null;

  const status = h('div', { class: 'small muted', role: 'status', 'aria-live': 'polite' });
  const dataHost = h('div', { class: 'stack' });
  const resultHost = h('div', { class: 'stack' });
  const choose = h('div');

  async function save(scout, msg) {
    try {
      opp = await store.opponents.save({ ...opp, scout });
      if (msg) toast(msg, 'ok');
      render();
    } catch (err) { toast(err.message, 'err'); }
  }
  /** Erkannte Daten dazunehmen und sagen, was gefunden wurde. */
  async function take(add, quelle) {
    const n = { g: add.games?.length || 0, s: add.season?.length || 0, t: add.standings?.length || 0 };
    if (!n.g && !n.s && !n.t) { status.textContent = `${quelle}: nichts Verwertbares erkannt. Erkannt werden Ergebnisse („A – B 78:65“), Tabellen („1. Team 6 5 1“) und Spielerstatistiken mit Kopfzeile (Name, Spiele, Punkte …).`; return false; }
    const before = (opp.scout?.games || []).length;
    const scout = mergeScout(opp.scout, add);
    const neu = scout.games.length - before;
    status.textContent = `${quelle}: ${[n.g ? `${n.g} Spiele${neu !== n.g ? ` (${neu} neu)` : ''}` : null, n.s ? `Statistik für ${n.s} Spieler` : null, n.t ? `Tabelle mit ${n.t} Teams` : null].filter(Boolean).join(', ')} übernommen.`;
    await save(scout);
    return true;
  }

  // ---------- Daten füttern ----------
  const pdf = h('input', { type: 'file', accept: 'application/pdf,.pdf', multiple: true, style: { display: 'none' } });
  const img = h('input', { type: 'file', accept: 'image/*', multiple: true, style: { display: 'none' } });
  const txtFile = h('input', { type: 'file', accept: '.csv,.txt,.tsv,text/plain,text/csv', multiple: true, style: { display: 'none' } });
  const ta = h('textarea', { rows: 7, placeholder: 'Hier einfügen, was du hast – z. B. von basketball-bund.net kopiert:\n\n12.10.2026  SC Beispiel – TV Test  78:65\n19.10.2026  BC Demo – SC Beispiel  90:60\n\n1. BC Demo 6 6 0\n2. SC Beispiel 6 4 2\n\nName  Spiele  Punkte  3er  FW\nMax Muster  5  92  11  20/26' });
  const pasteBox = h('div', { class: 'stack', style: { display: 'none' } }, ta, h('div', { class: 'row' },
    h('button', { class: 'btn primary', type: 'button', onClick: async () => { if (await take(readScoutText(ta.value, opp.name), 'Text')) { ta.value = ''; pasteBox.style.display = 'none'; } } }, 'Auswerten'),
    h('button', { class: 'btn ghost', type: 'button', onClick: () => { pasteBox.style.display = 'none'; } }, 'Abbrechen')));

  pdf.addEventListener('change', async () => {
    const files = [...pdf.files]; pdf.value = '';
    clear(choose);
    const games = []; let extra = { games: [], season: [], standings: [] };
    for (let i = 0; i < files.length; i++) {
      status.textContent = `Lese PDF ${i + 1}/${files.length} …`;
      try {
        const { words } = await pdfWords(files[i]);
        let rep = null;
        try { rep = parseReport(words); } catch { rep = null; }
        if (rep?.teams?.A?.spieler?.length || rep?.teams?.B?.spieler?.length) {
          let key = reportKeyFor(rep, opp.name);
          if (!key) key = await askTeam(rep, files[i].name);
          if (key) games.push(gameFromReport(rep, key));
        } else {
          const r = readScoutText(pdfLines(words).join('\n'), opp.name);
          extra = { games: [...extra.games, ...r.games], season: r.season.length ? r.season : extra.season, standings: r.standings.length ? r.standings : extra.standings };
        }
      } catch (err) { console.error(err); toast(`${files[i].name}: ${err.message}`, 'err'); }
    }
    await take({ games: [...games, ...extra.games], season: extra.season, standings: extra.standings }, files.length === 1 ? 'PDF' : `${files.length} PDFs`);
  });
  /** Bericht, in dem der Gegner nicht am Namen erkennbar ist: nachfragen. */
  function askTeam(rep, fileName) {
    return new Promise((resolve) => {
      status.textContent = `${fileName}: Welches Team ist ${opp.name}?`;
      clear(choose).append(h('div', { class: 'row' },
        ...['A', 'B'].map((k) => h('button', { class: 'btn', type: 'button', onClick: () => { clear(choose); resolve(k); } }, rep.kopf?.[`team_${k.toLowerCase()}`] || `Team ${k}`)),
        h('button', { class: 'btn ghost', type: 'button', onClick: () => { clear(choose); resolve(null); } }, 'Überspringen')));
    });
  }

  img.addEventListener('change', async () => {
    const files = [...img.files]; img.value = '';
    if (!files.length) return;
    let worker = null;
    try {
      status.textContent = 'Lade Texterkennung (einmalig ~10 MB) …';
      const T = await loadLib('tesseract');
      worker = await T.createWorker('deu');
      let text = '';
      for (let i = 0; i < files.length; i++) { status.textContent = `Lese Bild ${i + 1}/${files.length} …`; text += `\n${await ocrImageText(worker, files[i])}`; }
      if (!(await take(readScoutText(text, opp.name), files.length === 1 ? 'Bild' : `${files.length} Bilder`))) { ta.value = text.trim(); pasteBox.style.display = ''; status.textContent += ' Der gelesene Text steht unten – du kannst ihn korrigieren und auswerten.'; }
    } catch (err) { console.error(err); status.textContent = `Texterkennung nicht möglich: ${err.message}`; } finally { try { await worker?.terminate(); } catch { /* egal */ } }
  });

  txtFile.addEventListener('change', async () => {
    const files = [...txtFile.files]; txtFile.value = '';
    let text = '';
    for (const f of files) text += `\n${await f.text()}`;
    await take(readScoutText(text, opp.name), files.length === 1 ? files[0].name : `${files.length} Dateien`);
  });

  /** Eigene, schon ausgewertete Spiele gegen diesen Gegner (mit Spielbericht) übernehmen. */
  async function fromOwnGames() {
    status.textContent = 'Suche in deinen Spielen …';
    try {
      const all = await store.db.list();
      const cand = all.filter((g) => store.areaOf(g) === 'team' && (g.calibration?.setup?.oppId === opp.id || sameTeam(g.heim, opp.name) || sameTeam(g.gast, opp.name)));
      const games = [];
      for (const c of cand) {
        const g = c.report ? c : await store.db.get(c.id).catch(() => null);
        const rep = g?.report;
        if (!rep?.teams) continue;
        const key = reportKeyFor(rep, opp.name) || (sameTeam(g.gast, opp.name) ? (g.report_swap ? 'A' : 'B') : (g.report_swap ? 'B' : 'A'));
        const game = gameFromReport(rep, key, { id: `spiel-${g.id}`, quelle: 'eigenes Spiel' });
        if (game) { game.datum = game.datum || g.datum || ''; games.push(game); }
      }
      if (!games.length) { status.textContent = cand.length ? 'In deinen Spielen gegen diesen Gegner ist noch kein Spielbericht eingelesen.' : 'Du hast noch kein Spiel gegen diesen Gegner gespeichert.'; return; }
      await take({ games }, 'Deine Spiele');
    } catch (err) { toast(err.message, 'err'); }
  }

  const feedBtn = (icon, label, sub, onClick) => h('button', { class: 'import-btn', type: 'button', onClick }, h('span', { class: 'import-ico', 'aria-hidden': 'true' }, icon), h('span', {}, h('b', {}, label), h('span', { class: 'small muted', style: { display: 'block' } }, sub)));
  const feed = h('section', { class: 'card stack' },
    h('h2', {}, 'Daten füttern'),
    h('p', { class: 'hint', style: { margin: 0 } }, 'Gib rein, was du hast – die App erkennt selbst, ob es Ergebnisse, eine Tabelle, eine Spielerstatistik oder ein Spielbericht ist. Je mehr Daten, desto genauer die Analyse.'),
    h('div', { class: 'import-row' },
      feedBtn('📄', 'Spielberichte (PDF)', 'TeamSL-Bögen – mit Punkten, Dreiern, Freiwürfen je Spieler', () => pdf.click()),
      feedBtn('📷', 'Fotos / Screenshots', 'DBB-App, basketball-bund.net, Zettel', () => img.click()),
      feedBtn('📋', 'Text einfügen', 'Ergebnisse, Tabelle, Statistik – kopiert', () => { pasteBox.style.display = ''; ta.focus(); }),
      feedBtn('📁', 'CSV / Textdatei', 'aus Excel als CSV gespeichert', () => txtFile.click()),
      feedBtn('🔁', 'Aus meinen Spielen', 'Spiele gegen diesen Gegner mit Spielbericht', fromOwnGames)),
    pdf, img, txtFile, pasteBox, choose, status);

  // ---------- Anzeige ----------
  const de = (v) => (v === null || v === undefined ? v : String(v).replace(/(\d)\.(\d)/g, '$1,$2'));   // 71.4 → 71,4
  const tile = (v, l) => h('div', { class: 'scout-tile' }, h('div', { class: 'scout-v' }, de(v) ?? '–'), h('div', { class: 'small muted' }, l));
  function render() {
    const scout = opp.scout || { games: [], season: [], standings: [] };
    const A = analyseOpponent(opp.name, scout, { own: ownTeam?.name || ownName });
    clear(resultHost);
    const d = A.datenlage;
    resultHost.append(h('section', { class: 'card stack' },
      h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h2', {}, 'Analyse'),
        h('span', { class: 'small muted' }, `Datenlage: ${d.spiele} Spiele (${d.mitSpielern} mit Spielerzahlen)${d.saisonTabelle ? ` · Statistik ${d.saisonTabelle} Spieler` : ''}${d.tabelle ? ` · Tabelle ${d.tabelle} Teams` : ''}`)),
      A.spiele || A.spieler?.length ? h('div', { class: 'scout-tiles' },
        tile(A.bilanz ? `${A.bilanz.siege}–${A.bilanz.niederlagen}` : null, 'Siege–Niederlagen'),
        tile(A.schnitt?.pf, 'Punkte pro Spiel'),
        tile(A.schnitt?.pa, 'kassiert pro Spiel'),
        tile(A.wurf?.dreierPs, 'Dreier pro Spiel'),
        tile(A.wurf?.fwq !== null && A.wurf?.fwq !== undefined ? `${A.wurf.fwq} %` : null, 'Freiwurfquote'),
        tile(A.tabelle?.platz ? `${A.tabelle.platz}.` : null, 'Tabellenplatz')) : null,
      h('div', { class: 'stack scout-insights' }, ...A.insights.map((i) => h('div', { class: 'scout-insight' }, h('span', { class: 'onb-role-i', 'aria-hidden': 'true' }, i.icon), h('div', {}, h('b', {}, i.titel), h('div', { class: 'small' }, de(i.text))))))));

    if (A.spieler?.length) {
      const has = (k) => A.spieler.some((p) => p[k] !== null && p[k] !== undefined);
      resultHost.append(h('section', { class: 'card stack' }, h('h2', {}, 'Spieler'),
        h('div', { class: 'table-wrap' }, h('table', {},
          h('thead', {}, h('tr', {}, ...['Nr', 'Name', 'Sp', 'Pkt/Sp', has('dreierPs') ? '3er/Sp' : null, has('fwq') ? 'FW' : null, has('foulsPs') ? 'Fouls/Sp' : null].filter(Boolean).map((x) => h('th', {}, x)))),
          h('tbody', {}, ...A.spieler.map((p) => h('tr', { style: { cursor: 'default' } },
            h('td', { class: 'num' }, p.nr ?? ''), h('td', {}, p.name || '–'), h('td', { class: 'num' }, p.sp), h('td', { class: 'num' }, h('b', {}, de(p.ppg))),
            has('dreierPs') ? h('td', { class: 'num' }, de(p.dreierPs) ?? '') : null,
            has('fwq') ? h('td', { class: 'num' }, p.fwq !== null ? `${p.fwq} % (${p.fw_t}/${p.fw_v})` : '') : null,
            has('foulsPs') ? h('td', { class: 'num' }, de(p.foulsPs) ?? '') : null)))))));
    }
    if (A.viertel) {
      resultHost.append(h('section', { class: 'card stack' }, h('h2', {}, `Viertel (Schnitt aus ${A.viertel.spiele} ${A.viertel.spiele === 1 ? 'Spiel' : 'Spielen'})`),
        h('div', { class: 'table-wrap' }, h('table', {},
          h('thead', {}, h('tr', {}, ...['', '1.', '2.', '3.', '4.'].map((x) => h('th', {}, x)))),
          h('tbody', {},
            h('tr', { style: { cursor: 'default' } }, h('td', {}, opp.name), ...A.viertel.pf.map((v) => h('td', { class: 'num' }, de(v)))),
            h('tr', { style: { cursor: 'default' } }, h('td', {}, 'Gegner'), ...A.viertel.pa.map((v) => h('td', { class: 'num' }, de(v)))),
            h('tr', { style: { cursor: 'default' } }, h('td', {}, 'Differenz'), ...A.viertel.diff.map((v) => h('td', { class: 'num' }, h('b', {}, de(v > 0 ? `+${v}` : v))))))))));
    }

    // gespeicherte Daten
    clear(dataHost);
    const games = [...scout.games].sort((a, b) => (b.datum || '').localeCompare(a.datum || ''));
    const notiz = h('textarea', { rows: 3, placeholder: 'Eigene Notizen zum Gegner (Zonenverteidigung, Presse, wer deckt wen …)' }, scout.notiz || '');
    dataHost.append(h('section', { class: 'card stack' },
      h('h2', {}, 'Gespeicherte Daten'),
      games.length ? h('div', { class: 'table-wrap', style: { maxHeight: '300px' } }, h('table', {},
        h('thead', {}, h('tr', {}, ...['Datum', 'Spiel', 'Ergebnis', 'Quelle', ''].map((x) => h('th', {}, x)))),
        h('tbody', {}, ...games.map((g) => h('tr', { style: { cursor: 'default' } },
          h('td', {}, g.datum ? g.datum.split('-').reverse().join('.') : '–'),
          h('td', {}, `${g.heim === false ? 'bei' : 'gegen'} ${g.gegner}`),
          h('td', { class: 'num' }, h('span', { class: g.pf > g.pa ? 'gleich' : 'anders' }, `${g.pf}:${g.pa}`)),
          h('td', { class: 'small muted' }, `${g.quelle}${g.players?.length ? ' · Spieler ✓' : ''}`),
          h('td', {}, h('button', { class: 'btn sm ghost danger', 'aria-label': 'Spiel entfernen', onClick: () => save({ ...scout, games: scout.games.filter((x) => x.id !== g.id) }) }, '✕'))))))) : h('p', { class: 'muted small' }, 'Noch keine Spiele.'),
      h('div', { class: 'row small muted' },
        scout.season?.length ? h('span', { class: 'badge' }, `Statistik: ${scout.season.length} Spieler`) : null,
        scout.season?.length ? h('button', { class: 'btn sm ghost', onClick: () => save({ ...scout, season: [] }) }, 'Statistik löschen') : null,
        scout.standings?.length ? h('span', { class: 'badge' }, `Tabelle: ${scout.standings.length} Teams`) : null,
        scout.standings?.length ? h('button', { class: 'btn sm ghost', onClick: () => save({ ...scout, standings: [] }) }, 'Tabelle löschen') : null),
      notiz,
      h('div', { class: 'row' }, h('button', { class: 'btn', onClick: () => save({ ...scout, notiz: notiz.value.trim() }, 'Notiz gespeichert.') }, 'Notiz speichern'))));
  }

  page.append(
    h('a', { class: 'small muted', href: '#/verein?tab=opps' }, '‹ Gegner'),
    h('div', { class: 'area-head' },
      opp.logo ? h('img', { class: 'club-logo', src: opp.logo, alt: '' }) : h('span', { class: 'club-badge', style: { background: opp.color || 'var(--panel3)' } }, opp.short || initials(opp.name)),
      h('div', {}, h('h1', { class: 'home-h' }, `Gegneranalyse: ${opp.name}`), h('p', { class: 'muted' }, 'Wer ist der beste Spieler? Treffen sie Dreier und Freiwürfe? Wann gewinnen sie hoch, wann verlieren sie?'))),
    feed, resultHost, dataHost);
  render();
  return {};
}
