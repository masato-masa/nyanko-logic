// 面の候補づくり。手順:
// 1. 盤（岩・高さ）と猫の位置を置き、手札で「わざと解く並び」を実行回数ぶん決めて動かす。行き着いた所を家にする（解の骨格から逆算）。
// 2. ソルバーで条件を確かめる: 最少の実行回数 = 空腹度（余裕なし）、手札のどの 1 枚を抜いても解けない、盤面の物はどれも要る、帯の手筋が要る。
// 3. 岩と高さを山登りで動かし、「でたらめに並べて解ける確率」を下げる（＝工夫が要る）。最後に、外しても難しさが変わらない岩を外す。
import { type Card, type Item, type LevelDef, type Step, DC, DR, STEP, TURN, compile, expandOps, handOf, initialState, isCheck, isClear, isInf, isTurn, key, run } from '../src/engine.ts';
import { NO, type SolveOpts, forEachRun, programsOf, solve } from '../src/solver.ts';
import { mulberry32 } from '../src/rng.ts';

export type Need = 'pick' | 'choice' | 'jump' | 'loop' | 'side' | 'inf' | 'check';
export interface Band {
  name: string;
  /** 使うカードの合計枚数（最初の手札 + 盤のカード）→ 面の数 */
  quota: Record<number, number>;
  /** 最初の手札に必ず入れる組（どれか 1 つ） */
  req: Card[][];
  /** 残りを埋める札（同じ札を並べた数が重み） */
  pool: Card[];
  /** 盤に置くカードの枚数 [最少, 最多] と、その候補 */
  pickN: [number, number];
  pickPool: Card[];
  runs: [number, number];
  w: [number, number];
  h: [number, number];
  rock: [number, number];
  /** 魚の数の候補 */
  heights: boolean;
  /** 全部要る */
  need: Need[];
  /** 少なくともこの数だけ要る（mix 用） */
  needAny?: { from: Need[]; n: number };
  /**
   * 無限ループ・if の面の作り方（2026-12-09）: 盤を「歩きながら決める」。決まっていないマスは猫が確かめに行った時点で
   * 岩か床かをくじで決め、最後の実行で無限ループを動かして通ったマスの 1 つを家にする。
   * border: 外周を岩で囲む（迷路）。rock: 決まらなかったマスを岩にする確率（迷路は 1）。open: 前に進めるマスが床になる確率。
   */
  grow?: { border: boolean; rock: number; open: number };
  /** ∞ の扱い（2026-12-09）: 'need' ∞ が要る / 'no' ∞ なしでも解ける（最少の実行回数は変わらない）/ 省略 どちらでもよい */
  inf?: 'need' | 'no';
  /** 2 択のカード（同じ組のどちらか 1 つしか取れない）を作る（2026-12-09） */
  twin?: boolean;
}

/** 合計 total 枚になる手札と盤のカードを作る。ループは 5 枚までなら 2 枚・6 枚以上は 1 枚、チェックは 2 枚、曲がりは 3 枚まで。 */
export function dealCards(band: Band, total: number, rng: () => number): { hand: Card[]; pickups: Card[] } | null {
  const np = randInt(rng, band.pickN[0], Math.min(band.pickN[1], total - 2));
  if (np < band.pickN[0]) return null;
  const hand = pick(rng, band.req).slice();
  const pickups: Card[] = [];
  const all = (): Card[] => [...hand, ...pickups];
  const ok = (c: Card): boolean => {
    const xs = [...all(), c];
    // ループ（LP）は 5 枚までなら 2 枚、6 枚以上は 1 枚まで（並びの数が約 3 倍ずつ増え、生成が回らない）。チェックは 2 枚まで。
    // カードの種類は 5 種まで（種類が増えるほど並べ方が増えて読みが重い）
    return (
      xs.filter((x) => x === 'LP').length <= (total >= 6 ? 1 : 2) &&
      xs.filter(isCheck).length <= 2 &&
      xs.filter(isTurn).length <= 3 &&
      new Set(xs).size <= 5
    );
  };
  for (let t = 0; t < 200 && hand.length < total - np; t++) {
    const c = pick(rng, band.pool);
    if (ok(c)) hand.push(c);
  }
  for (let t = 0; t < 200 && pickups.length < np; t++) {
    const c = pick(rng, band.pickPool);
    if (ok(c)) pickups.push(c);
  }
  if (hand.length + pickups.length !== total) return null;
  return { hand: hand.sort(), pickups };
}

