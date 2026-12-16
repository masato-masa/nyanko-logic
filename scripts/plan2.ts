// 50 面の設計図（2026-12-16）。上から順に少しずつ難しくする。
// hp = 体力（実行回数）。runs = 回ごとに使う規則のひな形（gen2.ts の TEMPLATES）。前の回で「ある地点まで」行き、最後の回で家へ。
// 新しいカードの出る順: 進む・曲がる(1〜2) → ループ(3) → ∞(9) → チェック(11) → うしろ向き(16) → 横へ(22) → ジャンプ(23) → 盤のカード(25)
import type { Spec } from './gen2.ts';

type S = Omit<Spec, 'w' | 'h' | 'open' | 'maxCards'> & { size: number; open?: number; maxCards?: number };
const FIN = ['f3', 'f4', 'f5'];
const S: S[] = [
  /* 1 */ { hp: 1, runs: [['p3']], size: 3, maxCards: 3 },
  /* 2 */ { hp: 2, runs: [['p3'], ['p3', 'p4']], size: 4, maxCards: 4 },
  /* 3 */ { hp: 1, runs: [['f3', 'f5']], size: 4, needLoop: true, maxCards: 4 },
  /* 4 */ { hp: 2, runs: [['f3', 'f5'], ['f3', 'f5']], size: 4, needLoop: true, maxCards: 5 },
  /* 5 */ { hp: 1, runs: [['f4']], size: 5, needLoop: true, maxCards: 5 },
  /* 6 */ { hp: 2, runs: [FIN, FIN], size: 5, needLoop: true, maxCards: 5 },
  /* 7 */ { hp: 2, runs: [FIN, FIN], size: 5, needLoop: true, maxCards: 6 },
  /* 8 */ { hp: 1, runs: [['f4', 'f5']], size: 6, needLoop: true, maxCards: 6 },
  /* 9 */ { hp: 1, runs: [['i8', 'i11']], size: 5, needLoop: true, maxCards: 5 },
  /* 10 */ { hp: 2, runs: [FIN, ['i8', 'i11', 'i1']], size: 5, needLoop: true, maxCards: 5 },
  /* 11 */ { hp: 1, runs: [['f6']], size: 5, needLoop: true, maxCards: 5 },
  /* 12 */ { hp: 2, runs: [FIN, ['f6', 'f7']], size: 5, needLoop: true, maxCards: 6 },
  /* 13 */ { hp: 1, runs: [['i2']], size: 6, needLoop: true, maxCards: 5 },
  /* 14 */ { hp: 2, runs: [['f3', 'f4', 'f5', 'f6'], ['i2']], size: 6, needLoop: true, maxCards: 6 },
  /* 15 */ { hp: 2, runs: [['f6', 'f5'], ['i2', 'i8']], size: 6, needLoop: true, maxCards: 6 },
  /* 16 */ { hp: 1, runs: [['i3', 'i4']], size: 6, needLoop: true, maxCards: 5 },
  /* 17 */ { hp: 3, runs: [FIN, ['f3', 'f6'], ['i2', 'i8']], size: 6, needLoop: true, maxCards: 7 },
  /* 18 */ { hp: 2, runs: [['f6', 'f7'], ['i3', 'i4']], size: 6, needLoop: true, maxCards: 6 },
  /* 19 */ { hp: 1, runs: [['i6']], size: 6, needLoop: true, maxCards: 5 },
  /* 20 */ { hp: 2, runs: [['f4', 'f6'], ['i6', 'i2']], size: 6, needLoop: true, maxCards: 6 },
  /* 21 */ { hp: 3, runs: [['f3', 'f5'], ['f6', 'f4'], ['i4', 'i6', 'i2']], size: 7, needLoop: true, maxCards: 7 },
  /* 22 */ { hp: 2, runs: [['f8', 'f11'], ['i7', 'i2']], size: 6, needLoop: true, maxCards: 6 },
  /* 23 */ { hp: 1, runs: [['f9', 'f10']], size: 5, needLoop: true, maxCards: 5 },
  /* 24 */ { hp: 2, runs: [['f3', 'f9'], ['i2', 'f10']], size: 6, needLoop: true, maxCards: 6 },
  /* 25 */ { hp: 2, runs: [['f3', 'f5', 'f6'], ['i2', 'i6']], size: 6, needLoop: true, item: true, maxCards: 6 },
  /* 26 */ { hp: 1, runs: [['i7', 'i9']], size: 6, needLoop: true, maxCards: 6 },
  /* 27 */ { hp: 3, runs: [['f3', 'f4'], ['f6', 'f8'], ['i2', 'i6']], size: 7, needLoop: true, maxCards: 7 },
  /* 28 */ { hp: 2, runs: [['f6', 'f8'], ['i3', 'i4', 'i7']], size: 6, needLoop: true, item: true, maxCards: 7 },
  /* 29 */ { hp: 1, runs: [['i9', 'i10']], size: 6, needLoop: true, maxCards: 6 },
  /* 30 */ { hp: 2, runs: [['f9', 'f10', 'f3'], ['i5', 'i2']], size: 6, needLoop: true, maxCards: 7 },
  /* 31 */ { hp: 2, runs: [['f6', 'f7', 'f4'], ['i6', 'i4']], size: 7, needLoop: true, item: true, maxCards: 7 },
  /* 32 */ { hp: 2, runs: [['f7', 'f11'], ['i4', 'i6', 'i7']], size: 7, needLoop: true, item: true, maxCards: 7 },
  /* 33 */ { hp: 1, runs: [['i4', 'i6', 'i7']], size: 7, needLoop: true, maxCards: 6 },
  /* 34 */ { hp: 2, runs: [['f4', 'f6', 'f8'], ['i9', 'i10']], size: 7, needLoop: true, item: true, maxCards: 7 },
  /* 35 */ { hp: 2, runs: [['f6', 'f8', 'f9'], ['i2', 'i5']], size: 7, needLoop: true, maxCards: 7 },
  /* 36 */ { hp: 2, runs: [['f6', 'f7', 'f11'], ['i2', 'i3', 'i6']], size: 7, needLoop: true, item: true, maxCards: 7 },
  /* 37 */ { hp: 1, runs: [['i9', 'i10', 'i5']], size: 7, needLoop: true, maxCards: 7 },
  /* 38 */ { hp: 2, runs: [['f7', 'f10', 'f11'], ['i4', 'i7', 'i9']], size: 7, needLoop: true, item: true, maxCards: 7 },
  /* 39 */ { hp: 2, runs: [['f6', 'f7', 'f8'], ['i6', 'i4', 'i2']], size: 7, needLoop: true, maxCards: 8 },
  /* 40 */ { hp: 2, runs: [['f6', 'f7', 'f9'], ['i5', 'i6', 'i10']], size: 7, needLoop: true, item: true, maxCards: 8 },
  /* 41 */ { hp: 1, runs: [['i6', 'i9', 'i10']], size: 7, needLoop: true, maxCards: 7 },
  /* 42 */ { hp: 3, runs: [['f3', 'f6', 'f8'], ['f7', 'f11'], ['i2', 'i4', 'i6']], size: 7, needLoop: true, item: true, maxCards: 8 },
  /* 43 */ { hp: 2, runs: [['f7', 'f8', 'f11'], ['i9', 'i10', 'i7']], size: 7, needLoop: true, item: true, maxCards: 8 },
  /* 44 */ { hp: 2, runs: [['f7', 'f9', 'f10'], ['i4', 'i5', 'i6']], size: 7, needLoop: true, maxCards: 8 },
  /* 45 */ { hp: 1, runs: [['i9', 'i10', 'i7', 'i4']], size: 8, needLoop: true, maxCards: 7 },
  /* 46 */ { hp: 2, runs: [['f6', 'f7', 'f10', 'f11'], ['i6', 'i9', 'i10']], size: 8, needLoop: true, item: true, maxCards: 8 },
  /* 47 */ { hp: 2, runs: [['f4', 'f6', 'f7'], ['i4', 'i6', 'i2', 'i9']], size: 8, needLoop: true, item: true, maxCards: 8 },
  /* 48 */ { hp: 2, runs: [['f7', 'f9', 'f11'], ['i5', 'i6', 'i2']], size: 8, needLoop: true, item: true, maxCards: 8 },
  /* 49 */ { hp: 2, runs: [['f6', 'f7', 'f8', 'f11'], ['i4', 'i6', 'i9', 'i10']], size: 8, needLoop: true, item: true, maxCards: 8 },
  /* 50 */ { hp: 3, runs: [['f3', 'f5', 'f4'], ['f6', 'f4', 'f7'], ['i4', 'i6', 'i2', 'i9']], size: 7, needLoop: true, maxCards: 8 },
];

/** n 面（1 始まり）の設計 */
export function specOf(n: number): Spec {
  const s = S[n - 1]!;
  return {
    hp: s.hp,
    runs: s.runs,
    w: [s.size - 1, s.size],
    h: [s.size - 1, s.size],
    open: s.open ?? 0.62,
    // 体力 3 の面は必ず盤にカードを置く（拾いに行くのが 1 段目。体力 3 なのに 1〜2 回で解ける近道を防ぐ）
    item: s.item || s.hp >= 3,
    needLoop: s.needLoop,
    maxCards: s.maxCards ?? 6,
  };
}
export const STAGES = S.length;
