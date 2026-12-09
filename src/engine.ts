// ルール本体（画面・ソルバー・面づくりで共有する）。仕様は README.md と Vault の Projects/nyanko-logic/spec.md。
//
// - カードを横一列に並べて「実行」する。実行するたびに体力（コード上は hunger）が 1 減る。
// - 使ったカードはなくならない。1 回の実行に置けるのは手札の枚数まで。
// - ループ ×N は「置いた位置より前（最初からそこまで）」を合計 N 回にする。
// - 歩くカード（前進・右へ・左へ・後ろへ）は同じ高さか下りだけ。ジャンプは目の前がちょうど 1 段上のときだけ登る。進めないときは空振りしてその場に残る。
// - 盤面のカードは通ると拾い、次の実行から手札に入る。魚は通った時点で体力 +1。
// - クリアは「実行が終わったときに家のマスにいる」こと。通過では届いていない。

// F 前進 / MR 右へ進む / ML 左へ進む / MB 後ろへ進む（MR・ML・MB は向きを変えずに 1 マス。2026-12-08 追加）
// R 右を向く / L 左を向く / U 後ろを向く（2026-12-08 追加） / J ジャンプ / X2・X3 繰り返し
// I1・I2 もし目の前が岩なら、次の 1 枚・2 枚だけ実行する（if）/ IN 無限ループ（2026-12-09 追加）:
//   それより前に並べたカード全部を、家に着くまで繰り返す。IN は列の最後に置く（後ろに置いたカードは動かない）。
//   家に着いた瞬間に止まる。着けないまま同じ状態に戻る（止まらない）並びは実行できない。
export type Card = 'F' | 'MR' | 'ML' | 'MB' | 'R' | 'L' | 'U' | 'J' | 'X2' | 'X3' | 'I1' | 'I2' | 'IN';
export const CARDS: Card[] = ['F', 'MR', 'ML', 'MB', 'R', 'L', 'U', 'J', 'X2', 'X3', 'I1', 'I2', 'IN'];
export const CARD_NAME: Record<Card, string> = {
  F: '前進',
  MR: '右へ進む',
  ML: '左へ進む',
  MB: '後ろへ進む',
  R: '右を向く',
  L: '左を向く',
  U: '後ろを向く',
  J: 'ジャンプ',
  X2: '繰り返し×2',
  X3: '繰り返し×3',
  I1: 'もし岩なら 次の1枚',
  I2: 'もし岩なら 次の2枚',
  IN: '無限ループ',
};
/** 向きを変えるカードの回る量（右回りに 90° 単位）。向きを変えないカードは 0 */
export const TURN: Record<Card, number> = { F: 0, MR: 0, ML: 0, MB: 0, R: 1, L: 3, U: 2, J: 0, X2: 0, X3: 0, I1: 0, I2: 0, IN: 0 };
/** 進むカードの進む向き（今の向きから右回りに 90° 単位）。進まないカードは -1 */
export const STEP: Record<Card, number> = { F: 0, MR: 1, ML: 3, MB: 2, R: -1, L: -1, U: -1, J: 0, X2: -1, X3: -1, I1: -1, I2: -1, IN: -1 };
export const isTurn = (c: Card): boolean => TURN[c] !== 0;
/** if のカードが守る枚数（if でなければ 0） */
export const ifCover = (c: Card): number => (c === 'I1' ? 1 : c === 'I2' ? 2 : 0);
export const isIf = (c: Card): boolean => c === 'I1' || c === 'I2';
export const isInf = (c: Card): boolean => c === 'IN';
/** 目の前が岩か（盤の外は岩ではない。迷路は外周を岩で囲む） */
export function rockAhead(L: Level, pos: number, d: number): boolean {
  const r = Math.floor(pos / L.w) + DR[d]!;
  const c = (pos % L.w) + DC[d]!;
  return r >= 0 && r < L.h && c >= 0 && c < L.w && L.height[r * L.w + c]! < 0;
}
/**
 * pos から向き d へ card で進めるか。進めるなら行き先、だめなら -1。
 * 歩く（前進・右へ・左へ・後ろへ）は同じ高さか下りだけ。
 * ジャンプは目の前がちょうど 1 段上のときだけ登る（2026-12-08 変更。平地・下り・2 段以上・岩・盤の外は空振り）。
 */
