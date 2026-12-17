// 面づくり（2026-12-16 作り直し）。手順:
// 1. 1 回ごとの「規則」（人が考えやすい並び。下の TEMPLATES）を体力の回数ぶん決める。手札はそれらに要るカードを合わせたもの。
// 2. 盤は「歩きながら決める」: 決まっていないマスは、猫が行こうとしたり目の前を確かめたりした時点で、床か岩かをくじで決める。
//    最後の回で通ったマス（その回に初めて通ったマス）を家にする。前の回では、ある地点まで行く。次の回で、別の規則で家へ行く（2 段構え）。
// 3. ソルバーで確かめる: 最少の実行回数 = 体力、手札のどの 1 枚を抜いても解けない、盤のカードはどれも要る、
//    （面によって）ループを使わずには解けない。決めた規則（plan）で実際にクリアできることも engine で確かめる。
import { type Card, type Item, type LevelDef, DC, DR, compile, handCard, initialState, isClear, run } from '../src/engine.ts';
import { NO, type SolveOpts, solve } from '../src/solver.ts';

export const REJ = new Map<number, number>();
export const DBG: { last?: unknown } = {};
const rej = (n: number): null => (REJ.set(n, (REJ.get(n) ?? 0) + 1), null);
export type Rng = () => number;
const pick = <T>(rng: Rng, xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)]!;
const randInt = (rng: Rng, a: number, b: number): number => a + Math.floor(rng() * (b - a + 1));

// ---- 規則のひな形。t は曲がる向き（R か L）、o はその逆、s は横へ進む向き（MR か ML）、n はループ ×2 か ×3 ----
export interface Ctx {
  t: Card;
  o: Card;
  s: Card;
  n: Card;
}
export interface Template {
  id: string;
  /** 人向けの説明（plan の注記・点検用） */
  say: string;
  /** ∞ を使う（最後の回だけに置ける） */
  inf: boolean;
  /** 段差（ジャンプ）が要る */
  heights?: boolean;
  make: (c: Ctx) => Card[];
}
export const TEMPLATES: Record<string, Template> = {
  // ループなし（はじめの 2 面だけ）
  p3: { id: 'p3', say: 'カードを順に', inf: false, make: (c) => ['F', c.t, 'F'] },
  p4: { id: 'p4', say: 'カードを順に', inf: false, make: (c) => ['F', c.t, 'F', 'F'] },
  // 回数を決めたループ
  f1: { id: 'f1', say: 'まっすぐ N 回', inf: false, make: (c) => ['F', c.n] },
  f2: { id: 'f2', say: '2 歩ずつ N 回', inf: false, make: (c) => ['F', 'F', c.n] },
  f3: { id: 'f3', say: '1 歩進んで曲がる、を N 回', inf: false, make: (c) => ['F', c.t, c.n] },
  f4: { id: 'f4', say: '階段（進む・曲がる・進む・戻す）を N 回', inf: false, make: (c) => ['F', c.t, 'F', c.o, c.n] },
  f5: { id: 'f5', say: '2 歩進んで曲がる、を N 回', inf: false, make: (c) => ['F', 'F', c.t, c.n] },
  f6: { id: 'f6', say: '進んで、壁なら曲がる、を N 回', inf: false, make: (c) => ['F', 'C1', c.t, c.n] },
  f7: { id: 'f7', say: '進んで、壁なら曲がって 1 歩、を N 回', inf: false, make: (c) => ['F', 'C2', c.t, 'F', c.n] },
  f8: { id: 'f8', say: '横へ 1 歩・前へ 1 歩を N 回（ななめ）', inf: false, make: (c) => [c.s, 'F', c.n] },
  f9: { id: 'f9', say: '跳んで進む、を N 回（段を上る）', inf: false, heights: true, make: (c) => ['J', 'F', c.n] },
  f10: { id: 'f10', say: '進んで、段差なら跳ぶ、を N 回', inf: false, heights: true, make: (c) => ['F', 'C1', 'J', c.n] },
  f11: { id: 'f11', say: '進んで、壁なら横へよける、を N 回', inf: false, make: (c) => ['F', 'C1', c.s, c.n] },
  // ∞（家に着くまで）
  i1: { id: 'i1', say: '着くまでまっすぐ', inf: true, make: () => ['F', 'IN'] },
  i2: { id: 'i2', say: '進んで、壁なら曲がる（着くまで）', inf: true, make: (c) => ['F', 'C1', c.t, 'IN'] },
  i3: { id: 'i3', say: '進んで、壁なら後ろを向く（往復）', inf: true, make: () => ['F', 'C1', 'U', 'IN'] },
  i4: { id: 'i4', say: '進んで、壁なら曲がって 1 歩（着くまで）', inf: true, make: (c) => ['F', 'C2', c.t, 'F', 'IN'] },
  i5: { id: 'i5', say: '進んで、段差なら跳ぶ（着くまで）', inf: true, heights: true, make: () => ['F', 'C1', 'J', 'IN'] },
  i6: { id: 'i6', say: '曲がって、壁なら戻して進む（曲がれる所で曲がる）', inf: true, make: (c) => [c.t, 'C1', c.o, 'F', 'IN'] },
  i7: { id: 'i7', say: '進んで、壁なら横へよける（着くまで）', inf: true, make: (c) => ['F', 'C1', c.s, 'IN'] },
  i8: { id: 'i8', say: '2 歩進んで曲がる（着くまで）', inf: true, make: (c) => ['F', 'F', c.t, 'IN'] },
  i9: { id: 'i9', say: '壁沿い（曲がって、壁なら戻す、まだ壁なら戻す、進む）', inf: true, make: (c) => [c.t, 'C1', c.o, 'C1', c.o, 'F', 'IN'] },
  i10: { id: 'i10', say: '進んで、壁なら曲がって 1 歩・また曲がる（往復で塗る）', inf: true, make: (c) => ['F', 'C3', c.t, 'F', c.t, 'IN'] },
  i11: { id: 'i11', say: '1 歩進んで曲がる（着くまで）', inf: true, make: (c) => ['F', c.t, 'IN'] },
};

