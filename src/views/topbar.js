// Seitenrahmen wie im Design-Template, in zwei getrennten Bereichen:
//   Team         – Spiele der Mannschaft (Übersicht, Spiele, Spieler, Würfe, Fünfer, Verein)
//   Einzelspieler – eigenes Wurftraining (Training, Entwicklung)
// Oben: Logo, Umschalter Team | Einzelspieler, Suche, Mannschaft (nur Team), Hinweise (nur wenn es welche gibt), Nutzer.
// Links eine Icon-Leiste (PC/Tablet) mit den Punkten des aktiven Bereichs, am Handy unten.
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
  training: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.4 2.6 14.6 0 17M12 3.5c-2.6 2.4-2.6 14.6 0 17"/>',
  entwicklung: '<path d="M4 19.5h16"/><path d="M6 16l4-5 3 3 5-7"/>',
  suche: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  glocke: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  pfeil: '<path d="M6 9l6 6 6-6"/>',
};
export const icon = (k, size = 20) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[k] || ''}</svg>`;

// Navigation je Bereich. small: in der Leiste unten klein (weniger wichtig)
export const NAV_TEAM = [
  { key: 'uebersicht', href: '#/', label: 'Übersicht' },
  { key: 'spiele', href: '#/team', label: 'Spiele' },
  { key: 'spieler', href: '#/spieler', label: 'Spieler' },
  { key: 'wuerfe', href: '#/wuerfe', label: 'Würfe' },
  { key: 'fuenfer', href: '#/fuenfer', label: 'Fünfer' },
  { key: 'verein', href: '#/verein', label: 'Verein' },
  { key: 'export', href: '#/export', label: 'Export', small: true },
];
export const NAV_EINZEL = [
  { key: 'training', href: '#/einzel', label: 'Training' },
  { key: 'entwicklung', href: '#/einzel/ich', label: 'Entwicklung' },
];
export const NAV = NAV_TEAM;
const MOBILE_TEAM = ['uebersicht', 'spiele', 'spieler', 'wuerfe'];
// alte Schlüssel der Seiten → neue Navigation
const ALIAS = { start: 'uebersicht', team: 'spiele', einzel: 'training' };
const EINZEL_KEYS = new Set(['training', 'entwicklung']);
export const areaOfKey = (k) => (EINZEL_KEYS.has(k) || k === 'hilfe-einzel' ? 'einzel' : 'team');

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
  const area = areaOfKey(active);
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
  const teamBtn = h('button', { type: 'button', class: 'head-chip' }, teamBadge, h('span', { class: 'tb-txt' }, teamLbl), h('span', { class: 'icon dim', html: icon('pfeil', 16) }));
  const teamDd = dropdown(teamBtn, async (close) => {
    const d = await headData();
    if (!d.teams.length) return [h('div', { class: 'small muted', style: { padding: '10px' } }, 'Noch keine Mannschaft.'), h('a', { class: 'dd-item', href: '#/verein?tab=teams' }, '+ Mannschaft anlegen')];
    const cur = pickTeam(d.teams);
    return [...d.teams.map((t) => h('button', { type: 'button', class: 'dd-item', 'aria-pressed': String(t.id === cur?.id), onClick: () => { setCurTeam(t.id); close(); window.dispatchEvent(new HashChangeEvent('hashchange')); } },
      h('span', { class: 'tb-badge' }, t.short || initials(t.name, 3)), h('span', {}, t.name), h('span', { class: 'small muted' }, `${(t.players || []).length} Spieler`))),
    h('a', { class: 'dd-item muted', href: '#/verein?tab=teams' }, 'Mannschaften verwalten ›')];
  });
  const teamSub = h('span', { class: 'small dim tb-sub' }, '');
  teamBtn.querySelector('.tb-txt').append(teamSub);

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
    teamLbl.textContent = cur ? cur.name : (d.club?.name || 'Mannschaft anlegen');
    const ss = cur?.saison || d.club?.saison;
    teamSub.textContent = ss ? `Saison ${ss}` : '';
    const n = openTasks(d.games).length;
    bellDot.hidden = !n; bellDot.textContent = n > 9 ? '9+' : String(n);
    bellDd.hidden = !n || area !== 'team';
    const nm = d.profile?.spieler || (session?.user?.email ? session.user.email.split('@')[0] : 'Ich');
    avatar.textContent = initials(nm, 2) || 'IC';
    who.firstChild.textContent = nm;
    who.lastChild.textContent = area === 'einzel' ? 'Einzelspieler' : (cur ? `Trainer ${cur.name}` : 'Trainer');
  }).catch(() => {});

  // Umschalter der beiden Bereiche
  const sw = h('div', { class: 'area-switch', role: 'tablist', 'aria-label': 'Bereich' },
    h('a', { href: '#/', role: 'tab', 'aria-selected': String(area === 'team'), onClick: () => setArea('team') }, 'Team'),
    h('a', { href: '#/einzel', role: 'tab', 'aria-selected': String(area === 'einzel'), onClick: () => setArea('einzel') }, 'Einzelspieler'));
  bellDd.hidden = true;
  return h('header', { class: `app-head area-${area}` },
    h('a', { class: 'brand', href: area === 'einzel' ? '#/einzel' : '#/' }, h('span', { class: 'logo', html: LOGO }), h('span', { class: 'brand-t' }, 'ProStats')),
    sw,
    area === 'team' ? search : h('span', { class: 'head-gap' }),
    h('div', { class: 'head-right' }, area === 'team' ? teamDd : null, bellDd, userDd));
}

const lastShooter = () => { try { return localStorage.getItem('ps2:lastShooter') || 'Ich'; } catch { return 'Ich'; } };
const hrefOf = (n) => (n.key === 'entwicklung' ? `#/einzel/${encodeURIComponent(lastShooter())}` : n.href);
const navOf = (area) => (area === 'einzel' ? NAV_EINZEL : NAV_TEAM);