export function target(L: Level, pos: number, d: number, card: Card): number {
  const r = Math.floor(pos / L.w) + DR[d]!;
  const c = (pos % L.w) + DC[d]!;
  if (r < 0 || r >= L.h || c < 0 || c >= L.w) return -1;
  const to = r * L.w + c;
  const ht = L.height[to]!;
  const hNow = L.height[pos]!;
  if (ht < 0) return -1;
  if (card === 'J') return ht === hNow + 1 ? to : -1;
  return ht <= hNow ? to : -1;
}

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

export type StepKind = 'move' | 'jump' | 'turn' | 'bump' | 'skip';
export interface Step {
  card: Card;
  /** 並びの何枚目のカードの動きか */
  i: number;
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

/** 展開後の 1 命令。i は並びの何枚目か、g は if に守られている（目の前が岩のときだけ動く）か */
export interface Op {
  i: number;
  g: boolean;
}

/**
 * 並びを展開する。ループは「それより前すべて」を合計 N 回（if の守りも一緒に写す）。
 * if は次の N 枚（ループのカードも 1 枚と数える）を守る。IN（無限ループ）に当たったらそこで止め、inf = true。
 */
export function expandOps(prog: readonly Card[]): { ops: Op[]; inf: boolean } {
  let ops: Op[] = [];
  let cover = 0;
  for (let i = 0; i < prog.length; i++) {
    const c = prog[i]!;
    const g = cover > 0;
    cover = Math.max(ifCover(c), cover - 1);
    if (isInf(c)) return { ops, inf: true };
    if (isIf(c)) continue;
    if (isLoop(c)) {
      const base = ops.slice();
      for (let k = 1; k < loopTimes(c) && ops.length < MAX_EXPANDED; k++) ops = ops.concat(base);
      if (ops.length > MAX_EXPANDED) ops = ops.slice(0, MAX_EXPANDED);
    } else if (ops.length < MAX_EXPANDED) ops.push({ i, g });
  }
  return { ops, inf: false };
}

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

/**
 * 1 回実行する。体力 0 のとき、または止まらない並び（無限ループで家に着けないまま同じ状態に戻る）のとき null。
 * 無限ループは家に着いた瞬間に止まる。
 */
export function run(L: Level, s: State, prog: readonly Card[], trace?: Step[]): State | null {
  if (s.hunger <= 0) return null;
  let { pos, dir, got } = s;
  let hunger = s.hunger - 1;
  const { ops, inf } = expandOps(prog);
  const doOp = (op: Op): void => {
    const card = prog[op.i]!;
    let kind: StepKind;
    let pick = -1;
    if (op.g && !rockAhead(L, pos, dir)) kind = 'skip';
    else if (isTurn(card)) {
      dir = (dir + TURN[card]) & 3;
      kind = 'turn';
    } else {
      const to = target(L, pos, (dir + STEP[card]) & 3, card);
      if (to >= 0) {
        pos = to;
        kind = card === 'J' ? 'jump' : 'move';
        const it = L.itemAt[pos]!;
        if (it >= 0 && !(got & (1 << it))) {
          got |= 1 << it;
          pick = it;
          if (L.def.items[it]!.kind === 'fish') hunger++;
        }
      } else kind = 'bump';
    }
    trace?.push({ card, i: op.i, kind, pos, dir, pick, hunger });
  };
  if (!inf) {
    for (const op of ops) doOp(op);
    return { pos, dir, hunger, got };
  }
  if (ops.length === 0) return null;
  const seen = new Set<number>();
  for (;;) {
    const k = (got * 4 + dir) * 256 + pos;
    if (seen.has(k)) return null;
    seen.add(k);
    for (const op of ops) {
      doOp(op);
      if (pos === L.home) return { pos, dir, hunger, got };
    }
  }
}

export const isClear = (L: Level, s: State): boolean => s.pos === L.home;
export const key = (s: State): number => ((s.got * 32 + s.hunger) * 4 + s.dir) * 256 + s.pos;
