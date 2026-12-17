import { ALL_LEVELS, isTrial } from '../levels.ts';

// 他のゲームと被らない接頭辞（nyanlogi:）。クリアは面の番号（1〜100）に付く。
// 途中のようす = これまでの実行の並び（"F.R.X2|F.F" のような文字列）と使ったヒントの数。面を作り直したら v を上げて捨てる（v2: 2026-12-08 手札を増やして作り直し / v3: 同日 カードを足して作り直し / v4: 同日 段差を 1 段に統一して作り直し / v5: 2026-12-09 無限ループ・if・迷路で作り直し / v6: 同日 ループ 1 種類（∞ を回数の 1 つに）・チェックに変えて作り直し / v8: 2026-12-16 ドラッグ配置・チェックの枚数・50 面で作り直し）。
const KEY = 'nyanlogi:v8';
const KEY_SAVE = 'nyanlogi:save:v8';
export const starsOf = (hints: number): 1 | 2 | 3 => (hints === 0 ? 3 : hints <= 2 ? 2 : 1);
type Rec = { stars: 1 | 2 | 3; moves: number };
export interface Saved {
  a: string;
  h: number;
}

const mem = new Map<string, string>();
const kv = {
  get(k: string): string | null {
    try {
      return window.localStorage.getItem(k);
    } catch {
      return mem.get(k) ?? null;
    }
  },
  set(k: string, v: string): void {
    try {
      window.localStorage.setItem(k, v);
    } catch {
      mem.set(k, v);
    }
  },
  del(k: string): void {
    try {
      window.localStorage.removeItem(k);
    } catch {
      mem.delete(k);
    }
  },
};
const readObj = <T>(key: string): Record<string, T> => {
  try {
    const raw = kv.get(key);
    const p = raw ? (JSON.parse(raw) as Record<string, T>) : {};
    return p && typeof p === 'object' ? p : {};
  } catch {
    return {};
  }
};

export class Progress {
  private data: Record<string, Rec> = readObj<Rec>(KEY);
  private saves: Record<string, Saved> = readObj<Saved>(KEY_SAVE);
  private save(): void {
    kv.set(KEY, JSON.stringify(this.data));
  }
  isCleared(id: string): boolean {
    return !!this.data[id];
  }
  stars(id: string): number {
    return this.data[id]?.stars ?? 0;
  }
  bestMoves(id: string): number {
    return this.data[id]?.moves ?? 0;
  }
  isUnlocked(id: string): boolean {
    if (isTrial(id)) return true; // おためしの面はいつでも遊べる
    const i = ALL_LEVELS.findIndex((l) => l.id === id);
    if (i < 0) return false;
    return i === 0 || this.isCleared(ALL_LEVELS[i - 1]!.id);
  }
  /** クリアを記録する。★ は多いほう、手数は 少ないほうを 残す。 */
  record(id: string, hints: number, moves: number): number {
    const s = starsOf(hints);
    const old = this.data[id];
    this.data[id] = { stars: Math.max(s, old?.stars ?? 0) as 1 | 2 | 3, moves: old?.moves ? Math.min(old.moves, moves) : moves };
    this.save();
    this.dropSave(id);
    return s;
  }
  total(): number {
    return ALL_LEVELS.reduce((n, l) => n + (this.isCleared(l.id) ? 1 : 0), 0);
  }
  firstUncleared(): string {
    return (ALL_LEVELS.find((l) => !this.isCleared(l.id)) ?? ALL_LEVELS[ALL_LEVELS.length - 1]!).id;
  }
  unlockAll(): void {
    for (const l of ALL_LEVELS) if (!this.isCleared(l.id)) this.data[l.id] = { stars: 1, moves: 0 };
    this.save();
  }
  clear(): void {
    this.data = {};
    this.saves = {};
    kv.del(KEY);
    kv.del(KEY_SAVE);
  }
  progress(id: string): Saved | null {
    const s = this.saves[id];
    return s && typeof s.a === 'string' && /^[FRLJX23.|]*$/.test(s.a) && Number.isInteger(s.h) ? s : null;
  }
  setProgress(id: string, s: Saved): void {
    this.saves[id] = s;
    kv.set(KEY_SAVE, JSON.stringify(this.saves));
  }
  dropSave(id: string): void {
    if (!(id in this.saves)) return;
    delete this.saves[id];
    kv.set(KEY_SAVE, JSON.stringify(this.saves));
  }
}

export const settings = {
  sfx(): boolean {
    return kv.get('nyanlogi:sfx') !== '0';
  },
  setSfx(v: boolean): void {
    kv.set('nyanlogi:sfx', v ? '1' : '0');
  },
  bgm(): boolean {
    return kv.get('nyanlogi:bgm') !== '0';
  },
  setBgm(v: boolean): void {
    kv.set('nyanlogi:bgm', v ? '1' : '0');
  },
};
