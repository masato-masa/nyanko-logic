// 盤の絵とカードの記号。絵（猫 4 方向・家・魚・岩）は public/art/*.webp（ChatGPT 製）があればそれを使い、無ければ仮の SVG。
// 1 マス = 100×100 の箱に描く。呼ぶ側が <g transform> で置く。
import type { Card } from '../engine.ts';

const BASE = import.meta.env.BASE_URL;
/** cat-0〜3 は猫の向き（0 上 1 右 2 下 3 左） */
export const ART_FILES = ['cat-0', 'cat-1', 'cat-2', 'cat-3', 'home', 'rock'] as const;
type ArtName = (typeof ART_FILES)[number];
const ready = new Set<ArtName>();
/** 絵の読み込みを試す。読めたものだけ画像で描く。 */
export function loadArt(onDone: () => void): void {
  let left = ART_FILES.length;
  for (const n of ART_FILES) {
    const img = new Image();
    img.onload = () => {
      ready.add(n);
      if (--left === 0) onDone();
    };
    img.onerror = () => {
      if (--left === 0) onDone();
    };
    img.src = `${BASE}art/${n}.webp`;
  }
}
const img = (n: ArtName, x = 0, y = 0, s = 100): string => `<image href="${BASE}art/${n}.webp" x="${x}" y="${y}" width="${s}" height="${s}" />`;

export function catArt(dir = 2): string {
  const n = `cat-${dir & 3}` as ArtName;
  if (ready.has(n)) return img(n, 4, 4, 92);
  return `<g>
    <path d="M24 40 L30 14 L46 32 Z M76 40 L70 14 L54 32 Z" fill="#f2a65a" stroke="#7a4a32" stroke-width="3" stroke-linejoin="round"/>
    <ellipse cx="50" cy="54" rx="32" ry="28" fill="#f2a65a" stroke="#7a4a32" stroke-width="3"/>
    <circle cx="39" cy="52" r="4" fill="#4a2e24"/><circle cx="61" cy="52" r="4" fill="#4a2e24"/>
    <path d="M46 62 Q50 66 54 62" fill="none" stroke="#4a2e24" stroke-width="2.6" stroke-linecap="round"/>
    <circle cx="30" cy="62" r="4" fill="#f7b9a8" opacity=".8"/><circle cx="70" cy="62" r="4" fill="#f7b9a8" opacity=".8"/>
  </g>`;
}

export function homeArt(): string {
  if (ready.has('home')) return img('home', 4, 2, 92);
  return `<g>
    <rect x="22" y="44" width="56" height="42" rx="4" fill="#fff4e2" stroke="#8a5a4a" stroke-width="3"/>
    <path d="M12 48 L50 14 L88 48 Z" fill="#e26d5a" stroke="#8a4a3a" stroke-width="3" stroke-linejoin="round"/>
    <rect x="42" y="60" width="16" height="26" rx="7" fill="#b07a52"/>
  </g>`;
}

export function rockArt(): string {
  if (ready.has('rock')) return img('rock', 6, 6, 88);
  return `<path d="M18 74 Q14 46 34 34 Q52 20 70 32 Q88 44 84 72 Q60 84 18 74 Z" fill="#a9a29a" stroke="#6f6962" stroke-width="3"/>`;
}

