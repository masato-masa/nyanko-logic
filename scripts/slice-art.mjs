// ChatGPT が描いた透明シートを WebP に切り出す。  npm run art
// - assets-src/sheet.png（2x2: 猫・家・魚・岩）→ home・rock（左上の猫は使わない）
// - assets-src/cat-dirs.png（2x2: 上・右・下・左を向いた猫、2026-12-08）→ cat-0〜cat-3（0 上 1 右 2 下 3 左）
// 手作業で切らない。アルファの連結成分を求めて小さな破片を捨て、外接矩形で切り、透明な正方形の中央へ置く。
import sharp from 'sharp';
import { mkdirSync, statSync } from 'node:fs';

const OUT = 'public/art';
mkdirSync(OUT, { recursive: true });
const ALPHA = 128;

/** 1 つの象限から「意味のある連結成分」だけ残して、切り詰めた RGBA を返す */
async function extract(src, cols, rows, idx, minRatio) {
  const meta = await sharp(src).metadata();
  const cw = Math.floor(meta.width / cols);
  const ch = Math.floor(meta.height / rows);
  const left = (idx % cols) * cw;
  const top = Math.floor(idx / cols) * ch;
  const { data, info } = await sharp(src).extract({ left, top, width: cw, height: ch }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const label = new Int32Array(w * h).fill(-1);
  const areas = [];
  const stack = [];
  for (let s = 0; s < w * h; s++) {
    if (label[s] >= 0 || data[s * 4 + 3] < ALPHA) continue;
    const id = areas.length;
    let n = 0;
    stack.push(s);
    label[s] = id;
    while (stack.length) {
      const p = stack.pop();
      n++;
      const x = p % w;
      const y = (p / w) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const q = ny * w + nx;
        if (label[q] < 0 && data[q * 4 + 3] >= ALPHA) {
          label[q] = id;
          stack.push(q);
        }
      }
    }
    areas.push(n);
  }
  const max = Math.max(...areas);
  const keep = new Set(areas.map((a, i) => (a >= max * minRatio ? i : -1)).filter((i) => i >= 0));
  // 残さない成分（ノイズ）のアルファは 0 にし、まわりの半透明の縁は keep の近くだけ残す
  const near = new Uint8Array(w * h);
  const R = 3;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (keep.has(label[y * w + x]))
        for (let dy = -R; dy <= R; dy++)
          for (let dx = -R; dx <= R; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx >= 0 && ny >= 0 && nx < w && ny < h) near[ny * w + nx] = 1;
          }
  for (let i = 0; i < w * h; i++) if (!near[i]) data[i * 4 + 3] = 0;
  const cleaned = await sharp(data, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
  const t = await sharp(cleaned).trim({ threshold: 1 }).toBuffer({ resolveWithObject: true });
  return { data: t.data, w: t.info.width, h: t.info.height };
}

/** 共通縮尺 scale で size 四方の透明な正方形の中央（bottom なら下寄せ）へ置いて書き出す */
async function put(part, scale, size, name, anchor = 'centre') {
  const w = Math.max(1, Math.round(part.w * scale));
  const h = Math.max(1, Math.round(part.h * scale));
  const resized = await sharp(part.data).resize(w, h, { kernel: 'lanczos3' }).toBuffer();
  const left = Math.round((size - w) / 2);
  const top = anchor === 'bottom' ? size - h - Math.round(size * 0.02) : Math.round((size - h) / 2);
  const file = `${OUT}/${name}.webp`;
  await sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: resized, left, top }])
    .webp({ quality: 88, alphaQuality: 95, effort: 6 })
    .toFile(file);
  console.log(`${name.padEnd(12)} ${part.w}x${part.h} -> ${w}x${h} in ${size}  ${statSync(file).size}B`);
}

// ---- 4 種（盤は 1 マス最大 72px。2 倍密度で 144px） ----
const PS = 144;
const NAMES = ['cat', 'home', 'fish', 'rock']; // 魚は使わない（2026-12-09 削除）。切り出しだけ出さない
const fill = { home: 0.96, fish: 0.9, rock: 0.92 };
for (let i = 1; i < 4; i++) {
  if (NAMES[i] === 'fish') continue;
  const p = await extract('assets-src/sheet.png', 2, 2, i, 0.3);
  await put(p, (PS * fill[NAMES[i]]) / Math.max(p.w, p.h), PS, NAMES[i]);
}
// 猫 4 方向は共通の縮尺（4 枚で一番大きい辺を 96% に）。下寄せにして、向きを変えても足元が揃うようにする
const DIR_AT = [0, 1, 2, 3]; // シートの並び: 左上 上 / 右上 右 / 左下 下 / 右下 左
const cats = [];
for (const i of DIR_AT) cats.push(await extract('assets-src/cat-dirs.png', 2, 2, i, 0.3));
const big = Math.max(...cats.map((p) => Math.max(p.w, p.h)));
for (let d = 0; d < 4; d++) await put(cats[d], (PS * 0.96) / big, PS, `cat-${d}`, 'bottom');
