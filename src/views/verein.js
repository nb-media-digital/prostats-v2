// Verein & Voreinstellungen (#/verein): einmal anlegen, bei jedem Spiel automatisch dabei.
//   Verein → Mannschaften (Jahrgang, Liga, Saison, Trainer) → Spieler mit fester Nummer (Position, Jahrgang)
//   Hallen: Anzeigetafel-Vorlage, Spielfeld, Kamera · Gegner: frei oder mit gemerktem Kader
import * as store from '../store.js';
import { h, clear, toast } from '../ui/dom.js';
import { shell, pickTeam, setCurTeam } from './topbar.js';
import { loadTeamData } from './teamdata.js';
import { POSITIONS, teamFullName, teamShort, initials, cleanRoster, parseRosterSmart, cleanCourt, COURT_DEFAULT } from '../core/club.js';
import { kaderImport } from './kaderimport.js';

const TABS = [['teams', 'Mannschaften'], ['halls', 'Hallen'], ['opps', 'Gegner']];

export async function renderVerein(root, session) {
  const page = shell(root, session, 'verein');
  let V = { club: null, teams: [], halls: [], opps: [] };
  let presets = [];
  const q = new URLSearchParams(location.hash.split('?')[1] || '');
  let tab = TABS.some((t) => t[0] === q.get('tab')) ? q.get('tab') : 'teams';

  const clubHost = h('div');
  const tabsEl = h('div', { class: 'seg', role: 'tablist', 'aria-label': 'Bereich' });
  const editorHost = h('div');
  const listHost = h('div', { class: 'stack' });

  async function load() {
    V = await store.loadVerein();
    try { presets = await store.db.listPresets(); } catch { presets = []; }
    renderClub(); renderTabs(); renderList();
  }

  // ---------- Verein ----------
  function renderClub() {
    clear(clubHost);
    const c = V.club;
    if (!c) {
      clubHost.append(clubForm(null));
      return;
    }
    clubHost.append(h('div', { class: 'card club-card' },
      c.logo ? h('img', { class: 'club-logo', src: c.logo, alt: `Logo ${c.name}` }) : h('span', { class: 'club-badge', style: { background: c.color || 'var(--panel3)' } }, c.short || initials(c.name)),
      h('div', { class: 'club-main' }, h('div', { class: 'club-name' }, c.name), h('div', { class: 'muted small' }, ['Basketball', c.saison ? `Saison ${c.saison}` : null, `${V.teams.length} ${V.teams.length === 1 ? 'Mannschaft' : 'Mannschaften'}`].filter(Boolean).join(' · '))),
      h('button', { class: 'btn sm ghost', onClick: () => { clear(clubHost).append(clubForm(c)); } }, 'Bearbeiten')));
  }

  function clubForm(c) {
    const name = h('input', { type: 'text', value: c?.name || '', placeholder: 'z. B. TSV Peiting', required: true });
    const short = h('input', { type: 'text', value: c?.short || '', placeholder: 'z. B. TSV', maxlength: 6 });
    const color = h('input', { type: 'color', value: c?.color || '#ECEDEF' });
    const saison = h('input', { type: 'text', value: c?.saison || '', placeholder: 'z. B. 25/26' });
    const logo = logoPicker(c?.logo || null);
    return h('form', { class: 'card stack', onSubmit: async (e) => {
      e.preventDefault();
      try {
        const saved = await store.club.save({ ...(c || {}), name: name.value, short: short.value.trim(), color: color.value, saison: saison.value.trim(), logo: logo.value() });
        // Bestehende Mannschaften ohne Vereinsnamen bekommen ihn vorne dran (U16 → TSV Peiting U16)
        for (const t of V.teams) {
          const full = teamFullName(saved, teamShort(t, c));
          if (full !== t.name) await store.teams.save({ ...t, name: full, short: teamShort(t, c) });
        }
        toast('Verein gespeichert.', 'ok'); await load();
      } catch (err) { toast(err.message, 'err'); }
    } },
    h('h2', {}, c ? 'Verein bearbeiten' : '1 · Deinen Verein anlegen'),
    c ? null : h('p', { class: 'hint' }, 'Einmal anlegen – die Mannschaften heißen dann automatisch „Verein + Mannschaft“ (z. B. TSV Peiting U16).'),
    h('div', { class: 'form-grid' },
      h('label', { class: 'field span2' }, h('span', {}, 'Vereinsname'), name),
      h('label', { class: 'field' }, h('span', {}, 'Kürzel'), short),
      h('label', { class: 'field' }, h('span', {}, 'Saison'), saison),
      h('label', { class: 'field' }, h('span', {}, 'Vereinsfarbe'), color)),
    logo.el,
    h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'submit' }, 'Speichern'),
      c ? h('button', { class: 'btn ghost', type: 'button', onClick: renderClub }, 'Abbrechen') : null));
  }

  // ---------- Reiter ----------
  function renderTabs() {
    clear(tabsEl);
    const n = { teams: V.teams.length, halls: V.halls.length, opps: V.opps.length };
    for (const [k, label] of TABS) {
      tabsEl.append(h('button', { role: 'tab', 'aria-pressed': String(tab === k), 'aria-selected': String(tab === k), onClick: () => {
        tab = k; clear(editorHost); renderTabs(); renderList();
        history.replaceState(null, '', `#/verein?tab=${k}`);
      } }, `${label} (${n[k]})`));
    }
  }

  function renderList() {
    clear(listHost);
    if (tab === 'teams') teamsList();
    else if (tab === 'halls') hallsList();
    else oppsList();
  }

  const openEditor = (form) => { clear(editorHost).append(form); form.scrollIntoView({ behavior: 'smooth', block: 'start' }); form.querySelector('input')?.focus(); };

  // ---------- Mannschaften ----------
  function teamsList() {
    listHost.append(h('div', { class: 'row', style: { justifyContent: 'space-between' } },
      h('p', { class: 'hint', style: { margin: 0, flex: '1 1 260px' } }, 'Jeder Spieler hat eine feste Nummer. Steht im Spielbericht „#10 – 2 Punkte“, landet der Korb bei deinem Spieler mit der 10.'),
      h('button', { class: 'btn primary', onClick: () => openEditor(teamForm(null)) }, '+ Mannschaft')));
    if (!V.teams.length) { listHost.append(h('p', { class: 'muted' }, 'Noch keine Mannschaft. Lege deine erste mit Jahrgang und Kader an.')); return; }
    const cur = pickTeam(V.teams);
    const list = h('div', { class: 'card team-list' }, h('h2', {}, 'Mannschaften'));
    for (const t of V.teams) {
      const ps = cleanRoster(t.players);
      list.append(h('button', { type: 'button', class: 'pl-row', 'aria-pressed': String(t.id === cur?.id), onClick: () => { setCurTeam(t.id); clear(editorHost); renderList(); } },
        h('span', { class: 'team-short', style: { borderColor: t.color } }, teamShort(t, V.club) || initials(t.name)),
        h('span', { class: 'pl-n' }, h('span', {}, t.name), h('span', { class: 'small muted' }, [t.jahrgang ? `Jg. ${t.jahrgang}` : null, t.liga].filter(Boolean).join(' · ') || 'Jahrgang/Liga offen')),
        h('span', { class: 'small muted' }, `${ps.length} Spieler`)));
    }
    const kader = cur ? kaderCard(cur) : null;
    listHost.append(h('div', { class: 'dash-row v1' }, list, kader));
  }

  // Kader der gewählten Mannschaft als Tabelle (wie im Design): Nr, Spieler, Position, Jahrgang, Spiele, verknüpft mit Bericht/Video
  function kaderCard(t) {
    const ps = cleanRoster(t.players);
    const linkCell = (p) => {
      const rep = (p.spiele || []).length > 0;
      return h('td', {}, h('div', { class: 'row', style: { gap: '4px' } }, h('span', { class: `link-chip ${rep ? 'on' : ''}`, title: rep ? 'Im Spielbericht über die Nummer gefunden' : 'Noch in keinem Spielbericht' }, 'Bericht'), h('span', { class: 'link-chip vid', 'data-nr': String(p.nr) }, 'Video')));
    };
    const tbl = h('table', { class: 'tbl kader-tbl' },
      h('thead', {}, h('tr', {}, ...['Nr.', 'Spieler', 'Position', 'Jahrgang', 'Spiele', 'Verknüpft'].map((x) => h('th', { scope: 'col' }, x)))),
      h('tbody', {}, ...ps.map((p) => h('tr', {},
        h('td', {}, h('span', { class: 'pl-no' }, p.nr)),
        h('td', { class: 'b' }, h('a', { href: `#/spieler/${encodeURIComponent(p.name || '')}` }, p.name || '–')),
        h('td', { class: 'muted' }, p.pos || '–'), h('td', { class: 'muted num' }, p.jahrgang || '–'),
        h('td', { class: 'num' }, String((p.spiele || []).length)), linkCell(p)))));
    // Video: hat der Spieler Körbe mit Videostelle? (aus den ausgewerteten Spielen)
    loadTeamData().then((D) => {
      if (D.team?.id !== t.id) return;
      const withT = new Set(D.stats.flatMap((s) => s.shots.filter((x) => x.t !== null && x.t !== undefined).map((x) => x.nr)));
      tbl.querySelectorAll('.link-chip.vid').forEach((el) => { const on = withT.has(Number(el.dataset.nr)); el.classList.toggle('on', on); el.title = on ? 'Szenen im Video zugeordnet' : 'Noch keine Szene mit Videostelle'; });
    }).catch(() => {});
    return h('div', { class: 'card kader-card' },
      h('div', { class: 'row', style: { justifyContent: 'space-between', alignItems: 'flex-start' } },
        h('div', {}, h('h2', {}, `Kader · ${t.name}`), h('div', { class: 'small muted' }, [t.jahrgang ? `Jg. ${t.jahrgang}` : null, t.liga, t.saison ? `Saison ${t.saison}` : null, t.coach ? `Trainer: ${t.coach}` : null].filter(Boolean).join(' · ') || 'Jahrgang, Liga und Trainer unter „Bearbeiten“')),
        h('div', { class: 'row' }, h('button', { class: 'btn', onClick: () => openEditor(teamForm(t)) }, 'Bearbeiten / Kader importieren'), h('button', { class: 'btn primary', onClick: () => openEditor(teamForm(t)) }, '+ Spieler'))),
      ps.length ? h('div', { class: 'table-wrap' }, tbl) : h('p', { class: 'muted small' }, 'Noch kein Kader. Unter „Bearbeiten“ aus Spielbericht, Foto oder Liste erstellen.'),
      (t.ohneNr || []).length ? h('p', { class: 'small muted' }, `${t.ohneNr.length} Spieler ohne Nummer – sie bekommen ihre Nummer aus dem ersten Spielbericht.`) : null,
      h('div', { class: 'note-row small muted' }, 'Die Nummer bleibt fest. Steht im Spielbericht „#10 – 2 Punkte“, landet der Korb beim Spieler mit der 10 und die Szene in seinem Video. Trägt jemand ausnahmsweise eine andere Nummer, wird das nur für dieses Spiel geändert.'));
  }

  function teamForm(team) {
    const t = structuredClone(team || { name: '', color: V.club?.color || '#1D4ED8', players: [] });
    const short = h('input', { type: 'text', value: teamShort(t, V.club), placeholder: 'z. B. U16, Herren 1', required: true });
    const jahrgang = h('input', { type: 'text', value: t.jahrgang || '', placeholder: 'z. B. 2010/11' });
    const liga = h('input', { type: 'text', value: t.liga || '', placeholder: 'z. B. Landesliga' });
    const saison = h('input', { type: 'text', value: t.saison || V.club?.saison || '', placeholder: 'z. B. 25/26' });
    const coach = h('input', { type: 'text', value: t.coach || '', placeholder: 'optional' });
    const color = h('input', { type: 'color', value: t.color || '#1D4ED8' });
    const preview = h('div', { class: 'muted small' });
    const upd = () => { preview.textContent = `Name im Spiel: ${teamFullName(V.club, short.value) || '–'}`; };
    short.addEventListener('input', upd); upd();
    const roster = rosterEditor(t.players, { details: true, pending: t.ohneNr || [] });
    const importer = kaderImport({ names: [V.club?.name, V.club?.short, short.value].filter(Boolean), onPlayers: (ps, info) => {
      roster.addPlayers(ps);
      if (info.klasse && !short.value.trim()) { short.value = info.klasse; upd(); }
    }, onSwap: (pairs) => roster.renamePlayers(pairs) });
    return h('form', { class: 'card stack', onSubmit: async (e) => {
      e.preventDefault();
      const name = teamFullName(V.club, short.value);
      if (!name) return toast('Bitte eine Bezeichnung eintragen.', 'err');
      try {
        await store.teams.save({ id: t.id, name, short: short.value.trim(), jahrgang: jahrgang.value, liga: liga.value, saison: saison.value, coach: coach.value, color: color.value, players: roster.read(), ohneNr: roster.pending() });
        toast('Mannschaft gespeichert.', 'ok'); clear(editorHost); await load();
      } catch (err) { toast(err.message, 'err'); }
    } },
    h('h2', {}, t.id ? `${t.name} bearbeiten` : 'Neue Mannschaft'),
    h('div', { class: 'form-grid' },
      h('label', { class: 'field' }, h('span', {}, 'Mannschaft'), short),
      h('label', { class: 'field' }, h('span', {}, 'Jahrgang'), jahrgang),
      h('label', { class: 'field' }, h('span', {}, 'Liga'), liga),
      h('label', { class: 'field' }, h('span', {}, 'Saison'), saison),
      h('label', { class: 'field' }, h('span', {}, 'Trainer'), coach),
      h('label', { class: 'field' }, h('span', {}, 'Farbe'), color)),
    preview,
    h('h3', {}, 'Kader'),
    h('p', { class: 'hint', style: { margin: 0 } }, 'Kader automatisch erstellen lassen – oder unten von Hand eintragen. Spieler ohne Nummer bekommen ihre Nummer mit dem ersten Spielbericht.'),
    importer,
    roster.el,
    formButtons(t.id, () => clear(editorHost), async () => {
      if (!confirm(`Mannschaft „${t.name}“ löschen? Gespeicherte Spiele behalten ihren Kader.`)) return;
      try { await store.teams.remove(t.id); clear(editorHost); await load(); } catch (err) { toast(err.message, 'err'); }
    }));
  }

  // ---------- Hallen ----------
  function hallsList() {
    listHost.append(h('div', { class: 'row', style: { justifyContent: 'space-between' } },
      h('p', { class: 'hint', style: { margin: 0, flex: '1 1 260px' } }, 'Pro Halle merkt sich die App die Anzeigetafel (welches Feld wo, was die Erkennung gelernt hat), die Spielfeldmaße und wo die Kamera steht. Beim nächsten Spiel dort ist alles schon eingestellt.'),
      h('button', { class: 'btn primary', onClick: () => openEditor(hallForm(null)) }, '+ Halle')));
    if (!V.halls.length) { listHost.append(h('p', { class: 'muted' }, 'Noch keine Halle. Leg zuerst deine Heimhalle an.')); return; }
    const grid = h('div', { class: 'games' });
    for (const x of V.halls.slice().sort((a, b) => (b.heim ? 1 : 0) - (a.heim ? 1 : 0))) {
      const c = cleanCourt(x.court);
      const nf = Object.keys(x.board?.fields || {}).length;
      grid.append(h('button', { class: 'card game-card team-card', onClick: () => openEditor(hallForm(x)) },
        h('div', { class: 'row', style: { justifyContent: 'space-between', flexWrap: 'nowrap' } },
          h('div', { style: { minWidth: 0 } }, h('div', { class: 'teams' }, x.name), h('div', { class: 'muted small' }, x.ort || 'Ort offen')),
          h('span', { class: `badge ${x.heim ? 'ok' : ''}` }, x.heim ? 'Heim' : 'Auswärts')),
        h('div', { class: 'small' }, nf ? `Anzeigetafel: ${nf} Felder gespeichert` : h('span', { class: 'warn-text' }, 'Anzeigetafel noch nicht eingerichtet')),
        h('div', { class: 'muted small' }, `Spielfeld ${fmtM(c.laenge)} × ${fmtM(c.breite)} m · Dreier ${fmtM(c.dreier)} m${x.kamera ? ` · Kamera: ${x.kamera}` : ''}`)));
    }
    listHost.append(grid);
  }

  function hallForm(hall) {
    const x = structuredClone(hall || { name: '', heim: !V.halls.some((y) => y.heim), court: { ...COURT_DEFAULT } });
    const c = cleanCourt(x.court);
    const name = h('input', { type: 'text', value: x.name, placeholder: 'z. B. Sporthalle am Schulzentrum', required: true });
    const ort = h('input', { type: 'text', value: x.ort || '', placeholder: 'Ort' });
    const heim = h('input', { type: 'checkbox', checked: !!x.heim });
    const len = h('input', { type: 'text', inputmode: 'decimal', value: fmtM(c.laenge) });
    const wid = h('input', { type: 'text', inputmode: 'decimal', value: fmtM(c.breite) });
    const three = h('input', { type: 'text', inputmode: 'decimal', value: fmtM(c.dreier) });
    const kamera = h('input', { type: 'text', value: x.kamera || '', placeholder: 'z. B. Tribüne Mitte, erhöht' });
    const notiz = h('textarea', { rows: 2, placeholder: 'Notiz, z. B. Licht, Stativ-Platz, Tafel-Typ' }, x.notiz || '');
    let board = x.board || null;
    const boardInfo = h('div', { class: 'stack', style: { gap: '8px' } });
    const renderBoard = () => {
      clear(boardInfo);
      const nf = Object.keys(board?.fields || {});
      boardInfo.append(h('div', { class: 'small' }, nf.length ? `Gespeichert: ${nf.length} Felder (${nf.map(fieldLabel).join(', ')})` : 'Noch keine Tafel gespeichert. Am einfachsten: ein Spiel in dieser Halle anlegen, im Reiter „Anzeigetafel“ einrichten und „In Halle speichern“ drücken.'));
      const sel = h('select', {}, h('option', { value: '' }, presets.length ? 'Aus vorhandener Tafel-Vorlage übernehmen …' : 'Keine Tafel-Vorlagen vorhanden'), ...presets.map((p) => h('option', { value: p.id }, p.name)));
      boardInfo.append(h('div', { class: 'row' }, sel,
        h('button', { class: 'btn sm', type: 'button', disabled: !presets.length, onClick: () => { const p = presets.find((y) => y.id === sel.value); if (!p) return; board = structuredClone(p.calibration); renderBoard(); toast(`Tafel aus „${p.name}“ übernommen – Speichern nicht vergessen.`, 'info'); } }, 'Übernehmen'),
        nf.length ? h('button', { class: 'btn sm ghost danger', type: 'button', onClick: () => { board = null; renderBoard(); } }, 'Tafel entfernen') : null));
    };
    renderBoard();
    return h('form', { class: 'card stack', onSubmit: async (e) => {
      e.preventDefault();
      try {
        await store.halls.save({ ...x, name: name.value, ort: ort.value.trim(), heim: heim.checked, court: cleanCourt({ laenge: len.value, breite: wid.value, dreier: three.value }), kamera: kamera.value.trim(), notiz: notiz.value.trim(), board });
        toast('Halle gespeichert.', 'ok'); clear(editorHost); await load();
      } catch (err) { toast(err.message, 'err'); }
    } },
    h('h2', {}, x.id ? `${x.name} bearbeiten` : 'Neue Halle'),
    h('div', { class: 'form-grid' },
      h('label', { class: 'field span2' }, h('span', {}, 'Name der Halle'), name),
      h('label', { class: 'field' }, h('span', {}, 'Ort'), ort),
      h('label', { class: 'field check' }, heim, h('span', {}, 'Unsere Heimhalle'))),
    h('h3', {}, 'Spielfeld & Kamera'),
    h('div', { class: 'form-grid' },
      h('label', { class: 'field' }, h('span', {}, 'Länge (m)'), len),
      h('label', { class: 'field' }, h('span', {}, 'Breite (m)'), wid),
      h('label', { class: 'field' }, h('span', {}, 'Dreierlinie (m)'), three),
      h('label', { class: 'field span2' }, h('span', {}, 'Kamera-Standort'), kamera)),
    notiz,
    h('h3', {}, 'Anzeigetafel'),
    boardInfo,
    formButtons(x.id, () => clear(editorHost), async () => {
      if (!confirm(`Halle „${x.name}“ löschen? Spiele behalten ihre Einstellungen.`)) return;
      try { await store.halls.remove(x.id); clear(editorHost); await load(); } catch (err) { toast(err.message, 'err'); }
    }));
  }

  // ---------- Gegner ----------
  function oppsList() {
    listHost.append(h('div', { class: 'row', style: { justifyContent: 'space-between' } },
      h('p', { class: 'hint', style: { margin: 0, flex: '1 1 260px' } }, 'Gegneranalyse: Daten füttern (Spielberichte, Screenshots, Listen) und auswerten lassen. „Frei“: nur Name und Farbe, der Kader kommt bei jedem Spiel frisch aus dem Spielbericht. „Kader merken“: für Gegner, gegen die ihr öfter spielt – Nummern und Namen aus den Spielberichten werden gesammelt (Scouting fürs Rückspiel).'),
      h('div', { class: 'row' }, h('button', { class: 'btn primary', onClick: () => openEditor(oppForm(null, true)) }, '🔎 Gegner analysieren'), h('button', { class: 'btn', onClick: () => openEditor(oppForm(null)) }, '+ Gegner'))));
    if (!V.opps.length) { listHost.append(h('p', { class: 'muted' }, 'Noch keine Gegner gespeichert. Musst du auch nicht: Beim neuen Spiel kannst du den Gegner einfach eintippen.')); return; }
    const grid = h('div', { class: 'games' });
    for (const o of V.opps) {
      const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Speicherart', onClick: (e) => e.stopPropagation() },
        ...[['frei', 'Frei'], ['kader', 'Kader merken']].map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String((o.mode || 'frei') === k), onClick: async (e) => {
          e.stopPropagation();
          try { await store.opponents.save({ ...o, mode: k }); await load(); } catch (err) { toast(err.message, 'err'); }
        } }, l)));
      grid.append(h('div', { class: 'card game-card' },
        h('button', { class: 'link-row', onClick: () => openEditor(oppForm(o)) },
          o.logo ? h('img', { class: 'club-logo sm', src: o.logo, alt: '' }) : h('span', { class: 'team-short', style: { borderColor: o.color || 'var(--line2)' } }, o.short || initials(o.name)),
          h('span', { style: { minWidth: 0 } }, h('span', { class: 'teams', style: { display: 'block' } }, o.name),
            h('span', { class: 'muted small' }, [o.mode === 'kader' ? `${(o.players || []).length} Spieler gemerkt` : 'Kader nur je Spiel', (o.scout?.games || []).length ? `${o.scout.games.length} Spiele in der Analyse` : null].filter(Boolean).join(' · ')))),
        h('div', { class: 'row', style: { justifyContent: 'space-between' } }, seg, h('a', { class: 'btn sm primary', href: `#/gegner/${o.id}` }, '🔎 Analysieren'))));
    }
    listHost.append(grid);
  }

  function oppForm(opp, goScout = false) {
    const o = structuredClone(opp || { name: '', mode: 'frei', color: '#8D95A3', players: [] });
    const name = h('input', { type: 'text', value: o.name, placeholder: 'z. B. SC Beispiel', required: true });
    const short = h('input', { type: 'text', value: o.short || '', placeholder: 'Kürzel', maxlength: 6 });
    const color = h('input', { type: 'color', value: o.color || '#8D95A3' });
    const logo = logoPicker(o.logo || null);
    let mode = o.mode || 'frei';
    const rosterWrap = h('div', { class: 'stack' });
    const roster = rosterEditor(o.players, { details: false, empty: 0 });
    const oppImporter = kaderImport({ names: [o.name].filter(Boolean), compact: true, onPlayers: (ps) => roster.addPlayers(ps), onSwap: (pairs) => roster.renamePlayers(pairs) });
    const modeSeg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Speicherart' });
    const renderMode = () => {
      clear(modeSeg).append(...[['frei', 'Frei'], ['kader', 'Kader merken']].map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(mode === k), onClick: () => { mode = k; renderMode(); } }, l)));
      clear(rosterWrap);
      if (mode === 'kader') rosterWrap.append(h('h3', {}, 'Gemerkter Kader'), h('p', { class: 'hint', style: { margin: 0 } }, 'Füllt sich beim Spielbericht von selbst („Gegner-Kader merken“). Oder hier erstellen lassen bzw. von Hand pflegen.'), oppImporter, roster.el);
    };
    renderMode();
    return h('form', { class: 'card stack', onSubmit: async (e) => {
      e.preventDefault();
      try {
        const saved = await store.opponents.save({ ...o, name: name.value, short: short.value.trim(), color: color.value, logo: logo.value(), mode, players: mode === 'kader' ? roster.read() : (o.players || []) });
        toast('Gegner gespeichert.', 'ok'); clear(editorHost); await load();
        if (!o.id && goScout) location.hash = `#/gegner/${saved.id}`;
      } catch (err) { toast(err.message, 'err'); }
    } },
    h('h2', {}, o.id ? `${o.name} bearbeiten` : 'Neuer Gegner'),
    h('div', { class: 'form-grid' },
      h('label', { class: 'field span2' }, h('span', {}, 'Name'), name),
      h('label', { class: 'field' }, h('span', {}, 'Kürzel'), short),
      h('label', { class: 'field' }, h('span', {}, 'Farbe'), color)),
    logo.el,
    modeSeg, rosterWrap,
    formButtons(o.id, () => clear(editorHost), async () => {
      if (!confirm(`Gegner „${o.name}“ löschen?`)) return;
      try { await store.opponents.remove(o.id); clear(editorHost); await load(); } catch (err) { toast(err.message, 'err'); }
    }));
  }

  page.append(
    h('section', { class: 'dash-head' }, h('div', {}, h('div', { class: 'dash-eyebrow muted' }, 'Voreinstellungen · einmal anlegen, bei jedem Spiel dabei'), h('h1', {}, 'Verein & Voreinstellungen')), tabsEl),
    chain(),
    clubHost,
    editorHost, listHost);
  await load();
  return {};
}

