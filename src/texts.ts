// 画面に出すことば。帯（要素の段階）の最初の面で、新しい要素をひとこと教える。
export const BAND_TEACH: Record<string, string> = {
  basic: 'カードをタップして並べ、「じっこう」。何回かに分けて、おうちにぴったり止まろう',
  loop: 'くりかえしは、それより前のカード全部をくり返す',
  pick: '盤のカードの上を通ると拾える。次のじっこうから使える',
  fish: '魚の上を通ると、おなかが 1 回ぶん回復する',
  jump: '段差を上るにはジャンプ。下りはすすむでも行ける',
  mix: '',
};
export const FIRST_OF_BAND: Record<string, string> = { '1': 'basic', '11': 'loop', '26': 'pick', '41': 'fish', '56': 'jump' };
