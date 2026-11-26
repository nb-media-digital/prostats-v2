// Play-by-Play: aus den gelesenen Karten (OCR einer echten Bildschirmaufnahme, 231 Karten) den Spielverlauf bauen.
import { readFileSync } from 'node:fs';
import { parseCard, buildPbp, normAction } from '../src/core/pbp.js';
const C = JSON.parse(readFileSync(new URL('./fixtures/pbp_cards.json', import.meta.url)));
const entries = C.map((c) => (c.kind === 'sep' ? { kind: 'sep', text: c.text.join(' ') } : { kind: 'card', team: c.team, card: parseCard(c.left, c.right) }));
const r = buildPbp(entries);
console.log(`Aktionen ${r.actions.length}, Endstand ${r.endstand} (A ${r.teams.A.endstand}, B ${r.teams.B.endstand}), Hinweise ${r.probleme.length}`);
console.log('Viertel A', JSON.stringify(r.teams.A.viertel), 'B', JSON.stringify(r.teams.B.viertel));
const ok = r.actions.length === 231 && r.endstand === '83-55' && r.teams.A.endstand === 83 && r.teams.B.endstand === 55 && !r.probleme.length
  && normAction('2Pkt getrofen') === '2Pkt getroffen' && parseCard(['Foul', '#10 Layth Hamoudh'], ['0113', '81-55']).sec === 73;
if (!ok) process.exitCode = 1;