// ---------- Bausteine ----------

/** Logo wählen: wird auf dem Gerät auf max. 192 px verkleinert und mit dem Verein gespeichert (kein Upload der Originaldatei). */
export function logoPicker(current) {
  let val = current || null;
  const file = h('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
  const prev = h('span', { class: 'logo-prev' });
  const draw = () => { clear(prev); prev.append(val ? h('img', { class: 'club-logo', src: val, alt: 'Logo' }) : h('span', { class: 'muted small' }, 'kein Logo')); del.style.display = val ? '' : 'none'; };
  const del = h('button', { class: 'btn sm ghost danger', type: 'button', onClick: () => { val = null; draw(); } }, 'Entfernen');
  file.addEventListener('change', async () => {
    const f = file.files[0]; file.value = '';
    if (!f) return;
    try {
      const bmp = await createImageBitmap(f);
      const s = Math.min(1, 192 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bmp.width * s)); c.height = Math.max(1, Math.round(bmp.height * s));
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      let url = c.toDataURL('image/webp', 0.9);
      if (!url.startsWith('data:image/webp') || url.length > 90000) url = c.toDataURL('image/png');
      if (url.length > 140000) url = c.toDataURL('image/jpeg', 0.85);
      val = url; draw();
    } catch { toast('Dieses Bild kann nicht gelesen werden (PNG, JPG oder WebP nehmen).', 'err'); }
  });
  draw();
  return { el: h('div', { class: 'row logo-row' }, prev, h('button', { class: 'btn sm', type: 'button', onClick: () => file.click() }, 'Logo wählen'), del, file), value: () => val };
}