export interface Cand {
  def: LevelDef;
  score: number;
  p: number;
  routes: number;
  states: number;
  feats: string[];
  needs: Need[];
}

const FEATS = ['loopMid', 'bump', 'holdBack', 'turnLoop'] as const;
const pick = <T>(rng: () => number, xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)]!;
const randInt = (rng: () => number, a: number, b: number): number => a + Math.floor(rng() * (b - a + 1));

/** 条件を満たさなければ null。満たせば点数と手筋。 */
export function evaluate(def: LevelDef, band: Band, full = true): Cand | null {
  const L = compile(def);
  const s0 = initialState(L);
  if (s0.pos === L.home) return null;
  const sol = solve(L, s0);
  if (sol.root.min !== def.hunger) return null;
  const score = -Math.log10(sol.root.p) - 0.6 * Math.log2(sol.root.routes);
  const cand: Cand = { def, score, p: sol.root.p, routes: sol.root.routes, states: sol.states, feats: [], needs: [] };
  if (!full) return cand;
  const no = (opts: SolveOpts): boolean => solve(L, s0, opts).root.min === Infinity;
  // 手札は 1 枚も無駄にしない
  for (const c of new Set(def.hand)) {
    const i = def.hand.indexOf(c);
    const hand = def.hand.filter((_, j) => j !== i);
    if (hand.length === 0) continue;
    if (!no({ hand })) return null;
  }
  // 盤面の物はどれも要る。2 択（同じ group）は、組ごと抜いたら解けない／どちらか 1 つだけ残しても、同じ実行回数で解ける
  const units = new Map<string, number[]>();
  def.items.forEach((it, i) => {
    const k = it.group === undefined ? `s${i}` : `g${it.group}`;
    units.set(k, [...(units.get(k) ?? []), i]);
  });
  const minWith = (keep: (i: number) => boolean): number => {
    const d2 = { ...def, items: def.items.filter((_, j) => keep(j)) };
    const L2 = compile(d2);
    return solve(L2, initialState(L2)).root.min;
  };
  for (const idxs of units.values()) {
    if (minWith((j) => !idxs.includes(j)) < Infinity) return null;
    if (idxs.length > 1) for (const m of idxs) if (minWith((j) => j === m || !idxs.includes(j)) !== def.hunger) return null;
  }
  const needs: Need[] = [];
  if (def.items.length > 0) needs.push('pick');
  if (def.items.some((i) => i.group !== undefined)) needs.push('choice');
  if (def.hand.includes('J') || def.items.some((i) => i.card === 'J')) needs.push('jump');
  if (def.hand.includes('LP') || def.items.some((i) => i.card === 'LP')) needs.push('loop');
  const SIDE = ['U', 'MR', 'ML', 'MB'];
  if (def.hand.some((c) => SIDE.includes(c)) || def.items.some((i) => i.card && SIDE.includes(i.card))) needs.push('side');
  if (def.hand.includes('CK')) needs.push('check');
  // ∞ が要るか（∞ を禁じて解けなければ要る）。ループの数・回数の選び方は ∞ に関わる
  const needInf = no({ allow: NO.inf });
  if (needInf) needs.push('inf');
  if (band.inf === 'no' && needInf) return null;
  for (const n of band.need) if (!needs.includes(n)) return null;
  if (band.needAny && needs.filter((n) => band.needAny!.from.includes(n)).length < band.needAny.n) return null;
  cand.needs = needs;
  for (const f of FEATS) if (no({ allow: NO[f] })) cand.feats.push(f);
  return cand;
}


