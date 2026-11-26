// Einstieg: Login pruefen und die richtige Ansicht zeigen.
import * as store from './store.js';
import { clear } from './ui/dom.js';
import { renderLogin } from './views/login.js';
import { renderGames } from './views/games.js';
import { renderGame } from './views/game.js';
import { renderLive } from './views/live.js';

const app = document.getElementById('app');
let current = null;   // aktuelle Ansicht (mit destroy)

async function route() {
  if (current?.destroy) current.destroy();
  current = null;
  clear(app);
  try {
    const session = await store.getSession();
    if (!session) { current = renderLogin(app); return; }
    const m = location.hash.match(/^#\/spiel\/([\w-]+)/);
    const l = location.hash.match(/^#\/(live|zaehlen)\/([\w-]+)/);
    if (l) current = await renderLive(app, l[2], l[1] === 'zaehlen' ? 'video' : 'kamera');
    else current = m ? await renderGame(app, m[1], session) : await renderGames(app, session);
  } catch (err) {
    console.error(err);
    app.innerHTML = '';
    const p = document.createElement('p');
    p.className = 'boot';
    p.textContent = `Fehler beim Laden: ${err.message}`;
    app.append(p);
  }
}

window.addEventListener('hashchange', route);
store.onAuthChange(() => route());
route();
