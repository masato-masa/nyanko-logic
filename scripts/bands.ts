// 100 面の帯（要素の段階）。build-levels.ts が読む。
import type { Card, LevelDef } from '../src/engine.ts';
import type { Band } from './gen-core.ts';

const F: Card = 'F', R: Card = 'R', L: Card = 'L', J: Card = 'J', X2: Card = 'X2', X3: Card = 'X3';
const U: Card = 'U', MR: Card = 'MR', ML: Card = 'ML', MB: Card = 'MB';

// quota は「使うカードの合計枚数（最初の手札 + 盤のカード）→ 面の数」。2026-12-08 ユーザー指定で 5〜6 枚の面を主に、多くて 8 枚。
// 枚数が増えても、どの 1 枚を抜いても解けない（全部の札に役目がある）面だけを残す。
export const BANDS: (Band & { count: number; fixed?: LevelDef[]; lo: number; hi: number })[] = [
  {
    name: 'basic', count: 10, lo: 0.1, hi: 0.85, quota: { 2: 1, 3: 4, 4: 4, 5: 1 },
    req: [[F, R], [F, L], [F, F]], pool: [F, F, R, L], pickN: [0, 0], pickPool: [],
    runs: [2, 4], w: [3, 5], h: [4, 6], rock: [0.05, 0.25], fish: [0], heights: false, need: [],
    fixed: [{ id: '', tiles: ['000', '000', '000', '000', '000'], cat: [4, 1, 0], home: [0, 1], hand: [F, F], items: [], hunger: 2 }],
  },
  {
    name: 'loop', count: 12, lo: 0.2, hi: 0.95, quota: { 3: 3, 4: 4, 5: 3, 6: 2 },
    req: [[F, X2], [F, X3], [F, R, X2]], pool: [F, F, F, R, L, X2], pickN: [0, 0], pickPool: [],
    runs: [2, 4], w: [4, 6], h: [5, 7], rock: [0.1, 0.3], fish: [0], heights: false, need: ['loop'],
    // ユーザーの例: 前進 2 枚とループで 4 マス、次に前進 2 枚で 6 マス目
    fixed: [{ id: '', tiles: ['000', '000', '000', '000', '000', '000', '000'], cat: [6, 1, 0], home: [0, 1], hand: [F, F, X2], items: [], hunger: 2 }],
  },
  {
    name: 'pick', count: 12, lo: 0.2, hi: 0.95, quota: { 4: 3, 5: 5, 6: 4 },
    req: [[F, R], [F, L], [F, X2], [F, F]], pool: [F, F, R, L, X2], pickN: [1, 2], pickPool: [F, R, L, X2, X3],
    runs: [3, 4], w: [4, 6], h: [5, 7], rock: [0.1, 0.3], fish: [0], heights: false, need: ['pick'],
  },
  {
    // 後ろを向く・右へ進む・左へ進む・後ろへ進む（2026-12-08 ユーザー指定で追加）。どれかが無いと解けない面
    name: 'side', count: 12, lo: 0.2, hi: 0.95, quota: { 4: 3, 5: 5, 6: 4 },
    req: [[F, U], [F, MR], [F, ML], [F, MB], [MR, R], [ML, L], [F, MB, X2]], pool: [F, F, R, L, U, MR, ML, MB, X2],
    pickN: [0, 0], pickPool: [], runs: [2, 4], w: [4, 6], h: [5, 7], rock: [0.1, 0.3], fish: [0], heights: false, need: ['side'],
  },
  {
    name: 'fish', count: 12, lo: 0.2, hi: 0.95, quota: { 4: 3, 5: 5, 6: 4 },
    req: [[F, R], [F, L], [F, X2], [F, F, R]], pool: [F, F, R, L, X2], pickN: [0, 1], pickPool: [R, L, X2],
    runs: [3, 5], w: [4, 6], h: [5, 7], rock: [0.1, 0.3], fish: [1, 1, 2], heights: false, need: ['fish'],
  },
  {
    name: 'jump', count: 12, lo: 0.2, hi: 0.95, quota: { 4: 3, 5: 5, 6: 4 },
    // ジャンプは目の前がちょうど 1 段上のときだけ登る（2026-12-08）。前進の代わりにはならない
    req: [[F, J], [F, J, R], [F, J, L], [F, J, X2]], pool: [F, F, J, R, L, U, X2], pickN: [0, 0], pickPool: [],
    runs: [2, 4], w: [4, 6], h: [5, 7], rock: [0.05, 0.2], fish: [0], heights: true, need: ['jump'],
  },
  {
    name: 'mix', count: 30, lo: 0.35, hi: 1, quota: { 5: 7, 6: 10, 7: 8, 8: 5 },
    req: [[F, R], [F, J], [F, X2], [F, U], [F, MR], [F, ML], [F, MB], [F, J, R]], pool: [F, F, F, J, R, L, U, MR, ML, MB, X2, X3], pickN: [0, 2], pickPool: [J, R, L, U, MR, ML, MB, X2, X3, F],
    runs: [2, 4], w: [4, 7], h: [5, 7], rock: [0.05, 0.25], fish: [0, 0, 0, 1], heights: true, need: [],
    needAny: { from: ['pick', 'fish', 'jump', 'loop', 'side'], n: 2 },
  },
];