/** 骨格から 1 つ候補を作る（条件は見ない）。total は使うカードの合計枚数。 */
function skeleton(band: Band, total: number, rng: () => number): LevelDef | null {
  const w = randInt(rng, band.w[0], band.w[1]);
  const h = randInt(rng, band.h[0], band.h[1]);
  const rockP = band.rock[0] + rng() * (band.rock[1] - band.rock[0]);
  const grid: string[][] = [];
  // 高さ: 帯が高さを使うなら、いくつかの台地を置く
  const hgt = Array.from({ length: h }, () => Array<number>(w).fill(0));
  if (band.heights) {
    const blobs = randInt(rng, 2, 4);
    for (let b = 0; b < blobs; b++) {
      const r0 = randInt(rng, 0, h - 1);
      const c0 = randInt(rng, 0, w - 1);
      const rh = randInt(rng, 1, 3);
      const cw = randInt(rng, 1, 3);
      for (let r = r0; r < Math.min(h, r0 + rh); r++) for (let c = c0; c < Math.min(w, c0 + cw); c++) hgt[r]![c] = 1; // 段差は 1 段だけ（2026-12-08 ユーザー指定）
    }
  }
  for (let r = 0; r < h; r++) grid.push(Array.from({ length: w }, (_, c) => (rng() < rockP ? '#' : String(hgt[r]![c]))));
  const floors: number[] = [];
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) if (grid[r]![c] !== '#') floors.push(r * w + c);
  if (floors.length < 6) return null;
  const start = pick(rng, floors);
  const dealt = dealCards(band, total, rng);
  if (!dealt) return null;
  const { hand, pickups: pickupCards } = dealt;
  const runs = randInt(rng, band.runs[0], band.runs[1]);
  const def: LevelDef = {
    id: '',
    tiles: grid.map((row) => row.join('')),
    cat: [Math.floor(start / w), start % w, randInt(rng, 0, 3)],
    home: [0, 0],
    hand,
    items: [],
    hunger: runs,
  };
  if (def.hunger < 1) return null;
  // わざと解く並びを決めながら動かす。拾う物は、その回に通るマスへ置く。
  let L = compile(def);
  let s = initialState(L);
  s.hunger = 99;
  const ends: number[] = [s.pos];
  const pendingCards = pickupCards.slice();
  for (let k = 0; k < runs; k++) {
    const cur = [...hand, ...def.items.filter((it, i) => s.got & (1 << i)).map((it) => it.card)];
    const progs = programsOf(cur).filter((p) => p.length >= Math.min(2, cur.length) && !p.some(isInf)); // ∞ の並びは骨格の途中では使わない（止まらないことがある）
    const prog = pick(rng, progs);
    const trace: import('../src/engine.ts').Step[] = [];
    const n = run(L, s, prog, trace)!;
    // 通ったマス（始点・物のあるマスを除く）に物を落とす。カードは後の回で使えるよう、最後の回以外で。
    const cells = [...new Set(trace.filter((t) => t.kind === 'move' || t.kind === 'jump').map((t) => t.pos))].filter(
      (p) => p !== ends[0] && L.itemAt[p]! < 0 && p !== n.pos,
    );
    const drops: Item[] = [];
    if (pendingCards.length && k < runs - 1 && cells.length && (rng() < 0.6 + k * 0.2 || runs - 1 - k <= pendingCards.length)) {
      const p = pick(rng, cells);
      drops.push({ r: Math.floor(p / w), c: p % w, kind: 'card', card: pendingCards.shift()! });
    }
    if (drops.length) {
      // 物を置いたら、この回をやり直して拾ったことにする
      def.items.push(...drops);
      L = compile(def);
    }
    s = run(L, s, prog)!;
    ends.push(s.pos);
  }
  if (pendingCards.length) return null;
  const home = s.pos;
  if (ends.slice(0, -1).includes(home)) return null;
  def.home = [Math.floor(home / w), home % w];
  return def;
}

