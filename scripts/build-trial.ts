// おためしの 3 面（2026-12-17）。向きを変えるカードを「回転」（押すと右・後ろ・左が変わる）1 種類にした場合の面。
// 使い方: node --experimental-strip-types scripts/build-trial.ts <秒/面>  → src/trial.json に 3 面を書く（id は t1〜t3）
// 横へ進むカード（MR・ML）は使わないので、横へよけるひな形（f8・f11・i7）は入れない。
import { writeFileSync } from 'node:fs';
import { mulberry32, hash2 } from '../src/rng.ts';
import { type Cand, type Spec, makeCandidate } from './gen2.ts';

const SPECS: Spec[] = [
  // t1: 回転 1 枚。1 歩（2 歩）進んで回転、をくり返す
  { hp: 1, runs: [['f3', 'f5']], w: [4, 5], h: [4, 5], open: 0.62, needLoop: true, maxCards: 5, rotate: true },
  // t2: 回転 2 枚（右と左）。階段・壁なら回転
  { hp: 1, runs: [['f4', 'f6']], w: [5, 6], h: [5, 6], open: 0.62, needLoop: true, maxCards: 6, rotate: true },
  // t3: 体力 2。ある地点まで行ってから、別の規則で家へ。
  // 回転 1 枚がどの向きにもなるので、1 回で解けてしまう盤がほとんど（80 秒で候補 1 つ）。今の t3 はその 1 つ。
  { hp: 2, runs: [['f3', 'f4', 'f5'], ['i2', 'i4', 'i6']], w: [5, 6], h: [5, 6], open: 0.62, needLoop: true, maxCards: 7, rotate: true },
];
const MAX_HEIGHT = 1;
const heightOf = (c: Cand): number => Math.max(0, ...c.def.tiles.join('').split('').filter((x) => x >= '0' && x <= '9').map(Number));

const secs = Number(process.argv[2] ?? 60);
const out: unknown[] = [];
SPECS.forEach((spec, i) => {
  const rng = mulberry32(hash2(900 + i, 17));
  const pool: Cand[] = [];
  const seen = new Set<string>();
  const t0 = Date.now();
  while (Date.now() - t0 < secs * 1000) {
    const c = makeCandidate(spec, rng);
    if (!c || heightOf(c) > MAX_HEIGHT) continue;
    const k = c.def.tiles.join('/') + c.def.cat.join();
    if (seen.has(k)) continue;
    seen.add(k);
    pool.push(c);
  }
  if (!pool.length) throw new Error(`おためし ${i + 1}: 候補なし`);
  pool.sort((a, b) => a.score - b.score);
  const q = [0.35, 0.5, 0.6][i]!;
  const c = pool[Math.min(pool.length - 1, Math.floor(q * pool.length))]!;
  const { say, ...def } = c.def;
  out.push({ ...def, id: `t${i + 1}`, say, band: `hp${def.hunger}`, score: Math.round(c.score * 100) / 100, feats: [], needs: [] });
  console.log(`おためし ${i + 1}: 候補 ${pool.length} 手札 ${def.hand.join(',')} 体力 ${def.hunger}`);
});
writeFileSync('src/trial.json', '[' + out.map((x) => JSON.stringify(x)).join(',\n') + ']\n');
