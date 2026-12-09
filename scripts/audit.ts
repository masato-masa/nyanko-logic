// 全面の検算（2026-12-09: if・無限ループを足した）。engine.ts / solver.ts を読まずに、仕様のルールだけから書いた別実装（実装 B）で幅優先に探す。
// 確かめること: 最少の実行回数 = 空腹度 + 魚の数、手札のどの 1 枚を抜いても解けない、盤の物はどれも要る、段差は 1 段まで、ID が 1〜N の連番。
// 実装 A（solver.ts）との違い: if の守りは「if のカードごとに守る位置の集合」で作る／無限ループの「止まらない」は状態の回数の上限で見る。
import { readFileSync } from 'node:fs';

type C = string;
interface Def { id: string; tiles: string[]; cat: number[]; home: number[]; hand: C[]; items: { r: number; c: number; kind: string; card?: C }[]; hunger: number }
const file = process.argv[2] ?? '../src/levels.json';
const levels = JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8')) as Def[];

const permCache = new Map<string, C[][]>();
/** 手札から作れる並び（長さ 1〜手札の枚数、同じ並びは 1 つ）。無限ループ（IN）の後ろには何も置かない */
function perms(hand: C[]): C[][] {
  const k = [...hand].sort().join(' ');
  const hit = permCache.get(k);
  if (hit) return hit;
  const count = new Map<C, number>();
  for (const c of hand) count.set(c, (count.get(c) ?? 0) + 1);
  const out: C[][] = [];
  const go = (cur: C[]): void => {
    if (cur.length) out.push(cur.slice());
    if (cur.length && cur[cur.length - 1] === 'IN') return;
    for (const [c, n] of count) {
      if (!n) continue;
      count.set(c, n - 1);
      cur.push(c);
      go(cur);
      cur.pop();
      count.set(c, n);
    }
  };
  go([]);
  permCache.set(k, out);
  return out;
}

interface Op { card: C; guarded: boolean }
/** 並びを命令の列にする。if は次の N 枚（ループのカードも 1 枚と数える）を「目の前が岩のときだけ」にする。ループは「それより前すべて」の繰り返し。 */
function toOps(p: C[]): { ops: Op[]; inf: boolean } {
  const covered = new Set<number>();
  p.forEach((c, j) => {
    const n = c === 'I1' ? 1 : c === 'I2' ? 2 : 0;
    for (let q = 1; q <= n; q++) covered.add(j + q);
  });
  let ops: Op[] = [];
  for (let j = 0; j < p.length; j++) {
    const c = p[j]!;
    if (c === 'IN') return { ops, inf: true };
    if (c === 'I1' || c === 'I2') continue;
    if (c === 'X2' || c === 'X3') {
      const n = c === 'X2' ? 2 : 3;
      const b = ops;
      ops = [];
      for (let i = 0; i < n; i++) ops = ops.concat(b);
      ops = ops.slice(0, 64);
    } else if (ops.length < 64) ops.push({ card: c, guarded: covered.has(j) });
  }
  return { ops, inf: false };
}