/** 歩きながら盤を決めて 1 つ候補を作る（無限ループ・if の面）。total は使うカードの合計枚数。 */
function skeletonGrow(band: Band, total: number, rng: () => number): LevelDef | null {
  const g = band.grow!;
  const w = randInt(rng, band.w[0], band.w[1]);
  const h = randInt(rng, band.h[0], band.h[1]);
  const UNK = -2;
  const world = new Int8Array(w * h).fill(UNK);
  if (g.border)
    for (let r = 0; r < h; r++)
      for (let c = 0; c < w; c++) if (r === 0 || c === 0 || r === h - 1 || c === w - 1) world[r * w + c] = -1;
  const res = (p: number): number => {
    if (world[p] === UNK) world[p] = rng() < g.open ? 0 : -1;
    return world[p]!;
  };
  const nb = (p: number, d: number): number => {
    const r = Math.floor(p / w) + DR[d]!;
    const c = (p % w) + DC[d]!;
    return r < 0 || r >= h || c < 0 || c >= w ? -1 : r * w + c;
  };
  const dealt = dealCards(band, total, rng);
  if (!dealt) return null;
  const hand = dealt.hand;
  const runs = randInt(rng, band.runs[0], band.runs[1]);
  let pos = randInt(rng, 1, h - 2) * w + randInt(rng, 1, w - 2);
  world[pos] = 0;
  let dir = randInt(rng, 0, 3);
  const cat: [number, number, number] = [Math.floor(pos / w), pos % w, dir];
  const ends = [pos];
  let home = -1;
  // 途中の回で拾うカード（通ったマスに置く）。次の回から手札に入る
  const items: Item[] = [];
  const pending = dealt.pickups.slice();
  let cur = hand.slice();
  for (let k = 0; k < runs; k++) {
    const last = k === runs - 1;
    const all = programsOf(cur);
    const pool = all.filter((p) => p.length >= Math.min(2, cur.length) && (last ? p.some(isInf) : !p.some(isInf)));
    if (!pool.length) return null;
    // なるべく手札を全部使う並びにする（使わない札は後で抜かれる）
    const maxLen = Math.max(...pool.map((p) => p.length));
    const best = pool.filter((p) => p.length >= maxLen - (rng() < 0.3 ? 1 : 0));
    const prog = pick(rng, best);
    const { ops, inf } = expandOps(prog);
    const seq: number[] = [];
    // 前進で進めない所（盤の端・岩）が障害物。決まっていないマスはここで岩か床かを決める
    const blocked = (to: number): boolean => to < 0 || res(to) !== 0;
    const doOp = (op: { i: number; n: number }): number => {
      const card = prog[op.i]!;
      if (isCheck(card)) return blocked(nb(pos, dir)) ? 0 : op.n;
      if (isTurn(card)) dir = (dir + TURN[card]) & 3;
      else {
        const to = nb(pos, (dir + STEP[card]) & 3);
        if (card !== 'J' && !blocked(to)) {
          pos = to;
          if (!seq.includes(pos)) seq.push(pos);
        }
      }
      return 0;
    };
    if (!inf) for (let j = 0; j < ops.length; j++) j += doOp(ops[j]!);
    else {
      if (!ops.length) return null;
      const seen = new Set<number>();
      for (let it = 0; it < 80; it++) {
        const key = dir * 4096 + pos;
        if (seen.has(key)) break;
        seen.add(key);
        for (let j = 0; j < ops.length; j++) j += doOp(ops[j]!);
      }
      // 通ったマスのうち、後半のどれかを家にする
      const cand = seq.filter((p) => p !== ends[0] && !ends.includes(p));
      if (cand.length < 3) return null;
      home = cand[Math.min(cand.length - 1, Math.floor(cand.length * (0.4 + 0.6 * rng())))]!;
      pos = home;
    }
    if (!last && pending.length) {
      const cells = seq.filter((p) => p !== ends[0] && !ends.includes(p) && p !== pos && !items.some((it) => it.r * w + it.c === p));
      if (cells.length) {
        const p = pick(rng, cells);
        const card = pending.shift()!;
        items.push({ r: Math.floor(p / w), c: p % w, kind: 'card', card });
        cur = [...cur, card];
      }
    }
    ends.push(pos);
  }
  if (pending.length || home < 0 || ends.slice(0, -1).includes(home)) return null;
  const rows: string[] = [];
  for (let r = 0; r < h; r++) {
    let row = '';
    for (let c = 0; c < w; c++) {
      const v = world[r * w + c]!;
      row += v === 0 ? '0' : v === -1 ? '#' : rng() < g.rock ? '#' : '0';
    }
    rows.push(row);
  }
  const hh = [Math.floor(home / w), home % w] as [number, number];
  return { id: '', tiles: rows, cat, home: hh, hand, items, hunger: runs };
}

