// ルール本体（画面・ソルバー・面づくりで共有する）。仕様は README.md と Vault の Projects/nyanko-logic/spec.md。
//
// - カードを横一列に並べて「実行」する。実行するたびに空腹度が 1 減る。
// - 使ったカードはなくならない。1 回の実行に置けるのは手札の枚数まで。
// - ループ ×N は「置いた位置より前（最初からそこまで）」を合計 N 回にする。
// - 前進は同じ高さか下りだけ。上り 1 段はジャンプでだけ上がれる。進めないときは空振りしてその場に残る。
// - 盤面のカードは通ると拾い、次の実行から手札に入る。魚は通った時点で空腹度 +1。
// - クリアは「実行が終わったときに家のマスにいる」こと。通過では届いていない。

export type Card = 'F' | 'R' | 'L' | 'J' | 'X2' | 'X3';
export const CARDS: Card[] = ['F', 'R', 'L', 'J', 'X2', 'X3'];
export const CARD_NAME: Record<Card, string> = { F: 'すすむ', R: 'みぎ', L: 'ひだり', J: 'ジャンプ', X2: 'くりかえし×2', X3: 'くりかえし×3' };

export interface Item {
  r: number;
  c: number;
  kind: 'card' | 'fish';
  card?: Card;
}

export interface LevelDef {
  id: string;
  /** 行ごとの文字列。'#' 岩、'0'〜'3' 床の高さ */
  tiles: string[];
  /** 猫の位置と向き（0 上 1 右 2 下 3 左） */
  cat: [number, number, number];
  home: [number, number];
  hand: Card[];
  items: Item[];
  hunger: number;
  /** この面で覚えること（texts.ts の TECH のキー） */
  tech?: string;
}

export interface Level {
  def: LevelDef;
  w: number;
  h: number;
  /** -1 は岩 */
  height: Int8Array;
  home: number;
  /** マス → 盤面の物の番号（無ければ -1） */
  itemAt: Int8Array;
}

export interface State {
  pos: number;
  dir: number;
  hunger: number;
  /** 拾った物のビット */
  got: number;
}

export type StepKind = 'move' | 'jump' | 'turn' | 'bump' | 'loop';
export interface Step {
  card: Card;
  kind: StepKind;
  pos: number;
  dir: number;
  /** この 1 歩で拾った物 */
  pick: number;
  /** この 1 歩のあとの空腹度 */
  hunger: number;
}

export const DR = [-1, 0, 1, 0];
export const DC = [0, 1, 0, -1];
export const MAX_EXPANDED = 64;

export function compile(def: LevelDef): Level {
  const h = def.tiles.length;
  const w = def.tiles[0]!.length;
  const height = new Int8Array(w * h);
  const itemAt = new Int8Array(w * h).fill(-1);
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c++) {
      const ch = def.tiles[r]![c]!;
      height[r * w + c] = ch === '#' ? -1 : Number(ch);
    }
  def.items.forEach((it, i) => (itemAt[it.r * w + it.c] = i));
  return { def, w, h, height, home: def.home[0] * w + def.home[1], itemAt };
}

export const initialState = (L: Level): State => ({
  pos: L.def.cat[0] * L.w + L.def.cat[1],
  dir: L.def.cat[2],
  hunger: L.def.hunger,
  got: 0,
});

/** 今の手札（最初の手札 + 拾ったカード） */
export function handOf(L: Level, s: State): Card[] {
  const out = [...L.def.hand];
  L.def.items.forEach((it, i) => {
    if (it.kind === 'card' && s.got & (1 << i)) out.push(it.card!);
  });
  return out;
}

export const isLoop = (c: Card): boolean => c === 'X2' || c === 'X3';
export const loopTimes = (c: Card): number => (c === 'X3' ? 3 : 2);

/** 並びをループで展開し、各命令が並びの何枚目から来たかを返す。ループは「それより前すべて」を合計 N 回にする。 */
export function expandIdx(prog: readonly Card[]): number[] {
  let out: number[] = [];
  prog.forEach((c, i) => {
    if (isLoop(c)) {
      const base = out.slice();
      for (let k = 1; k < loopTimes(c) && out.length < MAX_EXPANDED; k++) out = out.concat(base);
      if (out.length > MAX_EXPANDED) out = out.slice(0, MAX_EXPANDED);
    } else if (out.length < MAX_EXPANDED) out.push(i);
  });
  return out;
}

export const expand = (prog: readonly Card[]): Card[] => expandIdx(prog).map((i) => prog[i]!);

/** 手札で並べられるか（枚数の範囲で） */
export function canPlace(hand: readonly Card[], prog: readonly Card[]): boolean {
  if (prog.length === 0) return false;
  const left = new Map<Card, number>();
  for (const c of hand) left.set(c, (left.get(c) ?? 0) + 1);
  for (const c of prog) {
    const n = left.get(c) ?? 0;
    if (n <= 0) return false;
    left.set(c, n - 1);
  }
  return true;
}

/** 1 回実行する。空腹度 0 のときは null。 */
export function run(L: Level, s: State, prog: readonly Card[], trace?: Step[]): State | null {
  if (s.hunger <= 0) return null;
  let { pos, dir, got } = s;
  let hunger = s.hunger - 1;
  const cmds = expand(prog);
  for (const card of cmds) {
    let kind: StepKind;
    let pick = -1;
    if (card === 'R') {
      dir = (dir + 1) & 3;
      kind = 'turn';
    } else if (card === 'L') {
      dir = (dir + 3) & 3;
      kind = 'turn';
    } else {
      const r = Math.floor(pos / L.w) + DR[dir]!;
      const c = (pos % L.w) + DC[dir]!;
      const hNow = L.height[pos]!;
      let ok = false;
      if (r >= 0 && r < L.h && c >= 0 && c < L.w) {
        const ht = L.height[r * L.w + c]!;
        ok = ht >= 0 && (card === 'J' ? ht <= hNow + 1 : ht <= hNow);
      }
      if (ok) {
        pos = r * L.w + c;
        kind = card === 'J' ? 'jump' : 'move';
        const it = L.itemAt[pos]!;
        if (it >= 0 && !(got & (1 << it))) {
          got |= 1 << it;
          pick = it;
          if (L.def.items[it]!.kind === 'fish') hunger++;
        }
      } else kind = 'bump';
    }
    trace?.push({ card, kind, pos, dir, pick, hunger });
  }
  return { pos, dir, hunger, got };
}

export const isClear = (L: Level, s: State): boolean => s.pos === L.home;
export const key = (s: State): number => ((s.got * 32 + s.hunger) * 4 + s.dir) * 256 + s.pos;