function minRuns(d: Def): number {
  const H = d.tiles.length;
  const W = d.tiles[0]!.length;
  const ht = (r: number, c: number): number => (r < 0 || c < 0 || r >= H || c >= W || d.tiles[r]![c] === '#' ? -1 : Number(d.tiles[r]![c]));
  const isRock = (r: number, c: number): boolean => r >= 0 && c >= 0 && r < H && c < W && d.tiles[r]![c] === '#';
  const mv = [[-1, 0], [0, 1], [1, 0], [0, -1]];
  const iterCap = 4 * H * W * (1 << d.items.length) + 2;
  type S = { r: number; c: number; d: number; hu: number; got: number[] };
  let frontier: S[] = [{ r: d.cat[0]!, c: d.cat[1]!, d: d.cat[2]!, hu: d.hunger, got: [] }];
  const seen = new Set<string>();
  for (let runs = 1; runs <= 12 && frontier.length; runs++) {
    const nextF: S[] = [];
    for (const s of frontier) {
      if (s.hu < 1) continue;
      const hand = [...d.hand, ...s.got.filter((i) => d.items[i]!.kind === 'card').map((i) => d.items[i]!.card!)];
      for (const p of perms(hand)) {
        const { ops, inf } = toOps(p);
        let { r, c, d: dir, hu } = s;
        hu -= 1;
        const got = s.got.slice();
        const doOp = (op: Op): void => {
          const x = op.card;
          if (op.guarded) {
            const m = mv[dir]!;
            if (!isRock(r + m[0]!, c + m[1]!)) return;
          }
          if (x === 'R') dir = (dir + 1) % 4;
          else if (x === 'L') dir = (dir + 3) % 4;
          else if (x === 'U') dir = (dir + 2) % 4;
          else {
            // 前進・ジャンプは前、右へ進むは右手、左へ進むは左手、後ろへ進むは背中の側（向きは変えない）
            const side = x === 'MR' ? 1 : x === 'ML' ? 3 : x === 'MB' ? 2 : 0;
            const m = mv[(dir + side) % 4]!;
            const nr = r + m[0]!;
            const nc = c + m[1]!;
            const t = ht(nr, nc);
            const here = ht(r, c);
            // ジャンプはちょうど 1 段上のときだけ。歩くのは同じ高さか下り
            const ok = x === 'J' ? t === here + 1 : t >= 0 && t <= here;
            if (ok) {
              r = nr;
              c = nc;
              const ii = d.items.findIndex((it) => it.r === r && it.c === c);
              if (ii >= 0 && !got.includes(ii)) {
                got.push(ii);
                if (d.items[ii]!.kind === 'fish') hu++;
              }
            }
          }
        };
        const atHome = (): boolean => r === d.home[0] && c === d.home[1];
        if (inf) {
          // 無限ループ: 家に着いた瞬間に止まる。状態の数より多く回しても着かなければ止まらない（その並びは動かせない）
          let arrived = false;
          for (let it = 0; it < iterCap && !arrived && ops.length > 0; it++)
            for (const op of ops) {
              doOp(op);
              if (atHome()) {
                arrived = true;
                break;
              }
            }
          if (!arrived) continue;
          return runs;
        }
        for (const op of ops) doOp(op);
        if (atHome()) return runs;
        const k = [r, c, dir, hu, got.sort().join('.')].join(',');
        if (seen.has(k)) continue;
        seen.add(k);
        nextF.push({ r, c, d: dir, hu, got });
      }
    }
    frontier = nextF;
  }
  return Infinity;
}

let bad = 0;
const t0 = Date.now();
levels.forEach((d, i) => {
  const errs: string[] = [];
  if (d.id !== String(i + 1)) errs.push('ID');
  // 段差は 1 段だけ（床は 0 と 1、ほかは岩）。2026-12-08 ユーザー指定
  if (d.tiles.some((row) => /[^01#]/.test(row))) errs.push('2 段以上の段差');
  const fish = d.items.filter((x) => x.kind === 'fish').length;
  const m = minRuns(d);
  if (m !== d.hunger + fish) errs.push(`最少 ${m} 回（想定 ${d.hunger + fish}）`);
  for (const c of new Set(d.hand)) {
    const j = d.hand.indexOf(c);
    const hand = d.hand.filter((_, k) => k !== j);
    if (hand.length && minRuns({ ...d, hand }) < Infinity) errs.push(`${c} が 1 枚余る`);
  }
  d.items.forEach((_, j) => {
    if (minRuns({ ...d, items: d.items.filter((__, k) => k !== j) }) < Infinity) errs.push(`物 ${j} が要らない`);
  });
  if (errs.length) {
    bad++;
    console.log(`面 ${d.id}: ${errs.join(' / ')}`);
  }
});
console.log(`${levels.length} 面を検算、問題 ${bad} 面（${((Date.now() - t0) / 1000).toFixed(1)} 秒）`);
process.exit(bad ? 1 : 0);
