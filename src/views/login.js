import * as store from '../store.js';
import { h } from '../ui/dom.js';

export function renderLogin(root) {
  const email = h('input', { type: 'email', autocomplete: 'email', required: true, placeholder: 'name@beispiel.de' });
  const pw = h('input', { type: 'password', autocomplete: 'current-password', required: true, placeholder: 'Mindestens 8 Zeichen' });
  const msg = h('div', { class: 'msg', style: { display: 'none' } });
  const show = (text, kind = '') => { msg.textContent = text; msg.className = `msg ${kind}`; msg.style.display = 'block'; };

  const run = async (fn) => {
    if (!email.value) return show('Bitte E-Mail eingeben.', 'err');
    try { await fn(); } catch (e) { show(e.message || String(e), 'err'); }
  };
  const login = () => run(async () => { await store.signIn(email.value, pw.value); });
  const register = () => run(async () => {
    if (pw.value.length < 8) throw new Error('Das Passwort braucht mindestens 8 Zeichen.');
    const data = await store.signUp(email.value, pw.value);
    if (!data.session) show('Konto angelegt. Bitte bestätige den Link in deiner E-Mail und melde dich dann an.', 'ok');
  });
  const reset = () => run(async () => { await store.resetPassword(email.value); show('Link zum Zurücksetzen ist unterwegs.', 'ok'); });

  const form = h('form', { class: 'card', onSubmit: (e) => { e.preventDefault(); login(); } },
    h('div', { class: 'brand' }, h('span', { class: 'logo', html: '<svg width="18" height="18" viewBox="0 0 30 30" aria-hidden="true"><circle cx="15" cy="15" r="9" fill="none" stroke="#0A0E0D" stroke-width="2.5"/><path d="M6 15h18M15 6v18" stroke="#0A0E0D" stroke-width="2.5"/></svg>' }), 'ProStats V2'),
    h('p', { class: 'muted', style: { margin: 0 } }, 'Spielvideo und Spielbericht synchron. Melde dich an, um deine Spiele zu öffnen.'),
    h('label', { class: 'field' }, h('span', {}, 'E-Mail'), email),
    h('label', { class: 'field' }, h('span', {}, 'Passwort'), pw),
    msg,
    h('button', { class: 'btn primary', type: 'submit' }, 'Anmelden'),
    h('div', { class: 'row', style: { justifyContent: 'space-between' } },
      h('button', { class: 'btn ghost sm', type: 'button', onClick: register }, 'Konto erstellen'),
      h('button', { class: 'btn ghost sm', type: 'button', onClick: reset }, 'Passwort vergessen?')));
  root.append(h('div', { class: 'login' }, form));
  email.focus();
  return {};
}
