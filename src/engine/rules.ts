/**
 * Central rules configuration for Dhayam (Thayam, தாயம்) on the 7×7 board.
 *
 * Every rule that varies between regions/families lives here. The defaults are the
 * most widely documented Tamil Nadu rules; see docs/RULES.md for the sources and for
 * each assumption we had to make. Nothing outside this file hard-codes a rule.
 */

import { GEOMETRY, type BoardKind } from './board.js';

export type InnerGate = 'circle' | 'block';
export type PlayUntil = 'first' | 'all';
export type TurnOrderMode = 'saaBooThree' | 'seat';

export interface RulesConfig {
  /** Board layout: the 7×7 square spiral, the plus-shaped cross, or the six-home Big table (our extension). */
  board: BoardKind;
  /** Tokens (kaai) per player. Traditional: 4 (some families play 6). */
  tokensPerPlayer: number;
  /** Throw value that brings a token from the yard onto the home square ("thayam" = 1). */
  entryValues: number[];
  /** Throw values that earn another throw before moving. Traditional dayakattai: 1, 5, 6, 12. */
  bonusValues: number[];
  /** Value of a throw when both dayakattai show their blank (0) face. Traditional: 12. */
  doubleBlankValue: number;
  /** A player must capture ("cut") at least one opponent before any token may leave the outer ring. */
  captureBeforeInner: boolean;
  /** What a token does at the inner-ring entrance before its player has cut: keep circling or stop. */
  innerGate: InnerGate;
  /** Extra throw after cutting an opponent. Only some regional sources give this — off by default. */
  captureBonusThrow: boolean;
  /** Two of your own tokens may share a non-safe square. Off by default (safe squares always allow it). */
  allowOwnStacking: boolean;
  /** A token must land exactly on the centre (no overshoot). */
  exactFinish: boolean;
  /** The game ends when the first player finishes, or continues to rank every player. */
  playUntil: PlayUntil;
  /** How the first player is chosen. Saa Boo Three is the traditional Tamil hand toss. */
  turnOrder: TurnOrderMode;
  /** Optional safety valve: end as a draw-by-progress after this many turns (0 = never). */
  maxTurns: number;
  /** Safe squares as [row, col]. Default: the four home squares + the four corners of the 2nd ring. */
  safeSquares: [number, number][];
}

export const SAFE_DEFAULT: [number, number][] = [
  [6, 3], [3, 6], [0, 3], [3, 0], // home squares (middle of each side)
  [1, 1], [1, 5], [5, 1], [5, 5], // crossed corners of the second ring
];

export const DEFAULT_RULES: RulesConfig = {
  board: 'square',
  tokensPerPlayer: 4,
  entryValues: [1],
  bonusValues: [1, 5, 6, 12],
  doubleBlankValue: 12,
  captureBeforeInner: true,
  innerGate: 'circle',
  captureBonusThrow: false,
  allowOwnStacking: false,
  exactFinish: true,
  playUntil: 'first',
  turnOrder: 'saaBooThree',
  maxTurns: 0,
  safeSquares: SAFE_DEFAULT,
};

/** Variants we can document a source for. The UI only exposes these switches. */
export const RULE_VARIANTS: { key: keyof RulesConfig; label: string; help: string; values: { label: string; value: unknown }[] }[] = [
  { key: 'board', label: 'Board', help: 'The 7×7 square spiral, or the plus-shaped cross board.', values: [{ label: '7×7 square', value: 'square' }, { label: 'Plus (cross)', value: 'plus' }, { label: 'Big table (6 homes)', value: 'hex' }] },
  { key: 'tokensPerPlayer', label: 'Tokens per player', help: '4 is standard; 6 is a longer family game.', values: [{ label: '2 (quick)', value: 2 }, { label: '4', value: 4 }, { label: '6', value: 6 }] },
  { key: 'captureBeforeInner', label: 'Cut before going inside', help: 'You must cut an opponent before any token may enter the inner rings.', values: [{ label: 'On', value: true }, { label: 'Off', value: false }] },
  { key: 'innerGate', label: 'Uncut tokens at the gate', help: 'Before you cut, a token either keeps circling the outer ring or stops at the gate.', values: [{ label: 'Keep circling', value: 'circle' }, { label: 'Stop', value: 'block' }] },
  { key: 'captureBonusThrow', label: 'Extra throw after a cut', help: 'Some regions give another throw for cutting.', values: [{ label: 'Off', value: false }, { label: 'On', value: true }] },
  { key: 'allowOwnStacking', label: 'Stack own tokens anywhere', help: 'Off: own tokens share only safe squares.', values: [{ label: 'Off', value: false }, { label: 'On', value: true }] },
  { key: 'playUntil', label: 'Game ends', help: 'When the first player finishes, or when every place is decided.', values: [{ label: 'First home', value: 'first' }, { label: 'All placed', value: 'all' }] },
  { key: 'turnOrder', label: 'Who starts', help: 'Saa Boo Three hand toss or seat order.', values: [{ label: 'Saa Boo Three', value: 'saaBooThree' }, { label: 'Seat order', value: 'seat' }] },
];

export function mergeRules(partial?: Partial<RulesConfig>): RulesConfig {
  const r = { ...DEFAULT_RULES, ...(partial ?? {}) };
  r.tokensPerPlayer = Math.max(1, Math.min(6, Math.floor(r.tokensPerPlayer)));
  if (r.board !== 'plus' && r.board !== 'hex') r.board = 'square';
  // Safe squares follow the board unless someone set their own.
  if (!partial?.safeSquares || partial.safeSquares === SAFE_DEFAULT || Object.values(GEOMETRY).some((g) => sameSquares(partial.safeSquares!, g.safe))) {
    r.safeSquares = GEOMETRY[r.board].safe.map(([a, b]) => [a, b] as [number, number]);
  }
  return r;
}

function sameSquares(a: [number, number][], b: [number, number][]) {
  return a.length === b.length && a.every(([r, c], i) => b[i][0] === r && b[i][1] === c);
}