function mutate(def: LevelDef, band: Band, rng: () => number): LevelDef {
  const h = def.tiles.length;
  const w = def.tiles[0]!.length;
  const g = def.tiles.map((r) => r.split(''));
  const fixed = new Set([def.cat[0] * w + def.cat[1], def.home[0] * w + def.home[1], ...def.items.map((i) => i.r * w + i.c)]);
  for (let t = 0; t < 20; t++) {
    const p = randInt(rng, 0, w * h - 1);
    if (fixed.has(p)) continue;
    const r = Math.floor(p / w);
    const c = p % w;
    if (band.grow?.border && (r === 0 || c === 0 || r === h - 1 || c === w - 1)) continue;
    const ch = g[r]![c]!;
    if (band.heights && ch !== '#' && rng() < 0.5) g[r]![c] = ch === '0' ? '1' : '0';
    else g[r]![c] = ch === '#' ? (band.heights ? String(randInt(rng, 0, 1)) : '0') : '#';
    break;
  }
  return { ...def, tiles: g.map((r) => r.join('')) };
}

/** 外しても難しさがほぼ変わらない岩・段差をならす（岩と段差は別解を潰す所にだけ残す）。2 周する。 */
function tidy(c: Cand, band: Band): Cand {
  let best = c;
  const w = best.def.tiles[0]!.length;
  for (let p = 0; p < best.def.tiles.length * w; p++) {
    const r = Math.floor(p / w);
    const col = p % w;
    const ch0 = best.def.tiles[r]![col]!;
    if (ch0 === '0') continue;
    // 岩は床に、段差は 1 段ずつ低く（平らに近いほど読みやすい）
    const tryCh = ch0 === '#' ? (band.heights ? ['0', '1'] : ['0']) : Array.from({ length: Number(ch0) }, (_, k) => String(k));
    for (const ch of tryCh) {
      const tiles = best.def.tiles.map((row, i) => (i === r ? row.slice(0, col) + ch + row.slice(col + 1) : row));
      const e = evaluate({ ...best.def, tiles }, band);
      if (e && e.score >= best.score - 0.05) {
        best = e;
        break;
      }
    }
  }
  return best;
}

/** 外周の、全部岩の行・列を落とす */
function trim(def: LevelDef): LevelDef {
  let { tiles, cat, home, items } = def;
  const rockRow = (i: number): boolean => /^#+$/.test(tiles[i]!);
  const rockCol = (j: number): boolean => tiles.every((r) => r[j] === '#');
  while (tiles.length > 2 && rockRow(0)) {
    tiles = tiles.slice(1);
    cat = [cat[0] - 1, cat[1], cat[2]];
    home = [home[0] - 1, home[1]];
    items = items.map((i) => ({ ...i, r: i.r - 1 }));
  }
  while (tiles.length > 2 && rockRow(tiles.length - 1)) tiles = tiles.slice(0, -1);
  while (tiles[0]!.length > 2 && rockCol(0)) {
    tiles = tiles.map((r) => r.slice(1));
    cat = [cat[0], cat[1] - 1, cat[2]];
    home = [home[0], home[1] - 1];
    items = items.map((i) => ({ ...i, c: i.c - 1 }));
  }
  while (tiles[0]!.length > 2 && rockCol(tiles[0]!.length - 1)) tiles = tiles.map((r) => r.slice(0, -1));
  return { ...def, tiles, cat, home, items };
}

const cardsOf = (d: LevelDef): number => d.hand.length + d.items.length;
const minRuns = (d: LevelDef): number => {
  const L = compile(d);
  return solve(L, initialState(L)).root.min;
};

