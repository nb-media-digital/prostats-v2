// Tests für den KI-Scan (src/core/kiscan.js): Prompt, Antwort lesen, Ablesung → Scan-Zeile, Kosten,
// und ein ganzes künstliches Spiel mit fehlerhaften KI-Ablesungen (2 pro Sekunde) durch den Verlauf.
import assert from 'node:assert/strict';
import {
  kostenSchaetzung, kiZeiten, systemText, nachricht, anfrage, leseAntwort, uhrSek, uhrRoh, zeileAus,
  schwierigeStellen, treffer, lageText, BILDER_JE_ANFRAGE,
} from '../src/core/kiscan.js';
import { scoreChanges, analyse, readValue, probsOf } from '../src/core/timeline.js';

let failed = 0;
const test = (name, fn) => { try { fn(); console.log('OK  ', name); } catch (e) { failed++; console.log('FEHLER', name, '\n   ', e.stack.split('\n').slice(0, 3).join('\n   ')); } };

test('Uhr lesen: 7:15, 10:00, 55.2, 9', () => {
  assert.equal(uhrSek('7:15'), 435); assert.equal(uhrSek('10:00'), 600); assert.equal(uhrSek('55.2'), 55.2); assert.equal(uhrSek('9'), 9);
  assert.equal(uhrSek('12:00'), null); assert.equal(uhrSek('7:75'), null); assert.equal(uhrSek('-'), null);
  assert.equal(uhrRoh('7:15'), 'x715'); assert.equal(uhrRoh('10:00'), '1000'); assert.equal(uhrRoh('55.2'), '552x'); assert.equal(uhrRoh('5.2'), 'x52x');
});

test('Antwort lesen: Zeilen über die Nummer, "-" = nicht gelesen, Regeln greifen', () => {
  const txt = 'Hier die Werte:\n2|47|52|7:15|2|3|4\n1|45|52|7:20|2|3|-\n3|-|-|-|-|-|-\n4|12|8|4:00|7|9|1\nquatsch';
  const r = leseAntwort(txt, 5);
  assert.equal(r[0].home, 45); assert.equal(r[0].foulsAway, null); assert.equal(r[0].clockRaw, 'x720');
  assert.equal(r[1].away, 52); assert.equal(r[1].period, 2); assert.equal(r[1].foulsHome, 3);
  assert.equal(r[2].home, null); assert.equal(r[2].clock, null);
  assert.equal(r[3].period, null, 'Viertel 7 gibt es nicht'); assert.equal(r[3].foulsHome, null, 'mehr als 5 Teamfouls gibt es nicht');
  assert.equal(r[4], null, 'fehlende Zeile');
});

test('Prompt: Regeln, Lage der Felder, Bilder mit Videozeit', () => {
  const fields = { home: { x: 0.45, y: 0.15, w: 0.02, h: 0.02 }, clock: { x: 0.47, y: 0.2, w: 0.03, h: 0.015 } };
  const box = { x: 0.44, y: 0.14, w: 0.1, h: 0.1 };
  const s = systemText({ fields, box });
  assert.match(s, /4 Viertel à 10 Minuten/); assert.match(s, /Teamfouls 0–5/); assert.match(s, /Punkte HEIM: etwa 10–30 % von links/);
  assert.equal(lageText(fields, box).length, 2);
  const m = nachricht([{ t: 12.25, data: 'AAA' }, { t: 12.75, data: 'BBB' }]);
  assert.equal(m.length, 5); assert.match(m[0].text, /Bild 1 \(Videozeit 12.25 s\)/); assert.equal(m[1].source.data, 'AAA');
  const a = anfrage([{ t: 1, data: 'x' }]);
  assert.equal(a.model, 'claude-haiku-5-5'); assert.equal('temperature' in a, false, 'Haiku 5.5 lehnt temperature ab'); assert.deepEqual(a.thinking, { type: 'disabled' }, 'Nachdenken aus'); assert.ok(a.max_tokens >= 200);
});

