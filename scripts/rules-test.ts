// チェック・ループの規則の検査（2026-12-16 版）。3 つを突き合わせる:
//  1. 参照実装（このファイル。並びをそのまま再帰で読む。engine を使わない）
//  2. engine.ts の run()（画面が使う）
//  3. solver.ts の forEachRun()（前から 1 枚ずつ足す木。面づくりとヒントが使う）
// 規則: チェック N は目の前が障害物なら後ろの N 枚を実行、そうでなければ N 枚飛ばす（ループのカードも 1 枚。
// 頭から繰り返すときはループの手前で数え終わる）。ループ ×N は前全部を合わせて N 回。∞ は家に着くまで（100 周で止め役）。
// ∞ のある並びは家に着いた瞬間に止まる。∞ の後ろにもカードを置ける。
import { type Card, type LevelDef, compile, initialState, run } from '../src/engine.ts';
import { forEachRun } from '../src/solver.ts';
import { mulberry32 } from '../src/rng.ts';

const rng = mulberry32(20261216);
const pick = <T>(xs: T[]): T => xs[Math.floor(rng() * xs.length)]!;
const mv = [[-1, 0], [0, 1], [1, 0], [0, -1]];
const CARDS: Card[] = ['F', 'F', 'R', 'L', 'U', 'MR', 'ML', 'MB', 'J', 'C1', 'C2', 'C3', 'X2', 'X3', 'IN'];
type Out = { r: number; c: number; dir: number } | null;

function reference(d: LevelDef, p: Card[]): Out {
  const H = d.tiles.length, W = d.tiles[0]!.length;
  const ht = (r: number, c: number): number => (r < 0 || c < 0 || r >= H || c >= W || d.tiles[r]![c] === '#' ? -1 : Number(d.tiles[r]![c]));
  let r = d.cat[0]!, c = d.cat[1]!, dir = d.cat[2]!;
  let acts = 0;
  const stopHome = p.includes('IN');
  const STOP = 'stop', HOME = 'home';
  const free = (side: number, jump: boolean): boolean => {
    const m = mv[(dir + side) % 4]!;
    const t = ht(r + m[0]!, c + m[1]!);
    return jump ? t === ht(r, c) + 1 : t >= 0 && t <= ht(r, c);
  };
  const act = (x: Card): void => {
    if (++acts > 20000) throw STOP;
    if (x === 'R') dir = (dir + 1) % 4;
    else if (x === 'L') dir = (dir + 3) % 4;
    else if (x === 'U') dir = (dir + 2) % 4;
    else {
      const side = x === 'MR' ? 1 : x === 'ML' ? 3 : x === 'MB' ? 2 : 0;
      if (free(side, x === 'J')) {
        const m = mv[(dir + side) % 4]!;
        r += m[0]!;
        c += m[1]!;
        if (stopHome && r === d.home[0] && c === d.home[1]) throw HOME;
      }
    }
  };
  const exec = (hi: number): void => {
    let skip = 0;
    for (let j = 0; j < hi; j++) {
      const x = p[j]!;
      if (skip > 0) {
        skip--;
        continue;
      }
      if (x === 'C1' || x === 'C2' || x === 'C3') {
        if (free(0, false)) skip = Number(x[1]);
      } else if (x === 'X2' || x === 'X3') {
        for (let q = 1; q < Number(x[1]); q++) exec(j);
      } else if (x === 'IN') {
        if (j === 0) throw STOP;
        for (let lap = 0; lap < 100; lap++) exec(j);
        throw STOP;
      } else act(x);
    }
  };
  try {
    exec(p.length);
  } catch (e) {
    if (e === STOP) return null;
    if (e !== HOME) throw e;
  }
  return { r, c, dir };
}

