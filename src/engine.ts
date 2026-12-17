// ルール本体（画面・ソルバー・面づくりで共有する）。仕様は README.md と Vault の Projects/nyanko-logic/spec.md。
//
// - カードを横一列に並べて「実行」する。実行するたびに体力（コード上は hunger）が 1 減る。
// - 使ったカードはなくならない。1 回の実行に置けるのは手札の枚数まで。
// - 歩くカード（前進・右へ・左へ・後ろへ）は同じ高さか下りだけ。ジャンプは目の前がちょうど 1 段上のときだけ登る。進めないときは空振りしてその場に残る。
// - 盤面のカードは通ると拾い、次の実行から手札に入る。同じ 2 択（group）の物は、どれか 1 つを拾うとほかは取れなくなる。
// - クリアは「実行が終わったときに家のマスにいる」こと。通過では届いていない（∞ のある並びだけは、家に着いた瞬間に止まる）。

// 手札のカード: F 前進 / MR 右へ進む / ML 左へ進む / MB 後ろへ進む（MR・ML・MB は向きを変えずに 1 マス）
// R 右を向く / L 左を向く / U 後ろを向く / J ジャンプ
// LP ループ / CK チェック。並べたあと、押すたびに数が変わる（2026-12-16 変更）。
// 並び（プログラム）の中では、ループは X2 / X3 / IN（∞）、チェックは C1 / C2 / C3 で表す。手札にこれらは無い。
//   ループ: それより前に並べたカード全部（最初からそこまで）を、合わせて N 回くり返す。
//           ∞（IN）は家に着くまで繰り返し、着いた瞬間に止まる。着かなければずっと回る（画面では止めるボタンで止める。
//           裏の止め役: 100 周、または 1 回の実行で 20000 歩）。∞ の後ろにもカードを置ける（∞ が止まらない限り動かない）。
//   チェック N: 目の前が障害物（前進で進めない: 岩・上りの段差・盤の端）なら、後ろの N 枚をそのまま実行する。
//           そうでなければ後ろの N 枚を飛ばす。数えるのは並びの上の枚数（ループのカードも 1 枚。飛ばしたループは繰り返さない）。
//           ループで頭から繰り返すときは、そのループの手前までで数え終わる。繰り返すたびに評価し直す。
// 2026-12-16 から: 置くのはドラッグだけ。並べたループ・チェックを押すと数が変わる。
// 2026-12-17 から: 手札のうちでも押せば数・向きが変わる（選んだ形のまま置ける）。
// おためし（2026-12-17）: RT 回転。押すたびに TR 右を向く → TB 後ろを向く → TL 左を向く と変わる。
//   おためしの面（src/trial.json）だけで使う。本編の 50 面とカードの組み合わせは変えない。
export type Card = 'F' | 'MR' | 'ML' | 'MB' | 'R' | 'L' | 'U' | 'J' | 'LP' | 'CK' | 'X2' | 'X3' | 'IN' | 'C1' | 'C2' | 'C3' | 'RT' | 'TR' | 'TB' | 'TL';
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
  C1: 'チェック 次の1枚',
  C2: 'チェック 次の2枚',
  C3: 'チェック 次の3枚',
  RT: '回転',
  TR: '回転 右を向く',
  TB: '回転 後ろを向く',
  TL: '回転 左を向く',
};
/** 向きを変えるカードの回る量（右回りに 90° 単位）。向きを変えないカードは 0 */
export const TURN: Record<Card, number> = { F: 0, MR: 0, ML: 0, MB: 0, R: 1, L: 3, U: 2, J: 0, LP: 0, CK: 0, X2: 0, X3: 0, IN: 0, C1: 0, C2: 0, C3: 0, RT: 0, TR: 1, TB: 2, TL: 3 };
/** 進むカードの進む向き（今の向きから右回りに 90° 単位）。進まないカードは -1 */
export const STEP: Record<Card, number> = { F: 0, MR: 1, ML: 3, MB: 2, R: -1, L: -1, U: -1, J: 0, LP: -1, CK: -1, X2: -1, X3: -1, IN: -1, C1: -1, C2: -1, C3: -1, RT: -1, TR: -1, TB: -1, TL: -1 };
export const isTurn = (c: Card): boolean => TURN[c] !== 0;
/** 並びの中のチェック（数を選んだあとの形） */
export const isCheck = (c: Card): boolean => c === 'C1' || c === 'C2' || c === 'C3';
export const checkCount = (c: Card): number => (c === 'C3' ? 3 : c === 'C2' ? 2 : 1);
export const isInf = (c: Card): boolean => c === 'IN';
/** 並びの中のループ（回数を選んだあとの形） */
export const isLoop = (c: Card): boolean => c === 'X2' || c === 'X3' || c === 'IN';
export const loopTimes = (c: Card): number => (c === 'X3' ? 3 : 2);
/** ループのカードが選べる回数（並びの中での形）。押すたびにこの順で変わる */
export const LOOP_CHOICES: Card[] = ['X2', 'X3', 'IN'];
/** チェックのカードが選べる数（並びの中での形）。押すたびにこの順で変わる */
export const CHECK_CHOICES: Card[] = ['C1', 'C2', 'C3'];
/** 回転のカードが選べる向き（おためし）。押すたびにこの順で変わる */
export const ROTATE_CHOICES: Card[] = ['TR', 'TB', 'TL'];
export const isRotate = (c: Card): boolean => c === 'TR' || c === 'TB' || c === 'TL';
/** 並びの中の形 → 手札のカード */
export const handCard = (c: Card): Card => (isLoop(c) ? 'LP' : isCheck(c) ? 'CK' : isRotate(c) ? 'RT' : c);
/** 手札のカード → 並べたときの最初の形 */
export const placedForm = (c: Card): Card => (c === 'LP' ? 'X2' : c === 'CK' ? 'C1' : c === 'RT' ? 'TR' : c);
/** 手札のカードが、数・向きを選べるカードか */
export const hasForms = (c: Card): boolean => placedForm(c) !== c;
/** 手札のカードが選べる形の一覧（数・向きの無いカードはそのカードだけ） */
export const formsOf = (c: Card): Card[] => (c === 'LP' ? LOOP_CHOICES : c === 'CK' ? CHECK_CHOICES : c === 'RT' ? ROTATE_CHOICES : [c]);
/** カードを押したときの次の形（数・向きの無いカードは null） */
export function nextForm(c: Card): Card | null {
  const list = isLoop(c) ? LOOP_CHOICES : isCheck(c) ? CHECK_CHOICES : isRotate(c) ? ROTATE_CHOICES : null;
  if (!list) return null;
  return list[(list.indexOf(c) + 1) % list.length]!;
}
/** チェック prog[i] が守るカードの位置（並びの上で後ろの N 枚。列の終わりで切れる） */
export function checkRange(prog: readonly Card[], i: number): number[] {
  const c = prog[i];
  if (!c || !isCheck(c)) return [];
  const out: number[] = [];
  for (let k = i + 1; k <= i + checkCount(c) && k < prog.length; k++) out.push(k);
  return out;
}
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
  /** 作ったときの想定の並び（回ごと）。ヒントはこれを先に使う */
  plan?: Card[][];
  /** 想定の並びの考え方（回ごと、ひとこと） */
  say?: string[];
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

