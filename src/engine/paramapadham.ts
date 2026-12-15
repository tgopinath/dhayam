/**
 * Paramapadham (பரமபதம்) — the Tamil snakes-and-ladders board, traditionally played through the
 * night of Vaikunta Ekadasi. Ladders are virtues that lift you, snakes are vices that pull you
 * down, and square 100 is Paramapadham, the highest abode.
 *
 * It is a separate, small mode that reuses the dayakattai throw from the Thaayam engine.
 * House rules used here (see docs/RULES.md):
 *  - Throw two dayakattai (values 1–6, double blank = 12).
 *  - A throw of 1 ("thayam") is needed to come onto square 1.
 *  - 1, 5, 6 and 12 earn another throw, as in Thaayam.
 *  - You must land exactly on 100; a throw that would overshoot is lost.
 *  - First to reach 100 wins.
 */
import { DEFAULT_RULES } from './rules.js';
import { throwValue } from './engine.js';
import type { PlayerKind } from './types.js';

export const PP_SIZE = 100;
export const PP_BONUS = [1, 5, 6, 12];

/** Ladders: foot → top, each named after a virtue. */
export const LADDERS: { from: number; to: number; ta: string; en: string }[] = [
  { from: 4, to: 14, ta: 'பொறுமை', en: 'patience' },
  { from: 9, to: 31, ta: 'கருணை', en: 'kindness' },
  { from: 21, to: 42, ta: 'ஈகை', en: 'giving' },
  { from: 28, to: 84, ta: 'பக்தி', en: 'devotion' },
  { from: 51, to: 67, ta: 'உண்மை', en: 'truth' },
  { from: 72, to: 91, ta: 'அறிவு', en: 'wisdom' },
  { from: 80, to: 99, ta: 'தர்மம்', en: 'righteousness' },
];

/** Snakes: head → tail, each named after a vice. */
export const SNAKES: { from: number; to: number; ta: string; en: string }[] = [
  { from: 17, to: 7, ta: 'சோம்பல்', en: 'laziness' },
  { from: 54, to: 34, ta: 'பொய்', en: 'lying' },
  { from: 62, to: 19, ta: 'பொறாமை', en: 'jealousy' },
  { from: 64, to: 60, ta: 'கோபம்', en: 'anger' },
  { from: 87, to: 24, ta: 'பேராசை', en: 'greed' },
  { from: 93, to: 73, ta: 'ஆணவம்', en: 'arrogance' },
  { from: 95, to: 75, ta: 'வஞ்சம்', en: 'deceit' },
  { from: 98, to: 79, ta: 'திருட்டு', en: 'theft' },
];

export interface PPlayer {
  name: string;
  avatar: string;
  color: string;
  kind: PlayerKind;
}

export type PEvent =
  | { kind: 'enter'; seat: number }
  | { kind: 'move'; seat: number; from: number; to: number }
  | { kind: 'ladder'; seat: number; from: number; to: number; ta: string; en: string }
  | { kind: 'snake'; seat: number; from: number; to: number; ta: string; en: string }
  | { kind: 'stay'; seat: number; value: number }
  | { kind: 'win'; seat: number };

export interface PState {
  players: PPlayer[];
  pos: number[]; // 0 = not yet on the board, 1..100
  turn: number;
  lastThrow: { faces: [number, number]; value: number; bonus: boolean } | null;
  status: 'playing' | 'finished';
  winner: number | null;
  seq: number;
  events: PEvent[]; // events of the last throw
}

export function createParama(players: PPlayer[]): PState {
  if (players.length < 2 || players.length > 4) throw new Error('Paramapadham is played by 2 to 4 players');
  return { players, pos: players.map(() => 0), turn: 0, lastThrow: null, status: 'playing', winner: null, seq: 0, events: [] };
}

/** Apply one dayakattai throw for the player whose turn it is. */
export function paramaThrow(s: PState, faces: [number, number]): PState {
  if (s.status !== 'playing') return s;
  const value = throwValue(faces, DEFAULT_RULES);
  const bonus = PP_BONUS.includes(value);
  const seat = s.turn;
  const pos = [...s.pos];
  const events: PEvent[] = [];
  const from = pos[seat];
  if (from === 0) {
    if (value === 1) {
      pos[seat] = 1;
      events.push({ kind: 'enter', seat });
    } else events.push({ kind: 'stay', seat, value });
  } else if (from + value > PP_SIZE) {
    events.push({ kind: 'stay', seat, value });
  } else {
    let to = from + value;
    events.push({ kind: 'move', seat, from, to });
    const ladder = LADDERS.find((l) => l.from === to);
    const snake = SNAKES.find((x) => x.from === to);
    if (ladder) {
      events.push({ kind: 'ladder', seat, from: to, to: ladder.to, ta: ladder.ta, en: ladder.en });
      to = ladder.to;
    } else if (snake) {
      events.push({ kind: 'snake', seat, from: to, to: snake.to, ta: snake.ta, en: snake.en });
      to = snake.to;
    }
    pos[seat] = to;
  }
  let status: PState['status'] = 'playing';
  let winner: number | null = null;
  let turn = s.turn;
  if (pos[seat] === PP_SIZE) {
    status = 'finished';
    winner = seat;
    events.push({ kind: 'win', seat });
  } else if (!bonus) turn = (seat + 1) % s.players.length;
  return { ...s, pos, turn, lastThrow: { faces, value, bonus }, status, winner, seq: s.seq + 1, events };
}

/** Ranking at the end: the winner, then everyone else by how far they got. */
export function paramaRanking(s: PState): number[] {
  return s.players.map((_, i) => i).sort((a, b) => (a === s.winner ? -1 : b === s.winner ? 1 : s.pos[b] - s.pos[a]));
}

/** Square number → [row, col] on a 10×10 grid, row 0 at the top, boustrophedon from bottom-left. */
export function paramaCell(n: number): [number, number] {
  const i = n - 1;
  const rowFromBottom = Math.floor(i / 10);
  const k = i % 10;
  const col = rowFromBottom % 2 === 0 ? k : 9 - k;
  return [9 - rowFromBottom, col];
}
