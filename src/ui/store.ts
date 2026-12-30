/** On-device settings and offline game history (online stats live on the server). */
import { useEffect, useState } from 'react';
import type { BotLevel } from '../engine';
import type { TableSize } from '../net/protocol';

export type BoardTheme = 'rosewood' | 'sandalwood' | 'granite' | 'banana' | 'pongal' | 'deepavali';
export type TokenStyle = 'classic' | 'brass' | 'shell' | 'lotus';

export interface Settings {
  sound: boolean;
  music: boolean;
  haptics: boolean;
  animSpeed: number; // 0.5 slow, 1 normal, 2 fast
  reducedMotion: boolean;
  boardTheme: BoardTheme;
  tokenStyle: TokenStyle;
  botLevel: BotLevel;
  turnSeconds: number;
  privacy: 'private' | 'public';
  playerCount: TableSize;
  localNames: string[];
  passDevice: boolean;
  showRoute: boolean;
  /** draw a shape (● ▲ ■ ◆ ✚ ★) on every token — always on for the Big table board */
  shapeMarks: boolean;
  annotateSeconds: number;
}

export interface ThemeDef {
  label: string; frame: string; frame2: string; cell: string; cell2: string; inner: string; line: string; mark: string;
  /** level that unlocks it */
  unlock: number;
  /** festival decoration drawn round the board */
  deco?: 'pongal' | 'deepavali';
  /** free during this window each year: [month, day] to [month, day] (months 1–12) */
  season?: [[number, number], [number, number]];
  /** how to earn it early */
  earn?: string;
}

export const THEMES: Record<BoardTheme, ThemeDef> = {
  rosewood: { label: 'Classic rosewood', frame: '#4a1f14', frame2: '#2b120b', cell: '#f6e7c8', cell2: '#efdbb4', inner: '#ead0a0', line: '#7a3b22', mark: '#8e1b2c', unlock: 1 },
  sandalwood: { label: 'Sandalwood', frame: '#8a5a2b', frame2: '#5e3b19', cell: '#fbefd9', cell2: '#f3e0bd', inner: '#ecd2a4', line: '#8a5a2b', mark: '#b3261e', unlock: 2 },
  granite: { label: 'Temple granite', frame: '#2d2a2e', frame2: '#161417', cell: '#d9d4cb', cell2: '#c9c2b6', inner: '#b8b0a2', line: '#3a3438', mark: '#f2f2f2', unlock: 4 },
  banana: { label: 'Banana leaf', frame: '#1f4a24', frame2: '#123016', cell: '#d8ecb7', cell2: '#c6e19c', inner: '#b5d684', line: '#2b5d2f', mark: '#7a1020', unlock: 6 },
  // Thai Pongal: rice-flour kolam on a red-earth (kaavi) floor, turmeric, sugarcane and the overflowing pot.
  pongal: { label: 'Pongal kolam', frame: '#9a3b1c', frame2: '#5c1e0c', cell: '#fbf4e4', cell2: '#f4e6c6', inner: '#f6d36b', line: '#a8361b', mark: '#b5311b', unlock: 3, deco: 'pongal', season: [[1, 10], [1, 20]], earn: 'Complete all daily goals once' },
  // Deepavali: rows of clay agal vilakku on a night sky, with a rangoli kolam.
  deepavali: { label: 'Deepavali lights', frame: '#231c56', frame2: '#0d0a26', cell: '#fdf1d8', cell2: '#f6e1b6', inner: '#f7c96a', line: '#3a2c78', mark: '#d9541e', unlock: 5, deco: 'deepavali', season: [[10, 10], [11, 20]], earn: 'Complete all daily goals on 3 days' },
};

export function inSeason(t: ThemeDef, d = new Date()): boolean {
  if (!t.season) return false;
  const v = (d.getMonth() + 1) * 100 + d.getDate();
  const [[m1, d1], [m2, d2]] = t.season;
  return v >= m1 * 100 + d1 && v <= m2 * 100 + d2;
}

/** A theme is open by level, by a daily-goal reward, or for free during its festival. */
export function themeOpen(k: BoardTheme, level: number, unlocks: string[], d = new Date()): boolean {
  const t = THEMES[k];
  return level >= t.unlock || unlocks.includes(k) || inSeason(t, d);
}

/** The festival theme to suggest today, if any. */
export function seasonalTheme(d = new Date()): BoardTheme | null {
  return (Object.keys(THEMES) as BoardTheme[]).find((k) => inSeason(THEMES[k], d)) ?? null;
}
export const TOKEN_STYLES: Record<TokenStyle, { label: string; unlock: number }> = {
  classic: { label: 'Classic kaai', unlock: 1 },
  brass: { label: 'Brass', unlock: 3 },
  shell: { label: 'Cowrie', unlock: 5 },
  lotus: { label: 'Lotus', unlock: 8 },
};

const DEFAULTS: Settings = {
  sound: true,
  music: false,
  haptics: true,
  animSpeed: 1,
  reducedMotion: typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,
  boardTheme: 'rosewood',
  tokenStyle: 'classic',
  botLevel: 'medium',
  turnSeconds: 30,
  privacy: 'private',
  playerCount: 4,
  localNames: ['Player 1', 'Player 2', 'Player 3', 'Player 4'],
  passDevice: true,
  showRoute: true,
  shapeMarks: false,
  annotateSeconds: 4,
};

const KEY = 'dhayam.settings';
const HKEY = 'dhayam.localHistory';

function read<T>(k: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(k);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}

let settings: Settings = read(KEY, DEFAULTS);
const subs = new Set<() => void>();

export function getSettings() {
  return settings;
}
export function updateSettings(patch: Partial<Settings>) {
  settings = { ...settings, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* ignore */
  }
  for (const s of subs) s();
}
export function useSettings(): Settings {
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force((x) => x + 1);
    subs.add(f);
    return () => void subs.delete(f);
  }, []);
  return settings;
}

export interface LocalGame {
  at: string;
  mode: 'local' | 'bots' | 'parama';
  players: { name: string; avatar: string; kind: string; botLevel?: string }[];
  ranking: number[];
  mySeat: number | null;
}
export function localHistory(): LocalGame[] {
  try {
    return JSON.parse(localStorage.getItem(HKEY) ?? '[]');
  } catch {
    return [];
  }
}
export function pushLocalHistory(g: LocalGame) {
  try {
    localStorage.setItem(HKEY, JSON.stringify([g, ...localHistory()].slice(0, 50)));
  } catch {
    /* ignore */
  }
}
