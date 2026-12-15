/** Autosave for games on this device (bots, pass-and-play, tournament matches). One slot. */
import type { GameState } from '../engine';

export interface SavedGame {
  v: 1;
  at: number;
  mode: 'local' | 'bots';
  state: GameState;
  /** set when the game is a tournament match */
  tour?: { id: string; matchId: string; label: string };
}

const KEY = 'dhayam.savedGame';

export function loadSaved(): SavedGame | null {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? 'null') as SavedGame | null;
    if (!d || d.v !== 1 || !d.state || d.state.status !== 'playing' || !Array.isArray(d.state.tokens)) return null;
    return d;
  } catch {
    return null;
  }
}

export function writeSaved(g: Omit<SavedGame, 'v' | 'at'>) {
  try {
    if (g.state.status !== 'playing') return clearSaved();
    localStorage.setItem(KEY, JSON.stringify({ v: 1, at: Date.now(), ...g, state: { ...g.state, log: g.state.log.slice(-6) } }));
  } catch {
    /* storage full or blocked — the game still plays */
  }
}

export function clearSaved() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
