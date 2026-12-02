import type { RulesConfig } from './rules.js';

export type PlayerKind = 'human' | 'bot';
export type BotLevel = 'beginner' | 'easy' | 'medium' | 'hard' | 'expert';

export interface PlayerState {
  seat: number; // 0..n-1, also index into players
  side: number; // board side 0..3
  id: string; // user id, bot id or local id
  name: string;
  avatar: string;
  color: string;
  kind: PlayerKind;
  botLevel?: BotLevel;
  hasCaptured: boolean;
  captures: number;
  finishedRank: number | null; // 1 = first home
}

/** step -1 = in the yard (not entered), 0..48 on the route, 48 = finished at centre. */
export interface TokenState {
  id: string; // `${seat}-${n}`
  seat: number;
  step: number;
}

export interface DiceState {
  faces: [number, number]; // each dayakattai face 0..3
  value: number;
  bonus: boolean;
}

export type TurnPhase = 'order' | 'throw' | 'move' | 'over';

export interface TurnState {
  seat: number;
  phase: TurnPhase;
  pending: number[]; // throw values waiting to be used, in throw order
  lastThrow: DiceState | null;
  throwsThisTurn: number;
  bonusThrowsOwed: number; // from capture bonus
  turnNumber: number;
}

export interface SaaBooRound {
  hands: { seat: number; palm: boolean }[];
  picked: number | null; // seat picked this round
}

export interface GameState {
  version: 1;
  rules: RulesConfig;
  players: PlayerState[];
  tokens: TokenState[];
  turn: TurnState;
  order: number[]; // seat play order (after Saa Boo Three)
  saaBoo: SaaBooRound[];
  status: 'playing' | 'finished';
  result: { ranking: number[]; draw: boolean } | null;
  seq: number; // increments on every applied action — used to reject stale/replayed actions
  log: GameEvent[]; // last few events for UI
}

export type Action =
  | { type: 'throw'; faces: [number, number] }
  | { type: 'move'; tokenId: string; value: number }
  | { type: 'pass' }; // only legal when no move exists (engine also auto-passes)

export type GameEvent =
  | { kind: 'throw'; seat: number; dice: DiceState }
  | { kind: 'enter'; seat: number; tokenId: string; value: number }
  | { kind: 'move'; seat: number; tokenId: string; from: number; to: number; value: number }
  | { kind: 'capture'; seat: number; tokenId: string; victims: string[] }
  | { kind: 'finish'; seat: number; tokenId: string }
  | { kind: 'playerDone'; seat: number; rank: number }
  | { kind: 'noMove'; seat: number; lost: number[] }
  | { kind: 'turn'; seat: number }
  | { kind: 'gameOver'; ranking: number[]; draw: boolean };

export interface Move {
  tokenId: string;
  value: number;
  from: number;
  to: number;
  enter: boolean;
  capture: string[]; // victim token ids
  finish: boolean;
}

export interface PlayerInit {
  id: string;
  name: string;
  avatar?: string;
  color?: string;
  kind: PlayerKind;
  botLevel?: BotLevel;
}
