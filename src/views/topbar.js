import * as store from '../store.js';
import { h } from '../ui/dom.js';

export function topbar(session) {
  return h('header', { class: 'topbar' },
    h('a', { class: 'brand', href: '#/' },
      h('span', { class: 'logo', html: '<svg width="18" height="18" viewBox="0 0 30 30" aria-hidden="true"><circle cx="15" cy="15" r="9" fill="none" stroke="#0A0E0D" stroke-width="2.5"/><path d="M6 15h18M15 6v18" stroke="#0A0E0D" stroke-width="2.5"/></svg>' }),
      'ProStats V2'),
    h('span', { class: `badge ${store.remote ? 'ok' : 'warn'}` }, store.remote ? 'Cloud' : 'Lokal'),
    h('a', { class: 'btn sm ghost', href: '#/teams' }, 'Mannschaften'),
    h('span', { class: 'spacer' }),
    store.remote ? h('span', { class: 'muted small' }, session?.user?.email || '') : null,
    store.remote ? h('button', { class: 'btn sm ghost', onClick: async () => { await store.signOut(); location.hash = '#/'; } }, 'Abmelden') : null);
}
