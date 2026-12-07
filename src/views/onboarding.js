// Onboarding (#/willkommen): beim ersten Start in wenigen Schritten einrichten.
//   Wofür? Team / Einzelspieler / beides → Verein + Heimhalle → Mannschaft + Jahrgang → Kader (automatisch aus
//   Spielbericht, Foto/Screenshot oder Liste) → Fertig: erstes Video mit KI analysieren.
// Fürs Handy gebaut, läuft genauso auf Tablet und PC. Jeder Schritt speichert sofort; „Später“ geht immer.
import * as store from '../store.js';
import { h, clear, toast } from '../ui/dom.js';
import { teamFullName, COURT_DEFAULT } from '../core/club.js';
import { rosterEditor, logoPicker } from './verein.js';
import { kaderImport } from './kaderimport.js';

const ROLES = {
  team: { icon: '👥', title: 'Trainer / Team', text: 'Ich werte Spiele meiner Mannschaft aus – Videos, Spielbericht, Statistik.' },
  einzel: { icon: '👤', title: 'Einzelspieler', text: 'Ich trainiere für mich – Wurftraining mit KI, Quote und Wurfform.' },
  beide: { icon: '🔁', title: 'Beides', text: 'Mannschaft auswerten und selbst trainieren.' },
};

export async function renderOnboarding(root) {
  document.body.classList.add('onb-open');
  const wrap = h('main', { class: 'onb' });
  root.append(wrap);
  const V = await store.loadVerein();
  const P = (await store.profile.get()) || {};
  const S = { rolle: P.rolle || null, club: V.club, hall: V.halls.find((x) => x.heim) || null, team: V.teams[0] || null, step: 'start' };

  const flow = () => (S.rolle === 'einzel' ? ['start', 'rolle', 'ich', 'fertig'] : S.rolle === 'beide' ? ['start', 'rolle', 'verein', 'mannschaft', 'kader', 'ich', 'fertig'] : ['start', 'rolle', 'verein', 'mannschaft', 'kader', 'fertig']);
  const go = (step) => { S.step = step; render(); wrap.scrollTop = 0; window.scrollTo(0, 0); };
  const next = () => { const f = flow(); go(f[Math.min(f.length - 1, f.indexOf(S.step) + 1)]); };
  const back = () => { const f = flow(); go(f[Math.max(0, f.indexOf(S.step) - 1)]); };
  const later = async () => { try { await store.profile.save({ rolle: S.rolle || 'team', done: true }); } catch { /* egal */ } location.hash = '#/'; };

  function frame(title, sub, body, actions, { noBack = false } = {}) {
    const f = flow(), i = f.indexOf(S.step);
    return h('div', { class: 'onb-card card stack' },
      h('div', { class: 'onb-top' },
        h('div', { class: 'onb-dots', 'aria-label': `Schritt ${i + 1} von ${f.length}` }, ...f.map((_, k) => h('span', { class: k <= i ? 'on' : '' }))),
        S.step !== 'fertig' ? h('button', { class: 'link-btn small', type: 'button', onClick: later }, 'Später einrichten') : null),
      h('h1', { class: 'onb-h' }, title),
      sub ? h('p', { class: 'muted onb-sub' }, sub) : null,
      body,
      h('div', { class: 'onb-actions' },
        noBack || i === 0 ? h('span') : h('button', { class: 'btn ghost', type: 'button', onClick: back }, 'Zurück'),
        ...actions));
  }

  const steps = {
    start: () => frame('Willkommen bei ProStats', 'Die KI trägt ein – du bestätigst. Statt jede Aktion abzutippen, liest ProStats die Daten selbst:',
      h('div', { class: 'onb-feats' },
        feat('📺', 'Anzeigetafel im Video', 'Spielstand, Uhr, Viertel und Fouls – Minute für Minute, mit Videozeit.'),
        feat('📄', 'Spielbericht synchronisieren', 'TeamSL-PDF oder Play-by-Play: jeder Korb bekommt Spieler und Videostelle.'),
        feat('🏀', 'Wurftraining mit KI', 'Ball, Korb und Wurfform erkennt die Kamera – Treffer zählen sich selbst.'),
        feat('🔒', 'Videos bleiben bei dir', 'Alles läuft auf deinem Gerät. Gespeichert werden nur die Daten.')),
      [h('button', { class: 'btn primary', type: 'button', onClick: next }, 'Los geht’s')], { noBack: true }),

    rolle: () => {
      const tiles = h('div', { class: 'onb-roles' }, ...Object.entries(ROLES).map(([k, r]) => h('button', { type: 'button', class: 'onb-role', 'aria-pressed': String(S.rolle === k), onClick: () => { S.rolle = k; render(); } },
        h('span', { class: 'onb-role-i', 'aria-hidden': 'true' }, r.icon), h('span', {}, h('b', {}, r.title), h('span', { class: 'small muted', style: { display: 'block' } }, r.text)))));
      return frame('Wofür nutzt du ProStats?', 'Danach richtet sich die Startseite. Ändern geht jederzeit.', tiles,
        [h('button', { class: 'btn primary', type: 'button', disabled: !S.rolle, onClick: async () => { try { await store.profile.save({ rolle: S.rolle }); } catch { /* egal */ } next(); } }, 'Weiter')]);
    },

    verein: () => {
      const name = h('input', { type: 'text', value: S.club?.name || '', placeholder: 'z. B. TSV Peiting', autocomplete: 'organization' });
      const short = h('input', { type: 'text', value: S.club?.short || '', placeholder: 'z. B. TSV', maxlength: 6 });
      const color = h('input', { type: 'color', value: S.club?.color || '#ECEDEF' });
      const logo = logoPicker(S.club?.logo || null);
      const hall = h('input', { type: 'text', value: S.hall?.name || '', placeholder: 'z. B. Sporthalle am Schulzentrum' });
      const ort = h('input', { type: 'text', value: S.hall?.ort || '', placeholder: 'Ort' });
      return frame('Dein Verein & deine Heimhalle', 'Die Heimhalle merkt sich später die Anzeigetafel und das Spielfeld – beim nächsten Heimspiel ist alles schon eingestellt.',
        h('div', { class: 'form-grid' },
          h('label', { class: 'field span2' }, h('span', {}, 'Vereinsname'), name),
          h('label', { class: 'field' }, h('span', {}, 'Kürzel'), short),
          h('label', { class: 'field' }, h('span', {}, 'Vereinsfarbe'), color),
          h('div', { class: 'field span2' }, h('span', {}, 'Vereinslogo (optional)'), logo.el),
          h('label', { class: 'field span2' }, h('span', {}, 'Heimhalle'), hall),
          h('label', { class: 'field' }, h('span', {}, 'Ort'), ort)),
        [h('button', { class: 'btn primary', type: 'button', onClick: async () => {
          if (!name.value.trim()) { toast('Bitte den Vereinsnamen eintragen.', 'err'); name.focus(); return; }
          try {
            S.club = await store.club.save({ ...(S.club || {}), name: name.value, short: short.value.trim(), color: color.value, logo: logo.value() });
            if (hall.value.trim()) S.hall = await store.halls.save({ ...(S.hall || { court: { ...COURT_DEFAULT } }), name: hall.value, ort: ort.value.trim(), heim: true });
            next();
          } catch (err) { toast(err.message, 'err'); }
        } }, 'Weiter')]);
    },

    mannschaft: () => {
      const short = h('input', { type: 'text', value: S.team?.short || '', placeholder: 'z. B. U16, Herren 1, Damen' });
      const jahrgang = h('input', { type: 'text', value: S.team?.jahrgang || '', placeholder: 'z. B. 2010/11', inputmode: 'numeric' });
      const liga = h('input', { type: 'text', value: S.team?.liga || '', placeholder: 'optional' });
      const preview = h('div', { class: 'small muted' });
      const upd = () => { preview.textContent = short.value.trim() ? `Heißt im Spiel: ${teamFullName(S.club, short.value)}` : ''; };
      short.addEventListener('input', upd); upd();
      return frame('Deine Mannschaft', 'Weitere Mannschaften legst du später unter „Verein“ genauso schnell an.',
        h('div', { class: 'stack' },
          h('div', { class: 'form-grid' },
            h('label', { class: 'field' }, h('span', {}, 'Mannschaft'), short),
            h('label', { class: 'field' }, h('span', {}, 'Jahrgang'), jahrgang),
            h('label', { class: 'field' }, h('span', {}, 'Liga'), liga)),
          preview),
        [h('button', { class: 'btn primary', type: 'button', onClick: async () => {
          if (!short.value.trim()) { toast('Bitte die Mannschaft eintragen (z. B. U16).', 'err'); short.focus(); return; }
          try {
            S.team = await store.teams.save({ ...(S.team || { players: [] }), name: teamFullName(S.club, short.value), short: short.value.trim(), jahrgang: jahrgang.value, liga: liga.value, color: S.club?.color });
            next();
          } catch (err) { toast(err.message, 'err'); }
        } }, 'Weiter')]);
    },

    kader: () => {
      const roster = rosterEditor(S.team?.players || [], { details: true, empty: 3, pending: S.team?.ohneNr || [] });
      const importer = kaderImport({ names: [S.club?.name, S.club?.short, S.team?.short].filter(Boolean), onPlayers: (ps) => roster.addPlayers(ps), onSwap: (pairs) => roster.renamePlayers(pairs) });
      return frame(`Kader ${S.team?.short || ''}`.trim(), 'Lass ihn erstellen: aus einem Spielbericht, einem Foto/Screenshot der Kaderliste (z. B. vom Verband) oder einer kopierten Liste. Jeder Spieler behält seine Nummer – so ordnet die App die Körbe aus dem Spielbericht zu.',
        h('div', { class: 'stack' }, importer, roster.el),
        [h('button', { class: 'btn primary', type: 'button', onClick: async () => {
          try {
            S.team = await store.teams.save({ ...S.team, players: roster.read(), ohneNr: roster.pending() });
            next();
          } catch (err) { toast(err.message, 'err'); }
        } }, 'Weiter')]);
    },

    ich: () => {
      const name = h('input', { type: 'text', value: P.spieler || localStorage.getItem('ps2:lastShooter') || '', placeholder: 'Dein Name', autocomplete: 'name' });
      const jahrgang = h('input', { type: 'text', value: P.jahrgang || '', placeholder: 'z. B. 2010', inputmode: 'numeric', maxlength: 4 });
      const hall = h('input', { type: 'text', value: P.halle || S.hall?.name || '', placeholder: 'Wo trainierst du? (optional)' });
      return frame('Über dich', 'Deine Trainings werden bei dir gespeichert – im Spielerprofil siehst du deine Entwicklung.',
        h('div', { class: 'form-grid' },
          h('label', { class: 'field span2' }, h('span', {}, 'Name'), name),
          h('label', { class: 'field' }, h('span', {}, 'Jahrgang'), jahrgang),
          h('label', { class: 'field span2' }, h('span', {}, 'Trainingshalle'), hall)),
        [h('button', { class: 'btn primary', type: 'button', onClick: async () => {
          try {
            await store.profile.save({ spieler: name.value.trim(), jahrgang: jahrgang.value.trim(), halle: hall.value.trim() });
            try { if (name.value.trim()) localStorage.setItem('ps2:lastShooter', name.value.trim()); } catch { /* egal */ }
            next();
          } catch (err) { toast(err.message, 'err'); }
        } }, 'Weiter')]);
    },

    fertig: () => {
      store.profile.save({ rolle: S.rolle || 'team', done: true }).catch(() => {});
      const team = S.rolle !== 'einzel', einzel = S.rolle !== 'team';
      const go2 = (href, icon, title, text, primary = false) => h('a', { class: `onb-next${primary ? ' primary' : ''}`, href, onClick: () => document.body.classList.remove('onb-open') },
        h('span', { class: 'onb-role-i', 'aria-hidden': 'true' }, icon), h('span', {}, h('b', {}, title), h('span', { class: 'small muted', style: { display: 'block' } }, text)), h('span', { class: 'area-go', 'aria-hidden': 'true' }, '›'));
      const n = (S.team?.players || []).length, o = (S.team?.ohneNr || []).length;
      const kader = n + o ? ` mit ${n + o} ${n + o === 1 ? 'Spieler' : 'Spielern'}${o ? ` (${o} noch ohne Nummer)` : ''}` : '';
      return frame('Fertig eingerichtet 🎉', [S.club?.name, team && S.team ? `${S.team.short || S.team.name}${kader}` : null, team ? S.hall?.name : null].filter(Boolean).join(' · ') || 'Los geht’s.',
        h('div', { class: 'stack' },
          team ? go2('#/team?neu=auto', '🤖', 'Erstes Spielvideo mit KI analysieren', 'Video mit Anzeigetafel wählen, Spielbericht dazu – die App erstellt Spielverlauf, Körbe mit Spielern und Boxscore.', true) : null,
          team ? go2('#/team?neu=kamera', '🎥', 'Spiel live filmen', 'Handy aufs Stativ, Spielstand wird eingeblendet.') : null,
          einzel ? go2('#/einzel?neu=wurf', '🏀', 'Wurftraining starten', 'Die KI zählt Treffer und misst deine Wurfform.', !team) : null,
          team ? go2('#/verein', '🛡️', 'Verein ansehen', 'Mannschaften, Spieler, Hallen und Gegner – jederzeit ergänzen.') : go2('#/einzel', '👤', 'Deine Trainings', 'Spielerprofil mit Quote und Entwicklung.')),
        [h('a', { class: 'btn', href: '#/', onClick: () => document.body.classList.remove('onb-open') }, 'Zur Startseite')], { noBack: true });
    },
  };

  function render() { clear(wrap).append(steps[S.step]()); wrap.querySelector('input:not([type=color]):not([type=file])')?.focus({ preventScroll: true }); }
  render();
  return { destroy() { document.body.classList.remove('onb-open'); } };
}

function feat(icon, title, text) {
  return h('div', { class: 'onb-feat' }, h('span', { class: 'onb-role-i', 'aria-hidden': 'true' }, icon), h('div', {}, h('b', {}, title), h('div', { class: 'small muted' }, text)));
}