export type StepKind = 'move' | 'jump' | 'turn' | 'bump' | 'check' | 'skip' | 'loop';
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
  /** チェックのとき: 目の前が障害物だったか（true なら後ろを実行） */
  hit?: boolean;
}

export const DR = [-1, 0, 1, 0];
export const DC = [0, 1, 0, -1];
/** ∞ の裏の止め役: 何周で止めるか */
export const INF_CAP = 100;
/** 1 回の実行で動かす命令の上限（ループの入れ子で増えすぎたときの止め役） */
export const OP_CAP = 20000;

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


/** 手札で並べられるか（枚数の範囲で。ループ・チェックの数は選べるので、どの形も LP・CK 1 枚と数える） */
export function canPlace(hand: readonly Card[], prog: readonly Card[]): boolean {
  if (prog.length === 0) return false;
  const left = new Map<Card, number>();
  for (const c of hand) left.set(c, (left.get(c) ?? 0) + 1);
  for (const c0 of prog) {
    const c = handCard(c0);
    const n = left.get(c) ?? 0;
    if (n <= 0) return false;
    left.set(c, n - 1);
  }
  return true;
}

/** 実行の途中の様子。run() とソルバーで共有する */
export interface Ctx {
  L: Level;
  prog: readonly Card[];
  pos: number;
  dir: number;
  got: number;
  hunger: number;
  /** 動かした命令の数 */
  ops: number;
  /** 並びに ∞ がある: 家に着いた瞬間に止める */
  stopHome: boolean;
  /** この回のうちに家のマスを通ったか */
  home: boolean;
  /** 空振りがあったか */
  bump: boolean;
  trace?: Step[];
}
/** 実行を途中で終わらせる合図: 'home' は ∞ のある並びで家に着いた、'stop' は止め役（止まらない） */
export class Halt {
  readonly why: 'home' | 'stop';
  constructor(why: 'home' | 'stop') {
    this.why = why;
  }
}

