import { BANDS } from './bands.ts';
import { makeCandidate } from './gen-core.ts';
const name = process.argv[2]!; const total = Number(process.argv[3]); const n = Number(process.argv[4] ?? 6);
const band = BANDS.find((b) => b.name === name)!;
let ok = 0; const t0 = Date.now();
for (let s = 1; s <= n; s++) {
  const t1 = Date.now();
  const c = makeCandidate(band, total, 777000 + s, 60);
  if (!c) { console.log(s, 'null', Date.now() - t1, 'ms'); continue; }
  ok++;
  console.log(s, `${Date.now() - t1}ms score ${c.score.toFixed(1)} routes ${c.routes} hunger ${c.def.hunger} hand ${c.def.hand.join(' ')}`);
  if (s <= 2) console.log(c.def.tiles.map((r, i) => r.split('').map((ch, j) => (i === c.def.cat[0] && j === c.def.cat[1] ? 'C' : i === c.def.home[0] && j === c.def.home[1] ? 'H' : ch === '#' ? '#' : '.')).join('')).join('\n'));
}
console.log(ok, '/', n, (Date.now() - t0) / 1000, 's');
