# にゃんこロジック（nyanko-logic）

命令カードを並べ、何回かに分けて実行して猫をおうちへ帰すパズル（全 100 面）。ルール・面の作り方は README.md、仕様の正本は Vault の Projects/nyanko-logic/spec.md。全アプリ共通の進め方は C:\claude\CLAUDE.md。

- ルールは `src/engine.ts`、探索は `src/solver.ts`、検算は `scripts/audit.ts`（別実装）。面は `npm run levels`、変えたら `npm test`。
- 難しさは手札の枚数で作らない（ユーザー指定）。ただし 3〜4 枚ばかりは手応えがないので 5〜6 枚を主に最大 8 枚（2026-12-08）。どの札も抜くと解けない形にする。
- 保存キーの接頭辞は `nyanlogi:`。dev ポートは 5461。公開は `npm run deploy`（gh-pages）。確認は必ず `?mute`。
- 絵は `public/art/{cat-0〜3,home,fish,rock}.webp`（ChatGPT 製、猫は向きごと）。無ければ `src/ui/art.ts` の仮の SVG で描く。音はにゃんどくの素材（`src/assets/`）。
- 画面の表示は「体力」1 つ（おなか・実行回数を分けない）。盤の下のセリフと「ならべる」「てふだ」の見出しは出さない。文言は漢字で書く（2026-12-08 ユーザー指定）。
