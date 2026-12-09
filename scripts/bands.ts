// 100 面の帯（要素の段階）。build-levels.ts が読む。
import type { Card, LevelDef } from '../src/engine.ts';
import type { Band } from './gen-core.ts';

const F: Card = 'F', R: Card = 'R', L: Card = 'L', J: Card = 'J', LP: Card = 'LP';
const U: Card = 'U', MR: Card = 'MR', ML: Card = 'ML', MB: Card = 'MB';
const CK: Card = 'CK';

// quota は「使うカードの合計枚数（最初の手札 + 盤のカード）→ 面の数」。2026-12-08 ユーザー指定で 5〜6 枚の面を主に、多くて 8 枚。
// 枚数が増えても、どの 1 枚を抜いても解けない（全部の札に役目がある）面だけを残す。
export const BANDS: (Band & { count: number; q20: Record<number, number>; fixed?: LevelDef[]; lo: number; hi: number })[] = [
  {
    inf: 'no', name: 'basic', count: 8, lo: 0.1, hi: 0.85, quota: { 2: 1, 3: 3, 4: 3, 5: 1 }, q20: { 2: 1, 3: 1 },
    req: [[F, R], [F, L], [F, F]], pool: [F, F, R, L], pickN: [0, 0], pickPool: [],
    runs: [2, 4], w: [3, 5], h: [4, 6], rock: [0.05, 0.25], heights: false, need: [],
    fixed: [{ id: '', tiles: ['000', '000', '000', '000', '000'], cat: [4, 1, 0], home: [0, 1], hand: [F, F], items: [], hunger: 2 }],
  },
  {
    inf: 'no', name: 'loop', count: 10, lo: 0.2, hi: 0.95, quota: { 3: 2, 4: 3, 5: 3, 6: 2 }, q20: { 3: 1, 5: 1 },
    req: [[F, LP], [F, LP], [F, R, LP]], pool: [F, F, F, R, L, LP], pickN: [0, 0], pickPool: [],
    runs: [2, 4], w: [4, 6], h: [5, 7], rock: [0.1, 0.3], heights: false, need: ['loop'],
  },
  {
    // 盤のカードを拾う（1 枚だけ。どうせ取る、の入門）
    inf: 'no', name: 'pick', count: 6, lo: 0.2, hi: 0.95, quota: { 4: 2, 5: 2, 6: 2 }, q20: { 5: 1 },
    req: [[F, R], [F, L], [F, LP], [F, F]], pool: [F, F, R, L, LP], pickN: [1, 2], pickPool: [F, R, L, LP],
    runs: [3, 4], w: [4, 6], h: [5, 7], rock: [0.1, 0.3], heights: false, need: ['pick'],
  },
  {
    // 後ろを向く・右へ進む・左へ進む・後ろへ進む。どれかが無いと解けない面
    inf: 'no', name: 'side', count: 10, lo: 0.2, hi: 0.95, quota: { 4: 3, 5: 4, 6: 3 }, q20: { 4: 1, 5: 1 },
    req: [[F, U], [F, MR], [F, ML], [F, MB], [MR, R], [ML, L], [F, MB, LP]], pool: [F, F, R, L, U, MR, ML, MB, LP],
    pickN: [0, 0], pickPool: [], runs: [2, 4], w: [4, 6], h: [5, 7], rock: [0.1, 0.3], heights: false, need: ['side'],
  },
  {
    // 2 択（2026-12-09）: 道中の 2 枚のカードのうち、取れるのは 1 枚。どちらを取っても同じ実行回数で解ける別々の解があり、組ごと無いと解けない
    inf: 'no', name: 'choice', count: 12, lo: 0.2, hi: 0.95, quota: { 4: 3, 5: 5, 6: 4 }, q20: { 4: 1, 5: 1, 6: 1 }, twin: true,
    req: [[F, R], [F, L], [F, LP], [F, F, R]], pool: [F, F, R, L, LP], pickN: [1, 1], pickPool: [F, R, L, U, LP],
    runs: [2, 3], w: [4, 6], h: [5, 7], rock: [0.1, 0.3], heights: false, need: ['pick', 'choice'],
  },
  {
    // ジャンプは目の前がちょうど 1 段上のときだけ登る（2026-12-08）。前進の代わりにはならない
    inf: 'no', name: 'jump', count: 8, lo: 0.2, hi: 0.95, quota: { 4: 2, 5: 3, 6: 3 }, q20: { 5: 1 },
    req: [[F, J], [F, J, R], [F, J, L], [F, J, LP]], pool: [F, F, J, R, L, U, LP], pickN: [0, 0], pickPool: [],
    runs: [2, 4], w: [4, 6], h: [5, 7], rock: [0.05, 0.2], heights: true, need: ['jump'],
  },
  {
    inf: 'no', name: 'mix', count: 10, lo: 0.35, hi: 1, quota: { 5: 3, 6: 4, 7: 3 }, q20: { 6: 1 },
    req: [[F, R], [F, J], [F, LP], [F, U], [F, MR], [F, ML], [F, MB], [F, J, R]], pool: [F, F, F, J, R, L, U, MR, ML, MB, LP, LP], pickN: [0, 2], pickPool: [J, R, L, U, MR, ML, MB, LP, LP, F],
    runs: [2, 4], w: [4, 7], h: [5, 7], rock: [0.05, 0.25], heights: true, need: [],
    needAny: { from: ['pick', 'jump', 'loop', 'side'], n: 2 },
  },
  // ---- ∞・チェック・迷路。盤は「歩きながら決める」（gen-core の skeletonGrow） ----
  {
    // ∞: 家に着くまで繰り返す。着けない並びは止まらないので動かせない
    name: 'inf', count: 8, lo: 0.1, hi: 0.9, quota: { 2: 1, 3: 3, 4: 2, 5: 2 }, q20: { 3: 1, 4: 1 },
    req: [[F, LP]], pool: [F, F, R, L, R], pickN: [0, 0], pickPool: [],
    runs: [1, 2], w: [5, 7], h: [5, 7], rock: [0.05, 0.15], heights: false, need: ['inf'],
    grow: { border: false, rock: 0.12, open: 0.78 },
  },
  {
    // チェック: 目の前が障害物のときだけ、次のループの手前までを動かす
    name: 'check', count: 10, lo: 0.1, hi: 0.95, quota: { 4: 3, 5: 4, 6: 3 }, q20: { 4: 1, 5: 1 },
    req: [[F, CK, R, LP], [F, CK, L, LP], [F, CK, U, LP]], pool: [F, F, R, L, U, CK], pickN: [0, 1], pickPool: [F, R, L, U],
    runs: [1, 3], w: [5, 7], h: [5, 7], rock: [0.1, 0.25], heights: false, need: ['check'],
    grow: { border: false, rock: 0.18, open: 0.7 },
  },
  {
    // 迷路: 細い通路。チェックと ∞ で壁に沿って進む。手で作った面（渦巻き・ジグザグ）を含む
    name: 'maze', count: 10, lo: 0.1, hi: 0.95, quota: { 4: 3, 5: 3, 6: 4 }, q20: { 4: 1, 5: 1, 6: 1 },
    req: [[F, CK, R, LP], [F, CK, L, LP], [F, CK, R, CK, U, LP], [F, CK, L, CK, U, LP]], pool: [F, F, R, L, U, CK], pickN: [0, 1], pickPool: [F, R, L, U],
    runs: [1, 3], w: [6, 9], h: [6, 9], rock: [0, 0], heights: false, need: ['check', 'inf'],
    grow: { border: true, rock: 1, open: 0.62 },
    fixed: [
      // 渦巻き（アルゴロジック 2 の「秘密の部屋」のように、外から中心へ曲がり続ける通路）。壁に当たったら右へ曲がり続ける
      { id: '', tiles: ['0000000', '######0', '00000#0', '0###0#0', '0#000#0', '0#####0', '0000000'], cat: [0, 0, 1], home: [4, 2], hand: [F, CK, R, LP], items: [], hunger: 1 },
      // ジグザグ: 右にも左にも曲がる。曲がり角で右を向く。そこも壁なら後ろを向く（チェックの後ろにはさむ 2 枚が要る）
      { id: '', tiles: ['00000', '####0', '00000', '0####', '00000'], cat: [0, 0, 1], home: [4, 4], hand: [F, CK, R, U, LP], items: [], hunger: 1 },
    ],
  },
  {
    // 大きな迷路: 札が多く、横歩き・後ろ歩きも混ざる。途中でカードを拾う
    name: 'maze2', count: 8, lo: 0.2, hi: 1, quota: { 5: 3, 6: 5 }, q20: { 5: 1, 6: 1 },
    req: [[F, CK, R, LP], [F, CK, L, LP], [F, CK, R, CK, U, LP], [MR, CK, R, LP]], pool: [F, F, R, L, U, CK, MR, ML, MB], pickN: [0, 1], pickPool: [F, R, L, U, MR],
    runs: [1, 3], w: [8, 11], h: [8, 11], rock: [0, 0], heights: false, need: ['check', 'inf'],
    grow: { border: true, rock: 1, open: 0.6 },
  },
];
