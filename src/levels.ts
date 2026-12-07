import data from './levels.json';
import type { LevelDef } from './engine.ts';

export interface LevelEntry extends LevelDef {
  band: string;
  score: number;
  feats: string[];
  needs: string[];
}
export const ALL_LEVELS = data as unknown as LevelEntry[];
export const getLevel = (id: string): LevelEntry | undefined => ALL_LEVELS.find((l) => l.id === id);
export const nextLevelId = (id: string): string | null => {
  const i = ALL_LEVELS.findIndex((l) => l.id === id);
  return i >= 0 && i + 1 < ALL_LEVELS.length ? ALL_LEVELS[i + 1]!.id : null;
};
