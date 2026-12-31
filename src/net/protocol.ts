/** Wire protocol shared by the web client and the game server. */
import type { BotLevel, GameEvent, GameState, Move, RulesConfig } from '../engine/index.js';

export interface PublicUser {
  id: string;
  username: string;
  avatar: string;
  isGuest: boolean;
  rating: number;
  highestRating: number;
  botRating: number;
  xp: number;
  level: number;
  gamesPlayed: number;
  wins: number;
  losses: number;
  currentStreak: number;
  bestStreak: number;
  createdAt: string;
}

/** Seats at a table: 2–4 on the square and plus boards, 5–6 only on the Big table (hex) board. */
export type TableSize = 2 | 3 | 4 | 5 | 6;

export interface RoomSettings {
  maxPlayers: TableSize;
  privacy: 'private' | 'public';
  turnSeconds: number; // 0 = no timer
  reconnectSeconds: number;
  allowBotReplace: boolean;
  rules: Partial<RulesConfig>;
}

export const DEFAULT_ROOM_SETTINGS: RoomSettings = {
  maxPlayers: 4,
  privacy: 'private',
  turnSeconds: 30,
  reconnectSeconds: 60,
  allowBotReplace: true,
  rules: {},
};

export type SeatView =
  | { kind: 'empty' }
  | { kind: 'human'; userId: string; name: string; avatar: string; ready: boolean; connected: boolean; awaySince: number | null; autoplay: boolean }
  | { kind: 'bot'; level: BotLevel; name: string; avatar: string };

export interface RoomView {
  id: string;
  code: string;
  hostId: string;
  status: 'lobby' | 'playing' | 'finished' | 'closed';
  mode: 'friends' | 'bots' | 'quick';
  settings: RoomSettings;
  seats: SeatView[];
  /** game seat → room seat */
  gameSeats: number[];
  voice: string[]; // userIds currently in voice
  turnDeadline: number | null;
  rematchVotes: string[];
  /** set when the table was started from a club */
  club: { id: string; name: string } | null;
}

export interface ResultSummary {
  gameId: string;
  ranking: number[]; // game seats in finishing order
  draw: boolean;
  rated: 'none' | 'pvp' | 'bot';
  changes: { userId: string; ratingChange: number; xp: number; achievements: string[] }[];
}

export interface Stroke {
  id: string;
  color: string;
  width: number;
  points: [number, number][]; // normalised 0..1 board coordinates
  done: boolean;
}

export type ClientMsg =
  | { t: 'hello'; token: string }
  | { t: 'room.create'; settings: Partial<RoomSettings>; mode?: 'friends' | 'bots'; bots?: { seat: number; level: BotLevel }[]; autoStart?: boolean; club?: string }
  | { t: 'room.join'; code: string }
  | { t: 'room.leave' }
  | { t: 'room.seat'; seat: number }
  | { t: 'room.ready'; ready: boolean }
  | { t: 'room.addBot'; seat: number; level: BotLevel }
  | { t: 'room.removeBot'; seat: number }
  | { t: 'room.kick'; userId: string }
  | { t: 'room.settings'; settings: Partial<RoomSettings> }
  | { t: 'room.close' }
  | { t: 'room.start' }
  | { t: 'room.replaceWithBot'; seat: number }
  | { t: 'room.rematch' }
  | { t: 'game.throw'; seq: number }
  | { t: 'game.move'; seq: number; tokenId: string; value: number }
  | { t: 'chat'; text?: string; emoji?: string }
  | { t: 'draw'; stroke: Stroke }
  | { t: 'voice.join' }
  | { t: 'voice.leave' }
  | { t: 'rtc'; to: string; data: unknown }
  | { t: 'match.queue'; players: TableSize; botFill: BotLevel | null }
  | { t: 'match.cancel' }
  | { t: 'invite'; userId: string }
  | { t: 'ping'; at: number };

export type ServerMsg =
  | { t: 'welcome'; user: PublicUser }
  | { t: 'room'; room: RoomView }
  | { t: 'room.left'; reason: 'left' | 'kicked' | 'closed' }
  | { t: 'game'; state: GameState; legal: Move[]; events: GameEvent[]; gameId: string }
  | { t: 'result'; result: ResultSummary }
  | { t: 'error'; code: string; message: string }
  | { t: 'chat'; from: string; name: string; text?: string; emoji?: string; at: number }
  | { t: 'draw'; from: string; stroke: Stroke }
  | { t: 'rtc'; from: string; data: unknown }
  | { t: 'match.status'; state: 'waiting' | 'found' | 'cancelled'; players: number; waiting: number }
  | { t: 'invite'; from: { id: string; username: string; avatar: string }; code: string }
  | { t: 'presence'; online: string[] }
  | { t: 'pong'; at: number };

export const QUICK_CHAT = ['Vanakkam! 🙏', 'Good throw!', 'Thayam! 🎲', 'Aiyo! 😅', 'Well played', 'Hurry up 😄', 'Watch out!', 'Nandri!'];
export const EMOJIS = ['😀', '😂', '😮', '😢', '😡', '👏', '🔥', '🎉', '🙏', '❤️'];

export function levelForXp(xp: number): number {
  return Math.floor(Math.sqrt(Math.max(0, xp) / 50)) + 1;
}