const mk = (tiles: string[], cat: [number, number, number], home: [number, number], hand: Card[] = ['F']): LevelDef => ({ id: 't', tiles, cat, home, hand, items: [], hunger: 9 });
const out = (d: LevelDef, p: Card[]): Out => {
  const L = compile(d);
  const s = run(L, initialState(L), p);
  return s && { r: Math.floor(s.pos / L.w), c: s.pos % L.w, dir: s.dir };
};
let bad = 0;
const eq = (name: string, got: unknown, want: unknown): void => {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    bad++;
    console.log(`× ${name}: ${JSON.stringify(got)}（期待 ${JSON.stringify(want)}）`);
  }
};
// 例題
eq('チェック 1: 前が空いているので次の 1 枚（R）を飛ばし、F は動く', out(mk(['000000'], [0, 0, 1], [0, 5]), ['C1', 'R', 'F']), { r: 0, c: 1, dir: 1 });
eq('チェック 2: 前が空いているので次の 2 枚を飛ばす', out(mk(['000000'], [0, 0, 1], [0, 5]), ['C2', 'R', 'F', 'F']), { r: 0, c: 1, dir: 1 });
eq('チェック 2: 岩の手前なので次の 2 枚を動かす', out(mk(['0#', '00'], [0, 0, 1], [1, 1]), ['C2', 'R', 'F', 'L']), { r: 1, c: 0, dir: 1 });
eq('繰り返しのたびに評価し直す', out(mk(['000#00'], [0, 0, 1], [0, 0]), ['F', 'C1', 'R', 'X3']), { r: 0, c: 2, dir: 3 });
eq('飛ばしたループは繰り返さない', out(mk(['000000'], [0, 0, 1], [0, 5]), ['F', 'C1', 'X3', 'F']), { r: 0, c: 2, dir: 1 });
eq('1 段上は障害物', out(mk(['01'], [0, 0, 1], [0, 1]), ['C1', 'U']), { r: 0, c: 0, dir: 3 });
eq('同じ高さの段差は障害物でない', out(mk(['11'], [0, 0, 1], [0, 1]), ['C1', 'U']), { r: 0, c: 0, dir: 1 });
eq('∞: 家に着いた瞬間に止まる', out(mk(['00000'], [0, 0, 1], [0, 3]), ['F', 'IN']), { r: 0, c: 3, dir: 1 });
eq('∞: 着かなければ止め役で止まる（null）', out(mk(['000'], [0, 0, 1], [0, 2]), ['R', 'IN']), null);
eq('∞ の後ろのカードは ∞ が止まらない限り動かない', out(mk(['0000'], [0, 0, 1], [0, 3]), ['F', 'IN', 'U']), { r: 0, c: 3, dir: 1 });
eq('∞ を飛ばすと後ろが動く・家を通れば止まる', out(mk(['0000'], [0, 0, 1], [0, 2]), ['C1', 'IN', 'F', 'F', 'F']), { r: 0, c: 2, dir: 1 });

// ランダム比較: run() と参照実装、forEachRun と run()
let n = 0, m = 0;
for (let t = 0; t < 4000; t++) {
  const H = 3 + Math.floor(rng() * 4), W = 3 + Math.floor(rng() * 4);
  const tiles = Array.from({ length: H }, () => Array.from({ length: W }, () => (rng() < 0.2 ? '#' : rng() < 0.2 ? '1' : '0')).join(''));
  const free: [number, number][] = [];
  tiles.forEach((row, r) => [...row].forEach((ch, c) => ch !== '#' && free.push([r, c])));
  if (free.length < 3) continue;
  const a = pick(free), h = pick(free);
  if (a[0] === h[0] && a[1] === h[1]) continue;
  const d = mk(tiles, [a[0], a[1], Math.floor(rng() * 4)], h);
  const len = 2 + Math.floor(rng() * 7);
  const p: Card[] = Array.from({ length: len }, () => pick(CARDS));
  const got = out(d, p);
  const want = reference(d, p);
  n++;
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    bad++;
    if (bad < 6) console.log('× 不一致', tiles.join('/'), d.cat, d.home, p.join(' '), JSON.stringify(got), JSON.stringify(want));
  }
  // 300 件に 1 回、小さな手札で forEachRun の全並びを run() と比べる
  if (t % 13 === 0) {
    const hand: Card[] = Array.from({ length: 3 + Math.floor(rng() * 3) }, () => pick(['F', 'F', 'R', 'L', 'U', 'MR', 'J', 'LP', 'CK']));
    const L = compile({ ...d, hand });
    const s0 = initialState(L);
    forEachRun(L, s0, hand, (prog, ns) => {
      m++;
      const want2 = run(L, s0, prog);
      const a2 = ns && (ns.pos === L.home && want2?.pos === L.home ? 'home' : `${ns.pos},${ns.dir},${ns.got}`);
      const b2 = want2 && (ns?.pos === L.home && want2.pos === L.home ? 'home' : `${want2.pos},${want2.dir},${want2.got}`);
      if (a2 !== b2) {
        bad++;
        if (bad < 12) console.log('× forEachRun 不一致', tiles.join('/'), d.cat, d.home, prog.join(' '), a2, b2);
      }
    });
  }
}
console.log(`規則の検査: ランダム ${n} 件 + 例題 11 件 + 木の並び ${m} 件、不一致 ${bad}`);
process.exit(bad ? 1 : 0);
