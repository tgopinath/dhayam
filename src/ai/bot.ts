/**
 * Dhayam bots. All five levels only see the public game state (no future throws) and pick from
 * the engine's own legal-move list, so a bot can never make an illegal move.
 *
 *  beginner – uniformly random legal move
 *  easy     – greedy: progress, entering, finishing
 *  medium   – adds cutting and safe squares, single-throw danger
 *  hard     – plans the whole set of pending throws, full threat model, protects leaders
 *  expert   – deeper plan, exact hit probabilities incl. bonus-throw chains, targets the leader,
 *             races when ahead / blocks when behind
 */
import {
  applyAction, cellOf, finishStep, geometry, isSafe, key, legalMoves, targetStep, throwDistribution,
  type BotLevel, type GameState, type Move, type TokenState,
} from '../engine/index.js';

export const BOT_LEVELS: { level: BotLevel; label: string; blurb: string }[] = [
  { level: 'beginner', label: 'Beginner', blurb: 'Plays any legal move' },
  { level: 'easy', label: 'Easy', blurb: 'Just races forward' },
  { level: 'medium', label: 'Medium', blurb: 'Cuts and uses safe squares' },
  { level: 'hard', label: 'Hard', blurb: 'Reads threats, plans every throw' },
  { level: 'expert', label: 'Expert', blurb: 'Probability-aware, hunts the leader' },
];

export const BOT_NAMES = ['Kannan', 'Meenakshi', 'Arivu', 'Thenmozhi', 'Velan', 'Kayal', 'Ilango', 'Malar', 'Senthil', 'Yazhini', 'Nila', 'Muthu'];
export const BOT_AVATARS = ['🦚', '🐘', '🐅', '🪷', '🥥', '🐓', '🦜', '🌾'];

interface Weights {
  progress: number;
  inner: number;
  finish: number;
  enter: number;
  safe: number;
  danger: number;
  cut: number;
  gate: number;
  oppProgress: number;
  chains: boolean;
  depth: number;
  noise: number;
  leaderFocus: number;
}

const W: Record<Exclude<BotLevel, 'beginner'>, Weights> = {
  easy: { progress: 1, inner: 0, finish: 30, enter: 8, safe: 0, danger: 0, cut: 4, gate: 0, oppProgress: 0, chains: false, depth: 1, noise: 6, leaderFocus: 0 },
  medium: { progress: 1, inner: 4, finish: 40, enter: 10, safe: 4, danger: 0.6, cut: 1, gate: 18, oppProgress: 0.6, chains: false, depth: 1, noise: 2, leaderFocus: 0 },
  hard: { progress: 1, inner: 6, finish: 45, enter: 11, safe: 5, danger: 1, cut: 1, gate: 24, oppProgress: 0.8, chains: true, depth: 3, noise: 0.5, leaderFocus: 0.2 },
  expert: { progress: 1, inner: 7, finish: 50, enter: 12, safe: 6, danger: 1.15, cut: 1, gate: 28, oppProgress: 0.9, chains: true, depth: 4, noise: 0, leaderFocus: 0.45 },
};

function tokenValue(state: GameState, t: TokenState, w: Weights): number {
  if (t.step < 0) return 0;
  const FINISH_STEP = finishStep(state.rules.board);
  if (t.step === FINISH_STEP) return w.finish + FINISH_STEP * w.progress + w.enter;
  return w.enter + t.step * w.progress + (t.step >= geometry(state.rules.board).outerLen ? w.inner : 0);
}

/** Probability each value can be reached by an opponent this coming turn (single throw, or two-throw bonus chain). */
function reachProbabilities(state: GameState, chains: boolean): Map<number, number> {
  const dist = throwDistribution(state.rules);
  const pOf = new Map<number, number>();
  for (const { value, p } of dist) {
    pOf.set(value, (pOf.get(value) ?? 0) + p);
    if (chains && state.rules.bonusValues.includes(value)) {
      for (const d2 of dist) pOf.set(value + d2.value, (pOf.get(value + d2.value) ?? 0) + p * d2.p);
    }
  }
  return pOf;
}

