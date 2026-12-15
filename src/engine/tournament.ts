/**
 * Local knockout tournament: 4 or 8 entrants, one-on-one Thaayam matches, winner goes through.
 * Pure data + functions so the bracket can be stored in localStorage and tested.
 */
import { chooseMove } from '../ai/bot.js';
import { applyAction, createGame, randomFaces } from './engine.js';
import type { RulesConfig } from './rules.js';
import type { BotLevel, PlayerKind } from './types.js';

export type TournamentSize = 4 | 8;

export interface Entrant {
  name: string;
  avatar: string;
  kind: PlayerKind;
  botLevel?: BotLevel;
}

export interface TMatch {
  id: string; // `r${round}m${slot}`
  round: number; // 0 = first round
  slot: number;
  a: number | null; // entrant index
  b: number | null;
  winner: number | null;
}

export interface Tournament {
  v: 1;
  id: string;
  size: TournamentSize;
  entrants: Entrant[];
  rules: Partial<RulesConfig>;
  matches: TMatch[];
  champion: number | null;
  createdAt: number;
}

export const roundsFor = (size: TournamentSize) => (size === 8 ? 3 : 2);

export function roundName(size: TournamentSize, round: number): string {
  const left = roundsFor(size) - round;
  return left === 1 ? 'Final' : left === 2 ? 'Semi-final' : 'Quarter-final';
}

export function createTournament(entrants: Entrant[], rules: Partial<RulesConfig>, rand: () => number, now = Date.now()): Tournament {
  const size = entrants.length;
  if (size !== 4 && size !== 8) throw new Error('A tournament needs 4 or 8 players');
  // random draw (Fisher–Yates)
  const order = entrants.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const matches: TMatch[] = [];
  for (let round = 0, n = size / 2; n >= 1; round++, n /= 2) {
    for (let slot = 0; slot < n; slot++) {
      matches.push({ id: `r${round}m${slot}`, round, slot, a: round === 0 ? order[slot * 2] : null, b: round === 0 ? order[slot * 2 + 1] : null, winner: null });
    }
  }
  return { v: 1, id: `t${now.toString(36)}`, size, entrants, rules, matches, champion: null, createdAt: now };
}

/** The next match ready to play (both players known, no winner yet), earliest round first. */
export function nextMatch(t: Tournament): TMatch | null {
  return t.matches.find((m) => m.winner === null && m.a !== null && m.b !== null) ?? null;
}

/** Record a winner and send them through to the next round. Returns a new tournament. */
export function recordWinner(t: Tournament, matchId: string, winner: number): Tournament {
  const matches = t.matches.map((m) => ({ ...m }));
  const m = matches.find((x) => x.id === matchId);
  if (!m || m.winner !== null || (winner !== m.a && winner !== m.b)) return t;
  m.winner = winner;
  const last = roundsFor(t.size) - 1;
  if (m.round === last) return { ...t, matches, champion: winner };
  const next = matches.find((x) => x.round === m.round + 1 && x.slot === Math.floor(m.slot / 2))!;
  if (m.slot % 2 === 0) next.a = winner;
  else next.b = winner;
  return { ...t, matches };
}

/** Play a bot-vs-bot match instantly with the real engine and bots. Returns the winning entrant. */
export function simulateMatch(t: Tournament, m: TMatch, rand: () => number): number {
  const a = t.entrants[m.a!], b = t.entrants[m.b!];
  let s = createGame({
    players: [a, b].map((e, i) => ({ id: `e${i}`, name: e.name, avatar: e.avatar, kind: 'bot' as const, botLevel: e.botLevel ?? 'medium' })),
    rules: { ...t.rules, playUntil: 'first' },
    rand,
  });
  for (let guard = 0; s.status === 'playing' && guard < 20000; guard++) {
    if (s.turn.phase === 'throw') s = applyAction(s, { type: 'throw', faces: randomFaces(rand) }).state;
    else {
      const level = s.players[s.turn.seat].botLevel ?? 'medium';
      const mv = chooseMove(s, level, rand);
      s = applyAction(s, mv ? { type: 'move', tokenId: mv.tokenId, value: mv.value } : { type: 'pass' }).state;
    }
  }
  // seat 0 = a, seat 1 = b (the guard is far above any real game length)
  const first = s.result?.ranking[0] ?? 0;
  return first === 0 ? m.a! : m.b!;
}
