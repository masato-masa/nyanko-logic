// 100 面を作る。帯（要素の段階）ごとに候補をたくさん作り、帯の中で易しい順に並べて選ぶ。
//   node --experimental-strip-types scripts/build-levels.ts [候補数の倍率]
// 帯・枚数ごとの候補は worker で並列に作る。結果は build/pool-*.json（再利用）と src/levels.json。
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import type { LevelDef } from '../src/engine.ts';
import { BANDS } from './bands.ts';
import { type Band, type Cand, evaluate, makeCandidate } from './gen-core.ts';

/** 山登りの回数。札が多いほど 1 回が重いので減らす */
const itersFor = (total: number): number => (total <= 5 ? 1500 : total === 6 ? 700 : total === 7 ? 350 : 180);


if (!isMainThread) {
  const { band, total, seeds } = workerData as { band: Band; total: number; seeds: number[] };
  const out: Cand[] = [];
  for (const s of seeds) {
    const c = makeCandidate(band, total, s, itersFor(total));
    if (c) out.push(c);
  }
  parentPort!.postMessage(out);
} else {
  const argv = process.argv.slice(2);
  const flag = (name: string, def: string): string => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1]! : def;
  };
  const multArg = argv.find((a, k) => /^[0-9]+$/.test(a) && argv[k - 1] !== '--stages');
  const mult = Number(multArg ?? '8');
  /** 何面作るか: 100（全部）か 20（仕様が固まるまでの絞り込み）。20 のときは各帯の q20 を使う */
  const stages = Number(flag('--stages', '100'));
  const dir = flag('--dir', 'build');
  const quotaOf = (b: (typeof BANDS)[number]): Record<number, number> => (stages === 20 ? b.q20 : b.quota);
  mkdirSync(dir, { recursive: true });
  const t0 = Date.now();
  const cores = Math.max(1, availableParallelism() - 1);
  const pools = new Map<string, Cand[]>();
  const jobs: { band: (typeof BANDS)[number]; total: number; seeds: number[] }[] = [];
  for (const [bi, band] of BANDS.entries()) {
    const file = `${dir}/pool-${band.name}.json`;
    if (existsSync(file) && !process.argv.includes('--fresh')) {
      pools.set(band.name, JSON.parse(readFileSync(file, 'utf8')) as Cand[]);
      continue;
    }
    pools.set(band.name, []);
    // 合計枚数ごとに候補を作る。1 つの仕事は 2 個ずつ（重い札の多い面が後ろに偏らないよう細かく切る）
    for (const [tot, q] of Object.entries(quotaOf(band))) {
      const total = Number(tot);
      const n = Math.max(6, q * mult);
      for (let i = 0; i < n; i += 2) jobs.push({ band, total, seeds: Array.from({ length: Math.min(2, n - i) }, (_, k) => (bi + 1) * 1000000 + total * 10000 + i + k) });
    }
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
        const w = new Worker(new URL(import.meta.url), { workerData: { band: job.band, total: job.total, seeds: job.seeds } });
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
  for (const band of BANDS) writeFileSync(`${dir}/pool-${band.name}.json`, JSON.stringify(pools.get(band.name)));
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
    const fixed = (band.fixed ?? []).filter((d) => (quotaOf(band)[d.hand.length + d.items.filter((i) => i.kind === 'card').length] ?? 0) > 0).map((d) => {
      const e = evaluate(d, { ...band, need: [], needAny: undefined });
      if (!e) throw new Error(`手で作った面が条件を満たさない: ${band.name}`);
      return e;
    });
    // 合計枚数ごとに、点の分位から等間隔に選ぶ。手で作った面のぶんは、その枚数の枠から引く。
    const cardsOf = (d: LevelDef): number => d.hand.length + d.items.filter((i) => i.kind === 'card').length;
    const picked: Cand[] = [];
    for (const [tot, q0] of Object.entries(quotaOf(band))) {
      const total = Number(tot);
      const want = q0 - fixed.filter((f) => cardsOf(f.def) === total).length;
      if (want <= 0) continue;
      const group = pool.filter((c) => cardsOf(c.def) === total);
      if (group.length < want) throw new Error(`${band.name} ${total} 枚: 候補が足りない ${group.length}/${want}`);
      const used = new Set<number>();
      for (let i = 0; i < want; i++) {
        const q = band.lo + ((band.hi - band.lo) * i) / Math.max(1, want - 1);
        let j = Math.min(group.length - 1, Math.round(q * (group.length - 1)));
        let k = 0;
        while (used.has(j) && k < group.length * 2) {
          k++;
          j = (j + (k % 2 ? k : -k) + group.length * 4) % group.length;
        }
        used.add(j);
        picked.push(group[j]!);
      }
    }
    picked.sort((a, b) => a.score - b.score);
    for (const c of [...fixed, ...picked]) levels.push({ ...c.def, band: band.name, score: Number(c.score.toFixed(2)), feats: c.feats, needs: c.needs });
    console.log(`${band.name}: 候補 ${pool.length} → ${picked.length + fixed.length} 面、点 ${(picked[0] ?? fixed[0]!).score.toFixed(1)}〜${(picked.at(-1) ?? fixed[0]!).score.toFixed(1)}、枚数 ${[...fixed, ...picked].map((c) => cardsOf(c.def)).join(',')}`);
  }
  levels.forEach((l, i) => (l.id = String(i + 1)));
  const json = JSON.stringify(levels, null, 0).replace(/\},\{"id"/g, '},\n{"id"') + '\n';
  writeFileSync(`${dir}/levels-${stages}.json`, json);
  if (argv.includes('--apply')) writeFileSync('src/levels.json', json);
  console.log(`全 ${levels.length} 面（${stages} 面版）を ${dir}/levels-${stages}.json に書きました。計 ${((Date.now() - t0) / 1000).toFixed(0)} 秒`);
}
