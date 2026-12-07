// Seitenrahmen wie im Design-Template: Kopfzeile (Logo, Suche, Mannschaft, Saison, Hinweise, Nutzer),
// links eine Icon-Leiste (PC/Tablet), am Handy unten eine Leiste mit „Mehr“.
import * as store from '../store.js';
import { h, clear, fmtDate } from '../ui/dom.js';
import { initials } from '../core/club.js';

const I = {
  uebersicht: '<rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/>',
  spiele: '<rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  spieler: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/>',
  wuerfe: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1"/>',
  fuenfer: '<circle cx="8" cy="9" r="3"/><circle cx="16.5" cy="9" r="3"/><path d="M2.5 19a5.5 5.5 0 0 1 11 0M11 19a5.5 5.5 0 0 1 11 0"/>',
  video: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9.5v5l4.5-2.5z"/>',
  export: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14"/>',
  verein: '<path d="M12 3l7.5 3v5.5c0 4.5-3.2 8.2-7.5 9.5-4.3-1.3-7.5-5-7.5-9.5V6z"/><path d="M9 12l2 2 4-4"/>',
  hilfe: '<circle cx="12" cy="12" r="8.5"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01"/>',
  mehr: '<circle cx="5.5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18.5" cy="12" r="1.3"/>',
  suche: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  glocke: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  pfeil: '<path d="M6 9l6 6 6-6"/>',
};
export const icon = (k, size = 20) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[k] || ''}</svg>`;

export const NAV = [
  { key: 'uebersicht', href: '#/', label: 'Übersicht' },
  { key: 'spiele', href: '#/team', label: 'Spiele' },
  { key: 'spieler', href: '#/spieler', label: 'Spieler' },
  { key: 'wuerfe', href: '#/wuerfe', label: 'Würfe' },
  { key: 'fuenfer', href: '#/fuenfer', label: 'Fünfer' },
  { key: 'video', href: '#/video', label: 'Video' },
  { key: 'export', href: '#/export', label: 'Export' },
  { key: 'verein', href: '#/verein', label: 'Verein' },
];
const MOBILE = ['uebersicht', 'spiele', 'spieler', 'wuerfe'];
// alte Schlüssel der Seiten → neue Navigation
const ALIAS = { start: 'uebersicht', team: 'spiele', einzel: 'wuerfe' };

const LOGO = '<svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true"><rect x="1" y="1" width="28" height="28" rx="9" fill="#ECEDEF"/><circle cx="15" cy="15" r="7" fill="none" stroke="#0B0C0E" stroke-width="2"/><path d="M8 15h14M15 8v14" stroke="#0B0C0E" stroke-width="2" fill="none"/></svg>';

// ---------- Aktuelle Mannschaft (für Übersicht, Spieler, Würfe, Fünfer) ----------
const CUR = 'ps2:curTeam';
export function curTeamId() { try { return localStorage.getItem(CUR) || ''; } catch { return ''; } }
export function setCurTeam(id) { try { if (id) localStorage.setItem(CUR, id); else localStorage.removeItem(CUR); } catch { /* egal */ } }
/** Aktuelle Mannschaft aus der Liste (gemerkt, sonst die erste). */
export function pickTeam(teams) {
  const id = curTeamId();
  return teams.find((t) => t.id === id) || teams[0] || null;
}

// Gemeinsame Daten für die Kopfzeile (einmal je Seitenaufbau laden)
let headCache = null;
async function headData() {
  if (headCache && Date.now() - headCache.at < 15000) return headCache;
  const [teams, games, club, profile, opps] = await Promise.all([
    store.teams.list().catch(() => []), store.db.list().catch(() => []), store.club.get().catch(() => null), store.profile.get().catch(() => null), store.opponents.list().catch(() => []),
  ]);
  headCache = { at: Date.now(), teams, games, club, profile, opps };
  return headCache;
}
export function invalidateHead() { headCache = null; }

/** Offene Schritte (Glocke): Spiele, bei denen noch etwas zu tun ist. */
function openTasks(games) {
  const out = [];
  for (const g of games) {
    if (store.areaOf(g) !== 'team') continue;
    const p = g.progress || {};
    const name = `${g.heim || 'Heim'} – ${g.gast || 'Gast'}`;
    if (p.mode === 'auto' || !p.mode) {
      if (p.video && !p.scan) out.push({ g, text: `${name}: Anzeigetafel noch nicht gescannt` });
      else if (p.scan && !p.report) out.push({ g, text: `${name}: Spielbericht fehlt noch (für Namen)` });
      else if (p.report && p.scan && !p.events) out.push({ g, text: `${name}: Körbe noch nicht abgeglichen` });
    }
  }
  return out.slice(0, 8);
}

function dropdown(btn, build) {
  const panel = h('div', { class: 'dd-panel', hidden: true, role: 'dialog' });
  const close = () => { panel.hidden = true; btn.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', outside, true); };
  const outside = (e) => { if (!panel.contains(e.target) && !btn.contains(e.target)) close(); };
  btn.setAttribute('aria-expanded', 'false');
  btn.addEventListener('click', async () => {
    if (!panel.hidden) return close();
    clear(panel).append(h('div', { class: 'muted small', style: { padding: '8px' } }, 'Lade …'));
    panel.hidden = false; btn.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', outside, true);
    try { clear(panel).append(...[].concat(await build(close))); } catch (err) { clear(panel).append(h('div', { class: 'small' }, err.message)); }
  });
  return h('div', { class: 'dd' }, btn, panel);
}

export function topbar(session, active = '') {
  // Suche
  const results = h('div', { class: 'search-res', hidden: true });
  const input = h('input', { type: 'search', 'aria-label': 'Suche', placeholder: 'Spieler, Spiele, Gegner suchen' });
  let timer = 0;
  const runSearch = async () => {
    const q = input.value.trim().toLowerCase();
    if (q.length < 2) { results.hidden = true; return; }
    const d = await headData();
    const hits = [];
    for (const t of d.teams) for (const p of t.players || []) if ((p.name || '').toLowerCase().includes(q) || String(p.nr) === q) hits.push({ href: `#/spieler/${encodeURIComponent(p.name)}`, label: `${p.nr !== null && p.nr !== undefined ? `#${p.nr} ` : ''}${p.name}`, sub: `Spieler · ${t.name}` });
    for (const g of d.games) { const n = `${g.heim || ''} ${g.gast || ''}`.toLowerCase(); if (n.includes(q)) hits.push({ href: store.areaOf(g) === 'einzel' ? `#/wurf/${g.id}` : `#/spiel/${g.id}`, label: `${g.heim || 'Heim'} – ${g.gast || 'Gast'}`, sub: `${store.areaOf(g) === 'einzel' ? 'Training' : 'Spiel'} · ${fmtDate(g.datum) || '–'}` }); }
    for (const o of d.opps) if ((o.name || '').toLowerCase().includes(q)) hits.push({ href: `#/gegner/${o.id}`, label: o.name, sub: 'Gegner · Analyse' });
    clear(results).append(...(hits.length ? hits.slice(0, 10).map((x) => h('a', { class: 'sr-item', href: x.href, onClick: () => { results.hidden = true; input.value = ''; } }, h('span', {}, x.label), h('span', { class: 'small muted' }, x.sub))) : [h('div', { class: 'small muted', style: { padding: '10px' } }, 'Nichts gefunden.')]));
    results.hidden = false;
  };
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(runSearch, 150); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { results.hidden = true; input.blur(); } if (e.key === 'Enter') results.querySelector('a')?.click(); });
  input.addEventListener('blur', () => setTimeout(() => { results.hidden = true; }, 200));
  const search = h('label', { class: 'head-search' }, h('span', { class: 'icon', html: icon('suche', 18) }), input, results);

  // Mannschaft wählen
  const teamLbl = h('span', {}, 'Mannschaft');
  const teamBadge = h('span', { class: 'tb-badge' }, '–');
  const teamBtn = h('button', { type: 'button', class: 'head-chip' }, teamBadge, teamLbl, h('span', { class: 'icon dim', html: icon('pfeil', 16) }));
  const teamDd = dropdown(teamBtn, async (close) => {
    const d = await headData();
    if (!d.teams.length) return [h('div', { class: 'small muted', style: { padding: '10px' } }, 'Noch keine Mannschaft.'), h('a', { class: 'dd-item', href: '#/verein?tab=teams' }, '+ Mannschaft anlegen')];
    const cur = pickTeam(d.teams);
    return [...d.teams.map((t) => h('button', { type: 'button', class: 'dd-item', 'aria-pressed': String(t.id === cur?.id), onClick: () => { setCurTeam(t.id); close(); window.dispatchEvent(new HashChangeEvent('hashchange')); } },
      h('span', { class: 'tb-badge' }, t.short || initials(t.name, 3)), h('span', {}, t.name), h('span', { class: 'small muted' }, `${(t.players || []).length} Spieler`))),
    h('a', { class: 'dd-item muted', href: '#/verein?tab=teams' }, 'Mannschaften verwalten ›')];
  });
  const season = h('span', { class: 'head-chip static' }, 'Saison');

  // Glocke
  const bellDot = h('span', { class: 'bell-dot', hidden: true });
  const bellBtn = h('button', { type: 'button', class: 'head-chip icon-only', 'aria-label': 'Hinweise' }, h('span', { class: 'icon', html: icon('glocke', 18) }), bellDot);
  const bellDd = dropdown(bellBtn, async () => {
    const d = await headData();
    const t = openTasks(d.games);
    if (!t.length) return [h('div', { class: 'small muted', style: { padding: '12px' } }, 'Alles erledigt – keine offenen Schritte.')];
    return [h('div', { class: 'dd-head small muted' }, 'Offene Schritte'), ...t.map((x) => h('a', { class: 'dd-item', href: `#/spiel/${x.g.id}` }, h('span', {}, x.text)))];
  });

  // Nutzer
  const avatar = h('span', { class: 'head-avatar' }, '··');
  const who = h('div', { class: 'head-who' }, h('div', { class: 'hw-n' }, '…'), h('div', { class: 'small muted hw-r' }, ''));
  const userBtn = h('button', { type: 'button', class: 'head-user' }, avatar, who);
  const userDd = dropdown(userBtn, async (close) => [
    h('div', { class: 'dd-head small muted' }, store.remote ? (session?.user?.email || 'Angemeldet') : 'Lokaler Modus – nur dieser Browser'),
    h('span', { class: `badge ${store.remote ? 'ok' : 'warn'}`, style: { margin: '4px 8px' } }, store.remote ? 'Daten in deinem Konto' : 'Daten nur in diesem Browser'),
    h('a', { class: 'dd-item', href: '#/willkommen', onClick: close }, 'Einrichtung erneut starten'),
    h('a', { class: 'dd-item', href: '#/hilfe', onClick: close }, 'Hilfe'),
    store.remote ? h('button', { type: 'button', class: 'dd-item', onClick: async () => { await store.signOut(); location.hash = '#/'; } }, 'Abmelden') : null,
  ].filter(Boolean));

  headData().then((d) => {
    const cur = pickTeam(d.teams);
    teamBadge.textContent = cur ? (cur.short || initials(cur.name, 3)) : (d.club ? initials(d.club.name, 3) : '+');
    teamLbl.textContent = cur ? `${d.club?.short || d.club?.name || ''}${d.club ? ' · ' : ''}${cur.name}` : (d.club?.name || 'Mannschaft anlegen');
    season.textContent = `Saison ${cur?.saison || d.club?.saison || '–'}`;
    const n = openTasks(d.games).length;
    bellDot.hidden = !n; bellDot.textContent = n > 9 ? '9+' : String(n);
    const nm = d.profile?.spieler || (session?.user?.email ? session.user.email.split('@')[0] : 'Ich');
    avatar.textContent = initials(nm, 2) || 'IC';
    who.firstChild.textContent = nm;
    who.lastChild.textContent = d.profile?.rolle === 'einzel' ? 'Spieler' : (cur ? `Trainer ${cur.name}` : 'Trainer');
  }).catch(() => {});

  return h('header', { class: 'app-head' },
    h('a', { class: 'brand', href: '#/' }, h('span', { class: 'logo', html: LOGO }), 'ProStats'),
    search,
    h('div', { class: 'head-right' }, teamDd, season, bellDd, userDd));
}