/** prog[lo..hi) を頭から動かす。チェックの飛ばしはこの範囲の中で数え、終わりで切れる */
export function execRange(cx: Ctx, lo: number, hi: number): void {
  let skip = 0;
  for (let i = lo; i < hi; i++) {
    if (skip > 0) {
      skip--;
      cx.trace?.push({ card: cx.prog[i]!, i, kind: 'skip', pos: cx.pos, dir: cx.dir, pick: -1, hunger: cx.hunger });
      continue;
    }
    skip = execCard(cx, i);
  }
}

/** prog[i] を 1 枚動かす。チェックが外れたとき、飛ばす枚数を返す */
export function execCard(cx: Ctx, i: number): number {
  const { L } = cx;
  const card = cx.prog[i]!;
  if (isCheck(card)) {
    const hit = obstacleAhead(L, cx.pos, cx.dir);
    cx.trace?.push({ card, i, kind: 'check', pos: cx.pos, dir: cx.dir, pick: -1, hunger: cx.hunger, hit });
    return hit ? 0 : checkCount(card);
  }
  if (isLoop(card)) {
    cx.trace?.push({ card, i, kind: 'loop', pos: cx.pos, dir: cx.dir, pick: -1, hunger: cx.hunger });
    if (isInf(card)) {
      for (let lap = 0; ; lap++) {
        if (lap >= INF_CAP || i === 0) throw new Halt('stop');
        execRange(cx, 0, i);
      }
    }
    for (let k = 1; k < loopTimes(card); k++) execRange(cx, 0, i);
    return 0;
  }
  if (++cx.ops > OP_CAP) throw new Halt('stop');
  let kind: StepKind;
  let pick = -1;
  if (isTurn(card)) {
    cx.dir = (cx.dir + TURN[card]) & 3;
    kind = 'turn';
  } else {
    const to = target(L, cx.pos, (cx.dir + STEP[card]) & 3, card);
    if (to >= 0) {
      cx.pos = to;
      kind = card === 'J' ? 'jump' : 'move';
      const it = L.itemAt[to]!;
      if (it >= 0 && !(cx.got & ((1 << it) | L.excl[it]!))) {
        cx.got |= 1 << it;
        pick = it;
      }
      if (to === L.home) cx.home = true;
    } else {
      kind = 'bump';
      cx.bump = true;
    }
  }
  cx.trace?.push({ card, i, kind, pos: cx.pos, dir: cx.dir, pick, hunger: cx.hunger });
  if (cx.stopHome && cx.pos === L.home) throw new Halt('home');
  return 0;
}

export interface RunResult {
  /** 実行後の状態。止め役で止まったときは null（体力は減らさない扱い） */
  state: State | null;
  /** 'stop' は止め役で止まった、'home' は ∞ のある並びで家に着いて止まった */
  halt: 'home' | 'stop' | null;
  bump: boolean;
}

export function runEx(L: Level, s: State, prog: readonly Card[], trace?: Step[]): RunResult {
  if (s.hunger <= 0) return { state: null, halt: null, bump: false };
  const cx: Ctx = { L, prog, pos: s.pos, dir: s.dir, got: s.got, hunger: s.hunger - 1, ops: 0, stopHome: prog.some(isInf), home: false, bump: false, trace };
  let halt: 'home' | 'stop' | null = null;
  try {
    execRange(cx, 0, prog.length);
  } catch (e) {
    if (!(e instanceof Halt)) throw e;
    halt = e.why;
  }
  if (halt === 'stop') return { state: null, halt, bump: cx.bump };
  return { state: { pos: cx.pos, dir: cx.dir, hunger: cx.hunger, got: cx.got }, halt, bump: cx.bump };
}

/** 1 回実行する。体力 0 のとき、または止まらない（止め役で止まった）とき null */
export const run = (L: Level, s: State, prog: readonly Card[], trace?: Step[]): State | null => runEx(L, s, prog, trace).state;

/** 物 i が今も盤に残っているか（まだ拾っていない、かつ 2 択の相手も拾っていない） */
export const itemLeft = (L: Level, got: number, i: number): boolean => !(got & ((1 << i) | L.excl[i]!));
export const isClear = (L: Level, s: State): boolean => s.pos === L.home;
export const key = (s: State): number => ((s.got * 32 + s.hunger) * 4 + s.dir) * 256 + s.pos;
