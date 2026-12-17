// 全面の検算（2026-12-16: チェックは「次の N 枚」（チェック 1〜3）、∞ はどこにでも置けて、家に着くまで回る（100 周で止め役）に変えた）。
// engine.ts / solver.ts を読まずに、仕様のルールだけから書いた別実装（実装 B）で幅優先に探す。
// 確かめること: 最少の実行回数 = 体力、手札のどの 1 枚を抜いても解けない、盤の物はどれも要る、想定の解（plan）がちょうど体力の回数で着く、高さは 0〜1（2026-12-17 から）、ID が 1〜N の連番。
// 引数にファイルを渡すとその面を調べる（おためしは ../src/trial.json。ID は t1〜tN。回転札 RT は置くとき 右・後ろ・左 の 3 通り）。
// 実装 A（solver.ts）との違い: 並びを 1 枚ずつ足す木にせず、並びを全部作ってから頭から読む。ループは「前の並び全体をもう一度読む」再帰。
import { readFileSync } from 'node:fs';

type C = string;
interface Def { id: string; tiles: string[]; cat: number[]; home: number[]; hand: C[]; items: { r: number; c: number; kind: string; card: C; group?: number }[]; hunger: number }
const file = process.argv[2] ?? '../src/levels.json';
const levels = JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8')) as Def[];

const permCache = new Map<string, C[][]>();
/**
 * 手札から作れる並び（長さ 1〜手札の枚数、同じ並びは 1 つ）。ループ札（LP）は置くとき回数を選ぶので ×2・×3・∞ の 3 通り、
 * チェック札（CK）は「次の 1〜3 枚」の 3 通りに分ける。∞ の後ろにも置ける。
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
    for (const [c, n] of count) {
      if (!n) continue;
      count.set(c, n - 1);
      for (const f of c === 'LP' ? ['X2', 'X3', 'IN'] : c === 'CK' ? ['C1', 'C2', 'C3'] : c === 'RT' ? ['TR', 'TB', 'TL'] : [c]) {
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

type S = { r: number; c: number; d: number; hu: number; got: number[] };
const mv = [[-1, 0], [0, 1], [1, 0], [0, -1]];

/** 1 回の実行。家に着いたら 'home'、止め役で止まったら null、それ以外は止まった様子 */
function runOnce(d: Def, s: S, p: C[]): S | 'home' | null {
  const H = d.tiles.length;
  const W = d.tiles[0]!.length;
  const ht = (r: number, c: number): number => (r < 0 || c < 0 || r >= H || c >= W || d.tiles[r]![c] === '#' ? -1 : Number(d.tiles[r]![c]));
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
    if (x === 'R' || x === 'TR') dir = (dir + 1) % 4;
    else if (x === 'L' || x === 'TL') dir = (dir + 3) % 4;
    else if (x === 'U' || x === 'TB') dir = (dir + 2) % 4;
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
  // ∞ のある並びは家に着いた瞬間に止まる。∞ が 100 周しても着かない・同じところを回るだけの並びは「止め役で止まる」= 使えない
  const stopHome = p.includes('IN');
  let acts = 0;
  let stopped = false;
  /** 並びの頭から hi 枚目の手前までを読む。チェック N は、目の前が障害物なら後ろの N 枚を実行、そうでなければ N 枚飛ばす */
  const exec = (hi: number): void => {
    let skip = 0;
    for (let j = 0; j < hi; j++) {
      if (stopped || (stopHome && arrived)) return;
      const x = p[j]!;
      if (skip > 0) {
        skip--;
        continue;
      }
      if (x === 'C1' || x === 'C2' || x === 'C3') {
        if (canWalk(0)) skip = Number(x[1]);
      } else if (x === 'X2' || x === 'X3') {
        for (let q = 1; q < Number(x[1]); q++) exec(j);
      } else if (x === 'IN') {
        for (let lap = 0; lap < 100 && j > 0; lap++) {
          exec(j);
          if (stopped || arrived) return;
        }
        stopped = true;
      } else {
        if (++acts > 20000) stopped = true;
        else act(x);
      }
    }
  };
  exec(p.length);
  if (stopped) return null;
  if (stopHome && arrived) return 'home';
  if (r === d.home[0] && c === d.home[1]) return 'home';
  return { r, c, d: dir, hu, got };
}

function minRuns(d: Def): number {
  let frontier: S[] = [{ r: d.cat[0]!, c: d.cat[1]!, d: d.cat[2]!, hu: d.hunger, got: [] }];
  const seen = new Set<string>();
  for (let runs = 1; runs <= 12 && frontier.length; runs++) {
    const nextF: S[] = [];
    for (const s of frontier) {
      if (s.hu < 1) continue;
      const hand = [...d.hand, ...s.got.map((i) => d.items[i]!.card)];
      for (const p of perms(hand)) {
        const t = runOnce(d, s, p);
        if (t === null) continue;
        if (t === 'home') return runs;
        const k = [t.r, t.c, t.d, t.hu, t.got.slice().sort().join('.')].join(',');
        if (seen.has(k)) continue;
        seen.add(k);
        nextF.push(t);
      }
    }
    frontier = nextF;
  }
  return Infinity;
}

/** 作った人の想定の解（plan）を頭から再生して、ちょうど体力の回数で着くか */
function planOk(d: Def & { plan?: C[][] }): string | null {
  if (!d.plan) return 'plan が無い';
  if (d.plan.length !== d.hunger) return `plan が ${d.plan.length} 回（体力 ${d.hunger}）`;
  let s: S = { r: d.cat[0]!, c: d.cat[1]!, d: d.cat[2]!, hu: d.hunger, got: [] };
  for (let i = 0; i < d.plan.length; i++) {
    const hand = [...d.hand, ...s.got.map((k) => d.items[k]!.card)];
    const left = hand.slice();
    for (const x of d.plan[i]!) {
      const base = x === 'X2' || x === 'X3' || x === 'IN' ? 'LP' : x === 'C1' || x === 'C2' || x === 'C3' ? 'CK' : x === 'TR' || x === 'TB' || x === 'TL' ? 'RT' : x;
      const j = left.indexOf(base);
      if (j < 0) return `plan ${i + 1} 回目の ${x} が手札に無い`;
      left.splice(j, 1);
    }
    const t = runOnce(d, s, d.plan[i]!);
    if (t === null) return `plan ${i + 1} 回目が止め役で止まる`;
    if (t === 'home') return i === d.plan.length - 1 ? null : `plan ${i + 1} 回目で早く着く`;
    s = t;
  }
  return 'plan で着かない';
}

let bad = 0;
const t0 = Date.now();
levels.forEach((d, i) => {
  const errs: string[] = [];
  if (d.id !== String(i + 1) && d.id !== `t${i + 1}`) errs.push('ID');
  // 高さは 0〜1（段差は 1 段まで。2026-12-17 から）
  if (d.tiles.some((row) => /[^01#]/.test(row))) errs.push('高さ 2 以上の段差');
  const pe = planOk(d as Def & { plan?: C[][] });
  if (pe) errs.push(pe);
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
