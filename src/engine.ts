// ルール本体（画面・ソルバー・面づくりで共有する）。仕様は README.md と Vault の Projects/nyanko-logic/spec.md。
//
// - カードを横一列に並べて「実行」する。実行するたびに体力（コード上は hunger）が 1 減る。
// - 使ったカードはなくならない。1 回の実行に置けるのは手札の枚数まで。
// - ループ ×N は「置いた位置より前（最初からそこまで）」を合計 N 回にする。
// - 歩くカード（前進・右へ・左へ・後ろへ）は同じ高さか下りだけ。ジャンプは目の前がちょうど 1 段上のときだけ登る。進めないときは空振りしてその場に残る。
// - 盤面のカードは通ると拾い、次の実行から手札に入る。同じ 2 択（group）の物は、どれか 1 つを拾うとほかは取れなくなる。
// - クリアは「実行が終わったときに家のマスにいる」こと。通過では届いていない。

// 手札のカード: F 前進 / MR 右へ進む / ML 左へ進む / MB 後ろへ進む（MR・ML・MB は向きを変えずに 1 マス）
// R 右を向く / L 左を向く / U 後ろを向く / J ジャンプ
// LP ループ（置くとき回数を選ぶ: ×2・×3・∞）/ CK チェック（2026-12-09 変更。下の説明）
// 並び（プログラム）の中では、ループは選んだ回数の X2 / X3 / IN（∞）で表す。手札に X2・X3・IN は無い。
//   ループ: それより前に並べたカード全部を、合わせて N 回くり返す。∞（IN）は家に着くまで繰り返し、着いた瞬間に止まる。
//           着けないまま同じ状態に戻る（止まらない）並びは実行できない。IN は列の最後に置く（後ろに置いたカードは動かない）。
//   チェック: 目の前が障害物（前進で進めない: 岩・上りの段差・盤の端）なら後ろのカードを実行し、そうでなければ飛ばす。
//           飛ばすのは、次のループのカードの手前まで（ループが無ければ最後まで）。ループのカード自体は飛ばさない。
//           ループで繰り返すたびに、チェックは評価し直す。
export type Card = 'F' | 'MR' | 'ML' | 'MB' | 'R' | 'L' | 'U' | 'J' | 'LP' | 'CK' | 'X2' | 'X3' | 'IN';
export const CARDS: Card[] = ['F', 'MR', 'ML', 'MB', 'R', 'L', 'U', 'J', 'LP', 'CK'];
export const CARD_NAME: Record<Card, string> = {
  F: '前進',
  MR: '右へ進む',
  ML: '左へ進む',
  MB: '後ろへ進む',
  R: '右を向く',
  L: '左を向く',
  U: '後ろを向く',
  J: 'ジャンプ',
  LP: 'ループ',
  CK: 'チェック',
  X2: 'ループ×2',
  X3: 'ループ×3',
  IN: 'ループ∞',
};
/** 向きを変えるカードの回る量（右回りに 90° 単位）。向きを変えないカードは 0 */
export const TURN: Record<Card, number> = { F: 0, MR: 0, ML: 0, MB: 0, R: 1, L: 3, U: 2, J: 0, LP: 0, CK: 0, X2: 0, X3: 0, IN: 0 };
/** 進むカードの進む向き（今の向きから右回りに 90° 単位）。進まないカードは -1 */
export const STEP: Record<Card, number> = { F: 0, MR: 1, ML: 3, MB: 2, R: -1, L: -1, U: -1, J: 0, LP: -1, CK: -1, X2: -1, X3: -1, IN: -1 };
export const isTurn = (c: Card): boolean => TURN[c] !== 0;
export const isCheck = (c: Card): boolean => c === 'CK';
export const isInf = (c: Card): boolean => c === 'IN';
/** 並びの中のループ（回数を選んだあとの形） */
export const isLoop = (c: Card): boolean => c === 'X2' || c === 'X3' || c === 'IN';
export const loopTimes = (c: Card): number => (c === 'X3' ? 3 : 2);
/** ループのカードが選べる回数（並びの中での形） */
export const LOOP_CHOICES: Card[] = ['X2', 'X3', 'IN'];
/** 目の前が障害物か（前進で進めない: 岩・上りの段差・盤の端） */
export const obstacleAhead = (L: Level, pos: number, d: number): boolean => target(L, pos, d, 'F') < 0;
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
  /** 盤に落ちているのはカードだけ（魚は 2026-12-09 に削除） */
  kind: 'card';
  card: Card;
  /** 同じ番号の物は 2 択: どれか 1 つを取ると、ほかは取れなくなる（消える） */
  group?: number;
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
  /** 物 → 同じ 2 択の相手のビット（これが拾われていたら、その物は取れない） */
  excl: Int32Array;
}

export interface State {
  pos: number;
  dir: number;
  hunger: number;
  /** 拾った物のビット */
  got: number;
}

