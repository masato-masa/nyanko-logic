// 100 面を作る。帯（要素の段階）ごとに候補をたくさん作り、帯の中で易しい順に並べて選ぶ。
//   node --experimental-strip-types scripts/build-levels.ts [候補数の倍率]
// 帯の候補は worker で並列に作る。結果は build/pool-*.json（再利用）と src/levels.json。
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import type { Card, LevelDef } from '../src/engine.ts';
import { type Band, type Cand, evaluate, makeCandidate } from './gen-core.ts';

const F: Card = 'F', R: Card = 'R', L: Card = 'L', J: Card = 'J', X2: Card = 'X2', X3: Card = 'X3';

export const BANDS: (Band & { count: number; fixed?: LevelDef[]; lo: number; hi: number })[] = [
  {
    name: 'basic', count: 10, lo: 0.1, hi: 0.85,
    hands: [[F, F, R], [F, R], [F, L], [F, F, L], [F, R, L], [F, F, R, L], [F, R, R]],
    runs: [2, 4], w: [3, 5], h: [4, 6], rock: [0.05, 0.25], pickups: [], fish: [0], heights: false, need: [],
    fixed: [{ id: '', tiles: ['000', '000', '000', '000', '000'], cat: [4, 1, 0], home: [0, 1], hand: [F, F], items: [], hunger: 2 }],
  },
  {
    name: 'loop', count: 15, lo: 0.2, hi: 0.95,
    hands: [[F, X2], [F, F, X2], [F, R, X2], [F, L, X2], [F, X3], [F, R, X3], [F, F, R, X2], [F, R, L, X2], [F, L, X3]],
    runs: [2, 4], w: [4, 6], h: [5, 7], rock: [0.1, 0.3], pickups: [], fish: [0], heights: false, need: ['loop'],
    // ユーザーの例: 前進 2 枚とループで 4 マス、次に前進 2 枚で 6 マス目
    fixed: [{ id: '', tiles: ['000', '000', '000', '000', '000', '000', '000'], cat: [6, 1, 0], home: [0, 1], hand: [F, F, X2], items: [], hunger: 2 }],
  },
  {
    name: 'pick', count: 15, lo: 0.2, hi: 0.95,
    hands: [[F, R], [F, L], [F, X2], [F, F], [F, R, X2], [F, L, X2], [F, R, L]],
    runs: [3, 4], w: [4, 6], h: [5, 7], rock: [0.1, 0.3],
    pickups: [[X2], [R], [L], [F], [X3], [X2, R], [F, X2], [L, X2]], fish: [0], heights: false, need: ['pick'],
  },
  {
    name: 'fish', count: 15, lo: 0.2, hi: 0.95,
    hands: [[F, R], [F, L, X2], [F, R, X2], [F, F, R], [F, X3], [F, R, L], [F, L]],
    runs: [3, 5], w: [4, 6], h: [5, 7], rock: [0.1, 0.3], pickups: [[], [], [X2], [R]], fish: [1, 1, 2], heights: false, need: ['fish'],
  },
  {
    name: 'jump', count: 15, lo: 0.2, hi: 0.95,
    hands: [[F, J], [F, J, R], [J, X2], [F, J, L], [J, R, X2], [F, J, R, L], [J, J, R], [F, J, X2], [J, L, X2]],
    runs: [2, 4], w: [4, 6], h: [5, 7], rock: [0.05, 0.2], pickups: [], fish: [0], heights: true, need: ['jump'],
  },
  {
    name: 'mix', count: 30, lo: 0.35, hi: 1,
    hands: [[F, R], [F, L, X2], [J, R, X2], [F, J, L], [F, R, X3], [F, J], [F, X2], [J, L], [F, F, R], [F, J, R]],
    runs: [3, 5], w: [4, 6], h: [5, 7], rock: [0.05, 0.25],
    pickups: [[], [X2], [J], [R], [L], [X3], [J, X2], [R, X2]], fish: [0, 0, 0, 1], heights: true, need: [],
    needAny: { from: ['pick', 'fish', 'jump', 'loop'], n: 2 },
  },
];

const ITERS = 1500;

