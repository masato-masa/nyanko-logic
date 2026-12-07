// 全探索。実行のたびに「空腹度 + 残りの魚」が 1 ずつ減るので、状態のつながりに輪はできない。
import { type Card, type Level, type State, type Step, handOf, isClear, isLoop, key, run } from './engine.ts';

const progCache = new Map<string, Card[][]>();

/** 手札から作れる並び（同じ並びは 1 つに数える）。長さ 1〜手札の枚数。 */
export function programsOf(hand: readonly Card[]): Card[][] {
  const k = [...hand].sort().join(',');
  const hit = progCache.get(k);
  if (hit) return hit;
  const kinds = [...new Set(hand)].sort();
  const left = kinds.map((c) => hand.filter((x) => x === c).length);
  const out: Card[][] = [];
  const cur: Card[] = [];
  const rec = (): void => {
    if (cur.length > 0) out.push(cur.slice());
    for (let i = 0; i < kinds.length; i++) {
      if (left[i] === 0) continue;
      left[i]!--;
      cur.push(kinds[i]!);
      rec();
      cur.pop();
      left[i]!++;
    }
  };
  rec();
  progCache.set(k, out);
  return out;
}

export interface SolveOpts {
  /** false を返した並びは使えないものとして探す（手筋が要るかの判定用） */
  allow?: (prog: Card[], trace: Step[], hand: Card[]) => boolean;
  /** 最初の手札をこれに差し替える */
  hand?: Card[];
}

export interface Node {
  /** クリアまでの最少の実行回数（届かないなら Infinity） */
  min: number;
  /** 勝てる並びの列の数 */
  cnt: number;
  /** 勝てる道すじの数（行き先の状態が同じ並びは 1 つに数える） */
  routes: number;
  /** でたらめに並べて勝てる確率 */
  p: number;
}

export interface Solved {
  root: Node;
  memo: Map<number, Node>;
  /** 調べた状態の数 */
  states: number;
}

export function solve(L: Level, s0: State, opts: SolveOpts = {}): Solved {
  const memo = new Map<number, Node>();
  const base = opts.hand ? { ...L, def: { ...L.def, hand: opts.hand } } : L;
  const visit = (s: State): Node => {
    if (isClear(base, s)) return { min: 0, cnt: 1, routes: 1, p: 1 };
    if (s.hunger <= 0) return { min: Infinity, cnt: 0, routes: 0, p: 0 };
    const k = key(s);
    const hit = memo.get(k);
    if (hit) return hit;
    const hand = handOf(base, s);
    const progs = programsOf(hand);
    let min = Infinity;
    let cnt = 0;
    let p = 0;
    const seen = new Map<number, number>();
    for (const prog of progs) {
      const trace: Step[] | undefined = opts.allow ? [] : undefined;
      const n = run(base, s, prog, trace)!;
      if (opts.allow && !opts.allow(prog, trace!, hand)) continue;
      const sub = visit(n);
      if (sub.min + 1 < min) min = sub.min + 1;
      cnt += sub.cnt;
      p += sub.p;
      seen.set(key(n), sub.routes);
    }
    let routes = 0;
    for (const r of seen.values()) routes += r;
    const node = { min, cnt, routes, p: p / progs.length };
    memo.set(k, node);
    return node;
  };
  const root = visit(s0);
  return { root, memo, states: memo.size };
}

export const solvable = (L: Level, s0: State, opts?: SolveOpts): boolean => solve(L, s0, opts).root.min < Infinity;

/** ヒント: 今の状態から、最少の回数で家に着ける次の並び（なるべく短いもの） */
export function nextProgram(L: Level, s: State): Card[] | null {
  if (isClear(L, s) || s.hunger <= 0) return null;
  const { memo } = solve(L, s);
  const progs = programsOf(handOf(L, s));
  let best: Card[] | null = null;
  let bestMin = Infinity;
  for (const prog of progs) {
    const n = run(L, s, prog)!;
    const sub = isClear(L, n) ? 0 : n.hunger <= 0 ? Infinity : (memo.get(key(n))?.min ?? Infinity);
    if (sub < bestMin || (sub === bestMin && best && prog.length < best.length)) {
      bestMin = sub;
      best = prog;
    }
  }
  return bestMin < Infinity ? best : null;
}

/** 勝てる道すじを 1 本（各回の並び）。検証・画面のデモ用。 */
export function oneSolution(L: Level, s0: State): Card[][] | null {
  const out: Card[][] = [];
  let s = s0;
  while (!isClear(L, s)) {
    const p = nextProgram(L, s);
    if (!p) return null;
    out.push(p);
    s = run(L, s, p)!;
  }
  return out;
}

// ---- 手筋の判定に使う「この並びは使えない」条件 ----
export const NO = {
  /** ループを末尾以外に置く */
  loopMid: (prog: Card[]): boolean => !prog.slice(0, -1).some(isLoop),
  /** ループを使う */
  loop: (prog: Card[]): boolean => !prog.some(isLoop),
  /** 空振り（岩・段差・盤の端に当たる） */
  bump: (_p: Card[], t: Step[]): boolean => !t.some((x) => x.kind === 'bump'),
  /** 手札を全部は使わない回 */
  holdBack: (prog: Card[], _t: Step[], hand: Card[]): boolean => prog.length === hand.length,
  /** ループの前に曲がりが入る（形をくり返す） */
  turnLoop: (prog: Card[]): boolean => {
    const i = prog.findIndex(isLoop);
    return i < 0 || !prog.slice(0, i).some((c) => c === 'R' || c === 'L');
  },
  /** 曲がりから始める回 */
  turnFirst: (prog: Card[]): boolean => !(prog[0] === 'R' || prog[0] === 'L'),
};