/** Chance that `victim` (on a non-safe square) is cut before its owner moves again (approx.). */
function hitChance(state: GameState, victim: TokenState, reach: Map<number, number>): number {
  const victimCell = key(cellOf(state.players[victim.seat].side, victim.step, state.rules.board));
  let survive = 1;
  const FINISH_STEP = finishStep(state.rules.board);
  for (const att of state.tokens) {
    if (att.seat === victim.seat || att.step < 0 || att.step === FINISH_STEP) continue;
    let p = 0;
    for (const [v, pv] of reach) {
      const to = targetStep(state, att, v);
      if (to !== null && to !== FINISH_STEP && key(cellOf(state.players[att.seat].side, to, state.rules.board)) === victimCell) p += pv;
    }
    survive *= 1 - Math.min(1, p);
  }
  return 1 - survive;
}

export function evaluate(state: GameState, seat: number, w: Weights): number {
  const reach = w.danger > 0 ? reachProbabilities(state, w.chains) : null;
  const FINISH_STEP = finishStep(state.rules.board);
  const perSeat = state.players.map((p) => {
    let v = 0;
    for (const t of state.tokens) {
      if (t.seat !== p.seat) continue;
      const tv = tokenValue(state, t, w);
      v += tv;
      if (t.step >= 0 && t.step < FINISH_STEP) {
        const safe = isSafe(state.rules, cellOf(p.side, t.step, state.rules.board));
        if (safe) v += w.safe;
        else if (reach && p.seat === seat) v -= w.danger * hitChance(state, t, reach) * tv;
      }
    }
    if (state.rules.captureBeforeInner && p.hasCaptured) v += w.gate;
    if (p.finishedRank !== null) v += 1000 / p.finishedRank;
    return v;
  });
  const mine = perSeat[seat];
  const others = perSeat.filter((_, i) => i !== seat && state.players[i].finishedRank === null);
  if (!others.length) return mine;
  const leader = Math.max(...others);
  const avg = others.reduce((a, b) => a + b, 0) / others.length;
  return mine - w.oppProgress * ((1 - w.leaderFocus) * avg + w.leaderFocus * leader);
}

function search(state: GameState, seat: number, w: Weights, depth: number, budget: { n: number }): number {
  budget.n--;
  if (depth === 0 || state.status !== 'playing' || state.turn.seat !== seat || state.turn.phase !== 'move' || budget.n <= 0) {
    return evaluate(state, seat, w);
  }
  let best = -Infinity;
  for (const m of legalMoves(state)) {
    const next = applyAction(state, { type: 'move', tokenId: m.tokenId, value: m.value }).state;
    best = Math.max(best, search(next, seat, w, depth - 1, budget));
  }
  return best === -Infinity ? evaluate(state, seat, w) : best;
}

export function chooseMove(state: GameState, level: BotLevel, rand: () => number = Math.random): Move | null {
  const moves = legalMoves(state);
  if (!moves.length) return null;
  if (level === 'beginner' || moves.length === 1) return moves[Math.floor(rand() * moves.length)];
  const w = W[level];
  const seat = state.turn.seat;
  const budget = { n: level === 'expert' ? 6000 : 2500 };
  let best: Move = moves[0];
  let bestScore = -Infinity;
  for (const m of moves) {
    const next = applyAction(state, { type: 'move', tokenId: m.tokenId, value: m.value }).state;
    let score = search(next, seat, w, w.depth - 1, budget);
    if (m.capture.length) {
      // Cutting the leader matters more; expert reads who is ahead.
      const victimSeat = Number(m.capture[0].split('-')[0]);
      score += w.cut * 4 + w.leaderFocus * 10 * (state.players[victimSeat].finishedRank === null ? 1 : 0);
    }
    score += w.noise * rand();
    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  }
  return best;
}

/** Thinking delay so bot turns read naturally (ms). */
export function thinkingDelay(level: BotLevel, speed = 1): number {
  const base = { beginner: 450, easy: 550, medium: 700, hard: 850, expert: 1000 }[level];
  return Math.round(base / speed);
}
