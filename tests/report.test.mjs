// Vergleicht die JS-Portierung mit dem Python-Original (gleiche Wortliste aus pdftotext).
import { readFileSync } from 'node:fs';
import { parseReport } from '../src/core/report-parse.js';

const words = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const ref = JSON.parse(readFileSync(process.argv[3], 'utf8'));
const truth = JSON.parse(readFileSync(process.argv[4], 'utf8'));
let fails = 0;
const eq = (label, a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fails++; console.log('FEHLER', label, JSON.stringify(a), '!=', JSON.stringify(b)); } };

for (const gross of [15, undefined]) {
  const r = parseReport(words, { gross });
  const tag = gross ? 'G=15' : 'G=auto';
  for (const tk of ['A', 'B']) {
    eq(`${tag} ${tk} endstand`, r.teams[tk].endstand, ref.teams[tk].endstand);
    eq(`${tag} ${tk} viertel`, Object.values(r.teams[tk].viertel), Object.values(ref.teams[tk].viertel));
    eq(`${tag} ${tk} spieler`, r.teams[tk].spieler.map(({ nr, name, pkt, fw_v, fw_t, zweier, dreier, fouls }) => [nr, name, pkt, fw_v, fw_t, zweier, dreier, fouls]),
      ref.teams[tk].spieler.map(({ nr, name, pkt, fw_v, fw_t, zweier, dreier, fouls }) => [nr, name, pkt, fw_v, fw_t, zweier, dreier, fouls]));
    eq(`${tag} ${tk} events`, r.teams[tk].events.map((e) => [e.nr, e.pts, e.stand, e.viertel]), truth.events[tk].map((e) => [e.nr, e.pts, e.stand, e.viertel]));
  }
  eq(`${tag} amtlich`, r.amtlich, ref.amtlich);
  eq(`${tag} probleme`, r.probleme, []);
}
console.log(fails ? `${fails} Abweichungen` : 'Portierung stimmt mit Python-Original ueberein');
process.exit(fails ? 1 : 0);
