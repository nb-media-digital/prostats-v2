// Schritt 5: Prüfbericht – misst die ganze Kette an einem echten Spiel (Tafel → Bericht → Körbe → Clips)
// und führt durch die Schnellprüfung: unsichere Körbe zuerst, je Korb der Clip −8 s bis +2 s.
import * as store from '../store.js';
import { h, clear, toast, fmtTime, download } from '../ui/dom.js';
import { reportFor, exportReport, deviceInfo, rowKey, GRUENDE, UNSICHER, FEHLER, CLIP } from '../core/pruefung.js';
import { APP_VERSION } from '../version.js';

const pct = (v) => (v === null || v === undefined ? '–' : `${Math.round(v * 100)} %`);
const dur = (s) => (s === null || s === undefined ? '–' : s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')} h` : fmtTime(s));
const FEHLER_KEYS = Object.keys(FEHLER);

export function pruefPanel(ctx) {
  const { game } = ctx;
  let rep = null;
  let review = null;          // { keys: [...], i, sub: null | 'falsch' | 'spieler', typed: '' }
  let lastTick = null;        // Prüfzeit messen: Zeit zwischen zwei Antworten (Pausen über 60 s zählen nicht)

  const sideName = (side) => (side === 'home' ? game.heim : game.gast);
  const roster = (side) => {
    const r = game.report;
    if (!r?.teams) return [];
    const tk = (side === 'home') !== !!game.report_swap ? 'A' : 'B';
    return r.teams[tk]?.spieler || [];
  };
  const pmeta = () => game.calibration?.pruefung || {};

  const el = h('div', { class: 'panel pruef' });

  // ---------------------------------------------------------------------------------- Übersicht
  function stat(v, l, title) { return h('div', { class: 'stat', title: title || null }, h('div', { class: 'v' }, v), h('div', { class: 'l' }, l)); }

  function renderOverview() {
    clear(el);
    el.append(h('h2', {}, 'Prüfbericht'));
    if (game.calibration?.live) {
      el.append(h('p', { class: 'hint' }, 'Dieses Spiel wurde selbst gezählt. Der Prüfbericht misst die automatische Auswertung (Tafel-Scan + Spielbericht).'));
      return;
    }
    if (!game.scan?.samples?.length) {
      el.append(h('p', { class: 'hint' }, 'Noch kein Scan. Erst die Anzeigetafel einrichten und scannen (Reiter 1 und 2), dann den Spielbericht laden und unter „Körbe“ abgleichen.'),
        h('div', { class: 'row' }, h('button', { class: 'btn', onClick: () => ctx.showTab('scan') }, 'Zum Scan')));
      return;
    }
    rep = reportFor(game);
    const k = rep.koerbe;
    const b = k.bericht;
    el.append(h('p', { class: 'hint' }, 'Misst die ganze Kette an diesem Spiel. Danach mit der Schnellprüfung jeden Korb kurz ansehen – die App rechnet daraus, wie oft sie automatisch richtig lag.'));

    // Kennzahlen
    const stats = h('div', { class: 'stats' },
      stat(dur(rep.video.laenge_s), 'Videolänge'),
      stat(rep.scan.dauer_s === null ? '–' : dur(rep.scan.dauer_s), rep.scan.tempo ? `Scan-Dauer · ${String(rep.scan.tempo).replace('.', ',')}× Echtzeit` : 'Scan-Dauer',
        rep.scan.dauer_s === null ? 'Dieser Scan stammt von einer älteren Version (ohne Zeitmessung). Für die Messung einmal neu scannen.' : `${rep.scan.laeufe} Lauf/Läufe, gemessen von Start bis Ende`),
      stat(pct(rep.tafel.anteil), 'Tafel lesbar', `${dur(rep.tafel.lesbar_s)} von ${dur(rep.tafel.gescannt_s)} gescannt · Einzelbilder passend: ${pct(rep.tafel.einzelbilder_passend)}`),
      stat(`${k.tafel.home.koerbe}:${k.tafel.away.koerbe}`, 'Körbe laut Tafel', `Punkte laut Tafel ${k.tafel.home.punkte}:${k.tafel.away.punkte}`),
      stat(b ? `${b.home.koerbe}:${b.away.koerbe}` : '–', `Körbe laut ${rep.bericht.quelle === 'play-by-play' ? 'Play-by-Play' : rep.bericht.quelle === 'teamsl' ? 'Spielbericht' : 'Bericht'}`, b ? `Punkte laut Bericht ${b.home.punkte}:${b.away.punkte}` : 'Kein Bericht geladen'),
      stat(b ? `${k.zugeordnet.gesamt} / ${b.home.koerbe + b.away.koerbe}` : '–', 'Automatisch zugeordnet', `Heim ${k.zugeordnet.home}, Gast ${k.zugeordnet.away} · davon ohne Hinweis: ${k.sicher.gesamt}`),
      stat(String(k.nicht_zugeordnet.gesamt), 'Nicht zugeordnet'),
      stat(rep.zeit.n ? `${String(rep.zeit.mittel_s).replace('.', ',')} / ${String(rep.zeit.max_s).replace('.', ',')} s` : '–', 'Zeitabweichung Ø / max',
        rep.zeit.quelle === 'spieluhr' ? `Tafel gegen Play-by-Play-Spieluhr, ${rep.zeit.n} Körbe. Im Schnitt zeigt die Tafel den Korb ${String(rep.zeit.mittel_vorzeichen_s).replace('.', ',')} s nach dem Bericht.`
          : rep.zeit.quelle === 'spielminute' ? `Gescannte Spielzeit gegen die Spielminute im Spielbericht (0 = in der richtigen Minute), ${rep.zeit.n} Körbe.` : 'Braucht einen Bericht.'),
      stat(endText(rep.endstand), rep.endstand.gleich === null ? 'Endstand Tafel' : rep.endstand.gleich ? 'Endstand Tafel = Bericht' : 'Endstand Tafel ≠ Bericht'));
    el.append(stats);

    // Abschnitte ohne sichere Ablesungen (aus dem Verlauf, nie still übersprungen)
    const L = rep.tafel.luecken || [];
    if (L.length) {
      const mm = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
      el.append(h('div', { class: 'card warn-box stack' }, h('div', { class: 'small' }, h('b', {}, `${L.length} ${L.length === 1 ? 'Abschnitt' : 'Abschnitte'} ohne sichere Ablesungen (${dur(rep.tafel.luecken_s)})`)),
        ...L.map((g) => h('div', { class: 'small' }, `${g.viertel ? `Viertel ${g.viertel}: ` : ''}${g.art === 'unlesbar' ? 'Tafel nicht lesbar' : 'nicht gescannt'} von ${mm(g.von_s)} bis ${mm(g.bis_s)}`))));
    }

    // Gründe
    const gr = Object.entries(k.nicht_zugeordnet.gruende);
    if (gr.length) {
      el.append(h('div', { class: 'pr-reasons' }, h('h3', {}, 'Nicht zugeordnet – warum'),
        h('ul', {}, ...gr.sort((x, y) => y[1] - x[1]).map(([g, n]) => h('li', {}, h('b', { class: 'num' }, String(n)), ' ', GRUENDE[g] || g)))));
    }
    if (!game.events?.length) {
      el.append(h('p', { class: 'hint', style: { color: 'var(--warn)' } }, 'Noch nicht abgeglichen: unter „Körbe“ auf „Abgleichen“ tippen, dann gibt es hier die Körbe zum Prüfen.'),
        h('div', { class: 'row' }, h('button', { class: 'btn', onClick: () => ctx.showTab('events') }, 'Zu „Körbe“')));
    } else if (!game.report?.teams) {
      el.append(h('p', { class: 'hint' }, 'Ohne Spielbericht kann die App keine Schützen zuordnen. Unter „Spielbericht“ das TeamSL-PDF oder die Play-by-Play-Aufnahme laden und neu abgleichen.'));
    }

    // Schnellprüfung
    const p = rep.pruefung;
    const unsure = rep.items.filter((x) => x.unsicher.length).length;
    if (rep.items.length) {
      el.append(h('div', { class: 'card stack pr-start' },
        h('h3', {}, 'Schnellprüfung'),
        h('p', { class: 'small muted', style: { margin: 0 } }, `${rep.items.length} Körbe, davon ${unsure} unsicher (kommen zuerst). Je Korb läuft der Clip ${CLIP.vor} s davor bis ${CLIP.nach} s danach. Tastatur: J = Stimmt, K = Falsch, N = anderer Spieler, ←/→ = zurück/weiter, Leertaste = Clip nochmal.`),
        h('div', { class: 'pr-progress' }, h('span', { style: { width: `${rep.items.length ? (p.geprueft / rep.items.length) * 100 : 0}%` } })),
        h('div', { class: 'row' },
          h('button', { class: 'btn primary big', onClick: () => startReview(false) }, p.geprueft ? (p.offen ? `Weiter prüfen (${p.offen} offen)` : 'Nochmal durchgehen') : 'Schnellprüfung starten'),
          p.geprueft && p.offen ? h('button', { class: 'btn', onClick: () => startReview(true) }, 'Von vorne') : null,
          h('span', { class: 'small muted' }, `geprüft ${p.geprueft} / ${rep.items.length} · Prüfzeit ${dur(pmeta().dauer_s || 0)}`))));
    }

    // Ergebnis der Prüfung
    if (p.geprueft) {
      const fa = Object.entries(p.fehlerarten);
      el.append(h('div', { class: 'stack' },
        h('h3', {}, 'Automatisch richtig'),
        h('div', { class: 'stats' },
          stat(pct(p.quote), `Gesamt · ${p.bestaetigt} von ${p.geprueft}`),
          stat(pct(p.home.quote), `${sideName('home')} · ${p.home.bestaetigt}/${p.home.geprueft}`),
          stat(pct(p.away.quote), `${sideName('away')} · ${p.away.bestaetigt}/${p.away.geprueft}`)),
        fa.length ? h('p', { class: 'small muted', style: { margin: 0 } }, 'Fehlerarten: ', fa.map(([key, n]) => `${fehlerLabel(key)} ${n}`).join(' · ')) : null));
    }

    el.append(h('div', { class: 'row' },
      h('button', { class: 'btn', onClick: doExport }, '⬇ pruefbericht.json'),
      h('span', { class: 'small muted' }, 'Nur Zahlen, Zeiten, Spielstände, Trikotnummern und Fehlerarten – keine Namen, keine Bilder, kein Video.')));
  }

  function endText(e) {
    const t = e.tafel ? `${e.tafel.home ?? '–'}:${e.tafel.away ?? '–'}` : '–';
    if (!e.bericht) return t;
    return e.gleich ? `${t} ✓` : `${t} ≠ ${e.bericht.home}:${e.bericht.away}`;
  }
  const fehlerLabel = (key) => (key === 'anderer_spieler' ? 'anderer Spieler' : key.startsWith('falsch:') ? (FEHLER[key.slice(7)] || 'falsch ohne Grund') : key);

  // ---------------------------------------------------------------------------------- Schnellprüfung
  const rowOf = (key) => (game.events || []).find((r) => rowKey(r) === key && !r.missed);
  const itemOf = (key) => rep?.items.find((x) => x.key === key);

  function startReview(fromStart) {
    rep = reportFor(game);
    const keys = rep.items.map((x) => x.key);
    if (!keys.length) return;
    let i = 0;
    if (!fromStart) { const open = keys.findIndex((k) => !rowOf(k)?.pruefung?.v); i = open >= 0 ? open : 0; }
    review = { keys, i, sub: null, typed: '' };
    lastTick = Date.now();
    renderReview();
    playCurrent();
  }

  function stopReview() {
    review = null;
    ctx.flush();
    renderOverview();
  }

  function playCurrent() {
    if (!review) return;
    const r = rowOf(review.keys[review.i]);
    if (!r || r.t === null || r.t === undefined) return;
    if (!ctx.url) return;
    ctx.playList([{ from: Math.max(0, r.t - CLIP.vor), to: r.t + CLIP.nach }]);
  }

  function go(d) {
    if (!review) return;
    review.i = Math.min(review.keys.length - 1, Math.max(0, review.i + d));
    review.sub = null; review.typed = '';
    renderReview(); playCurrent();
  }

  function tick() {
    const now = Date.now();
    const add = lastTick ? Math.min(60, (now - lastTick) / 1000) : 0;
    lastTick = now;
    const m = pmeta();
    ctx.save({ calibration: { ...(game.calibration || {}), pruefung: { ...m, dauer_s: Math.round((m.dauer_s || 0) + add), zuletzt: new Date(now).toISOString() } } });
  }

  function answer(patch, rowPatch = {}) {
    const key = review.keys[review.i];
    const rows = (game.events || []).map((r) => {
      if (rowKey(r) !== key || r.missed) return r;
      const prevAuto = r.pruefung?.nrAuto !== undefined ? r.pruefung.nrAuto : r.nr ?? null;
      return { ...r, ...rowPatch, pruefung: { ...patch, nrAuto: prevAuto, t: r.t ?? null, am: new Date().toISOString() } };
    });
    ctx.save({ events: rows });
    tick();
    review.sub = null; review.typed = '';
    if (review.i < review.keys.length - 1) go(1);
    else { toast('Alle Körbe geprüft.', 'ok'); stopReview(); }
  }

  const sayOk = () => {
    const r = rowOf(review.keys[review.i]);
    // „Stimmt“ nach einer Spieler-Korrektur: die Nummer bleibt die korrigierte; zurück zur automatischen nur über „Anderer Spieler“
    answer({ v: 'ok' }, r?.pruefung?.v === 'spieler' && r.pruefung.nrAuto !== undefined ? { nr: r.pruefung.nrAuto, name: nameOf(r.side, r.pruefung.nrAuto) } : {});
  };
  const sayWrong = (grund) => answer({ v: 'falsch', grund: grund || null });
  const nameOf = (side, nr) => roster(side).find((p) => String(p.nr) === String(nr))?.name || '';
  const sayPlayer = (nr) => {
    const key = review.keys[review.i];
    const r = rowOf(key);
    if (!r) return;
    const auto = r.pruefung?.nrAuto !== undefined ? r.pruefung.nrAuto : r.nr ?? null;
    const n = String(nr).trim();
    if (!n) return;
    if (auto !== null && String(auto) === n) { sayOk(); return; }    // gleiche Nummer = stimmt doch
    answer({ v: 'spieler', nr: n }, { nr: n, name: nameOf(r.side, n), edited: true });
  };

  function renderReview() {
    clear(el);
    rep = reportFor(game);
    const key = review.keys[review.i];
    const r = rowOf(key), x = itemOf(key);
    const total = review.keys.length;
    const done = review.keys.filter((k) => rowOf(k)?.pruefung?.v).length;
    el.append(h('div', { class: 'pr-top' },
      h('div', {}, h('b', {}, `Korb ${review.i + 1} von ${total}`), h('span', { class: 'small muted' }, ` · geprüft ${done} · Prüfzeit ${dur(Math.round(pmeta().dauer_s || 0))}`)),
      h('button', { class: 'btn sm', onClick: stopReview }, 'Fertig')),
      h('div', { class: 'pr-progress' }, h('span', { style: { width: `${(done / total) * 100}%` } })));
    if (!r || !x) { el.append(h('p', { class: 'hint' }, 'Dieser Korb ist nach einem neuen Abgleich nicht mehr da.'), navRow()); return; }

    const v = r.pruefung?.v;
    // Beurteilt wird immer die automatische Zuordnung (nach „Anderer Spieler“ steht die Korrektur darunter)
    const autoNr = r.pruefung?.nrAuto !== undefined ? r.pruefung.nrAuto : r.nr ?? null;
    const autoName = autoNr === r.nr ? r.name : nameOf(r.side, autoNr);
    const who = autoNr ? `#${autoNr}${autoName ? ` ${autoName}` : ''}` : 'Spieler unbekannt';
    const when = [r.viertel ? `V${r.viertel}` : '', r.clock || '', r.t !== null && r.t !== undefined ? `Video ${fmtTime(r.t)}` : 'ohne Videozeit'].filter(Boolean).join(' · ');
    el.append(h('div', { class: `pr-card ${x.unsicher.length ? 'unsure' : ''}` },
      h('div', { class: 'pr-what' },
        h('span', { class: `pr-team team-${r.side}` }, sideName(r.side)),
        h('span', { class: 'pr-pts' }, x.korrektur ? `Korrektur ${r.pts}` : `+${r.pts}`),
        h('span', { class: 'pr-score num' }, r.score || '')),
      h('div', { class: 'pr-who' }, who),
      h('div', { class: 'small muted' }, when),
      x.unsicher.length || x.grund ? h('div', { class: 'pr-flags' },
        ...x.unsicher.map((u) => h('span', { class: 'badge warn' }, UNSICHER[u] || u)),
        x.grund ? h('span', { class: 'badge' }, GRUENDE[x.grund] || x.grund) : null,
        x.abw !== null ? h('span', { class: 'badge' }, `Abweichung ${String(x.abw).replace('.', ',')} s`) : null) : null,
      v ? h('div', { class: 'pr-verdict small' }, 'Bisher: ', h('b', {}, v === 'ok' ? 'stimmt' : v === 'falsch' ? `falsch${r.pruefung.grund ? ` (${FEHLER[r.pruefung.grund]})` : ''}` : `anderer Spieler #${r.pruefung.nr} (automatisch #${r.pruefung.nrAuto ?? '?'})`)) : null,
      !ctx.url ? h('p', { class: 'hint small', style: { margin: 0, color: 'var(--warn)' } }, 'Video auswählen (links), dann läuft der Clip zu jedem Korb automatisch.') : null));

    if (review.sub === 'falsch') {
      el.append(h('div', { class: 'pr-sub' }, h('div', { class: 'small muted' }, 'Was ist falsch?'),
        h('div', { class: 'pr-grid' },
          ...FEHLER_KEYS.map((g, i) => h('button', { class: 'btn big', onClick: () => sayWrong(g) }, h('kbd', {}, String(i + 1)), FEHLER[g])),
          h('button', { class: 'btn big ghost', onClick: () => sayWrong(null) }, h('kbd', {}, 'K'), 'Ohne Grund')),
        h('button', { class: 'btn sm ghost', onClick: () => { review.sub = null; renderReview(); } }, 'Abbrechen (Esc)')));
    } else if (review.sub === 'spieler') {
      const list = roster(r.side);
      const inp = h('input', { type: 'number', inputmode: 'numeric', min: 0, max: 99, placeholder: 'Nr.', value: review.typed, class: 'pr-nr',
        onInput: (e) => { review.typed = e.target.value; },
        onKeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); sayPlayer(inp.value); } else if (e.key === 'Escape') { review.sub = null; renderReview(); } } });
      el.append(h('div', { class: 'pr-sub' }, h('div', { class: 'small muted' }, `Wer hat für ${sideName(r.side)} getroffen? Nummer antippen oder eintippen + Enter.`),
        list.length ? h('div', { class: 'pr-nrs' }, ...list.map((p) => h('button', { class: `btn ${String(p.nr) === String(r.nr) ? 'on' : ''}`, title: p.name || '', onClick: () => sayPlayer(p.nr) }, `#${p.nr}`))) : null,
        h('div', { class: 'row' }, inp, h('button', { class: 'btn primary', onClick: () => sayPlayer(inp.value) }, 'Übernehmen'),
          h('button', { class: 'btn sm ghost', onClick: () => { review.sub = null; renderReview(); } }, 'Abbrechen (Esc)'))));
      setTimeout(() => { if (matchMedia('(pointer: fine)').matches) inp.focus(); }, 0);
    } else {
      el.append(h('div', { class: 'pr-answers' },
        h('button', { class: `btn big ok ${v === 'ok' ? 'on' : ''}`, onClick: sayOk }, h('kbd', {}, 'J'), '✓ Stimmt'),
        h('button', { class: `btn big bad ${v === 'falsch' ? 'on' : ''}`, onClick: () => { review.sub = 'falsch'; renderReview(); } }, h('kbd', {}, 'K'), '✗ Falsch'),
        h('button', { class: `btn big ${v === 'spieler' ? 'on' : ''}`, disabled: x.korrektur, onClick: () => { review.sub = 'spieler'; review.typed = ''; renderReview(); } }, h('kbd', {}, 'N'), 'Anderer Spieler')));
    }
    el.append(navRow());
  }

  function navRow() {
    return h('div', { class: 'pr-nav' },
      h('button', { class: 'btn', disabled: review.i === 0, onClick: () => go(-1) }, '← Zurück'),
      h('button', { class: 'btn', onClick: playCurrent, disabled: !ctx.url }, '↻ Clip nochmal'),
      h('button', { class: 'btn', disabled: review.i >= review.keys.length - 1, onClick: () => go(1) }, 'Weiter →'),
      h('button', { class: 'btn ghost', onClick: () => {
        const next = review.keys.findIndex((k, j) => j > review.i && !rowOf(k)?.pruefung?.v);
        if (next >= 0) { review.i = next; review.sub = null; renderReview(); playCurrent(); } else toast('Keine offenen Körbe mehr dahinter.', 'info');
      } }, 'Nächster offener'));
  }

  // Tastatur (nur während der Schnellprüfung; vor den Tasten der Spielansicht, damit ←/→ nicht spulen)
  const onKey = (e) => {
    if (!review) return;
    const tag = document.activeElement?.tagName;
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(tag)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key;
    let handled = true;
    if (review.sub === 'falsch') {
      const n = Number(k);
      if (n >= 1 && n <= FEHLER_KEYS.length) sayWrong(FEHLER_KEYS[n - 1]);
      else if (k === 'k' || k === 'K') sayWrong(null);
      else if (k === 'Escape') { review.sub = null; renderReview(); }
      else handled = false;
    } else if (review.sub === 'spieler') {
      if (/^[0-9]$/.test(k)) { review.typed = (review.typed + k).slice(0, 2); renderReview(); }
      else if (k === 'Enter') sayPlayer(review.typed);
      else if (k === 'Escape') { review.sub = null; renderReview(); }
      else handled = false;
    } else if (k === 'j' || k === 'J') sayOk();
    else if (k === 'k' || k === 'K') { review.sub = 'falsch'; renderReview(); }
    else if ((k === 'n' || k === 'N') && !itemOf(review.keys[review.i])?.korrektur) { review.sub = 'spieler'; review.typed = ''; renderReview(); }
    else if (k === 'ArrowRight' || k === 'ArrowDown') go(1);
    else if (k === 'ArrowLeft' || k === 'ArrowUp') go(-1);
    else if (k === ' ' || e.code === 'Space') playCurrent();
    else if (k === 'Escape') stopReview();
    else handled = false;
    if (handled) { e.preventDefault(); e.stopPropagation(); }
  };
  window.addEventListener('keydown', onKey, true);

  // ---------------------------------------------------------------------------------- Export
  async function doExport() {
    const r = reportFor(game);
    let hall = null;
    try { const id = game.calibration?.setup?.hallId; if (id) hall = (await store.halls.list()).find((x) => x.id === id) || null; } catch { /* ohne Halle */ }
    const preset = game.calibration?.preset?.name || hall?.name || game.halle || null;
    const kamera = {
      standort: hall?.kamera || null,
      ausgleich: r.scan.kamera_ausgleich,
      aufloesung: r.scan.aufloesung || (ctx.video?.videoWidth ? [ctx.video.videoWidth, ctx.video.videoHeight] : null),
      schritt_s: r.scan.schritt_s,
      spuren: r.scan.spuren,
      zweitmeinung: r.scan.zweitmeinung,
      vorlage_quelle: game.calibration?.preset?.quelle || (hall ? 'halle' : null),
    };
    const data = exportReport(r, {
      appVersion: APP_VERSION,
      geraet: deviceInfo(navigator, { width: screen.width, height: screen.height, dpr: window.devicePixelRatio || 1 }),
      hallenPreset: preset, kamera, pruefDauerS: Math.round(pmeta().dauer_s || 0),
    });
    download('pruefbericht.json', JSON.stringify(data, null, 2));
    toast('pruefbericht.json gespeichert.', 'ok');
  }

  renderOverview();
  return {
    el,
    destroy() { window.removeEventListener('keydown', onKey, true); if (review) ctx.flush(); },
  };
}