// ---- カードの記号（24×24、線は currentColor） ----
const S = (body: string): string =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
export function cardIcon(c: Card): string {
  switch (c) {
    case 'F':
      return S('<path d="M12 20 V5"/><path d="M6 11 L12 5 L18 11"/>');
    // 向きを変えずに横・後ろへ進む: まっすぐの矢印（曲がった矢印は向きを変えるカード）
    case 'MR':
      return S('<path d="M4 12 H19"/><path d="M13 6 L19 12 L13 18"/>');
    case 'ML':
      return S('<path d="M20 12 H5"/><path d="M11 6 L5 12 L11 18"/>');
    case 'MB':
      return S('<path d="M12 4 V19"/><path d="M6 13 L12 19 L18 13"/>');
    case 'U':
    case 'TB':
      return S('<path d="M8 20 V10 a4 4 0 0 1 8 0 V16"/><path d="M12 12 L16 16.5 L20 12"/>');
    case 'R':
    case 'TR':
      return S('<path d="M7 20 V12 a4 4 0 0 1 4 -4 H18"/><path d="M14 4 L18 8 L14 12"/>');
    case 'L':
    case 'TL':
      return S('<path d="M17 20 V12 a4 4 0 0 0 -4 -4 H6"/><path d="M10 4 L6 8 L10 12"/>');
    // 回転（おためし）: 手札の元の絵。並べると向きの矢印になる
    case 'RT':
      return S('<path d="M19 12 a7 7 0 1 1 -2.1 -5"/><path d="M18 2.5 V7.5 H13"/>');
    case 'J':
      return S('<path d="M4 19 Q12 -2 20 19"/><path d="M15 16 L20 19 L21 13.5"/>');
    // ループ（回数は ×2・×3・∞ から選ぶ。絵は同じで、回数は下の文字で見せる）
    case 'LP':
    case 'X2':
    case 'X3':
    case 'IN':
      return S('<path d="M18 9 a7 7 0 1 0 1.5 6"/><path d="M19 3.5 V9 H13.5"/>');
    // チェック: チェックマーク（後ろの何枚を守るかは下の数字で見せる）
    case 'CK':
    case 'C1':
    case 'C2':
    case 'C3':
      return S('<path d="M4.5 12.5 L10 18 L19.5 6.5"/>');
  }
}
const LABEL: Partial<Record<Card, string>> = { X2: '×2', X3: '×3', IN: '∞', LP: '×N', C1: '1', C2: '2', C3: '3', CK: 'N', TR: '右', TB: '後', TL: '左' };
export const cardLabel = (c: Card): string => LABEL[c] ?? '';
/** カード 1 枚の HTML（手札・並び・ヘルプで共通） */
export const cardHtml = (c: Card, extra = ''): string =>
  `<span class="card-face k-${c}${extra}"><span class="card-ico">${cardIcon(c)}</span>${cardLabel(c) ? `<span class="card-n">${cardLabel(c)}</span>` : ''}</span>`;

export const GROUP_COLORS = ['#e8873a', '#2f9fb5', '#c25a9a'];
/** 盤に落ちているカード（100 の箱） */
export function cardItemArt(c: Card, group = -1): string {
  // 2 択の札は、組ごとの色の枠で見分ける（どちらか 1 つしか取れない）
  const stroke = group < 0 ? '#9179d1' : GROUP_COLORS[group % GROUP_COLORS.length]!;
  return `<g transform="rotate(-8 50 50)">
    <rect x="24" y="18" width="52" height="64" rx="9" fill="#fff" stroke="${stroke}" stroke-width="${group < 0 ? 4 : 7}"/>
    <g transform="translate(32 28) scale(1.5)" color="#6a55b0">${cardIcon(c).replace('<svg ', '<svg width="24" height="24" ')}</g>
    ${cardLabel(c) ? `<text x="50" y="76" text-anchor="middle" font-size="15" font-weight="700" fill="#6a55b0">${cardLabel(c)}</text>` : ''}
  </g>`;
}

/** ホームの絵 */
export function heroHtml(): string {
  return `<svg viewBox="0 0 220 120" width="220" height="120" aria-hidden="true">
    <g transform="translate(4 12) scale(.95)">${catArt(1)}</g>
    <path d="M100 70 h40" stroke="#c9b8a8" stroke-width="5" stroke-dasharray="2 10" stroke-linecap="round"/>
    <g transform="translate(130 12) scale(.9)">${homeArt()}</g>
  </svg>`;
}