/** 1 面の設計 */
export interface Spec {
  /** 体力（実行回数） */
  hp: number;
  /** 回ごとのひな形の候補 */
  runs: string[][];
  w: [number, number];
  h: [number, number];
  /** 前に進めるマスが床になる確率 */
  open: number;
  /** 盤にカードを 1 枚置く（それを拾った次の回から使う） */
  item?: boolean;
  /** ループを使わずには解けないこと */
  needLoop?: boolean;
  /** 手札の合計（盤のカードも含む）の上限 */
  maxCards: number;
  /** おためし（2026-12-17）: 向きを変えるカードを回転（RT → TR・TB・TL）にする。横へ進むカードのひな形は使わない */
  rotate?: boolean;
}

type Cell = undefined | number;
interface Walk {
  grid: Cell[][];
  pos: [number, number];
  dir: number;
  firstRun: Map<string, number>;
  firstStep: Map<string, number>;
  steps: number;
}

/**
 * 並びを 1 回動かしながら盤を決める。engine と同じ規則（チェックは次の N 枚、ループは前全部、∞ は家まで）。
 * 戻り値: 'ok' 終わった / 'cycle' ∞ が同じところを回るだけ / 'long' 長すぎ。home を渡すと ∞ はそこで止まる。
 */
function walkRun(W: Walk, prog: Card[], runIdx: number, rng: Rng, open: number, heights: boolean, home: [number, number] | null, onStep?: () => void): 'ok' | 'cycle' | 'long' | 'home' {
  const H = W.grid.length;
  const Wd = W.grid[0]!.length;
  const hasIN = prog.includes('IN');
  const inside = (r: number, c: number): boolean => r >= 0 && c >= 0 && r < H && c < Wd;
  const cur = (): number => W.grid[W.pos[0]]![W.pos[1]] as number;
  /** マス (r, c) を決める。why: 歩いて入る / 跳ぶ / 目の前を確かめる */
  const decide = (r: number, c: number, why: 'walk' | 'jump' | 'look'): Cell => {
    if (!inside(r, c)) return -1;
    const v = W.grid[r]![c];
    if (v !== undefined) return v;
    const h0 = cur();
    let nv: Cell;
    if (why === 'jump') nv = h0 < 1 && rng() < 0.85 ? h0 + 1 : -1;
    else if (rng() < open) nv = heights && h0 > 0 && rng() < 0.25 ? h0 - 1 : h0;
    else nv = heights && h0 < 1 && rng() < (why === 'look' ? 0.4 : 0.3) ? h0 + 1 : -1;
    W.grid[r]![c] = nv;
    return nv;
  };
  const ahead = (side: number): [number, number] => {
    const d = (W.dir + side) % 4;
    return [W.pos[0] + DR[d]!, W.pos[1] + DC[d]!];
  };
  const canWalk = (side: number, why: 'walk' | 'look'): boolean => {
    const [r, c] = ahead(side);
    const v = decide(r, c, why);
    return v !== -1 && v !== undefined && v <= cur();
  };
  class Stop {
    readonly why: 'cycle' | 'long' | 'home';
    constructor(why: 'cycle' | 'long' | 'home') {
      this.why = why;
    }
  }
  let acts = 0;
  const act = (x: Card): void => {
    if (++acts > 400) throw new Stop('long');
    if (x === 'R' || x === 'TR') W.dir = (W.dir + 1) % 4;
    else if (x === 'L' || x === 'TL') W.dir = (W.dir + 3) % 4;
    else if (x === 'U' || x === 'TB') W.dir = (W.dir + 2) % 4;
    else {
      const side = x === 'MR' ? 1 : x === 'ML' ? 3 : x === 'MB' ? 2 : 0;
      const [r, c] = ahead(side);
      let ok: boolean;
      if (x === 'J') ok = decide(r, c, 'jump') === cur() + 1;
      else ok = canWalk(side, 'walk');
      if (!ok) return;
      W.pos = [r, c];
      W.steps++;
      const k = `${r},${c}`;
      if (!W.firstRun.has(k)) {
        W.firstRun.set(k, runIdx);
        W.firstStep.set(k, W.steps);
      }
      onStep?.();
      if (hasIN && home && r === home[0] && c === home[1]) throw new Stop('home');
    }
  };
  const exec = (hi: number): void => {
    let skip = 0;
    for (let j = 0; j < hi; j++) {
      const x = prog[j]!;
      if (skip > 0) {
        skip--;
        continue;
      }
      if (x === 'C1' || x === 'C2' || x === 'C3') {
        if (canWalk(0, 'look')) skip = Number(x[1]);
      } else if (x === 'X2' || x === 'X3') {
        for (let q = 1; q < Number(x[1]); q++) exec(j);
      } else if (x === 'IN') {
        const seen = new Set<string>();
        for (let lap = 0; lap < 100; lap++) {
          const before = W.firstRun.size;
          const sk = `${W.pos},${W.dir}`;
          exec(j);
          // 新しいマスが 1 つも増えず、同じ状態に戻ってきたら、この先は回るだけ
          if (W.firstRun.size === before) {
            if (seen.has(sk)) throw new Stop('cycle');
            seen.add(sk);
          } else seen.clear();
        }
        throw new Stop('cycle');
      } else act(x);
    }
  };
  try {
    exec(prog.length);
  } catch (e) {
    if (e instanceof Stop) return e.why;
    throw e;
  }
  return 'ok';
}

