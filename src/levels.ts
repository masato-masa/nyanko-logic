import data from './levels.json';
import trial from './trial.json';
import type { LevelDef } from './engine.ts';

export interface LevelEntry extends LevelDef {
  band: string;
  score: number;
  feats: string[];
  needs: string[];
}
export const ALL_LEVELS = data as unknown as LevelEntry[];
/** おためしの 3 面（2026-12-17）。向きを変えるカードが「回転」1 種類。本編の 50 面とは別（id は t1〜t3） */
export const TRIAL_LEVELS = trial as unknown as LevelEntry[];
export const isTrial = (id: string): boolean => TRIAL_LEVELS.some((l) => l.id === id);
const listOf = (id: string): LevelEntry[] => (isTrial(id) ? TRIAL_LEVELS : ALL_LEVELS);
export const getLevel = (id: string): LevelEntry | undefined => listOf(id).find((l) => l.id === id);
/** 次の面（本編は本編の中、おためしはおためしの中で） */
export const nextLevelId = (id: string): string | null => {
  const list = listOf(id);
  const i = list.findIndex((l) => l.id === id);
  return i >= 0 && i + 1 < list.length ? list[i + 1]!.id : null;
};
/** 画面に出す番号（本編は 1〜50、おためしも 1〜3） */
export const levelNo = (id: string): number => listOf(id).findIndex((l) => l.id === id) + 1;