/** "So hängt alles zusammen" */
function chain() {
  const box = (n, t, s, hi = false) => h('div', { class: `chain-box${hi ? ' hi' : ''}` }, h('div', { class: 'chain-k' }, n), h('div', { class: 'chain-t' }, t), h('div', { class: 'muted small' }, s));
  const arrow = () => h('span', { class: 'chain-arrow', 'aria-hidden': 'true' }, '→');
  return h('section', { class: 'card stack chain', 'aria-label': 'So hängt alles zusammen' },
    h('h2', {}, 'So hängt alles zusammen'),
    h('div', { class: 'chain-row' },
      box('1 · Verein', 'Name, Kürzel, Farbe', 'einmal anlegen'), arrow(),
      box('2 · Mannschaft', 'Jahrgang, Liga, Saison', 'z. B. U16 · Jg. 2010/11'), arrow(),
      box('3 · Spieler', 'feste Nummer', '#10 ist immer derselbe'), arrow(),
      box('Automatisch', 'Spielbericht · Körbe · Video', 'Nummer im Bericht → Spieler → Szene', true)),
    h('div', { class: 'chain-row' },
      h('div', { class: 'chain-side' }, h('b', {}, '🏟️ Halle'), h('span', { class: 'muted small' }, ' · Tafel und Spielfeld gespeichert – der Scan startet mit denselben Werten')),
      h('div', { class: 'chain-side' }, h('b', {}, '🆚 Gegner'), h('span', { class: 'muted small' }, ' · frei pro Spiel oder Kader merken'))));
}

