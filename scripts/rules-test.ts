// チェック・ループの規則の検査（2026-12-09）。実装 A（engine.ts の run）と、並びをそのまま再帰で読む参照実装を、
// ランダムな盤・並びで突き合わせる。確かめること:
//  (a) チェックで飛ばす状態は次のループのカードで終わり、ループより後ろは通常どおり実行する
//  (b) 飛ばされている間に別のチェックがあれば、それも飛ばされる（評価されない）
//  (c) ループが繰り返すたびに先頭から評価し直す（飛ばす状態もやり直し）
//  条件は「前に進めない」= 前進カードの移動可否の否定（岩・1 段上・盤の端）。同じ高さの段差は進めるので条件にかからない。
import { type Card, type LevelDef, compile, initialState, run } from '../src/engine.ts';
import { mulberry32 } from '../src/rng.ts';

const rng = mulberry32(20261209);
const pick = <T>(xs: T[]): T => xs[Math.floor(rng() * xs.length)]!;
const mv = [[-1, 0], [0, 1], [1, 0], [0, -1]];
const CARDS: Card[] = ['F', 'F', 'R', 'L', 'U', 'MR', 'ML', 'MB', 'J', 'CK', 'CK', 'X2', 'X3'];

function reference(d: LevelDef, p: Card[]): { r: number; c: number; dir: number } | null {
  const H = d.tiles.length, W = d.tiles[0]!.length;
  const ht = (r: number, c: number): number => (r < 0 || c < 0 || r >= H || c >= W || d.tiles[r]![c] === '#' ? -1 : Number(d.tiles[r]![c]));
  let r = d.cat[0]!, c = d.cat[1]!, dir = d.cat[2]!;
  let arrived = false;
  const home = d.home;
  const walk = (side: number): boolean => {
    const m = mv[(dir + side) % 4]!;
    const t = ht(r + m[0]!, c + m[1]!);
    return t >= 0 && t <= ht(r, c);
  };
  const act = (x: Card): void => {
    if (x === 'R') dir = (dir + 1) % 4;
    else if (x === 'L') dir = (dir + 3) % 4;
    else if (x === 'U') dir = (dir + 2) % 4;
    else {
      const side = x === 'MR' ? 1 : x === 'ML' ? 3 : x === 'MB' ? 2 : 0;
      const m = mv[(dir + side) % 4]!;
      const t = ht(r + m[0]!, c + m[1]!);
      if (x === 'J' ? t === ht(r, c) + 1 : walk(side)) {
        r += m[0]!;
        c += m[1]!;
        if (r === home[0] && c === home[1]) arrived = true;
      }
    }
  };
  const exec = (cards: Card[], stop: boolean): void => {
    let skipping = false;
    for (let j = 0; j < cards.length; j++) {
      const x = cards[j]!;
      if (x === 'X2' || x === 'X3') {
        for (let q = 1; q < (x === 'X2' ? 2 : 3); q++) {
          exec(cards.slice(0, j), stop);
          if (stop && arrived) return;
        }
        skipping = false;
      } else if (skipping) continue;
      else if (x === 'CK') {
        if (!walk(0)) continue;
        skipping = true;
      } else {
        act(x);
        if (stop && arrived) return;
      }
    }
  };
  if (p[p.length - 1] === 'IN') {
    const body = p.slice(0, -1);
    for (let it = 0; it < 4 * H * W + 2 && !arrived; it++) exec(body, true);
    return arrived ? { r, c, dir } : null;
  }
  exec(p, false);
  return { r, c, dir };
}

const mk = (tiles: string[], cat: [number, number, number], home: [number, number]): LevelDef => ({ id: 't', tiles, cat, home, hand: ['F'], items: [], hunger: 9 });
const out = (d: LevelDef, p: Card[]): { r: number; c: number; dir: number } | null => {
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
// (a) 一直線の道。前が空いているのでチェックは偽 → 次のループまでの F は飛ぶ。ループの後ろの F は動く
eq('(a) 飛ばす状態はループで終わる', out(mk(['000000'], [0, 0, 1], [0, 5]), ['CK', 'F', 'X2', 'F']), { r: 0, c: 1, dir: 1 });
// (c) ループのたびに評価し直す。1 周目は前が空き（偽: R を飛ばす）、2 周目は岩の手前で真（R）、3 周目は盤の端で真（R）
eq('(c) 繰り返しのたびに評価し直す', out(mk(['000#00'], [0, 0, 1], [0, 0]), ['F', 'CK', 'R', 'X3']), { r: 0, c: 2, dir: 3 });
// 段差: 同じ高さの段差へは進めるので偽、1 段上は進めない（ジャンプでしか登れない）ので真
eq('同じ高さの段差は障害物でない', out(mk(['11'], [0, 0, 1], [0, 1]), ['CK', 'U']), { r: 0, c: 0, dir: 1 });
eq('1 段上は障害物', out(mk(['01'], [0, 0, 1], [0, 1]), ['CK', 'U']), { r: 0, c: 0, dir: 3 });
eq('盤の端は障害物', out(mk(['00'], [0, 1, 1], [0, 0]), ['CK', 'U']), { r: 0, c: 1, dir: 3 });
// (b) 外が偽のとき、内のチェックも後ろも飛ぶ（上が岩・右が空きの角）
eq('(b) 外のチェックが偽なら内も飛ぶ', out(mk(['#0', '00'], [1, 0, 1], [1, 1]), ['CK', 'R', 'CK', 'F']), { r: 1, c: 0, dir: 1 });
eq('(b) 外が真・内が偽', out(mk(['#00', '000'], [1, 0, 0], [1, 1]), ['CK', 'R', 'CK', 'F']), { r: 1, c: 0, dir: 1 });
// ランダム比較
let n = 0;
for (let t = 0; t < 4000; t++) {
  const H = 3 + Math.floor(rng() * 4), W = 3 + Math.floor(rng() * 4);
  const tiles = Array.from({ length: H }, () => Array.from({ length: W }, () => (rng() < 0.2 ? '#' : rng() < 0.2 ? '1' : '0')).join(''));
  const free: [number, number][] = [];
  tiles.forEach((row, r) => [...row].forEach((ch, c) => ch !== '#' && free.push([r, c])));
  if (free.length < 3) continue;
  const a = pick(free), h = pick(free);
  if (a[0] === h[0] && a[1] === h[1]) continue;
  const d = mk(tiles, [a[0], a[1], Math.floor(rng() * 4)], h);
  const len = 2 + Math.floor(rng() * 6);
  const p: Card[] = Array.from({ length: len }, () => pick(CARDS));
  if (rng() < 0.3) p.push('IN');
  // 展開後の命令数は 64 まで（仕様）。超える並びは参照実装が打ち切らないので比べない
  let cnt = 0;
  for (const x of p) cnt = x === 'X2' ? cnt * 2 : x === 'X3' ? cnt * 3 : x === 'IN' ? cnt : cnt + 1;
  if (cnt > 64) continue;
  const got = out(d, p);
  const want = reference(d, p);
  n++;
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    bad++;
    if (bad < 6) console.log('× 不一致', tiles.join('/'), d.cat, d.home, p.join(' '), JSON.stringify(got), JSON.stringify(want));
  }
}
console.log(`規則の検査: ランダム ${n} 件 + 例題 7 件、不一致 ${bad}`);
process.exit(bad ? 1 : 0);