export type StepKind = 'move' | 'jump' | 'turn' | 'bump' | 'check';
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
  const excl = new Int32Array(def.items.length);
  def.items.forEach((a, i) => def.items.forEach((b, j) => i !== j && a.group !== undefined && a.group === b.group && (excl[i]! |= 1 << j)));
  return { def, w, h, height, home: def.home[0] * w + def.home[1], itemAt, excl };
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
    if (s.got & (1 << i)) out.push(it.card);
  });
  return out;
}


/** 展開後の 1 命令。i は並びの何枚目か。チェックの命令は n に「守る命令の数（ここから数えて次の n 個）」を持つ */
export interface Op {
  i: number;
  n: number;
}

/**
 * 並びを展開する。ループは「それより前すべて」を合計 N 回（チェックの守りも一緒に写す）。
 * チェックは次のループのカード（なければ最後）の手前までの命令を守る。IN（∞）に当たったらそこで止め、inf = true。
 */
export function expandOps(prog: readonly Card[]): { ops: Op[]; inf: boolean } {
  let ops: Op[] = [];
  let open: number[] = [];
  const close = (): void => {
    for (const k of open) ops[k] = { ...ops[k]!, n: ops.length - k - 1 };
    open = [];
  };
  for (let i = 0; i < prog.length; i++) {
    const c = prog[i]!;
    if (isLoop(c)) {
      close();
      if (isInf(c)) return { ops, inf: true };
      const base = ops.slice();
      for (let k = 1; k < loopTimes(c) && ops.length < MAX_EXPANDED; k++) ops = ops.concat(base);
      if (ops.length > MAX_EXPANDED) ops = ops.slice(0, MAX_EXPANDED);
    } else if (ops.length < MAX_EXPANDED) {
      if (isCheck(c)) open.push(ops.length);
      ops.push({ i, n: 0 });
    }
  }
  close();
  return { ops, inf: false };
}

/** 手札で並べられるか（枚数の範囲で。ループの回数は選べるので X2・X3・IN は LP 1 枚と数える） */
export function canPlace(hand: readonly Card[], prog: readonly Card[]): boolean {
  if (prog.length === 0) return false;
  const left = new Map<Card, number>();
  for (const c of hand) left.set(c, (left.get(c) ?? 0) + 1);
  for (const c0 of prog) {
    const c: Card = isLoop(c0) ? 'LP' : c0;
    const n = left.get(c) ?? 0;
    if (n <= 0) return false;
    left.set(c, n - 1);
  }
  return true;
}

/**
 * 1 回実行する。体力 0 のとき、または止まらない並び（∞ で家に着けないまま同じ状態に戻る）のとき null。
 * ∞ は家に着いた瞬間に止まる。
 */
export function run(L: Level, s: State, prog: readonly Card[], trace?: Step[]): State | null {
  if (s.hunger <= 0) return null;
  let { pos, dir, got } = s;
  const hunger = s.hunger - 1;
  const { ops, inf } = expandOps(prog);
  /** 命令 1 つを動かす。チェックは条件が合わないとき、守る命令の数（n）を返す（呼び側が飛ばす）。 */
  const doOp = (op: Op): number => {
    const card = prog[op.i]!;
    let kind: StepKind;
    let pick = -1;
    let skip = 0;
    if (isCheck(card)) {
      kind = 'check';
      if (!obstacleAhead(L, pos, dir)) skip = op.n;
    } else if (isTurn(card)) {
      dir = (dir + TURN[card]) & 3;
      kind = 'turn';
    } else {
      const to = target(L, pos, (dir + STEP[card]) & 3, card);
      if (to >= 0) {
        pos = to;
        kind = card === 'J' ? 'jump' : 'move';
        const it = L.itemAt[pos]!;
        if (it >= 0 && !(got & ((1 << it) | L.excl[it]!))) {
          got |= 1 << it;
          pick = it;
        }
      } else kind = 'bump';
    }
    trace?.push({ card, i: op.i, kind, pos, dir, pick, hunger });
    return skip;
  };
  if (!inf) {
    for (let j = 0; j < ops.length; j++) j += doOp(ops[j]!);
    return { pos, dir, hunger, got };
  }
  if (ops.length === 0) return null;
  const seen = new Set<number>();
  for (;;) {
    const k = (got * 4 + dir) * 256 + pos;
    if (seen.has(k)) return null;
    seen.add(k);
    for (let j = 0; j < ops.length; j++) {
      j += doOp(ops[j]!);
      if (pos === L.home) return { pos, dir, hunger, got };
    }
  }
}

/** 物 i が今も盤に残っているか（まだ拾っていない、かつ 2 択の相手も拾っていない） */
export const itemLeft = (L: Level, got: number, i: number): boolean => !(got & ((1 << i) | L.excl[i]!));
export const isClear = (L: Level, s: State): boolean => s.pos === L.home;
export const key = (s: State): number => ((s.got * 32 + s.hunger) * 4 + s.dir) * 256 + s.pos;