/**
 * 骨格を条件に寄せる: 実行回数は最少に合わせ、抜いても解ける札・盤のカードは抜く。
 * 札を多めに配ってから抜くので、合計が target ちょうどになったものだけ返す。
 */
function repair(def: LevelDef, target: number, minM = 2): LevelDef | null {
  const m = minRuns(def);
  if (m === Infinity) return null;
  let d: LevelDef = { ...def, hunger: m };
  if (d.hunger < 1 || m < minM) return null;
  for (let changed = true; changed && cardsOf(d) > target; ) {
    changed = false;
    for (const c of [...new Set(d.hand)]) {
      const i = d.hand.indexOf(c);
      const d2 = { ...d, hand: d.hand.filter((_, j) => j !== i) };
      if (d2.hand.length && minRuns(d2) <= m) {
        d = d2;
        changed = true;
        break;
      }
    }
    if (changed) continue;
    for (let i = 0; i < d.items.length; i++) {
      const d2 = { ...d, items: d.items.filter((_, j) => j !== i) };
      if (minRuns(d2) <= m) {
        d = d2;
        changed = true;
        break;
      }
    }
  }
  return cardsOf(d) === target ? d : null;
}

/** 2 択を足す: 拾うカード（A）に、同じ組の別のカード（B）を別のマスへ置く。どちらを取っても同じ実行回数で解け、組ごと無いと解けない面だけ返す。 */
function addTwin(cur: Cand, band: Band, rng: () => number): Cand | null {
  const def = cur.def;
  if (!def.items.length) return null;
  const h = def.tiles.length;
  const w = def.tiles[0]!.length;
  const taken = new Set([def.cat[0] * w + def.cat[1], def.home[0] * w + def.home[1], ...def.items.map((i) => i.r * w + i.c)]);
  const cells: number[] = [];
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) if (def.tiles[r]![c] !== '#' && !taken.has(r * w + c)) cells.push(r * w + c);
  if (!cells.length) return null;
  for (let t = 0; t < 120; t++) {
    const ai = Math.floor(rng() * def.items.length);
    const a = def.items[ai]!;
    const q = pick(rng, cells);
    const card = pick(rng, band.pickPool.filter((c) => c !== a.card));
    const items = def.items.map((it, i) => (i === ai ? { ...it, group: 0 } : it)).concat({ r: Math.floor(q / w), c: q % w, kind: 'card' as const, card, group: 0 });
    const e = evaluate({ ...def, items }, band);
    if (e) return e;
  }
  return null;
}

/**
 * 盤をコンパクトにする（2026-12-09）。猫が通って解けるどの手順の道すじ・その隣（チェックが見るマス）・猫・家・物から外れたマスは、
 * 解の数・最短手数・難しさ（でたらめに解ける確率）に関わらないので、岩にしてよい（rockInert）。そのうえで、使わない外周の行・列を落とす。
 * 削る前後で、最短手数・解の数・道すじの数・でたらめに解ける確率がまったく同じことを確かめ、違えば元のまま返す。
 */
