// 実装 A（solver）と実装 B（audit の中身は別物）の突き合わせ用ではなく、run() と forEachRun の結果一致を確かめる自己検査
import { readFileSync } from 'node:fs';
import { compile, initialState, run, handOf, key } from '../src/engine.ts';
import { forEachRun, programsOf } from '../src/solver.ts';
const levels = JSON.parse(readFileSync(process.argv[2]!, 'utf8'));
let n = 0, bad = 0;
for (const def of levels) {
  const L = compile(def); const s = initialState(L);
  forEachRun(L, s, handOf(L, s), (prog, st) => { const r = run(L, s, prog); n++; if (!r || key(r) !== key(st)) { bad++; } });
  // forEachRun が出さない並び（止まらない）は run が null のはず
  for (const p of programsOf(handOf(L, s))) { /* 数合わせのみ */ }
}
console.log('forEachRun と run の一致:', n, '件中 不一致', bad);
