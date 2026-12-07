// アプリアイコン: ChatGPT 製の絵（public/art/）を 重ねて 作る。  npm run icons   （先に npm run art）
import { createRequire } from 'node:module';
const sharp = createRequire(import.meta.url)('sharp');

const R = 512;
const layer = async (name, size, left, top) => ({ input: await sharp(`public/art/${name}.webp`).resize(size, size).toBuffer(), left, top });
// full: 角いっぱいの 背景 / safe: maskable の 安全域（中央 80%）に 収める
async function icon(size, safe) {
  const k = size / R;
  const pad = safe ? 0.1 : 0.05;
  const inner = Math.round(R * (1 - pad * 2));
  const x0 = Math.round(R * pad);
  const cheese = await layer('goal', Math.round(inner * 0.62), x0 + Math.round(inner * 0.4), x0 + Math.round(inner * 0.4));
  const cat = await layer('cat-c', Math.round(inner * 0.5), x0 + Math.round(inner * 0.5), x0 + Math.round(inner * 0.02));
  const mouse = await layer('mouse', Math.round(inner * 0.72), x0 + Math.round(inner * 0.0), x0 + Math.round(inner * 0.18));
  const bg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${R}" height="${R}"><rect width="${R}" height="${R}" fill="#f6f5ef"/>${safe ? '' : `<rect x="14" y="14" width="${R - 28}" height="${R - 28}" rx="96" fill="#fff"/>`}</svg>`);
  const buf = await sharp(bg).composite([cat, cheese, mouse]).png().toBuffer();
  return sharp(buf).resize(size, size).png({ compressionLevel: 9, palette: true, quality: 95 });
}
for (const [size, name, safe] of [[192, 'icon-192.png', false], [512, 'icon-512.png', false], [512, 'icon-maskable-512.png', true], [180, 'apple-touch-icon.png', false], [64, 'favicon.png', false]]) {
  await (await icon(size, safe)).toFile(`public/${name}`);
}
console.log('icons done');