export function compact(def: LevelDef, rockInert: boolean): LevelDef {
  const L = compile(def);
  const s0 = initialState(L);
  const sol = solve(L, s0);
  const keep = new Set<number>([s0.pos, L.home, ...def.items.map((i) => i.r * L.w + i.c)]);
  const addPath = (trace: { pos: number; dir: number }[], from: number): void => {
    keep.add(from);
    for (const st of trace) keep.add(st.pos);
  };
  // 勝てる手順の通ったマス
  for (const [k, node] of sol.memo) {
    if (node.min === Infinity) continue;
    // 状態の復元: key = ((got * 32 + hunger) * 4 + dir) * 256 + pos
    const pos = k % 256;
    const dir = Math.floor(k / 256) % 4;
    const hunger = Math.floor(k / 1024) % 32;
    const got = Math.floor(k / 32768);
    const s = { pos, dir, hunger, got };
    forEachRun(L, s, handOf(L, s), (prog, n) => {
      if (!(isClear(L, n) || (n.hunger > 0 && (sol.memo.get(key(n))?.min ?? Infinity) < Infinity))) return;
      const tr: Step[] = [];
      run(L, s, prog, tr);
      addPath(tr, s.pos);
    });
  }
  // その隣（チェックが見る前のマス）
  for (const p of [...keep]) {
    const r = Math.floor(p / L.w);
    const c = p % L.w;
    for (let d = 0; d < 4; d++) {
      const nr = r + DR[d]!;
      const nc = c + DC[d]!;
      if (nr >= 0 && nr < L.h && nc >= 0 && nc < L.w) keep.add(nr * L.w + nc);
    }
  }
  let tiles = def.tiles.map((row, r) => [...row].map((ch, c) => (rockInert && !keep.has(r * L.w + c) ? '#' : ch)));
  // 外周のうち、残すマスが 1 つも無い行・列を落とす（盤の外は岩と同じ障害物なので、意味は変わらない）
  let r0 = 0, r1 = L.h - 1, c0 = 0, c1 = L.w - 1;
  const rowKeep = (r: number): boolean => Array.from({ length: L.w }, (_, c) => keep.has(r * L.w + c)).some(Boolean);
  const colKeep = (c: number): boolean => Array.from({ length: L.h }, (_, r) => keep.has(r * L.w + c)).some(Boolean);
  while (r0 < r1 && !rowKeep(r0)) r0++;
  while (r1 > r0 && !rowKeep(r1)) r1--;
  while (c0 < c1 && !colKeep(c0)) c0++;
  while (c1 > c0 && !colKeep(c1)) c1--;
  tiles = tiles.slice(r0, r1 + 1).map((row) => row.slice(c0, c1 + 1));
  const d2: LevelDef = {
    ...def,
    tiles: tiles.map((r) => r.join('')),
    cat: [def.cat[0] - r0, def.cat[1] - c0, def.cat[2]],
    home: [def.home[0] - r0, def.home[1] - c0],
    items: def.items.map((i) => ({ ...i, r: i.r - r0, c: i.c - c0 })),
  };
  const L2 = compile(d2);
  const sol2 = solve(L2, initialState(L2));
  const same = sol2.root.min === sol.root.min && sol2.root.cnt === sol.root.cnt && sol2.root.routes === sol.root.routes && Math.abs(sol2.root.p - sol.root.p) < 1e-12;
  return same ? d2 : def;
}

export function makeCandidate(band: Band, total: number, seed: number, iters = 120): Cand | null {
  const rng = mulberry32(seed);
  // 2 択の面は、まず 1 枚少ない面を（2 択の条件なしで）作ってから 2 択の相手を足し、合計を total にそろえる
  const base = band.twin ? total - 1 : total;
  const bb: Band = band.twin ? { ...band, need: [], needAny: undefined } : band;
  let cur: Cand | null = null;
  for (let tries = 0; tries < 400 && !cur; tries++) {
    // 1〜2 枚多めに配り、要らない札を抜いて target 枚にする
    const extra = randInt(rng, 0, base >= 8 ? 0 : base === 7 ? 1 : 2);
    const sk = band.grow ? skeletonGrow(band, base + extra, rng) : skeleton(band, base + extra, rng);
    const d = sk && repair(sk, base, band.grow ? 1 : 2);
    if (d) cur = evaluate(d, bb);
  }
  if (!cur) return null;
  for (let i = 0; i < iters; i++) {
    const d = mutate(cur.def, bb, rng);
    const quick = evaluate(d, bb, false);
    if (!quick || quick.score < cur.score) continue;
    const e = evaluate(d, bb);
    if (e) cur = e;
  }
  if (!band.grow) {
    cur = tidy(tidy(cur, bb), bb);
    cur = evaluate(trim(cur.def), bb) ?? cur;
  }
  if (band.twin) {
    const t = addTwin(cur, band, rng);
    if (!t) return null;
    cur = t;
  }
  // 盤をコンパクトに（通らない所・使わない外周を削る）。迷路は残りを岩にし、開けた盤は外周だけ削る
  const small = compact(cur.def, !!band.grow);
  return small === cur.def ? cur : (evaluate(small, band) ?? cur);
}
