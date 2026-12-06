// Kopfzeile + Navigation. Am PC oben, am Handy unten als Leiste (Start · Team · Einzel · Hilfe).
import * as store from '../store.js';
import { h } from '../ui/dom.js';

export const NAV = [
  { key: 'start', href: '#/', icon: '🏠', label: 'Start' },
  { key: 'team', href: '#/team', icon: '👥', label: 'Team' },
  { key: 'einzel', href: '#/einzel', icon: '👤', label: 'Einzelspieler' },
  { key: 'verein', href: '#/verein', icon: '🛡️', label: 'Verein' },
  { key: 'hilfe', href: '#/hilfe', icon: '❓', label: 'Hilfe' },
];

export function topbar(session, active = '') {
  return h('header', { class: 'topbar' },
    h('a', { class: 'brand', href: '#/' },
      h('span', { class: 'logo', html: '<svg width="18" height="18" viewBox="0 0 30 30" aria-hidden="true"><circle cx="15" cy="15" r="9" fill="none" stroke="#0A0E0D" stroke-width="2.5"/><path d="M6 15h18M15 6v18" stroke="#0A0E0D" stroke-width="2.5"/></svg>' }),
      'ProStats'),
    h('nav', { class: 'topnav', 'aria-label': 'Bereiche' },
      ...NAV.map((n) => h('a', { href: n.href, 'aria-current': n.key === active ? 'page' : null }, n.label))),
    h('span', { class: 'spacer' }),
    h('span', { class: `badge ${store.remote ? 'ok' : 'warn'}`, title: store.remote ? 'Daten werden in deinem Konto gespeichert' : 'Daten nur in diesem Browser' }, store.remote ? 'Cloud' : 'Lokal'),
    store.remote ? h('span', { class: 'muted small user-mail' }, session?.user?.email || '') : null,
    store.remote ? h('button', { class: 'btn sm ghost', onClick: async () => { await store.signOut(); location.hash = '#/'; } }, 'Abmelden') : null);
}

function bottomNav(active) {
  return h('nav', { class: 'bottomnav', 'aria-label': 'Bereiche' },
    ...NAV.map((n) => h('a', { href: n.href, 'aria-current': n.key === active ? 'page' : null }, h('span', { class: 'bn-i', 'aria-hidden': 'true' }, n.icon), h('span', { class: 'bn-l' }, n.label === 'Einzelspieler' ? 'Einzel' : n.label))));
}

/** Seitenrahmen für die Übersichts-Seiten. Gibt das <main> zurück, in das die Seite ihren Inhalt hängt. */
export function shell(root, session, active) {
  const page = h('main', { class: 'page with-nav' });
  root.append(topbar(session, active), page, bottomNav(active));
  if (!store.remote) {
    page.append(h('div', { class: 'banner' }, 'Lokaler Modus: Supabase ist noch nicht verbunden. Alles wird nur in diesem Browser gespeichert.'));
  }
  return page;
}
