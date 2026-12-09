import { BANDS } from './bands.ts';
import { evaluate } from './gen-core.ts';
import { compile, initialState } from '../src/engine.ts';
import { solve } from '../src/solver.ts';
for (const b of BANDS) for (const d of b.fixed ?? []) {
  const L = compile(d); const r = solve(L, initialState(L)).root;
  const e = evaluate(d, { ...b, need: [], needAny: undefined });
  console.log(b.name, d.hand.join(''), 'min', r.min, 'cnt', r.cnt, '→', e ? `OK 点 ${e.score.toFixed(1)} needs ${e.needs}` : 'NG');
}