/** Kader-Tabelle: Nummer, Name (+ Position, Jahrgang), Schnell-Eingabe. read() → Spieler. */
export function rosterEditor(players, { details = true, empty = 5, pending = [] } = {}) {
  const rows = h('div', { class: `roster${details ? ' detailed' : ''}` });
  const games = new Map((players || []).map((p) => [Number(p.nr), p.spiele || []]));
  function addRow(p = { nr: '', name: '' }) {
    const nr = h('input', { type: 'number', inputmode: 'numeric', min: 0, max: 99, value: p.nr ?? '', placeholder: 'Nr', class: 'nr', 'aria-label': 'Trikotnummer' });
    const nm = h('input', { type: 'text', value: p.name || '', placeholder: 'Name', 'aria-label': 'Name' });
    const cells = [nr, nm];
    if (details) {
      const pos = h('select', { 'aria-label': 'Position' }, h('option', { value: '' }, 'Position'), ...POSITIONS.map((x) => h('option', { value: x, selected: p.pos === x }, x)));
      const jg = h('input', { type: 'text', inputmode: 'numeric', value: p.jahrgang || '', placeholder: 'Jg.', maxlength: 4, class: 'jg', 'aria-label': 'Jahrgang' });
      const n = (p.spiele || []).length;
      cells.push(pos, jg, h('span', { class: 'muted small games-n', title: 'Spiele mit dieser Nummer im Spielbericht' }, n ? `${n} Sp.` : ''));
    }
    const row = h('div', { class: 'roster-row' }, ...cells, h('button', { class: 'btn sm ghost danger', type: 'button', 'aria-label': 'Spieler entfernen', onClick: () => row.remove() }, '✕'));
    rows.append(row);
    return nr;
  }
  cleanRoster(players).forEach((p) => addRow(p));
  (pending || []).forEach((p) => addRow({ ...p, nr: '' }));
  if (!(players || []).length && !(pending || []).length) for (let i = 0; i < empty; i++) addRow();
  const paste = h('textarea', { rows: 3, placeholder: 'Schnell einfügen: je Zeile ein Spieler, z. B.\n7 Max Muster\nHuber, Jonas  12.03.2010' });
  const rowVals = (r) => { const inp = r.querySelectorAll('input, select'); return { nr: inp[0].value, name: inp[1].value.trim() }; };
  /** Erkannte Spieler einfügen: leere Zeilen zuerst füllen, gleiche Nummer/gleicher Name wird ergänzt statt doppelt. */
  function addPlayers(list) {
    for (const p of list) {
      const rs = [...rows.children];
      const same = rs.find((r) => { const v = rowVals(r); return (p.nr !== null && v.nr !== '' && Number(v.nr) === p.nr) || (v.name && v.name.toLowerCase() === p.name.toLowerCase()); });
      const target = same || rs.find((r) => { const v = rowVals(r); return !v.nr && !v.name; });
      if (!target) { addRow({ nr: p.nr ?? '', name: p.name, jahrgang: p.jahrgang }); continue; }
      const inp = target.querySelectorAll('input, select');
      if (p.nr !== null && inp[0].value === '') inp[0].value = p.nr;
      if (!inp[1].value) inp[1].value = p.name;
      if (details && p.jahrgang && !inp[3].value) inp[3].value = p.jahrgang;
    }
  }
  const el = h('div', { class: 'stack' },
    details ? h('div', { class: 'roster-row roster-head muted small' }, h('span', {}, 'Nr'), h('span', {}, 'Name'), h('span', {}, 'Position'), h('span', {}, 'Jg.'), h('span', {}, 'Spiele'), h('span', {})) : null,
    rows,
    h('div', { class: 'row' }, h('button', { class: 'btn sm', type: 'button', onClick: () => addRow().focus() }, '+ Spieler')),
    paste);
  const all = () => {
    const out = [...rows.children].map((r) => {
      const inp = r.querySelectorAll('input, select');
      const nr = inp[0].value === '' ? null : Number(inp[0].value);
      const p = { nr, name: inp[1].value.trim(), spiele: games.get(nr) || [] };
      if (details) { if (inp[2].value) p.pos = inp[2].value; if (inp[3].value.trim()) p.jahrgang = inp[3].value.trim(); }
      return p;
    });
    return [...out, ...parseRosterSmart(paste.value)];
  };
  /** Namen umbenennen (z. B. nach „Vor- und Nachname tauschen“): [{ from, to }] */
  function renamePlayers(pairs) {
    for (const r of rows.children) {
      const inp = r.querySelectorAll('input');
      const hit = pairs.find((x) => x.from === inp[1].value.trim());
      if (hit) inp[1].value = hit.to;
    }
  }
  return {
    el, addPlayers, renamePlayers,
    /** Spieler ohne Nummer (Name eingetragen) – kommen mit dem ersten Spielbericht. */
    pending: () => all().filter((p) => p.nr === null && p.name).map(({ nr, spiele, ...rest }) => rest),
    read() {
      const out = [...rows.children].map((r) => {
        const inp = r.querySelectorAll('input, select');
        const nr = inp[0].value === '' ? null : Number(inp[0].value);
        const p = { nr, name: inp[1].value.trim(), spiele: games.get(nr) || [] };
        if (details) { if (inp[2].value) p.pos = inp[2].value; if (inp[3].value.trim()) p.jahrgang = inp[3].value.trim(); }
        return p;
      });
      return cleanRoster(all());
    },
  };
}

function formButtons(id, onCancel, onDelete) {
  return h('div', { class: 'row' },
    h('button', { class: 'btn primary', type: 'submit' }, 'Speichern'),
    h('button', { class: 'btn ghost', type: 'button', onClick: onCancel }, 'Abbrechen'),
    id ? h('button', { class: 'btn ghost danger', type: 'button', onClick: onDelete }, 'Löschen') : null);
}

const fmtM = (v) => String(Math.round(v * 100) / 100).replace('.', ',');
const FIELD_LABELS = { home: 'Heim', away: 'Gast', clock: 'Uhr', period: 'Viertel', foulsHome: 'Fouls Heim', foulsAway: 'Fouls Gast' };
const fieldLabel = (k) => FIELD_LABELS[k] || k;
