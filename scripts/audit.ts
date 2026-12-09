// 全面の検算（2026-12-09: ループは 1 種類（回数を選ぶ、∞ あり）、チェック（目の前が障害物のとき後ろを実行）に変えた）。engine.ts / solver.ts を読まずに、仕様のルールだけから書いた別実装（実装 B）で幅優先に探す。
// 確かめること: 最少の実行回数 = 空腹度 + 魚の数、手札のどの 1 枚を抜いても解けない、盤の物はどれも要る、段差は 1 段まで、ID が 1〜N の連番。
// 実装 A（solver.ts）との違い: 並びを命令の列に展開せず、ループは「前の並び全体をもう一度読む」再帰で、チェックは「次のループまで飛ばす」で動かす／∞ の「止まらない」は状態の回数の上限で見る。
import { readFileSync } from 'node:fs';

type C = string;
interface Def { id: string; tiles: string[]; cat: number[]; home: number[]; hand: C[]; items: { r: number; c: number; kind: string; card: C; group?: number }[]; hunger: number }
const file = process.argv[2] ?? '../src/levels.json';
const levels = JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8')) as Def[];

const permCache = new Map<string, C[][]>();
/**
 * 手札から作れる並び（長さ 1〜手札の枚数、同じ並びは 1 つ）。ループ札（LP）は置くとき回数を選ぶので、×2・×3・∞ の 3 通りに分ける。
 * ∞ の後ろには何も置かない。
 */
function perms(hand: C[]): C[][] {
  const k = [...hand].sort().join(' ');
  const hit = permCache.get(k);
  if (hit) return hit;
  const count = new Map<C, number>();
  for (const c of hand) count.set(c, (count.get(c) ?? 0) + 1);
  const out: C[][] = [];
  const go = (cur: C[]): void => {
    if (cur.length) out.push(cur.slice());
    if (cur.length && cur[cur.length - 1] === 'IN') return;
    for (const [c, n] of count) {
      if (!n) continue;
      count.set(c, n - 1);
      for (const f of c === 'LP' ? ['X2', 'X3', 'IN'] : [c]) {
        cur.push(f);
        go(cur);
        cur.pop();
      }
      count.set(c, n);
    }
  };
  go([]);
  permCache.set(k, out);
  return out;
}