test('Kosten: 2 Stunden, 2 Ablesungen pro Sekunde, Tafel 350×220 – unter 50 Cent', () => {
  const n = kiZeiten(0, 7200, 2).length;
  assert.equal(n, 14400);
  const k = kostenSchaetzung(n, 350, 220);
  assert.ok(k.usd > 0.15 && k.usd < 0.5, `geschätzt ${k.usd}`);
  assert.equal(k.anfragen, Math.ceil(n / BILDER_JE_ANFRAGE));
});

test('Ablesung → Scan-Zeile mit Wahrscheinlichkeiten (wie lokaler Scan)', () => {
  const [r] = leseAntwort('1|47|5|0:58|4|5|2', 1);
  const s = zeileAus(10.5, r);
  assert.equal(s[0], 10.5); assert.equal(readValue(s, 'home'), 47); assert.equal(readValue(s, 'away'), 5);
  assert.equal(readValue(s, 'period'), 4); assert.equal(readValue(s, 'foulsHome'), 5); assert.equal(probsOf(s, 'clock').length, 4);
  const leer = zeileAus(11, null);
  assert.equal(readValue(leer, 'home'), null);
});

// ---------- ganzes Spiel: 4 × 10 min, KI liest 2× pro Sekunde, mit Fehlern ----------
function spiel(seed = 5) {
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const zustand = [];        // je Videosekunde: { h, a, c, p, fh, fa }
  let h = 0, a = 0;
  const koerbe = [];
  let t = 0;
  for (let q = 1; q <= 4; q++) {
    let fh = 0, fa = 0;
    for (let c = 600; c >= 0; c--) {
      if (c < 600 && c % 25 === 0 && rnd() < 0.8) { const pts = rnd() < 0.2 ? 3 : rnd() < 0.2 ? 1 : 2; if (rnd() < 0.5) { h += pts; koerbe.push({ t, side: 'home', to: h }); } else { a += pts; koerbe.push({ t, side: 'away', to: a }); } }
      if (c % 97 === 0 && c < 600) { if (rnd() < 0.5) fh = Math.min(5, fh + 1); else fa = Math.min(5, fa + 1); }
      zustand.push({ h, a, c, p: q, fh, fa }); t++;
      // ab und zu steht die Uhr (Freiwürfe, Auszeit): 0–8 s
      if (rnd() < 0.05) for (let k = 0, n = Math.floor(rnd() * 8); k < n; k++) { zustand.push({ h, a, c, p: q, fh, fa }); t++; }
    }
    for (let k = 0; k < 60; k++) { zustand.push({ h, a, c: 0, p: q, fh, fa }); t++; }   // Pause
  }
  return { zustand, koerbe, rnd };
}
const fmt = (c) => `${Math.floor(c / 60)}:${String(c % 60).padStart(2, '0')}`;

