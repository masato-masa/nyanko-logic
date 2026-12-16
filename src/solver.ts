// 全探索。実行のたびに体力が 1 ずつ減るので、状態のつながりに輪はできない。
import { type Card, type Ctx, type Level, type State, CHECK_CHOICES, Halt, LOOP_CHOICES, checkCount, execCard, execRange, handOf, isCheck, isClear, isInf, isLoop, isTurn, key, loopTimes, obstacleAhead, run } from './engine.ts';

const progCache = new Map<string, Card[][]>();

/** 手札の札の種類ごとに、並びに置ける形（ループは ×2・×3・∞、チェックは 1・2・3 枚の 3 通り）を数える */
function kindsOf(hand: readonly Card[]): { forms: Card[]; stock: number }[] {
  return [...new Set(hand)].sort().map((c) => ({ forms: c === 'LP' ? LOOP_CHOICES : c === 'CK' ? CHECK_CHOICES : [c], stock: hand.filter((x) => x === c).length }));
}

/** 手札から作れる並び（同じ並びは 1 つに数える）。長さ 1〜手札の枚数。 */
export function programsOf(hand: readonly Card[]): Card[][] {
  const k = [...hand].sort().join(',');
  const hit = progCache.get(k);
  if (hit) return hit;
  const kinds = kindsOf(hand);
  const left = kinds.map((x) => x.stock);
  const out: Card[][] = [];
  const cur: Card[] = [];
  const rec = (): void => {
    if (cur.length > 0) out.push(cur.slice());
    for (let i = 0; i < kinds.length; i++) {
      if (left[i] === 0) continue;
      left[i]!--;
      for (const f of kinds[i]!.forms) {
        cur.push(f);
        rec();
        cur.pop();
      }
      left[i]!++;
    }
  };
  rec();
  progCache.set(k, out);
  return out;
}

export interface SolveOpts {
  /** false を返した並びは使えないものとして探す（手筋が要るかの判定用）。bumped はその回に空振りがあったか */
  allow?: (prog: readonly Card[], bumped: boolean, hand: readonly Card[]) => boolean;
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

// ---- 並びを全部試す（前から 1 枚ずつ足す木をたどる。共通の頭は 1 回しか動かさない） ----
// 1 回目の通り（ループで繰り返す前）の様子を持って木を下る。ループが来たら頭から繰り返し（execRange）、
// ∞ は家に着くか止め役まで回す。結果は engine の run() と同じ（scripts/rules-test.ts で確かめる）。

/**
 * 手札で作れる並びを全部（同じ並びは 1 回）実行し、結果を cb に渡す。
 * n が null の並びは止まらない（止め役で止まる）並び。bumped はその回に空振りがあったか。
 */
export function forEachRun(L: Level, s: State, hand: readonly Card[], cb: (prog: readonly Card[], n: State | null, bumped: boolean) => void): void {
  if (s.hunger <= 0) return;
  const kinds = kindsOf(hand);
  const left = kinds.map((x) => x.stock);
  const prog: Card[] = [];
  const hun = s.hunger - 1;
  const cx: Ctx = { L, prog, pos: 0, dir: 0, got: 0, hunger: hun, ops: 0, stopHome: false, home: false, bump: false };
  const homeState = (got: number, dir: number): State => ({ pos: L.home, dir, hunger: hun, got });
  // halt: 0 まだ動く / 1 家に着いて止まった / 2 止まらない
  const rec = (pos: number, dir: number, got: number, skip: number, home: boolean, bump: boolean, hasIN: boolean, halt: number): void => {
    const len = prog.length;
    for (let i = 0; i < kinds.length; i++) {
      if (left[i] === 0) continue;
      left[i]!--;
      for (const c of kinds[i]!.forms) {
        prog.push(c);
        let p2 = pos, d2 = dir, g2 = got, s2 = 0, h2 = home, b2 = bump, in2 = hasIN || isInf(c), t2 = halt;
        if (t2 === 0) {
          if (in2 && h2) t2 = 1; // ∞ のある並びで、もう家を通っていた: そこで止まっている
          else if (skip > 0) s2 = skip - 1;
          else if (isCheck(c)) s2 = obstacleAhead(L, pos, dir) ? 0 : checkCount(c);
          else {
            cx.pos = pos; cx.dir = dir; cx.got = got; cx.home = home; cx.bump = bump; cx.ops = 0; cx.stopHome = in2;
            try {
              if (isLoop(c) && !isInf(c)) for (let k = 1; k < loopTimes(c); k++) execRange(cx, 0, len);
              else execCard(cx, len);
            } catch (e) {
              if (!(e instanceof Halt)) throw e;
              t2 = e.why === 'home' ? 1 : 2;
            }
            p2 = cx.pos; d2 = cx.dir; g2 = cx.got; h2 = cx.home; b2 = cx.bump;
          }
        }
        if (t2 === 2) cb(prog, null, b2);
        else if (t2 === 1) cb(prog, homeState(g2, d2), b2);
        else cb(prog, { pos: p2, dir: d2, hunger: hun, got: g2 }, b2);
        rec(p2, d2, g2, s2, h2, b2, in2, t2);
        prog.pop();
      }
      left[i]!++;
    }
  };
  rec(s.pos, s.dir, s.got, 0, false, false, false, 0);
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
    // まず行き先をまとめる（同じ行き先は 1 度だけ調べる）
    const dest = new Map<number, { n: State; times: number }>();
    let total = 0;
    forEachRun(base, s, hand, (prog, n, bumped) => {
      total++;
      if (!n) return;
      if (opts.allow && !opts.allow(prog, bumped, hand)) return;
      const kk = key(n);
      const d = dest.get(kk);
      if (d) d.times++;
      else dest.set(kk, { n, times: 1 });
    });
    let min = Infinity;
    let cnt = 0;
    let p = 0;
    let routes = 0;
    for (const { n, times } of dest.values()) {
      const sub = visit(n);
      if (sub.min + 1 < min) min = sub.min + 1;
      cnt += sub.cnt * times;
      p += sub.p * times;
      routes += sub.routes;
    }
    const node = { min, cnt, routes, p: total ? p / total : 0 };
    memo.set(k, node);
    return node;
  };
  const root = visit(s0);
  return { root, memo, states: memo.size };
}

