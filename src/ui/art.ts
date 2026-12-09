// 盤の絵とカードの記号。絵（猫 4 方向・家・魚・岩）は public/art/*.webp（ChatGPT 製）があればそれを使い、無ければ仮の SVG。
// 1 マス = 100×100 の箱に描く。呼ぶ側が <g transform> で置く。
import type { Card } from '../engine.ts';

const BASE = import.meta.env.BASE_URL;
/** cat-0〜3 は猫の向き（0 上 1 右 2 下 3 左） */
export const ART_FILES = ['cat-0', 'cat-1', 'cat-2', 'cat-3', 'home', 'fish', 'rock'] as const;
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

export function fishArt(): string {
  if (ready.has('fish')) return img('fish', 14, 14, 72);
  return `<g>
    <path d="M20 50 Q42 26 66 50 Q42 74 20 50 Z" fill="#7cb8e8" stroke="#3d6f9a" stroke-width="3"/>
    <path d="M64 50 L84 36 L80 50 L84 64 Z" fill="#7cb8e8" stroke="#3d6f9a" stroke-width="3" stroke-linejoin="round"/>
    <circle cx="32" cy="47" r="3.4" fill="#22384c"/>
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
      return S('<path d="M8 20 V10 a4 4 0 0 1 8 0 V16"/><path d="M12 12 L16 16.5 L20 12"/>');
    case 'R':
      return S('<path d="M7 20 V12 a4 4 0 0 1 4 -4 H18"/><path d="M14 4 L18 8 L14 12"/>');
    case 'L':
      return S('<path d="M17 20 V12 a4 4 0 0 0 -4 -4 H6"/><path d="M10 4 L6 8 L10 12"/>');
    case 'J':
      return S('<path d="M4 19 Q12 -2 20 19"/><path d="M15 16 L20 19 L21 13.5"/>');
    case 'X2':
    case 'X3':
      return S('<path d="M18 9 a7 7 0 1 0 1.5 6"/><path d="M19 3.5 V9 H13.5"/>');
    // if: 目の前の岩（ごつごつした石）。「次の 1 枚・2 枚」は下の小さな数字
    case 'I1':
    case 'I2':
      return S('<path d="M4 18 L6 9 L11 5 L18 7 L20 14 L16 19 Z"/><path d="M9 12 L13 14"/>');
    // 無限ループ: ∞
    case 'IN':
      return S('<path d="M12 12 C9.5 7 3 7 3 12 C3 17 9.5 17 12 12 C14.5 7 21 7 21 12 C21 17 14.5 17 12 12 Z"/>');
  }
}
export const cardLabel = (c: Card): string => (c === 'X2' ? '×2' : c === 'X3' ? '×3' : c === 'I1' ? '次1枚' : c === 'I2' ? '次2枚' : '');
/** カード 1 枚の HTML（手札・並び・ヘルプで共通） */
export const cardHtml = (c: Card, extra = ''): string =>
  `<span class="card-face k-${c}${extra}"><span class="card-ico">${cardIcon(c)}</span>${cardLabel(c) ? `<span class="card-n">${cardLabel(c)}</span>` : ''}</span>`;

/** 盤に落ちているカード（100 の箱） */
export function cardItemArt(c: Card): string {
  return `<g transform="rotate(-8 50 50)">
    <rect x="24" y="18" width="52" height="64" rx="9" fill="#fff" stroke="#9179d1" stroke-width="4"/>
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