const COUNT_CAP: Partial<Record<Card, number>> = { LP: 2, CK: 2, RT: 3 };

/** 回ごとの並びから手札（ループ・チェックは LP・CK にまとめ、回ごとの最多の枚数） */
function handFor(progs: Card[][]): Card[] {
  const need = new Map<Card, number>();
  for (const p of progs) {
    const m = new Map<Card, number>();
    for (const c of p) m.set(handCard(c), (m.get(handCard(c)) ?? 0) + 1);
    for (const [c, n] of m) need.set(c, Math.max(need.get(c) ?? 0, n));
  }
  const out: Card[] = [];
  for (const [c, n] of need) for (let i = 0; i < n; i++) out.push(c);
  return out.sort();
}

export interface Cand {
  def: LevelDef & { plan: Card[][]; say: string[] };
  score: number;
  p: number;
  routes: number;
  states: number;
}

/** 1 つ候補を作る（条件を満たさなければ null） */
export function makeCandidate(spec: Spec, rng: Rng): Cand | null {
  const w = randInt(rng, spec.w[0], spec.w[1]);
  const h = randInt(rng, spec.h[0], spec.h[1]);
  const ctx: Ctx = rng() < 0.5 ? { t: 'R', o: 'L', s: 'MR', n: 'X2' } : { t: 'L', o: 'R', s: 'ML', n: 'X2' };
  const tpls = spec.runs.map((xs) => TEMPLATES[pick(rng, xs)]!);
  const heights = tpls.some((t) => t.heights);
  // 回ごとに ×2・×3 を選ぶ（同じ回の中は同じ数）
  // おためしの面は、右・左・後ろを向くカードを回転のカード（の向き）に置きかえる
  const ROT: Partial<Record<Card, Card>> = { R: 'TR', L: 'TL', U: 'TB' };
  const conv = (p: Card[]): Card[] => (spec.rotate ? p.map((c) => ROT[c] ?? c) : p);
  const progs = tpls.map((t) => conv(t.make({ ...ctx, n: rng() < 0.5 ? 'X2' : 'X3' })));
  if (tpls.slice(0, -1).some((t) => t.inf)) return rej(220);
  // 歩きながら盤を決める
  const grid: Cell[][] = Array.from({ length: h }, () => Array<Cell>(w).fill(undefined));
  const sr = randInt(rng, 0, h - 1);
  const sc = randInt(rng, 0, w - 1);
  grid[sr]![sc] = 0;
  // 盤の内側を向いて始める
  const dirs = [0, 1, 2, 3].filter((d) => {
    const r = sr + DR[d]!, c = sc + DC[d]!;
    return r >= 0 && c >= 0 && r < h && c < w;
  });
  let W: Walk = { grid, pos: [sr, sc], dir: pick(rng, dirs), firstRun: new Map([[`${sr},${sc}`, -1]]), firstStep: new Map([[`${sr},${sc}`, 0]]), steps: 0 };
  const startDir = W.dir;
  const runStart: number[] = [];
  const clone = (x: Walk): Walk => ({ grid: x.grid.map((row) => row.slice()), pos: [...x.pos], dir: x.dir, firstRun: new Map(x.firstRun), firstStep: new Map(x.firstStep), steps: x.steps });
  /** 1 回ぶん歩く。だめなら理由の番号 */
  const tryRun = (k: number): number => {
    // 前の回が壁の前で終わっていて、この回がいきなり前へ進むなら、先に向きを変える（「曲がってから…」）
    const first = progs[k]![0]!;
    if (k > 0 && (first === 'F' || first === 'J')) {
      const free = (d: number): boolean => {
        const r = W.pos[0] + DR[d]!, c = W.pos[1] + DC[d]!;
        if (r < 0 || c < 0 || r >= h || c >= w) return false;
        const v = W.grid[r]![c];
        const hn = W.grid[W.pos[0]]![W.pos[1]] as number;
        if (v === undefined) return true;
        return first === 'J' ? v === hn + 1 : v !== -1 && v <= hn;
      };
      if (!free(W.dir)) {
        const turns = ([[ctx.t, ctx.t === 'R' ? 1 : 3], [ctx.o, ctx.o === 'R' ? 1 : 3], ['U', 2]] as [Card, number][]).filter(([, q]) => free((W.dir + q) % 4));
        if (!turns.length) return 0;
        progs[k] = conv([turns[0]![0], ...progs[k]!]);
      }
    }
    const last = k === progs.length - 1;
    const res = walkRun(W, progs[k]!, k, rng, spec.open, heights, null);
    if (res === 'long') return 257;
    if (res === 'cycle' && !last) return 258;
    // どの回も、ある程度動いてどこかへ着く（回ごとに 3 歩以上）
    const moves = progs[k]!.some((x) => x === 'X2' || x === 'X3' || x === 'IN') ? 3 : progs[k]!.filter((x) => x === 'F' || x === 'J' || x === 'MR' || x === 'ML' || x === 'MB').length;
    if (W.steps - runStart[k]! < Math.min(3, moves)) return 260;
    // ∞ の回は、新しいマスを 2 つ以上通る（家を置く場所）
    if (last && tpls[k]!.inf && [...W.firstRun.values()].filter((r) => r === k).length < 2) return 267;
    return -1;
  };
  for (let k = 0; k < progs.length; k++) {
    runStart.push(W.steps);
    // 盤のまだ決まっていないマスはくじなので、だめならこの回だけ別のくじ・別のひな形でやり直す（前の回はそのまま）
    const saved = clone(W);
    let why = -1;
    for (let a = 0; a < 12; a++) {
      if (a > 0) {
        W = clone(saved);
        tpls[k] = TEMPLATES[pick(rng, spec.runs[k]!.filter((x) => heights || !TEMPLATES[x]!.heights))]!;
        progs[k] = conv(tpls[k]!.make({ ...ctx, n: rng() < 0.5 ? 'X2' : 'X3' }));
      }
      why = tryRun(k);
      if (why < 0) break;
    }
    if (why >= 0) return rej(why);
  }
  const G = W.grid;
  // 盤のカード: 後の回で初めて要るカードを 1 枚、前の回の道に置く
  // 体力 3 の面は、2 回目・3 回目で初めて要るカードをそれぞれ 1 枚ずつ置ける（拾いに行くのが 1 段目になる）
  const picks: [Card, number][] = [];
  if (spec.item) {
    for (let k = 1; k < progs.length; k++) {
      const before = handFor(progs.slice(0, k));
      const opts = [...new Set(progs[k]!.map(handCard))].filter((c) => !before.includes(c) && !picks.some(([p]) => p === c));
      if (opts.length && (k === progs.length - 1 || spec.hp >= 3)) picks.push([pick(rng, opts), k]);
    }
    if (!picks.length) return rej(230);
    if (spec.hp < 3 && picks.length > 1) picks.splice(0, picks.length - 1);
  }
  const hand = handFor(progs);
  for (const [c] of picks) hand.splice(hand.indexOf(c), 1);
  const total = hand.length + picks.length;
  if (total > spec.maxCards) return rej(236);
  for (const [c, n] of Object.entries(COUNT_CAP)) if (hand.filter((x) => x === c).length > n!) return rej(237);
  if (new Set([...hand, ...picks.map(([c]) => c)]).size > (spec.maxCards >= 7 ? 6 : 5)) return rej(238);

  // 家: 最後の回で初めて通ったマス。∞ なら後ろのほう、そうでなければ最後に着いたマス
  const lastInf = tpls[tpls.length - 1]!.inf;
  let home: [number, number];
  if (lastInf) {
    const late = [...W.firstRun.entries()].filter(([, r]) => r === progs.length - 1).map(([k]) => k);
    if (late.length < 2) return rej(267);
    late.sort((a, b) => W.firstStep.get(a)! - W.firstStep.get(b)!);
    const k = pick(rng, late.slice(Math.floor(late.length * 0.5)));
    home = k.split(',').map(Number) as [number, number];
  } else {
    home = [...W.pos];
    if (W.firstRun.get(`${home[0]},${home[1]}`) !== progs.length - 1) return rej(273);
  }
  // 盤のカードの場所: 拾う回より前に初めて通ったマス（猫の最初の場所・家は除く）
  const items: Item[] = [];
  // 2 段構えの面は、家を猫の最初の場所から遠くに（近いと、1 段目を飛ばす近道ができやすい）
  if (spec.hp >= 2 && Math.abs(home[0] - sr) + Math.abs(home[1] - sc) < Math.floor((w + h) / 2) - 1) return rej(311);
  // 体力 3 では、n 回目のカードは n−1 回目に初めて通るマスに置く（拾う順に 1 段ずつ進む）
  for (const [card, itemRun] of picks) {
    const cells = [...W.firstRun.entries()]
      .filter(([k, r]) => (spec.hp >= 3 ? r === itemRun - 1 : r >= 0 && r < itemRun) && k !== `${home[0]},${home[1]}` && !items.some((it) => `${it.r},${it.c}` === k))
      .map(([k]) => k);
    if (!cells.length) return rej(279);
    const [r, c] = pick(rng, cells).split(',').map(Number) as [number, number];
    items.push({ r, c, kind: 'card', card });
  }
  // 決まらなかったマスを埋める（半分くらい岩）
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c++) if (G[r]![c] === undefined) G[r]![c] = rng() < (spec.hp > 1 ? 0.9 : 0.55) ? -1 : heights && rng() < 0.3 ? 1 : 0;
  // 外周の岩だけの行・列を削る（盤の外も障害物なので、動きは変わらない）
  let top = 0, bot = h - 1, left = 0, right = w - 1;
  const rowRock = (r: number): boolean => G[r]!.slice(left, right + 1).every((v) => v === -1);
  const colRock = (c: number): boolean => G.slice(top, bot + 1).every((row) => row[c] === -1);
  for (let changed = true; changed; ) {
    changed = false;
    if (rowRock(top)) (top++, (changed = true));
    if (rowRock(bot)) (bot--, (changed = true));
    if (colRock(left)) (left++, (changed = true));
    if (colRock(right)) (right--, (changed = true));
  }
  const tiles = G.slice(top, bot + 1).map((row) => row.slice(left, right + 1).map((v) => (v === -1 ? '#' : String(v))).join(''));
  if (tiles.length < 3 || tiles[0]!.length < 3) return rej(298);
  const def: Cand['def'] = {
    id: '',
    tiles,
    cat: [sr - top, sc - left, startDir],
    home: [home[0] - top, home[1] - left],
    hand,
    items: items.map((it) => ({ ...it, r: it.r - top, c: it.c - left })),
    hunger: spec.hp,
    plan: progs,
    say: tpls.map((t) => t.say),
  };
  // 決めた規則で実際にクリアできるか（engine）
  const L = compile(def);
  let s = initialState(L);
  for (let k = 0; k < progs.length; k++) {
    if (isClear(L, s)) return rej(314);
    const n = run(L, s, progs[k]!);
    if (!n) return rej(316);
    s = n;
  }
  if (!isClear(L, s)) return rej(319);
  return evaluate(def, spec);
}

/** ソルバーで条件を確かめ、点数をつける */
export function evaluate(def: Cand['def'], spec: Spec): Cand | null {
  const L = compile(def);
  const s0 = initialState(L);
  const sol = solve(L, s0);
  if (sol.root.min !== def.hunger) return ((DBG.last = def), rej(sol.root.min < def.hunger ? 328 : 329));
  const no = (opts: SolveOpts): boolean => solve(L, s0, opts).root.min === Infinity;
  for (const c of new Set(def.hand)) {
    const i = def.hand.indexOf(c);
    const hand = def.hand.filter((_, j) => j !== i);
    if (hand.length && !no({ hand })) return rej(333);
  }
  for (let i = 0; i < def.items.length; i++) {
    const d2 = { ...def, items: def.items.filter((_, j) => j !== i) };
    const L2 = compile(d2);
    if (solve(L2, initialState(L2)).root.min < Infinity) return rej(338);
  }
  if (spec.needLoop && !no({ allow: NO.loop })) return rej(340);
  const score = -Math.log10(sol.root.p) - 0.6 * Math.log2(sol.root.routes);
  return { def, score, p: sol.root.p, routes: sol.root.routes, states: sol.states };
}