test('Ganzes Spiel: 15 % falsche und 10 % fehlende KI-Ablesungen – alle Körbe richtig, Zeit ±2 s', () => {
  const { zustand, koerbe, rnd } = spiel();
  const zeiten = kiZeiten(0, zustand.length, 2);
  const samples = [];
  const falsch = (v) => (rnd() < 0.5 ? v + 1 + Math.floor(rnd() * 9) : Math.max(0, v - 1 - Math.floor(rnd() * 9)));
  for (let i = 0; i < zeiten.length; i += BILDER_JE_ANFRAGE) {
    const teil = zeiten.slice(i, i + BILDER_JE_ANFRAGE);
    const zeilen = teil.map((t, j) => {
      const z = zustand[Math.floor(t)];
      const w = (v) => (rnd() < 0.1 ? '-' : rnd() < 0.15 ? falsch(v) : v);
      return `${j + 1}|${w(z.h)}|${w(z.a)}|${rnd() < 0.1 ? '-' : fmt(z.c)}|${w(z.p) > 4 ? 4 : w(z.p)}|${w(z.fh)}|${w(z.fa)}`;
    });
    const r = leseAntwort(zeilen.join('\n'), teil.length);
    teil.forEach((t, j) => samples.push(zeileAus(t, r[j])));
  }
  const ch = scoreChanges(samples, {});
  for (const side of ['home', 'away']) {
    const soll = koerbe.filter((k) => k.side === side);
    const ist = ch[side].changes;
    assert.equal(ist.length, soll.length, `${side}: ${ist.length} statt ${soll.length} Körbe`);
    soll.forEach((k, i) => {
      assert.equal(ist[i].to, k.to, `${side} Korb ${i + 1}: Stand ${ist[i].to} statt ${k.to}`);
      assert.ok(Math.abs(ist[i].t - k.t) <= 2, `${side} Korb ${i + 1}: Zeit ${ist[i].t} statt ${k.t}`);
    });
  }
  const a = analyse(samples, {});
  const end = zustand.at(-1);
  assert.equal(a.foulsHome.at(-1), end.fh); assert.equal(a.foulsAway.at(-1), end.fa); assert.equal(a.period.at(-1), 4);
  // Lern-Protokoll: schwierige Stellen gefunden, über das Spiel verteilt, höchstens 60
  const st = schwierigeStellen(samples, a, { wert: readValue });
  assert.ok(st.length > 10 && st.length <= 60, `${st.length} Stellen`);
  assert.ok(st[0].gruende.length >= 1 && st.at(-1).t > zustand.length / 2);
  const tr = treffer(samples, a, readValue);
  assert.ok(tr.home.anteil > 0.65 && tr.home.anteil < 0.85, `Heim ${tr.home.anteil}`);
});


test('Flackern: 30 % der Ziffern dunkel (KI lässt sie weg oder schreibt „?“), 2 Ablesungen/s → ≥ 98 % der Körbe', () => {
  const { zustand, koerbe, rnd } = spiel(11);
  const verdeck = (txt) => { const fr = rnd() < 0.5; let out = ''; for (const ch of txt) out += /\d/.test(ch) && rnd() < 0.3 ? (fr ? '?' : '') : ch; return /\d/.test(out) ? out.replace(/^:|:$/g, '') : '-'; };
  const zeiten = kiZeiten(0, zustand.length, 2), samples = [];
  for (let i = 0; i < zeiten.length; i += BILDER_JE_ANFRAGE) {
    const teil = zeiten.slice(i, i + BILDER_JE_ANFRAGE);
    const r = leseAntwort(teil.map((t, j) => { const z = zustand[Math.floor(t)]; return `${j + 1}|${verdeck(String(z.h))}|${verdeck(String(z.a))}|${verdeck(fmt(z.c))}|${z.p}|${z.fh}|${z.fa}`; }).join('\n'), teil.length);
    teil.forEach((t, j) => samples.push(zeileAus(t, r[j])));
  }
  const ch = scoreChanges(samples, {});
  let ok = 0;
  for (const k of koerbe) if (ch[k.side].changes.some((c) => c.to === k.to && Math.abs(c.t - k.t) <= 3)) ok++;
  assert.ok(ok / koerbe.length >= 0.98, `${ok}/${koerbe.length}`);
  assert.equal(ch.home.changes.at(-1).to, zustand.at(-1).h); assert.equal(ch.away.changes.at(-1).to, zustand.at(-1).a);
});

test('„?“ für dunkle Ziffern wird verstanden', () => {
  const [r] = leseAntwort('1|3?|?1|6:?3|2|-|-', 1);
  assert.equal(r.homeTxt, '3?'); assert.equal(r.home, null); assert.equal(r.awayTxt, '?1'); assert.equal(r.clockRaw, 'x6?3');
  const s = zeileAus(5, r);
  assert.ok(s[5].h && s[5].a && s[5].c);
});

if (failed) { console.log(`\n${failed} Test(s) fehlgeschlagen`); process.exit(1); }
console.log('\nAlle KI-Scan-Tests bestanden.');
