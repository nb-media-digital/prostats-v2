// Einstieg: Login pruefen und die richtige Ansicht zeigen.
import * as store from './store.js';
import { clear } from './ui/dom.js';
import { renderLogin } from './views/login.js';
import { renderTeamArea } from './views/games.js';
import { renderGame } from './views/game.js';
import { renderLive } from './views/live.js';
import { renderVerein } from './views/verein.js';
import { renderOnboarding } from './views/onboarding.js';
import { renderScout } from './views/scout.js';
import { renderRemote } from './views/remote.js';
import { renderShots } from './views/shots.js';
import { renderDashboard } from './views/dash.js';
import { renderPlayers, renderPlayerPage } from './views/players.js';
import { renderWuerfe, renderFuenfer, renderVideo, renderExport } from './views/sections.js';
import { renderEinzel, renderEinzelPlayer } from './views/einzel.js';
import { renderHelp } from './views/help.js';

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
      else if (location.hash.startsWith('#/teams')) { history.replaceState(null, '', '#/verein?tab=teams'); view = await renderVerein(host, session); }   // alte Adresse
      else if (location.hash.startsWith('#/verein')) view = await renderVerein(host, session);
      else if (location.hash.startsWith('#/gegner/')) view = await renderScout(host, session, location.hash.slice('#/gegner/'.length).split('?')[0]);
      else if (location.hash.startsWith('#/willkommen')) view = await renderOnboarding(host, session);
      else if (m) view = await renderGame(host, m[1], session);
      else if (/^#\/team\b/.test(location.hash)) view = await renderTeamArea(host, session);
      else if (location.hash.startsWith('#/einzel/')) view = await renderEinzelPlayer(host, session, location.hash.slice('#/einzel/'.length).split('?')[0]);
      else if (/^#\/einzel\b/.test(location.hash)) view = await renderEinzel(host, session);
      else if (/^#\/wuerfe\b/.test(location.hash) && location.hash.includes('neu=wurf')) { history.replaceState(null, '', '#/einzel'); view = await renderEinzel(host, session); }
      else if (/^#\/wuerfe\b/.test(location.hash)) view = await renderWuerfe(host, session);
      else if (/^#\/fuenfer\b/.test(location.hash)) view = await renderFuenfer(host, session);
      else if (/^#\/video\b/.test(location.hash)) view = await renderVideo(host, session);
      else if (/^#\/export\b/.test(location.hash)) view = await renderExport(host, session);
      else if (location.hash.startsWith('#/spieler/')) view = await renderPlayerPage(host, session, location.hash.slice('#/spieler/'.length).split('?')[0]);
      else if (/^#\/spieler\b/.test(location.hash)) view = await renderPlayers(host, session);
      else if (location.hash.startsWith('#/hilfe')) view = await renderHelp(host, session);
      else if (location.hash.startsWith('#/uebersicht/')) view = await renderDashboard(host, session, location.hash.slice('#/uebersicht/'.length).split('?')[0]);
      else view = await renderDashboard(host, session);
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
