/**
 * On-device progress: XP earned offline, daily goals and festival-theme unlocks.
 * Everything is local (and mirrored to the Baniantree account when the game runs inside the
 * games site). Online XP still comes from the server; the app uses whichever level is higher.
 */
import { useEffect, useState } from 'react';
import { levelForXp } from '../net/protocol';

export type GoalId = 'win1' | 'cut3' | 'home4' | 'play2' | 'twelve' | 'plus1' | 'parama1' | 'beatHard';

export const GOALS: Record<GoalId, { label: string; target: number; icon: string }> = {
  win1: { label: 'Win a game', target: 1, icon: '🏆' },
  cut3: { label: 'Cut 3 tokens', target: 3, icon: '⚔️' },
  home4: { label: 'Bring 4 tokens home', target: 4, icon: '🏠' },
  play2: { label: 'Finish 2 games', target: 2, icon: '🎲' },
  twelve: { label: 'Throw a Panniru (12)', target: 1, icon: '🪵' },
  plus1: { label: 'Finish a game on the plus board', target: 1, icon: '➕' },
  parama1: { label: 'Play a round of Paramapadham', target: 1, icon: '🐍' },
  beatHard: { label: 'Beat a Hard or Expert bot', target: 1, icon: '🧠' },
};
export const GOAL_XP = 40;
export const SWEEP_XP = 60;
export const WIN_XP = 25;
export const GAME_XP = 10;

export interface DailyGoal { id: GoalId; progress: number; claimed: boolean }
export interface Progress {
  v: 1;
  xp: number;
  day: string; // local date the goals are for
  goals: DailyGoal[];
  swept: boolean; // all of today's goals claimed
  sweeps: number; // days with every goal claimed
  streak: number; // consecutive days swept
  lastSweep: string;
  unlocks: string[]; // theme ids unlocked by rewards
  tourWins: number;
  paramaWins: number;
}

const KEY = 'dhayam.progress';

export function dayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Three goals for a day, the same for everyone on that date: always one "play/win" goal. */
export function goalsFor(day: string): GoalId[] {
  let h = 2166136261;
  for (const ch of day) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const rnd = () => {
    h = Math.imul(h ^ (h >>> 13), 0x5bd1e995) >>> 0;
    return h / 4294967296;
  };
  const first: GoalId = rnd() < 0.5 ? 'win1' : 'play2';
  const pool: GoalId[] = ['cut3', 'home4', 'twelve', 'plus1', 'parama1', 'beatHard'];
  const picks: GoalId[] = [first];
  while (picks.length < 3) {
    const g = pool.splice(Math.floor(rnd() * pool.length), 1)[0];
    picks.push(g);
  }
  return picks;
}

function fresh(day: string, base?: Progress): Progress {
  return {
    v: 1, xp: base?.xp ?? 0, day, goals: goalsFor(day).map((id) => ({ id, progress: 0, claimed: false })), swept: false,
    sweeps: base?.sweeps ?? 0, streak: base?.streak ?? 0, lastSweep: base?.lastSweep ?? '', unlocks: base?.unlocks ?? [],
    tourWins: base?.tourWins ?? 0, paramaWins: base?.paramaWins ?? 0,
  };
}

function load(): Progress {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (d && d.v === 1) return { ...fresh(dayKey()), ...d };
  } catch {
    /* ignore */
  }
  return fresh(dayKey());
}

let P: Progress = load();
const subs = new Set<() => void>();
const changeHooks = new Set<(p: Progress) => void>();

function rollDay() {
  const today = dayKey();
  if (P.day !== today) P = fresh(today, P);
}

function commit() {
  try {
    localStorage.setItem(KEY, JSON.stringify(P));
  } catch {
    /* ignore */
  }
  for (const s of subs) s();
  for (const h of changeHooks) h(P);
}

