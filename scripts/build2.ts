// 面の候補を作る。使い方:
//   node --experimental-strip-types scripts/build2.ts <秒/面> [面...]      → build2/pool-<面>.json に候補を書く
//   node --experimental-strip-types scripts/build2.ts --all <秒/面> [並列]  → 50 面を並列で（子プロセス）
//   node --experimental-strip-types scripts/build2.ts --pick                → 候補から 1 面ずつ選んで src/levels.json に書く
//   node --experimental-strip-types scripts/build2.ts --pick 30 35          → その面だけ選び直す（ほかの面は今の src/levels.json のまま）
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mulberry32, hash2 } from '../src/rng.ts';
import { type Cand, TEMPLATES, makeCandidate } from './gen2.ts';
import { STAGES, specOf } from './plan2.ts';

const DIR = 'build2';
/** 盤のいちばん高い段（段差は 1 段まで。2026-12-17） */
const MAX_HEIGHT = 1;
const args = process.argv.slice(2);
if (!existsSync(DIR)) mkdirSync(DIR);

if (args[0] === '--all') {
  const secs = Number(args[1] ?? 60);
  const par = Number(args[2] ?? 4);
  const todo = Array.from({ length: STAGES }, (_, i) => i + 1);
  // 体力 3 の面は作りにくいので先に、長めに
  let running = 0;
  const next = (): void => {
    while (running < par && todo.length) {
      const n = todo.shift()!;
      running++;
      const p = spawn(process.execPath, ['--experimental-strip-types', 'scripts/build2.ts', String(specOf(n).hp === 3 ? secs * 2 : secs), String(n)], { stdio: 'inherit' });
      p.on('exit', () => {
        running--;
        next();
      });
    }
  };
  next();
} else if (args[0] === '--pick') {
  pick(args.slice(1).map(Number));
} else {
  const secs = Number(args[0]);
  for (const n of args.slice(1).map(Number)) build(n, secs);
}

function build(n: number, secs: number): void {
  const spec = specOf(n);
  const file = `${DIR}/pool-${n}.json`;
  const pool: Cand[] = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
  const seen = new Set(pool.map((c) => c.def.tiles.join('/') + c.def.cat.join()));
  const rng = mulberry32(hash2(n, pool.length + Date.now()));
  const t0 = Date.now();
  let tries = 0;
  while (Date.now() - t0 < secs * 1000) {
    tries++;
    const c = makeCandidate(spec, rng);
    if (!c) continue;
    const k = c.def.tiles.join('/') + c.def.cat.join();
    if (seen.has(k)) continue;
    seen.add(k);
    pool.push(c);
  }
  // 多すぎる候補は、難しさの並びから等間隔に間引いて 20000 件まで残す
  const MAX = 20000;
  let kept = pool;
  if (pool.length > MAX) {
    pool.sort((a, b) => a.score - b.score);
    kept = Array.from({ length: MAX }, (_, i) => pool[Math.floor((i * pool.length) / MAX)]!);
  }
  writeFileSync(file, JSON.stringify(kept));
  console.log(`面 ${n}: 体力 ${spec.hp} 候補 ${pool.length}（今回 ${tries} 回試した）`);
}

function heightOf(c: Cand): number {
  return Math.max(0, ...c.def.tiles.join('').split('').filter((x) => x >= '0' && x <= '9').map(Number));
}

function pick(only: number[]): void {
  const old: { id: string }[] = only.length ? JSON.parse(readFileSync('src/levels.json', 'utf8')) : [];
  const out: unknown[] = [];
  const missing: number[] = [];
  for (let n = 1; n <= STAGES; n++) {
    if (only.length && !only.includes(n)) {
      out.push(old[n - 1]);
      continue;
    }
    const file = `${DIR}/pool-${n}.json`;
    let pool: Cand[] = (existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Cand[]) : []).filter((c) => heightOf(c) <= MAX_HEIGHT);
    // 段差のひな形がある面は、ジャンプを使う候補があればそちらから選ぶ（段差の面なのに跳ばない面にしない）
    const jumps = (c: Cand): boolean => c.def.hand.includes('J') || (c.def.items ?? []).some((it) => it.card === 'J');
    if (specOf(n).runs.flat().some((id) => TEMPLATES[id]?.heights) && pool.some(jumps)) pool = pool.filter(jumps);
    if (!pool.length) {
      missing.push(n);
      continue;
    }
    // 難しさ: 後の面ほど候補の中の難しい側を選ぶ（なだらかに上げる）
    pool.sort((a, b) => a.score - b.score);
    const q = 0.3 + 0.55 * ((n - 1) / (STAGES - 1));
    const c = pool[Math.min(pool.length - 1, Math.floor(q * pool.length))]!;
    const { say, ...def } = c.def;
    out.push({ ...def, id: String(n), say, band: `hp${def.hunger}`, score: Math.round(c.score * 100) / 100, feats: [], needs: [] });
  }
  if (missing.length) {
    console.log('候補の無い面:', missing.join(' '));
    process.exitCode = 1;
    return;
  }
  writeFileSync('src/levels.json', '[' + out.map((x) => JSON.stringify(x)).join(',\n') + ']\n');
  console.log(`src/levels.json に ${out.length} 面を書いた`);
}