if (!isMainThread) {
  const { band, seeds } = workerData as { band: Band; seeds: number[] };
  const out: Cand[] = [];
  for (const s of seeds) {
    const c = makeCandidate(band, s, ITERS);
    if (c) out.push(c);
  }
  parentPort!.postMessage(out);
} else {
  const mult = Number(process.argv[2] ?? '8');
  mkdirSync('build', { recursive: true });
  const t0 = Date.now();
  const cores = Math.max(1, availableParallelism() - 1);
  const pools = new Map<string, Cand[]>();
  const jobs: { band: (typeof BANDS)[number]; seeds: number[] }[] = [];
  for (const [bi, band] of BANDS.entries()) {
    const file = `build/pool-${band.name}.json`;
    if (existsSync(file) && !process.argv.includes('--fresh')) {
      pools.set(band.name, JSON.parse(readFileSync(file, 'utf8')) as Cand[]);
      continue;
    }
    pools.set(band.name, []);
    const n = band.count * mult;
    const per = Math.ceil(n / cores);
    for (let i = 0; i < n; i += per) jobs.push({ band, seeds: Array.from({ length: Math.min(per, n - i) }, (_, k) => (bi + 1) * 100000 + i + k) });
  }
  // 1 帯を細かく切って、コアの数だけ同時に流す
  let next = 0;
  await new Promise<void>((done) => {
    let running = 0;
    const launch = (): void => {
      if (next >= jobs.length && running === 0) return done();
      while (running < cores && next < jobs.length) {
        const job = jobs[next++]!;
        running++;
        const w = new Worker(new URL(import.meta.url), { workerData: { band: job.band, seeds: job.seeds } });
        w.on('message', (cands: Cand[]) => pools.get(job.band.name)!.push(...cands));
        w.on('error', (e) => console.error(e));
        w.on('exit', () => {
          running--;
          launch();
        });
      }
    };
    launch();
  });
  for (const band of BANDS) writeFileSync(`build/pool-${band.name}.json`, JSON.stringify(pools.get(band.name)));
  console.log(`候補づくり ${((Date.now() - t0) / 1000).toFixed(0)} 秒`);

  // 帯ごとに選ぶ: 同じ盤・同じ並びは 1 つに。易しい順に並べ、帯の lo〜hi の分位から等間隔に取る。
  const levels: (LevelDef & { band: string; score: number; feats: string[]; needs: string[] })[] = [];
  for (const band of BANDS) {
    const seen = new Set<string>();
    const pool = pools
      .get(band.name)!
      .filter((c) => {
        const k = c.def.tiles.join('/') + c.def.hand.join('') + c.def.cat.join() + c.def.home.join();
        if (seen.has(k)) return false;
        seen.add(k);
        return c.routes <= 4;
      })
      .sort((a, b) => a.score - b.score);
    const fixed = (band.fixed ?? []).map((d) => {
      const e = evaluate(d, { ...band, need: [], needAny: undefined });
      if (!e) throw new Error(`手で作った面が条件を満たさない: ${band.name}`);
      return e;
    });
    const want = band.count - fixed.length;
    if (pool.length < want) throw new Error(`${band.name}: 候補が足りない ${pool.length}/${want}`);
    const picked: Cand[] = [];
    const used = new Set<number>();
    for (let i = 0; i < want; i++) {
      const q = band.lo + ((band.hi - band.lo) * i) / Math.max(1, want - 1);
      let j = Math.min(pool.length - 1, Math.round(q * (pool.length - 1)));
      // 直前と同じ手札が 3 つ続かないように、近くでずらす
      const sameHand = (c: Cand): boolean => picked.length >= 2 && picked.slice(-2).every((p) => p.def.hand.join() === c.def.hand.join());
      let k = 0;
      while ((used.has(j) || sameHand(pool[j]!)) && k < pool.length) {
        k++;
        j = (j + (k % 2 ? k : -k) + pool.length) % pool.length;
      }
      used.add(j);
      picked.push(pool[j]!);
    }
    picked.sort((a, b) => a.score - b.score);
    for (const c of [...fixed, ...picked]) levels.push({ ...c.def, band: band.name, score: Number(c.score.toFixed(2)), feats: c.feats, needs: c.needs });
    console.log(`${band.name}: 候補 ${pool.length} → ${band.count} 面、点 ${picked[0]!.score.toFixed(1)}〜${picked.at(-1)!.score.toFixed(1)}`);
  }
  levels.forEach((l, i) => (l.id = String(i + 1)));
  writeFileSync('src/levels.json', JSON.stringify(levels, null, 0).replace(/\},\{"id"/g, '},\n{"id"') + '\n');
  console.log(`全 ${levels.length} 面を src/levels.json に書きました`);
}