function rail(active) {
  return h('nav', { class: 'rail', 'aria-label': 'Hauptmenü' },
    ...NAV.map((n) => h('a', { href: n.href, 'aria-current': n.key === active ? 'page' : null }, h('span', { class: 'icon', html: icon(n.key) }), n.label)),
    h('span', { class: 'rail-sp' }),
    h('a', { href: '#/hilfe', 'aria-current': active === 'hilfe' ? 'page' : null }, h('span', { class: 'icon', html: icon('hilfe') }), 'Hilfe'));
}

function bottomNav(active) {
  const more = h('div', { class: 'more-sheet', hidden: true },
    ...NAV.filter((n) => !MOBILE.includes(n.key)).concat([{ key: 'hilfe', href: '#/hilfe', label: 'Hilfe' }]).map((n) => h('a', { href: n.href, 'aria-current': n.key === active ? 'page' : null }, h('span', { class: 'icon', html: icon(n.key) }), n.label)));
  const moreActive = !MOBILE.includes(active);
  const moreBtn = h('button', { type: 'button', 'aria-current': moreActive ? 'page' : null, onClick: () => { more.hidden = !more.hidden; } }, h('span', { class: 'icon', html: icon('mehr') }), 'Mehr');
  return h('nav', { class: 'bottomnav', 'aria-label': 'Hauptmenü' },
    ...NAV.filter((n) => MOBILE.includes(n.key)).map((n) => h('a', { href: n.href, 'aria-current': n.key === active ? 'page' : null }, h('span', { class: 'icon', html: icon(n.key) }), n.label)),
    moreBtn, more);
}

/** Seitenrahmen. Gibt das <main> zurück, in das die Seite ihren Inhalt hängt. */
export function shell(root, session, active) {
  active = ALIAS[active] || active;
  invalidateHead();
  const page = h('main', { class: 'page with-nav' });
  root.append(topbar(session, active), h('div', { class: 'app-body' }, rail(active), page), bottomNav(active));
  if (!store.remote) {
    page.append(h('div', { class: 'banner' }, 'Lokaler Modus: Supabase ist noch nicht verbunden. Alles wird nur in diesem Browser gespeichert.'));
  }
  return page;
}