export function getProgress(): Progress {
  rollDay();
  return P;
}
export function onProgressChange(fn: (p: Progress) => void) {
  changeHooks.add(fn);
  return () => void changeHooks.delete(fn);
}
export function useProgress(): Progress {
  const [, f] = useState(0);
  useEffect(() => {
    const fn = () => f((x) => x + 1);
    subs.add(fn);
    return () => void subs.delete(fn);
  }, []);
  return getProgress();
}

export const localLevel = () => levelForXp(getProgress().xp);

/** Count progress toward any of today's goals with this id. */
export function bump(id: GoalId, n = 1) {
  rollDay();
  let changed = false;
  P = { ...P, goals: P.goals.map((g) => {
    if (g.id !== id || g.progress >= GOALS[id].target) return g;
    changed = true;
    return { ...g, progress: Math.min(GOALS[id].target, g.progress + n) };
  }) };
  if (changed) commit();
}

export function addXp(n: number) {
  rollDay();
  P = { ...P, xp: P.xp + n };
  commit();
}

export interface ClaimResult { xp: number; swept: boolean; unlocked: string | null }

/** Claim a finished goal's reward. Sweeping all three gives a bonus and can unlock a festival theme. */
export function claim(id: GoalId): ClaimResult | null {
  rollDay();
  const g = P.goals.find((x) => x.id === id);
  if (!g || g.claimed || g.progress < GOALS[id].target) return null;
  let xp = GOAL_XP;
  const goals = P.goals.map((x) => (x.id === id ? { ...x, claimed: true } : x));
  const swept = goals.every((x) => x.claimed);
  let { sweeps, streak, lastSweep, unlocks } = P;
  let unlocked: string | null = null;
  if (swept && !P.swept) {
    xp += SWEEP_XP;
    sweeps += 1;
    const y = new Date();
    y.setDate(y.getDate() - 1);
    streak = lastSweep === dayKey(y) ? streak + 1 : 1;
    lastSweep = P.day;
    for (const [theme, need] of REWARD_THEMES) {
      if (sweeps >= need && !unlocks.includes(theme)) {
        unlocks = [...unlocks, theme];
        unlocked = theme;
        break;
      }
    }
  }
  P = { ...P, goals, swept, sweeps, streak, lastSweep, unlocks, xp: P.xp + xp };
  commit();
  return { xp, swept, unlocked };
}

/** Festival themes earned by completing every daily goal: Pongal after 1 day, Deepavali after 3. */
export const REWARD_THEMES: [string, number][] = [['pongal', 1], ['deepavali', 3]];

export function recordTournamentWin() {
  P = { ...getProgress(), tourWins: P.tourWins + 1, xp: P.xp + 100 };
  commit();
}
export function recordParamaWin() {
  P = { ...getProgress(), paramaWins: P.paramaWins + 1 };
  commit();
}

/** Merge a cloud copy (Baniantree save): keep the larger counters and every unlock. */
export function mergeProgress(d: unknown) {
  if (!d || typeof d !== 'object') return;
  const o = d as Partial<Progress>;
  const num = (a: number, b: unknown) => (typeof b === 'number' && Number.isFinite(b) ? Math.max(a, b) : a);
  rollDay();
  P = {
    ...P,
    xp: num(P.xp, o.xp), sweeps: num(P.sweeps, o.sweeps), streak: num(P.streak, o.streak), tourWins: num(P.tourWins, o.tourWins), paramaWins: num(P.paramaWins, o.paramaWins),
    unlocks: [...new Set([...P.unlocks, ...(Array.isArray(o.unlocks) ? o.unlocks.filter((x): x is string => typeof x === 'string') : [])])],
  };
  commit();
}

/** The part worth keeping in the cloud (today's goal ticks stay on the device). */
export function cloudProgress() {
  const p = getProgress();
  return { xp: p.xp, sweeps: p.sweeps, streak: p.streak, unlocks: p.unlocks, tourWins: p.tourWins, paramaWins: p.paramaWins };
}
