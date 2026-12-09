// 全探索。実行のたびに「空腹度 + 残りの魚」が 1 ずつ減るので、状態のつながりに輪はできない。
import { type Card, type Level, type State, LOOP_CHOICES, MAX_EXPANDED, STEP, TURN, handOf, isCheck, isClear, isInf, isLoop, isTurn, key, loopTimes, obstacleAhead, run, target } from './engine.ts';

const progCache = new Map<string, Card[][]>();

/** 手札の札の種類ごとに、並びに置ける形（ループは回数を選んだ ×2・×3・∞ の 3 通り）を数える */
function kindsOf(hand: readonly Card[]): { forms: Card[]; stock: number }[] {
  return [...new Set(hand)].sort().map((c) => ({ forms: c === 'LP' ? LOOP_CHOICES : [c], stock: hand.filter((x) => x === c).length }));
}

/** 手札から作れる並び（同じ並びは 1 つに数える）。長さ 1〜手札の枚数。∞ の後ろには置かない。 */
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
    if (cur.length > 0 && isInf(cur[cur.length - 1]!)) return;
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
const BUF: Card[] = new Array(MAX_EXPANDED);
/** チェックの命令が守る命令の数（ループで閉じたあとの値。開いている間は -1） */
const BUFN: number[] = new Array(MAX_EXPANDED).fill(0);
let sPos = 0, sDir = 0, sGot = 0, sHun = 0, sBump = false;
/** BUF[from..to) の命令を、今の (sPos, sDir, sGot, sHun) から動かす。stopHome なら家に着いた瞬間に true を返す */
function exec(L: Level, from: number, to: number, stopHome = false): boolean {
  for (let i = from; i < to; i++) {
    const card = BUF[i]!;
    if (isCheck(card)) {
      if (!obstacleAhead(L, sPos, sDir)) i += BUFN[i]!;
      continue;
    }
    const t = TURN[card];
    if (t) sDir = (sDir + t) & 3;
    else {
      const nx = target(L, sPos, (sDir + STEP[card]) & 3, card);
      if (nx >= 0) {
        sPos = nx;
        const it = L.itemAt[sPos]!;
        if (it >= 0 && !(sGot & (1 << it))) {
          sGot |= 1 << it;
          if (L.def.items[it]!.kind === 'fish') sHun++;
        }
        if (stopHome && sPos === L.home) return true;
      } else sBump = true;
    }
  }
  return false;
}

/** ∞: BUF[0..len) を家に着くまで繰り返す。着けるなら true（結果は sPos…）、止まらないなら false */
function execInf(L: Level, len: number, pos: number, dir: number, got: number, hun: number): boolean {
  if (len === 0) return false;
  const seen = new Set<number>();
  sPos = pos; sDir = dir; sGot = got; sHun = hun; sBump = false;
  for (;;) {
    const k = (sGot * 4 + sDir) * 256 + sPos;
    if (seen.has(k)) return false;
    seen.add(k);
    if (exec(L, 0, len, true)) return true;
  }
}

/** 手札で作れる並びを全部（同じ並びは 1 回）実行し、結果を cb に渡す。run() と同じ結果になる。 */
export function forEachRun(L: Level, s: State, hand: readonly Card[], cb: (prog: readonly Card[], n: State, bumped: boolean) => void): void {
  if (s.hunger <= 0) return;
  const kinds = kindsOf(hand);
  const left = kinds.map((x) => x.stock);
  const prog: Card[] = [];
  // open: まだ閉じていないチェック（BUF の位置）。skip: 条件が合わず、次のループまで飛ばしている
  const rec = (len: number, pos: number, dir: number, got: number, hun: number, bump: boolean, open: number[], skip: boolean): void => {
    for (let i = 0; i < kinds.length; i++) {
      if (left[i] === 0) continue;
      left[i]!--;
      for (const c of kinds[i]!.forms) {
        prog.push(c);
        sPos = pos; sDir = dir; sGot = got; sHun = hun; sBump = bump;
        if (isLoop(c)) {
          // ループが来たら開いているチェックを閉じ、前の命令全部を写す
          for (const k of open) BUFN[k] = len - k - 1;
          if (isInf(c)) {
            if (execInf(L, len, s.pos, s.dir, s.got, s.hunger - 1)) cb(prog, { pos: sPos, dir: sDir, hunger: sHun, got: sGot }, false);
          } else {
            let nlen = len;
            const times = loopTimes(c);
            for (let k = 1; k < times && nlen < MAX_EXPANDED; k++)
              for (let j = 0; j < len && nlen < MAX_EXPANDED; j++) {
                BUFN[nlen] = BUFN[j]!;
                BUF[nlen++] = BUF[j]!;
              }
            exec(L, len, nlen);
            const p2 = sPos, d2 = sDir, g2 = sGot, h2 = sHun, b2 = sBump;
            cb(prog, { pos: p2, dir: d2, hunger: h2, got: g2 }, b2);
            rec(nlen, p2, d2, g2, h2, b2, [], false);
          }
          for (const k of open) BUFN[k] = -1;
        } else {
          let nlen = len;
          let open2 = open;
          let skip2 = skip;
          if (len < MAX_EXPANDED) {
            BUF[nlen] = c;
            if (isCheck(c)) {
              BUFN[nlen] = -1;
              open2 = [...open, nlen];
              nlen++;
              if (!skip && !obstacleAhead(L, sPos, sDir)) skip2 = true;
            } else {
              nlen++;
              if (!skip) exec(L, len, nlen);
            }
          }
          const p2 = sPos, d2 = sDir, g2 = sGot, h2 = sHun, b2 = sBump;
          cb(prog, { pos: p2, dir: d2, hunger: h2, got: g2 }, b2);
          rec(nlen, p2, d2, g2, h2, b2, open2, skip2);
        }
        prog.pop();
      }
      left[i]!++;
    }
  };
  rec(0, s.pos, s.dir, s.got, s.hunger - 1, false, [], false);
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
