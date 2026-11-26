// Fernbedienung: zweites Handy steuert den Spielstand eines laufenden Spiels (Supabase Realtime).
// Öffnen über den QR-Code im Mitzähl-Modus (#/fern/<spiel>/<code>). Kein Login nötig.
import * as store from '../store.js';
import { h, clear, toast } from '../ui/dom.js';
import { clockText } from '../core/livestate.js';

export async function renderRemote(root, gameId, key) {
  let st = null, lastSeen = 0, target = null, waitingFor = null, pickTimer = null;
  const status = h('span', { class: 'rm-status' }, 'verbinde …');
  const board = h('div', { class: 'rm-board' });
  const picker = h('div', { class: 'rm-picker', hidden: true });
  const vibrate = (ms = 12) => { try { navigator.vibrate?.(ms); } catch { /* egal */ } };

  let ch = null;
  const send = (cmd) => {
    if (!ch) return toast('Nicht verbunden.', 'err');
    ch.send('cmd', cmd); vibrate();
  };

  function renderBoard() {
    clear(board);
    if (!st) { board.append(h('div', { class: 'dim' }, 'Warte auf das Hauptgerät … (dort muss der Mitzähl-Modus offen sein)')); return; }
    const s = st.state;
    const team = (i, side) => h('div', { class: 'rm-team' },
      h('div', { class: 'rm-name' }, h('span', { class: 'team-dot', style: { background: st.colors[i] } }), st.names[i] || (i ? 'Gast' : 'Heim')),
      h('div', { class: 'rm-score num' }, String(s[side])),
      h('div', { class: 'rm-fouls small' }, `Teamfouls ${side === 'home' ? s.foulsHome : s.foulsAway}`));
    board.append(team(0, 'home'), h('div', { class: 'rm-mid' }, h('div', { class: 'rm-clock num', id: 'rm-clock' }, clockText(localClock())), h('div', { class: 'small' }, st.label), h('div', { class: 'small dim' }, s.running ? 'Uhr läuft' : 'Uhr steht')), team(1, 'away'));
    clockBtn.textContent = s.running ? '❚❚ Uhr stoppen' : '▶ Uhr starten';
    clockBtn.classList.toggle('running', s.running);
  }
  function localClock() {
    if (!st) return 0;
    const s = st.state;
    return s.running ? Math.max(0, s.clock - (performance.now() - lastSeen) / 1000) : s.clock;
  }

  function score(side, v) {
    send({ a: 'pts', side, v });
    const roster = st?.rosters?.[side] || [];
    if (!st?.askPlayer || !roster.length) return;
    waitingFor = st.last; target = null;
    clearTimeout(pickTimer);
    clear(picker).append(h('div', { class: 'small' }, `+${v} – wer?`),
      h('div', { class: 'rm-picks' }, ...roster.slice().sort((a, b) => a.nr - b.nr).map((p) => h('button', {
        class: `pick${(st.state.onCourt?.[side] || []).includes(p.nr) ? ' on' : ''}`, title: p.name,
        onClick: () => { if (target) send({ a: 'assign', id: target, nr: p.nr }); picker.hidden = true; },
      }, String(p.nr))), h('button', { class: 'pick skip', onClick: () => { picker.hidden = true; } }, '✕')));
    picker.hidden = false;
    pickTimer = setTimeout(() => { picker.hidden = true; }, 12000);
  }

  const col = (side) => h('div', { class: `rm-col ${side}` },
    ...[1, 2, 3].map((v) => h('button', { class: 'rm-btn pts', onClick: () => score(side, v) }, `+${v}`)),
    h('div', { class: 'row', style: { gap: '8px' } },
      h('button', { class: 'rm-btn sm', 'aria-label': 'Letzte Punkte zurück', onClick: () => send({ a: 'undo', side }) }, '↶'),
      h('button', { class: 'rm-btn sm warn', onClick: () => send({ a: 'foul', side, d: 1 }) }, 'Foul +')),
    h('button', { class: 'rm-btn xs', onClick: () => send({ a: 'foul', side, d: -1 }) }, 'Foul −'));
  const clockBtn = h('button', { class: 'rm-btn wide', onClick: () => send({ a: 'clock' }) }, '▶ Uhr starten');
  const el = h('div', { class: 'remote' },
    h('div', { class: 'rm-head' }, h('b', {}, '📱 Fernbedienung'), status),
    board,
    h('div', { class: 'rm-cols' }, col('home'), col('away')),
    picker,
    clockBtn,
    h('div', { class: 'row', style: { justifyContent: 'center', gap: '10px' } },
      h('button', { class: 'rm-btn sm', onClick: () => send({ a: 'period', d: -1 }) }, '‹ Viertel'),
      h('button', { class: 'rm-btn sm', onClick: () => send({ a: 'period', d: 1 }) }, 'Viertel ›')),
    h('p', { class: 'small dim', style: { textAlign: 'center' } }, 'Das Hauptgerät (Kamera) muss den Mitzähl-Modus offen haben.'));
  root.append(el);
  document.body.classList.add('remote-open');
  renderBoard();

  try {
    ch = await store.remoteChannel(gameId, key, ({ event, payload }) => {
      if (event !== 'state' || !payload) return;
      if (waitingFor !== null && payload.last && payload.last !== waitingFor) { target = payload.last; waitingFor = null; }
      st = payload; lastSeen = performance.now();
      status.textContent = '● verbunden'; status.classList.add('ok');
      renderBoard();
    });
    if (!ch) { status.textContent = 'Cloud nicht verfügbar'; return {}; }
    ch.send('hello', { at: Date.now() });
  } catch (err) { status.textContent = `Fehler: ${err.message}`; }

  let raf = 0;
  const tick = () => { const c = document.getElementById('rm-clock'); if (c && st?.state.running) c.textContent = clockText(localClock()); raf = requestAnimationFrame(tick); };
  raf = requestAnimationFrame(tick);
  const ping = setInterval(() => { if (ch && performance.now() - lastSeen > 8000) { status.textContent = 'warte auf Hauptgerät …'; status.classList.remove('ok'); ch.send('hello', { at: Date.now() }); } }, 4000);
  let wake = null;
  try { wake = await navigator.wakeLock?.request('screen'); } catch { /* egal */ }

  return {
    destroy() {
      cancelAnimationFrame(raf); clearInterval(ping);
      try { ch?.close(); } catch { /* egal */ }
      wake?.release?.().catch?.(() => {});
      document.body.classList.remove('remote-open');
    },
  };
}
