// Reiter „Anzeigetafel“: das Tafel-Menü (automatisch erkennen · von Hand einrichten · ansehen/korrigieren),
// darunter die kurze Prüfung vor dem Scan (Spielbeginn, Lage der Tafel) und das Speichern für die Halle.
import * as store from '../store.js';
import { boardOf, withBoard } from '../core/club.js';
import { h, clear, toast, fmtTime } from '../ui/dom.js';
import { fieldSets, confirmState, withConfirm, PFLICHT } from '../core/tafel.js';
import { checkCard, scanRange } from './tafelcheck.js';
import { tafelMenu } from './tafelmenu.js';

export function calibratePanel(ctx) {
  const { game, video } = ctx;
  const calib = () => game.calibration || { fields: {} };
  // Abschnitt, dessen Felder bearbeitet werden: -1 = Grundfelder, sonst Index in calibration.abschnitte
  // (eigene Felder ab der Stelle, an der sich die Kamera bewegt hat)
  let sec = -1;
  const box = (c) => (sec >= 0 && c.abschnitte?.[sec] ? c.abschnitte[sec] : c);
  const curFields = () => box(calib()).fields || {};
  /** Zeitbereich des bearbeiteten Abschnitts innerhalb des Scan-Bereichs. */
  const secRange = () => {
    const { von, bis } = scanRange(game, video.duration);
    const sets = fieldSets(calib()), s = sets.find((x) => x.i === sec) || sets[0];
    const from = Math.max(von, s.ab), to = Math.min(bis, Number.isFinite(s.bis) ? s.bis : bis);
    return to - from > 5 ? { from, to } : { from: s.ab, to: Number.isFinite(s.bis) ? s.bis : bis };
  };
  const presetsEl = h('div', { class: 'stack' });
  const secEl = h('div', { class: 'row sections' });
  const card = checkCard(ctx, { onSection: (si) => { sec = si; render(); }, onChange: () => { renderSections(); menu.render(); } });
  const menu = tafelMenu(ctx, {
    range: () => secRange(),
    fields: () => curFields(),
    tafelBox: () => box(calib()).tafel?.box || null,
    bestaetigt: () => {
      const s = fieldSets(calib()).find((x) => x.i === sec);
      return !confirmState({ fields: s?.fields || {}, bestaetigt: s?.bestaetigt || null }).fehlt.length;
    },
    drawBoard: (cb) => {
      video.pause();
      ctx.stage.classList.add('drawing');
      ctx.draw = { temp: null, onRect: (rect) => { ctx.stage.classList.remove('drawing'); ctx.draw = null; cb(rect); } };
      ctx.stage.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
      toast('Jetzt im Video eine Box grob um die ganze Anzeigetafel ziehen.');
    },
    apply: (fields, meta) => {
      const c = structuredClone(calib());
      const bx = box(c);
      bx.fields = fields;
      if (Number.isFinite(meta.refT)) bx.refT = meta.refT;
      bx.tafel = { quelle: meta.quelle, box: meta.box, am: meta.am };
      // „Stimmt – übernehmen“ in der Zoom-Ansicht ist die Bestätigung (mit den dort gelesenen Werten)
      let b = null;
      for (const k of PFLICHT) if (fields[k]) b = withConfirm(b, k, fields[k], meta.refT ?? 0, meta.werte?.[k] ?? '');
      bx.bestaetigt = b;
      ctx.save({ calibration: c }); ctx.redraw(); ctx.refreshTabs();
      render();
    },
    onConfirmed: () => { card.runAll({ start: sec < 0 }); },
  });
  const el = h('div', { class: 'panel' },
    h('h2', {}, 'Anzeigetafel'), secEl, menu.el, card.el,
    h('details', { class: 'tm-more' }, h('summary', {}, 'Für diese Halle speichern · Vorlagen'), presetsEl));

  function render() {
    renderSections();
    menu.render();
    card.render();
    renderPresets();
  }

  // Abschnitte: eigene Felder ab der Stelle, an der sich die Kamera bewegt hat
  function renderSections() {
    clear(secEl);
    const sets = fieldSets(calib());
    if (sets.length < 2) { secEl.style.display = 'none'; return; }
    secEl.style.display = '';
    secEl.append(h('span', { class: 'small muted' }, 'Tafel für:'));
    for (const s of sets) {
      secEl.append(h('button', { class: `btn sm ${s.i === sec ? 'primary' : ''}`, 'aria-pressed': String(s.i === sec),
        onClick: () => { sec = s.i; video.pause(); ctx.seek(Number.isFinite(s.refT) ? s.refT : s.ab + 3); render(); } },
      s.i < 0 ? `Start (ab ${fmtTime(0)})` : `ab ${fmtTime(s.ab)}`));
    }
    if (sec >= 0) secEl.append(h('button', { class: 'btn sm ghost danger', onClick: () => {
      if (!confirm('Diesen Abschnitt löschen? Ab dort gilt dann wieder die Tafel davor.')) return;
      const c = structuredClone(calib()); c.abschnitte.splice(sec, 1); sec = -1;
      ctx.save({ calibration: c }); ctx.redraw(); ctx.refreshTabs(); render();
    } }, 'Abschnitt löschen'));
  }

  // Halle und Vorlagen: einmal einrichten, für jedes Spiel in derselben Halle wiederverwenden
  async function renderPresets() {
    clear(presetsEl);
    const name = h('input', { type: 'text', placeholder: 'z. B. Halle Peiting, Stativ links', value: game.halle || '' });
    const sel = h('select', {}, h('option', { value: '' }, 'Vorlage wählen …'));
    let presets = [];
    try { presets = await store.db.listPresets(); } catch { /* ohne Vorlagen weiter */ }
    presets.forEach((p) => sel.append(h('option', { value: p.id }, p.name)));
    let halls = [];
    try { halls = await store.halls.list(); } catch { /* ohne */ }
    const hallId = calib().setup?.hallId || null;
    const hall = halls.find((x) => x.id === hallId) || null;
    const hallBox = h('div', { class: 'card stack', style: { background: 'var(--panel2)' } });
    const hasFields = () => !!(calib().fields?.home && calib().fields?.away);
    const load = (board, preset, text) => { ctx.save({ calibration: { ...withBoard(calib(), board), preset } }); ctx.redraw(); ctx.refreshTabs(); render(); toast(text, 'ok'); };
    const saveToHall = async (x) => {
      if (!hasFields()) return toast('Erst die Tafel einrichten (Heim und Gast).', 'err');
      try { await store.halls.save({ ...x, board: boardOf(calib()) }); toast(`Anzeigetafel in „${x.name}“ gespeichert – beim nächsten Spiel dort ist sie schon eingerichtet.`, 'ok'); renderPresets(); } catch (err) { toast(err.message, 'err'); }
    };
    if (hall) {
      const nf = Object.keys(hall.board?.fields || {}).length;
      hallBox.append(h('h3', {}, `Halle: ${hall.name}`),
        h('p', { class: 'hint', style: { margin: 0 } }, nf ? `In der Halle gespeichert: ${nf} Felder.` : 'Für diese Halle ist noch keine Tafel gespeichert.'),
        h('div', { class: 'row' },
          h('button', { class: 'btn primary', onClick: () => saveToHall(hall) }, nf ? 'Halle mit dieser Tafel aktualisieren' : 'In Halle speichern'),
          nf ? h('button', { class: 'btn', onClick: () => load(hall.board, { name: hall.name, quelle: 'halle' }, `Tafel aus „${hall.name}“ geladen.`) }, 'Aus Halle laden') : null));
    } else if (halls.length) {
      const hs = h('select', { 'aria-label': 'Halle' }, ...halls.map((x) => h('option', { value: x.id }, x.name)));
      hallBox.append(h('h3', {}, 'In einer Halle speichern'),
        h('p', { class: 'hint', style: { margin: 0 } }, 'Dieses Spiel ist keiner Halle zugeordnet. Speichere die Tafel in einer deiner Hallen aus „Verein“.'),
        h('div', { class: 'row' }, hs, h('button', { class: 'btn', onClick: () => { const x = halls.find((y) => y.id === hs.value); if (x) saveToHall(x); } }, 'In Halle speichern')));
    } else {
      hallBox.append(h('p', { class: 'hint', style: { margin: 0 } }, 'Tipp: Lege unter „Verein“ deine Hallen an – dann ist die Tafel beim nächsten Spiel dort automatisch eingerichtet.'), h('a', { class: 'btn sm', href: '#/verein?tab=halls' }, 'Hallen anlegen'));
    }
    presetsEl.append(
      hallBox,
      h('h3', {}, 'Tafel-Vorlage (ohne Halle)'),
      h('p', { class: 'hint' }, 'Steht das Stativ immer gleich, richtest du die Tafel nur einmal ein.'),
      h('div', { class: 'row' }, sel, h('button', { class: 'btn', onClick: () => {
        const p = presets.find((x) => x.id === sel.value);
        if (p) load(p.calibration, { name: p.name, quelle: 'vorlage' }, `Vorlage „${p.name}“ geladen.`);
      } }, 'Laden')),
      h('div', { class: 'row' }, name, h('button', { class: 'btn', onClick: async () => {
        if (!hasFields()) return toast('Erst die Tafel einrichten (Heim und Gast).', 'err');
        if (!name.value.trim()) return toast('Bitte einen Namen eingeben.', 'err');
        await store.db.savePreset(name.value.trim(), calib()); toast('Vorlage gespeichert.', 'ok'); renderPresets();
      } }, 'Als Vorlage speichern')));
  }

  render();
  return { el, destroy() { menu.destroy(); card.destroy(); ctx.draw = null; ctx.stage.classList.remove('drawing'); } };
}