export const solvable = (L: Level, s0: State, opts?: SolveOpts): boolean => solve(L, s0, opts).root.min < Infinity;

/** ヒント: 今の状態から、最少の回数で家に着ける次の並び（なるべく短いもの） */
/** memo に最初の状態から解いた結果を渡すと、解き直さずに使う（最初の状態から行ける状態は全部入っている） */
export function nextProgram(L: Level, s: State, memo: Map<number, Node> = solve(L, s).memo): Card[] | null {
  if (isClear(L, s) || s.hunger <= 0) return null;
  let best: Card[] | null = null;
  let bestMin = Infinity;
  forEachRun(L, s, handOf(L, s), (prog, n) => {
    if (!n) return;
    const sub = isClear(L, n) ? 0 : n.hunger <= 0 ? Infinity : (memo.get(key(n))?.min ?? Infinity);
    if (sub < bestMin || (sub === bestMin && best && prog.length < best.length)) {
      bestMin = sub;
      best = prog.slice();
    }
  });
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
  loopMid: (prog: readonly Card[]): boolean => !prog.slice(0, -1).some(isLoop),
  /** ループを使う */
  loop: (prog: readonly Card[]): boolean => !prog.some(isLoop),
  /** 空振り（岩・段差・盤の端に当たる） */
  bump: (_p: readonly Card[], bumped: boolean): boolean => !bumped,
  /** 手札を全部は使わない回 */
  holdBack: (prog: readonly Card[], _b: boolean, hand: readonly Card[]): boolean => prog.length === hand.length,
  /** ループの前に曲がりが入る（形をくり返す） */
  turnLoop: (prog: readonly Card[]): boolean => {
    const i = prog.findIndex(isLoop);
    return i < 0 || !prog.slice(0, i).some(isTurn);
  },
  /** ∞ を使う */
  inf: (prog: readonly Card[]): boolean => !prog.some(isInf),
  /** チェックを使う */
  check: (prog: readonly Card[]): boolean => !prog.some(isCheck),
  /** 曲がりから始める回 */
  turnFirst: (prog: readonly Card[]): boolean => !isTurn(prog[0]!),
};