function rail(active, area) {
  const items = navOf(area);
  return h('nav', { class: 'rail', 'aria-label': 'Hauptmenü' },
    ...items.filter((n) => !n.small).map((n) => h('a', { href: hrefOf(n), 'aria-current': n.key === active ? 'page' : null }, h('span', { class: 'icon', html: icon(n.key) }), n.label)),
    h('span', { class: 'rail-sp' }),
    ...items.filter((n) => n.small).map((n) => h('a', { class: 'small-item', href: hrefOf(n), 'aria-current': n.key === active ? 'page' : null }, h('span', { class: 'icon', html: icon(n.key, 18) }), n.label)),
    h('a', { class: 'small-item', href: '#/hilfe', 'aria-current': active === 'hilfe' ? 'page' : null }, h('span', { class: 'icon', html: icon('hilfe', 18) }), 'Hilfe'));
}

function bottomNav(active, area) {
  if (area === 'einzel') {
    return h('nav', { class: 'bottomnav three', 'aria-label': 'Hauptmenü' },
      ...NAV_EINZEL.map((n) => h('a', { href: hrefOf(n), 'aria-current': n.key === active ? 'page' : null }, h('span', { class: 'icon', html: icon(n.key) }), n.label)),
      h('a', { href: '#/hilfe', 'aria-current': active === 'hilfe' ? 'page' : null }, h('span', { class: 'icon', html: icon('hilfe') }), 'Hilfe'));
  }
  const more = h('div', { class: 'more-sheet', hidden: true },
    ...NAV_TEAM.filter((n) => !MOBILE_TEAM.includes(n.key)).concat([{ key: 'hilfe', href: '#/hilfe', label: 'Hilfe' }]).map((n) => h('a', { href: n.href, 'aria-current': n.key === active ? 'page' : null }, h('span', { class: 'icon', html: icon(n.key) }), n.label)));
  const moreActive = !MOBILE_TEAM.includes(active);
  const moreBtn = h('button', { type: 'button', 'aria-current': moreActive ? 'page' : null, onClick: () => { more.hidden = !more.hidden; } }, h('span', { class: 'icon', html: icon('mehr') }), 'Mehr');
  return h('nav', { class: 'bottomnav', 'aria-label': 'Hauptmenü' },
    ...NAV_TEAM.filter((n) => MOBILE_TEAM.includes(n.key)).map((n) => h('a', { href: n.href, 'aria-current': n.key === active ? 'page' : null }, h('span', { class: 'icon', html: icon(n.key) }), n.label)),
    moreBtn, more);
}

/** Zuletzt benutzter Bereich (für Hilfe-Seite, die zu keinem Bereich gehört). */
export function setArea(a) { try { localStorage.setItem('ps2:area', a); } catch { /* egal */ } }
export function lastArea() { try { return localStorage.getItem('ps2:area') === 'einzel' ? 'einzel' : 'team'; } catch { return 'team'; } }

/** Seitenrahmen. Gibt das <main> zurück, in das die Seite ihren Inhalt hängt. */
export function shell(root, session, active) {
  active = ALIAS[active] || active;
  invalidateHead();
  // Hilfe gehört zu keinem Bereich: im zuletzt benutzten bleiben
  const area = active === 'hilfe' ? lastArea() : areaOfKey(active);
  if (active !== 'hilfe') setArea(area);
  const page = h('main', { class: `page with-nav area-${area}` });
  root.append(topbar(session, active === 'hilfe' ? (area === 'einzel' ? 'hilfe-einzel' : 'hilfe') : active), h('div', { class: 'app-body' }, rail(active, area), page), bottomNav(active, area));
  if (!store.remote) {
    page.append(h('div', { class: 'banner' }, 'Lokaler Modus: Supabase ist noch nicht verbunden. Alles wird nur in diesem Browser gespeichert.'));
  }
  return page;
}
