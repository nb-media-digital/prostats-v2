// Schritt 3: Wer hat gepunktet? Entweder DBB-Spielbericht (TeamSL-PDF) oder Play-by-Play aus der Spiel-App
// (Bildschirmaufnahme der Liste, wird im Browser gelesen).
import { h, clear, toast, fmtTime, download } from '../ui/dom.js';
import { csvCell } from '../ui/dom.js';
import { readPbpVideo } from './pbp-reader.js';
import { smoothSamples } from '../core/timeline.js';
import { scoreOpts } from '../core/gameopts.js';
import { boxScore, fmtMin, pct, highlightActions } from '../core/boxscore.js';
import { sceneTime, clipOf } from '../core/scenes.js';
import { LiveGame } from '../core/livestate.js';
import { pdfWords } from '../core/pdf-words.js';
import { parseReport } from '../core/report-parse.js';
import * as store from '../store.js';
import { ourReportKey, reportPlayers, rosterSync, mergeRoster, initials, absorbPending, strictSameName } from '../core/club.js';

export function reportPanel(ctx) {
  const { game } = ctx;
  const input = h('input', { type: 'file', accept: 'application/pdf,.pdf', style: { display: 'none' } });
  const body = h('div', { class: 'stack' });
  const vinput = h('input', { type: 'file', id: 'pbp-file', accept: 'video/*,.mp4,.mov', style: { display: 'none' } });
  const preview = h('div', { class: 'row', style: { alignItems: 'flex-start', gap: '12px' } });
  const progress = h('div', { class: 'small muted' });
  let reading = false;
  const stopper = {};
  const el = h('div', { class: 'panel' },
    h('h2', {}, 'Spielbericht / Play-by-Play'),
    h('div', { class: 'card stack', style: { background: 'var(--panel2)' } },
      h('h3', {}, 'Play-by-Play aus der App (Bildschirmaufnahme)'),
      h('p', { class: 'hint' }, 'In der Spiel-App „Play by Play“ öffnen, Bildschirmaufnahme starten und gleichmäßig von ganz oben bis „Spielbeginn“ scrollen. Die Aufnahme hier laden: Die App liest jede Aktion (Körbe, Freiwürfe, Fouls, Wechsel, Auszeiten) mit Spieluhr und Stand. Alles bleibt auf deinem Rechner.'),
      h('div', { class: 'row' }, h('button', { class: 'btn primary', onClick: () => vinput.click() }, 'Aufnahme auswählen'), vinput),
      preview, progress),
    h('details', {}, h('summary', { class: 'small muted' }, 'Oder: Spielbericht als PDF (TeamSL)'),
      h('p', { class: 'hint' }, 'Aus dem laufenden Ergebnis im PDF wird jeder Korb mit Trikotnummer gelesen.'),
      h('div', { class: 'row' }, h('button', { class: 'btn', onClick: () => input.click() }, 'PDF auswählen'), input)),
    body);

  vinput.addEventListener('change', async () => {
    const file = vinput.files[0];
    vinput.value = '';
    if (!file || reading) return;
    reading = true; stopper.stop = false;
    clear(preview); progress.textContent = 'Starte …';
    const stopBtn = h('button', { class: 'btn ghost', onClick: () => { stopper.stop = true; } }, 'Abbrechen');
    preview.append(stopBtn);
    try {
      const r = await readPbpVideo(file, {
        preview, signal: stopper,
        onProgress: (p) => {
          progress.textContent = [p.phase, p.dur ? `${Math.round((100 * p.t) / p.dur)} % der Aufnahme` : null, p.cards ? `${p.cards} Karten gefunden` : null, p.total ? `${p.done}/${p.total} gelesen` : null].filter(Boolean).join(' · ');
        },
      });
      const report = {
        quelle: 'play-by-play', datei: r.datei,
        kopf: { team_a: game.heim || 'Heim', team_b: game.gast || 'Gast' },
        teams: r.teams, actions: r.actions, probleme: r.probleme, endstand: r.endstand,
      };
      ctx.save({ report }, true);
      ctx.refreshTabs();
      progress.textContent = `Fertig: ${r.actions.length} Aktionen, Endstand ${r.endstand}.`;
      toast(r.probleme.length ? `${r.actions.length} Aktionen gelesen, ${r.probleme.length} Hinweise.` : `${r.actions.length} Aktionen gelesen, Stand passt durchgehend.`, r.probleme.length ? 'info' : 'ok');
      render();
    } catch (err) {
      console.error(err);
      progress.textContent = '';
      toast(`Aufnahme konnte nicht gelesen werden: ${err.message}`, 'err');
    } finally {
      reading = false; stopBtn.remove();
    }
  });

  input.addEventListener('change', async () => {
    const file = input.files[0];
    if (!file) return;
    clear(body).append(h('p', { class: 'muted' }, 'Lese Bericht …'));
    try {
      const { words } = await pdfWords(file);
      const report = parseReport(words);
      report.datei = file.name;
      ctx.save({ report }, true);
      ctx.refreshTabs();
      render();
      toast(report.probleme.length ? 'Bericht gelesen, aber mit Hinweisen.' : 'Bericht gelesen, Prüfung ok.', report.probleme.length ? 'info' : 'ok');
    } catch (err) {
      console.error(err);
      clear(body).append(h('div', { class: 'msg err' },
        `Der Bericht konnte nicht gelesen werden: ${err.message}. `,
        'Ohne Bericht funktioniert der Abgleich trotzdem: Dann siehst du jeden Korb mit Punkten und Zeit und trägst die Trikotnummer selbst ein.'));
    }
  });

  function teamTable(t, name) {
    return h('div', { class: 'stack', style: { gap: '6px' } },
      h('h3', {}, `${name} · ${t.endstand} Punkte`, h('span', { class: 'muted small' }, `  Viertel ${Object.values(t.viertel).join(' – ')}`)),
      h('div', { class: 'table-wrap', style: { maxHeight: 'none' } }, h('table', {},
        h('thead', {}, h('tr', {}, ...['Nr', 'Name', 'Pkt', '2er', '3er', 'FW', 'Fouls'].map((x) => h('th', {}, x)))),
        h('tbody', {}, ...t.spieler.map((s) => h('tr', { style: { cursor: 'default' } },
          h('td', { class: 'num' }, s.nr), h('td', {}, s.name), h('td', { class: 'num' }, h('b', {}, s.pkt)),
          h('td', { class: 'num' }, s.zweier), h('td', { class: 'num' }, s.dreier), h('td', { class: 'num' }, `${s.fw_t}/${s.fw_v}`), h('td', { class: 'num' }, s.fouls)))))));
  }

  /** Selbst gezählt (Live/Video): Protokoll als Bericht – Boxscore, Highlights, alle Aktionen. */
  function liveReport() {
    const live = game.calibration?.live;
    if (!live?.log?.length) return null;
    const lg = new LiveGame(live);
    const actions = lg.toActions();
    const q = (side) => {
      const out = {};
      for (const e of lg.log) if (e.type === 'pts' && e.side === side) out[`Q${e.period}`] = (out[`Q${e.period}`] || 0) + e.value;
      return out;
    };
    return { quelle: 'selbst', probleme: [], actions, timing: lg.timing(), kopf: { team_a: lg.settings.homeName, team_b: lg.settings.awayName },
      teams: { A: { viertel: q('home'), events: [] }, B: { viertel: q('away'), events: [] } } };
  }

  function render() {
    clear(body);
    const own = !game.report ? liveReport() : null;
    const r = game.report || own;
    if (!r) { body.append(h('p', { class: 'muted' }, 'Noch kein Bericht geladen.')); return; }
    if (own) {
      body.append(...[
        h('div', { class: 'row' }, h('span', { class: 'badge ok' }, 'Selbst gezählt'), h('span', { class: 'muted small' }, `${own.actions.length} Aktionen · Boxscore und Highlights aus deinem Protokoll`)),
        ...boxTables(own, false), highlightsCard(own, false), actionsTable(own, own.kopf.team_a, own.kopf.team_b, false)].filter(Boolean));
      return;
    }
    const swap = !!game.report_swap;
    const nameA = r.kopf?.team_a || 'Team A', nameB = r.kopf?.team_b || 'Team B';
    body.append(...[
      h('div', { class: 'row' },
        h('span', { class: `badge ${r.probleme.length ? 'warn' : 'ok'}` }, r.probleme.length ? `${r.probleme.length} Hinweise` : 'Prüfung ok'),
        h('span', { class: 'muted small' }, [r.quelle === 'play-by-play' ? 'Play-by-Play' : null, r.datei, r.kopf?.spiel_nr ? `Spiel-Nr. ${r.kopf.spiel_nr}` : null].filter(Boolean).join(' · '))),
      r.probleme.length ? h('ul', { class: 'hint', style: { margin: 0 } }, ...r.probleme.map((p) => h('li', {}, p))) : null,
      h('label', { class: 'row', style: { gap: '8px' } },
        h('input', { type: 'checkbox', checked: swap, onChange: (e) => { ctx.save({ report_swap: e.target.checked }); render(); } }),
        r.quelle === 'play-by-play' ? `Im Play-by-Play steht der Gast links (linke Zahl im Stand = ${game.gast || 'Gast'})` : `Im Bericht ist Team A der Gast (${game.heim} = ${swap ? nameB : nameA})`),
      syncCard(r, swap),
      ...(r.actions ? boxTables(r, swap) : [teamTable(r.teams.A, `${nameA} (A)`), teamTable(r.teams.B, `${nameB} (B)`)]),
      r.actions ? highlightsCard(r, swap) : null,
      r.actions ? actionsTable(r, nameA, nameB, swap) : null].filter(Boolean));   // DOM-append schreibt sonst "null"
  }

  // ---------- Kader-Abgleich mit „Verein“ (über die Trikotnummer) ----------
  function syncCard(r, swap) {
    const host = h('div', { class: 'card stack', style: { background: 'var(--panel2)' } }, h('h3', {}, 'Kader-Abgleich'), h('p', { class: 'muted small' }, 'Lade Verein …'));
    fill(host, r, swap).catch((err) => { clear(host).append(h('h3', {}, 'Kader-Abgleich'), h('p', { class: 'muted small' }, `Nicht möglich: ${err.message}`)); });
    return host;
  }

  async function fill(host, r, swap) {
    const V = await store.loadVerein();
    const setup = game.calibration?.setup || {};
    clear(host).append(h('h3', {}, 'Kader-Abgleich'));
    const team = V.teams.find((t) => t.id === setup.teamId);
    if (!team) {
      // Altes Spiel oder ohne Verein angelegt: hier zuordnen
      if (!V.teams.length) { host.append(h('p', { class: 'hint', style: { margin: 0 } }, 'Lege unter „Verein“ deine Mannschaft mit Kader an – dann werden die Nummern aus dem Bericht automatisch deinen Spielern zugeordnet.'), h('a', { class: 'btn sm', href: '#/verein?tab=teams' }, 'Verein öffnen')); return; }
      const guess = V.teams.find((t) => t.name === game.heim) ? 'home' : V.teams.find((t) => t.name === game.gast) ? 'away' : 'home';
      const ts = h('select', { 'aria-label': 'Unsere Mannschaft' }, ...V.teams.map((t) => h('option', { value: t.id, selected: t.name === game.heim || t.name === game.gast }, t.name)));
      const ss = h('select', { 'aria-label': 'Wir sind' }, h('option', { value: 'home', selected: guess === 'home' }, `Heim (${game.heim})`), h('option', { value: 'away', selected: guess === 'away' }, `Gast (${game.gast})`));
      host.append(h('p', { class: 'hint', style: { margin: 0 } }, 'Dieses Spiel ist noch keiner Mannschaft aus „Verein“ zugeordnet.'),
        h('div', { class: 'row' }, ts, ss, h('button', { class: 'btn', onClick: () => {
          ctx.save({ calibration: { ...(game.calibration || {}), setup: { ...setup, teamId: ts.value, side: ss.value } } });
          render();
        } }, 'Zuordnen')));
      return;
    }
    const side = setup.side || 'home';
    const ourKey = ourReportKey(side, swap), theirKey = ourKey === 'A' ? 'B' : 'A';
    const ours = reportPlayers(r.teams?.[ourKey]), theirs = reportPlayers(r.teams?.[theirKey]);
    const rows = rosterSync(team.players, ours);
    // Spieler ohne Nummer aus der Verbandsliste, die hier mit Nummer auftauchen
    for (const x of rows) if (x.status === 'neu' && (team.ohneNr || []).some((q) => strictSameName(q.name, x.bericht))) x.status = 'nummer';
    const cnt = (st) => rows.filter((x) => x.status === st).length;
    const LABEL = { gleich: '✓ passt', anders: 'anderer Name – nur dieses Spiel', neu: 'neu im Kader', nummer: 'aus der Liste – bekommt die Nummer', fehlt: 'nicht gespielt' };
    host.append(
      h('p', { class: 'small', style: { margin: 0 } }, `${team.name}: ${cnt('gleich')} passen · ${cnt('neu')} neu · ${cnt('anders')} anderer Name · ${cnt('fehlt')} nicht dabei`),
      h('div', { class: 'table-wrap', style: { maxHeight: '260px' } }, h('table', { class: 'sync-tbl' },
        h('thead', {}, h('tr', {}, ...['Nr', 'Kader', 'Bericht', ''].map((x) => h('th', {}, x)))),
        h('tbody', {}, ...rows.map((x) => h('tr', { style: { cursor: 'default' } },
          h('td', { class: 'num' }, x.nr), h('td', {}, x.kader ?? '–'), h('td', {}, x.bericht ?? '–'), h('td', { class: `st ${x.status}` }, LABEL[x.status])))))),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onClick: async () => {
          try {
            const ab = absorbPending(mergeRoster(team.players, ours, game.id), team.ohneNr || []);
            await store.teams.save({ ...team, players: ab.roster, ohneNr: ab.pending });
            const got = (team.ohneNr || []).length - ab.pending.length;
            toast(`Kader ${team.name} aktualisiert: neue Nummern dazu${got ? `, ${got} Spieler ohne Nummer haben jetzt ihre Nummer` : ''}, Spiel bei allen Spielern gezählt.`, 'ok'); render();
          } catch (err) { toast(err.message, 'err'); }
        } }, cnt('neu') + cnt('nummer') ? `Kader aktualisieren (+${cnt('neu') + cnt('nummer')})` : 'Spiel im Kader zählen'),
        h('a', { class: 'btn ghost', href: '#/verein?tab=teams' }, 'Kader bearbeiten')));
    // Gegner
    const oppName = side === 'home' ? game.gast : game.heim;
    const opp = V.opps.find((o) => o.id === setup.oppId) || V.opps.find((o) => o.name.toLowerCase() === (oppName || '').toLowerCase());
    if (!theirs.length) return;
    const saveOpp = async (o) => {
      try {
        const saved = await store.opponents.save({ ...(o || { name: oppName, short: initials(oppName) }), mode: 'kader', players: mergeRoster(o?.players || [], theirs, game.id) });
        if (!setup.oppId) ctx.save({ calibration: { ...(game.calibration || {}), setup: { ...(game.calibration?.setup || {}), oppId: saved.id } } });
        toast(`Kader von ${saved.name} gemerkt (${saved.players.length} Spieler).`, 'ok'); render();
      } catch (err) { toast(err.message, 'err'); }
    };
    host.append(h('hr', { style: { border: 0, borderTop: '1px solid var(--line)', margin: 0, width: '100%' } }),
      h('p', { class: 'small', style: { margin: 0 } }, `Gegner ${oppName}: ${theirs.length} Spieler im Bericht${opp ? (opp.mode === 'kader' ? ` · ${(opp.players || []).length} gemerkt` : ' · Kader wird bisher nicht gemerkt') : ' · nicht im Verein gespeichert'}`),
      h('div', { class: 'row' }, h('button', { class: 'btn', onClick: () => saveOpp(opp) },
        opp?.mode === 'kader' ? 'Gegner-Kader aktualisieren' : opp ? 'Ab jetzt Kader merken' : 'Gegner speichern & Kader merken')));
  }

  // ---------- Boxscore (aus dem Play-by-Play) ----------
  // Team A = linke Zahl im Stand. Ohne Haken: A = Heim.
  const teamName = (side, swap) => ((side === 'A') !== swap ? game.heim || 'Heim' : game.gast || 'Gast');
  let hlPick = { side: null, nr: null };
  let hlRender = null;

  function boxTables(r, swap) {
    const box = boxScore(r.actions, r.timing);
    const misses = r.actions.some((a) => /Pkt verfehlt/.test(a.action));   // App fuehrt danebengegangene Wuerfe nicht immer
    const shot = (m, a) => (misses ? `${m}/${a}` : `${m}`);
    return ['A', 'B'].map((side) => {
      const t = box[side], subs = t.hasSubs, ext = box.A.extended || box.B.extended;
      const head = ['Nr', 'Name', ...(subs ? ['Min'] : []), 'Pkt', misses ? '2er' : '2er ✓', misses ? '3er' : '3er ✓', 'FW', 'FW %', ...(ext ? ['Reb', 'OR', 'Ast', 'Stl', 'TO', 'Blk'] : []), 'Fouls', ...(subs ? ['+/-'] : []), ''];
      const row = (p, isTotal = false) => h('tr', {
        class: isTotal ? 'total' : p.start ? 'starter' : '',
        style: { cursor: isTotal ? 'default' : 'pointer' },
        title: isTotal ? '' : 'Highlights dieses Spielers',
        onClick: isTotal ? null : () => { hlPick = { side, nr: p.nr }; hlRender?.(); document.getElementById('hl-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
      },
      h('td', { class: 'num' }, isTotal ? '' : p.nr),
      h('td', {}, isTotal ? 'Team' : p.name, p.start ? h('span', { class: 'dim small' }, ' · Start') : null),
      ...(subs ? [h('td', { class: 'num' }, isTotal ? '' : fmtMin(p.sec))] : []),
      h('td', { class: 'num' }, h('b', {}, p.pts)),
      h('td', { class: 'num' }, shot(p.p2m, p.p2a)),
      h('td', { class: 'num' }, shot(p.p3m, p.p3a)),
      h('td', { class: 'num' }, `${p.ftm}/${p.fta}`),
      h('td', { class: 'num dim' }, pct(p.ftm, p.fta)),
      ...(ext ? [p.oreb + p.dreb, p.oreb, p.ast, p.stl, p.tov, p.blk].map((v, i) => h('td', { class: `num${i === 1 ? ' dim' : ''}` }, v)) : []),
      h('td', { class: `num${p.pf >= 5 && !isTotal ? ' warn-text' : ''}` }, p.pf),
      ...(subs ? [h('td', { class: `num ${p.pm > 0 ? 'pos' : p.pm < 0 ? 'neg' : ''}` }, isTotal ? '' : (p.pm > 0 ? `+${p.pm}` : String(p.pm)))] : []),
      h('td', {}, isTotal ? '' : h('span', { class: 'dim small' }, '▶')));
      const q = r.teams[side]?.viertel || {};
      return h('div', { class: 'stack', style: { gap: '6px' } },
        h('h3', {}, `${teamName(side, swap)} · ${t.total.pts} Punkte`, h('span', { class: 'muted small' }, `  Viertel ${Object.values(q).join(' – ')}`)),
        h('div', { class: 'table-wrap box', style: { maxHeight: 'none' } }, h('table', {},
          h('thead', {}, h('tr', {}, ...head.map((x) => h('th', {}, x)))),
          h('tbody', {}, ...t.players.map((p) => row(p)), row({ ...t.total, nr: '', name: 'Team', start: false }, true)))),
        subs ? null : h('p', { class: 'hint small' }, r.quelle === 'selbst' ? 'Minuten und +/- gibt es, wenn du beim Mitzählen unter „Statistik → Wechsel“ einträgst, wer auf dem Feld steht.' : 'Minuten und +/- gibt es, sobald die Wechsel im Play-by-Play stehen.'));
    });
  }

  // ---------- Highlights: Szenen aus Play-by-Play + Tafel + Video ----------
  function highlightsCard(r, swap) {
    const sm = game.scan?.samples?.length ? smoothSamples(game.scan.samples, scoreOpts(game)) : null;
    const box = boxScore(r.actions, r.timing);
    const teamSel = h('select', { 'aria-label': 'Team' }, h('option', { value: '' }, 'Beide Teams'),
      h('option', { value: 'A' }, teamName('A', swap)), h('option', { value: 'B' }, teamName('B', swap)));
    const playerSel = h('select', { 'aria-label': 'Spieler' });
    const kinds = [['korb', 'Körbe'], ['dreier', 'nur Dreier'], ['fw', 'Freiwürfe'], ['foul', 'Fouls'], ['alles', 'Alles']];
    const kindBoxes = kinds.map(([k, label]) => { const c = h('input', { type: 'checkbox', checked: k === 'korb', onChange: () => fill() }); c.dataset.k = k; return h('label', { class: 'row small', style: { gap: '4px' } }, c, label); });
    const list = h('div', { class: 'hl-list' });
    const info = h('div', { class: 'small muted' });
    let scenes = [];
    function players() {
      const sides = teamSel.value ? [teamSel.value] : ['A', 'B'];
      clear(playerSel).append(h('option', { value: '' }, 'Alle Spieler'));
      for (const sd of sides) for (const p of box[sd].players) playerSel.append(h('option', { value: `${sd}|${p.nr}` }, `${sides.length > 1 ? `${teamName(sd, swap)} ` : ''}#${p.nr} ${p.name} (${p.pts} Pkt)`));
    }
    function fill() {
      const ks = new Set(kindBoxes.map((l) => l.querySelector('input')).filter((c) => c.checked).map((c) => c.dataset.k));
      const [ps, pn] = playerSel.value ? playerSel.value.split('|') : [null, null];
      const acts = highlightActions(r.actions, { side: ps || teamSel.value || null, nr: pn !== null ? Number(pn) : null, kinds: ks });
      scenes = acts.map((a) => { const t = sceneTime(a, sm, swap); return { a, t, clip: t !== null ? clipOf(a, t) : null }; });
      clear(list);
      for (const [i, sc] of scenes.entries()) {
        const a = sc.a;
        list.append(h('div', { class: 'hl-item' },
          h('button', { class: 'play', disabled: !sc.clip, onClick: () => ctx.playScene(sc.t, sc.t - sc.clip.from, sc.clip.to - sc.clip.from) }, '▶'),
          h('span', { class: 'num small' }, `V${a.period} ${a.clock ?? ''}`),
          h('span', {}, `${a.action}${a.nr !== null ? ` · #${a.nr} ${a.name}` : ''}`),
          h('span', { class: 'num dim small' }, `${a.score}${sc.t !== null ? ` · ${fmtTime(sc.t)}` : ''}`)));
      }
      const ok = scenes.filter((x) => x.clip);
      const dur = ok.reduce((s, x) => s + (x.clip.to - x.clip.from), 0);
      info.textContent = `${scenes.length} Szenen${sm || ok.length ? ` · ${ok.length} im Video gefunden · ${fmtTime(dur)} Highlights` : ' · erst das Video scannen, dann sind die Szenen im Video verknüpft'}`;
    }
    function playAll() {
      const ok = scenes.filter((x) => x.clip);
      if (!ok.length) return toast(sm || r.quelle === 'selbst' ? 'Keine Szene mit Videozeit gefunden.' : 'Bitte zuerst das Video scannen.', 'err');
      const items = [...list.children];
      ctx.playList(ok.map((x) => x.clip), (i) => {
        items.forEach((el) => el.classList.remove('on'));
        if (i < 0) return;
        const el = items[scenes.indexOf(ok[i])];
        el?.classList.add('on'); el?.scrollIntoView({ block: 'nearest' });
      });
    }
    function exportCsv() {
      const ok = scenes.filter((x) => x.clip);
      if (!ok.length) return toast('Keine Szenen mit Videozeit.', 'err');
      const esc = csvCell;
      const lines = ['start_sek;ende_sek;start;ende;viertel;spieluhr;team;nr;name;aktion;stand'];
      for (const x of ok) lines.push([x.clip.from.toFixed(1), x.clip.to.toFixed(1), fmtTime(x.clip.from), fmtTime(x.clip.to), x.a.period, x.a.clock, teamName(x.a.side, swap), x.a.nr ?? '', x.a.name, x.a.action, x.a.score].map(esc).join(';'));
      // Kapitelmarken (z. B. fuer YouTube) gleich mit
      const chapters = ok.map((x) => `${fmtTime(x.clip.from)} ${x.a.action}${x.a.nr !== null ? ` #${x.a.nr} ${x.a.name}` : ''} (${x.a.score})`).join('\n');
      const base = `highlights_${(game.heim || 'heim').replace(/\W+/g, '_')}_${(game.gast || 'gast').replace(/\W+/g, '_')}`;
      download(`${base}.csv`, `\ufeff${lines.join('\n')}`, 'text/csv');
      download(`${base}_kapitel.txt`, chapters, 'text/plain');
    }
    teamSel.addEventListener('change', () => { players(); fill(); });
    playerSel.addEventListener('change', fill);
    hlRender = () => {
      teamSel.value = hlPick.side || ''; players();
      playerSel.value = hlPick.nr !== null ? `${hlPick.side}|${hlPick.nr}` : '';
      fill();
    };
    hlRender();
    return h('div', { class: 'card stack', id: 'hl-card', style: { background: 'var(--panel2)' } },
      h('h3', {}, 'Highlights'),
      h('p', { class: 'hint small' }, 'Play-by-Play, Anzeigetafel und Video zusammen: Jede Aktion wird über die Spieluhr ins Video gelegt, Körbe genau auf den Moment, in dem die Tafel den neuen Stand zeigt. Klick auf einen Spieler im Boxscore wählt seine Szenen.'),
      h('div', { class: 'row' }, teamSel, playerSel),
      h('div', { class: 'row', style: { gap: '12px' } }, ...kindBoxes),
      h('div', { class: 'row' }, h('button', { class: 'btn primary', onClick: playAll }, '▶ Alle abspielen'), h('button', { class: 'btn', onClick: exportCsv }, 'Schnittliste exportieren'), info),
      list);
  }

  // Alle Aktionen aus dem Play-by-Play, mit Sprung ins Video (Spielzeit -> Videozeit ueber die gescannte Spieluhr)
  function actionsTable(r, nameA, nameB, swap) {
    const sm = game.scan?.samples?.length ? smoothSamples(game.scan.samples, scoreOpts(game)) : null;
    const filter = h('select', { 'aria-label': 'Aktionen filtern', onChange: () => fill() },
      ...['Alle', 'Körbe', 'Freiwürfe', 'Fouls', 'Wechsel', 'Auszeiten'].map((x) => h('option', { value: x }, x)));
    const tbody = h('tbody');
    const match = (a, f) => f === 'Alle' || (f === 'Körbe' && a.pts > 1) || (f === 'Freiwürfe' && /Freiwurf/.test(a.action))
      || (f === 'Fouls' && /Foul|Gefoult/.test(a.action)) || (f === 'Wechsel' && /gewechselt/.test(a.action)) || (f === 'Auszeiten' && a.action === 'Auszeit');
    function fill() {
      clear(tbody);
      for (const a of r.actions) {
        if (!match(a, filter.value)) continue;
        const t = Number.isFinite(a.t) ? a.t : sm && a.sec !== null ? sceneTime(a, sm, swap) : null;
        const team = a.side === 'A' ? nameA : a.side === 'B' ? nameB : '?';
        tbody.append(h('tr', { style: { cursor: 'default' } },
          h('td', {}, h('button', { class: 'play', disabled: t === null, title: t === null ? 'Erst das Video scannen' : `Videozeit ${fmtTime(t)}`, onClick: () => ctx.playScene(t) }, '▶')),
          h('td', { class: 'num' }, `V${a.period} · ${a.clock ?? '–'}`, t !== null ? h('div', { class: 'dim small' }, fmtTime(t)) : null),
          h('td', { class: (a.side === 'A') !== swap ? 'team-home' : 'team-away' }, team),
          h('td', {}, a.action, a.nr !== null ? h('div', { class: 'dim small' }, `#${a.nr} ${a.name}`) : null),
          h('td', { class: 'num' }, a.score)));
      }
    }
    fill();
    return h('div', { class: 'stack', style: { gap: '6px' } },
      h('h3', {}, `Alle Aktionen (${r.actions.length})`),
      h('div', { class: 'row' }, filter, h('span', { class: 'small muted' }, sm ? '▶ springt zur Szene im Video.' : 'Nach dem Scan springt ▶ zur Szene im Video.')),
      h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, ...['', 'Zeit', 'Team', 'Aktion', 'Stand'].map((x) => h('th', {}, x)))), tbody)));
  }

  render();
  return { el };
}
