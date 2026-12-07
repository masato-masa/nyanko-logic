import { defineConfig } from 'vite';

// GitHub Pages のプロジェクトページは /nyanko-logic/ 配下。本番ビルドだけベースパスを付ける。
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/nyanko-logic/' : '/',
}));
