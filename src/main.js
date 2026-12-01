// Einstieg: Login pruefen und die richtige Ansicht zeigen.
import * as store from './store.js';
import { clear } from './ui/dom.js';
import { renderLogin } from './views/login.js';
import { renderGames } from './views/games.js';
import { renderGame } from './views/game.js';
import { renderLive } from './views/live.js';
import { renderTeams } from './views/teams.js';
import { renderRemote } from './views/remote.js';
import { renderShots } from './views/shots.js';

const app = document.getElementById('app');
let current = null;   // aktuelle Ansicht (mit destroy)
let seq = 0;          // jede Navigation bekommt eine Nummer; ueberholte Aufrufe werden verworfen
let authedAs;         // angemeldeter Nutzer beim letzten Aufbau (undefined = noch nie geprüft)

async function route() {
  const my = ++seq;
  if (current?.destroy) current.destroy();
  current = null;
  clear(app);
  // Eigener Container je Aufruf: laufen zwei Aufrufe gleichzeitig (Login-Ereignis + Hash), landet nur einer im Bild
  const host = document.createElement('div');
  host.style.display = 'contents';
  app.append(host);
  try {
    // Fernbedienung: ohne Login (der Code im Link ist der Schluessel)
    const r = location.hash.match(/^#\/fern\/([\w-]+)\/(\w+)/);
    if (r) { const v = await renderRemote(host, r[1], r[2]); if (my !== seq) { v?.destroy?.(); host.remove(); return; } current = v; return; }
    const session = await store.getSession();
    authedAs = session?.user?.id || null;
    let view;
    if (my !== seq) return;
    if (!session) view = renderLogin(host);
    else {
      const m = location.hash.match(/^#\/spiel\/([\w-]+)/);
      const l = location.hash.match(/^#\/(live|zaehlen)\/([\w-]+)/);
      const w = location.hash.match(/^#\/wurf\/([\w-]+)/);
      if (w) view = await renderShots(host, w[1]);
      else if (l) view = await renderLive(host, l[2], l[1] === 'zaehlen' ? 'video' : 'kamera');
      else if (location.hash.startsWith('#/teams')) view = await renderTeams(host, session);
      else view = m ? await renderGame(host, m[1], session) : await renderGames(host, session);
    }
    if (my !== seq) { view?.destroy?.(); host.remove(); return; }
    current = view;
  } catch (err) {
    if (my !== seq) return;
    console.error(err);
    clear(host);
    const p = document.createElement('p');
    p.className = 'boot';
    p.textContent = `Fehler beim Laden: ${err.message}`;
    host.append(p);
  }
}

window.addEventListener('hashchange', route);
// Nur neu aufbauen, wenn sich der Nutzer wirklich ändert (An-/Abmelden). Supabase meldet SIGNED_IN auch beim
// Zurückkehren in den Tab – ein Neuaufbau würde sonst eine laufende Aufnahme oder ein Wurftraining abbrechen.
store.onAuthChange((ev, session) => {
  const id = session?.user?.id || null;
  if (authedAs !== undefined && id === authedAs) return;
  route();
});
route();