function minRuns(d: Def): number {
  const H = d.tiles.length;
  const W = d.tiles[0]!.length;
  const ht = (r: number, c: number): number => (r < 0 || c < 0 || r >= H || c >= W || d.tiles[r]![c] === '#' ? -1 : Number(d.tiles[r]![c]));
  const mv = [[-1, 0], [0, 1], [1, 0], [0, -1]];
  const iterCap = 4 * H * W * (1 << d.items.length) + 2;
  type S = { r: number; c: number; d: number; hu: number; got: number[] };
  let frontier: S[] = [{ r: d.cat[0]!, c: d.cat[1]!, d: d.cat[2]!, hu: d.hunger, got: [] }];
  const seen = new Set<string>();
  for (let runs = 1; runs <= 12 && frontier.length; runs++) {
    const nextF: S[] = [];
    for (const s of frontier) {
      if (s.hu < 1) continue;
      const hand = [...d.hand, ...s.got.map((i) => d.items[i]!.card)];
      for (const p of perms(hand)) {
        let { r, c, d: dir, hu } = s;
        hu -= 1;
        const got = s.got.slice();
        let arrived = false;
        /** 前進で進めるか（同じ高さか下り。岩・盤の外・上りの段差は進めない） */
        const canWalk = (side: number): boolean => {
          const m = mv[(dir + side) % 4]!;
          const t = ht(r + m[0]!, c + m[1]!);
          return t >= 0 && t <= ht(r, c);
        };
        /** カード 1 枚の動き（チェック・ループ以外）。家に着いたら arrived */
        const act = (x: C): void => {
          if (x === 'R') dir = (dir + 1) % 4;
          else if (x === 'L') dir = (dir + 3) % 4;
          else if (x === 'U') dir = (dir + 2) % 4;
          else {
            // 前進・ジャンプは前、右へ進むは右手、左へ進むは左手、後ろへ進むは背中の側（向きは変えない）
            const side = x === 'MR' ? 1 : x === 'ML' ? 3 : x === 'MB' ? 2 : 0;
            const m = mv[(dir + side) % 4]!;
            const nr = r + m[0]!;
            const nc = c + m[1]!;
            const t = ht(nr, nc);
            // ジャンプはちょうど 1 段上のときだけ。歩くのは同じ高さか下り
            const ok = x === 'J' ? t === ht(r, c) + 1 : canWalk(side);
            if (ok) {
              r = nr;
              c = nc;
              const ii = d.items.findIndex((it) => it.r === r && it.c === c);
              // 同じ group（2 択）の物をすでに拾っていたら、取れない
              const g = ii >= 0 ? d.items[ii]!.group : undefined;
              if (ii >= 0 && !got.includes(ii) && !(g !== undefined && got.some((o) => d.items[o]!.group === g))) got.push(ii);
              if (r === d.home[0] && c === d.home[1]) arrived = true;
            }
          }
        };
        /**
         * 並び cards を頭から動かす（実装 A のように命令の列にはせず、そのまま読む）。
         * チェックは、目の前が障害物でなければ、次のループのカードの手前まで飛ばす（ループで繰り返すときは、前の並び全体をもう一度読む）。
         * stopHome が真なら、家に着いた瞬間にやめる。
         */
        const exec = (cards: C[], stopHome: boolean): void => {
          let skipping = false;
          for (let j = 0; j < cards.length; j++) {
            const x = cards[j]!;
            if (x === 'X2' || x === 'X3') {
              const n = x === 'X2' ? 2 : 3;
              for (let q = 1; q < n; q++) {
                exec(cards.slice(0, j), stopHome);
                if (stopHome && arrived) return;
              }
              skipping = false;
            } else if (skipping) continue;
            else if (x === 'CK') {
              if (!canWalk(0)) continue; // 障害物がある → 後ろを実行
              skipping = true; // 障害物がない → 後ろを飛ばす
            } else {
              act(x);
              if (stopHome && arrived) return;
            }
          }
        };
        if (p[p.length - 1] === 'IN') {
          // ∞: 前の並び全体を、家に着くまで繰り返す。状態の数より多く回しても着かなければ止まらない（その並びは動かせない）
          const body = p.slice(0, -1);
          for (let it = 0; it < iterCap && !arrived && body.length > 0; it++) exec(body, true);
          if (!arrived) continue;
          return runs;
        }
        exec(p, false);
        if (r === d.home[0] && c === d.home[1]) return runs;
        const k = [r, c, dir, hu, got.sort().join('.')].join(',');
        if (seen.has(k)) continue;
        seen.add(k);
        nextF.push({ r, c, d: dir, hu, got });
      }
    }
    frontier = nextF;
  }
  return Infinity;
}

let bad = 0;
const t0 = Date.now();
levels.forEach((d, i) => {
  const errs: string[] = [];
  if (d.id !== String(i + 1)) errs.push('ID');
  // 段差は 1 段だけ（床は 0 と 1、ほかは岩）。2026-12-08 ユーザー指定
  if (d.tiles.some((row) => /[^01#]/.test(row))) errs.push('2 段以上の段差');
  const m = minRuns(d);
  if (m !== d.hunger) errs.push(`最少 ${m} 回（想定 ${d.hunger}）`);
  if (d.items.some((x) => x.kind !== 'card')) errs.push('カード以外の物（魚は削除済み）');
  for (const c of new Set(d.hand)) {
    const j = d.hand.indexOf(c);
    const hand = d.hand.filter((_, k) => k !== j);
    if (hand.length && minRuns({ ...d, hand }) < Infinity) errs.push(`${c} が 1 枚余る`);
  }
  // 盤の物: 単独の物は抜くと解けない。2 択は、組ごと抜くと解けず、どちらか 1 つだけでも同じ回数で解ける
  const seenG = new Set<number>();
  d.items.forEach((it, j) => {
    const mates = it.group === undefined ? [j] : d.items.map((o, k) => (o.group === it.group ? k : -1)).filter((k) => k >= 0);
    if (it.group !== undefined) {
      if (seenG.has(it.group)) return;
      seenG.add(it.group);
    }
    if (minRuns({ ...d, items: d.items.filter((_, k) => !mates.includes(k)) }) < Infinity) errs.push(`物 ${j} が要らない`);
    if (mates.length > 1) for (const k of mates) if (minRuns({ ...d, items: d.items.filter((_, q) => q === k || !mates.includes(q)) }) !== d.hunger) errs.push(`2 択の物 ${k} だけでは解けない`);
  });
  if (errs.length) {
    bad++;
    console.log(`面 ${d.id}: ${errs.join(' / ')}`);
  }
});
console.log(`${levels.length} 面を検算、問題 ${bad} 面（${((Date.now() - t0) / 1000).toFixed(1)} 秒）`);
process.exit(bad ? 1 : 0);
