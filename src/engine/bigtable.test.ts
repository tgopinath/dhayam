import { describe, expect, it } from 'vitest';
import {
  GEOMETRY, applyAction, cellOf, createGame, finishStep, hexDistance, hexPoint, isLegal, isSafe, key, legalMoves,
  maxPlayersFor, mergeRules, randomFaces, seededRandom, sidesFor, stateHash, PLAYER_COLORS, PLAYER_MARKS,
  type BotLevel, type GameState, type PlayerInit,
} from './index';
import { chooseMove } from '../ai/bot';

const HEX = GEOMETRY.hex;
const FIN = HEX.finish;
const humans = (n: number): PlayerInit[] => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, kind: 'human' }));
const F: Record<number, [number, number]> = { 1: [0, 1], 2: [1, 1], 3: [1, 2], 4: [2, 2], 5: [2, 3], 6: [3, 3], 12: [0, 0] };

function game(n: number, rules = {}, seed = 1): GameState {
  return createGame({ players: humans(n), rules: { board: 'hex', turnOrder: 'seat', ...rules }, rand: seededRandom(seed) });
}
/** Step on `seat`'s route that lands on the same cell as `otherSeat` at `otherStep`. */
function stepOnto(s: GameState, seat: number, otherSeat: number, otherStep: number) {
  const target = key(cellOf(s.players[otherSeat].side, otherStep, 'hex'));
  return HEX.paths[s.players[seat].side].findIndex((c) => key(c) === target);
}

describe('Big table geometry (six homes)', () => {
  it('each of the six routes visits all 61 cells once, moving to a neighbouring hex every step, and ends at the centre', () => {
    expect(HEX.sides).toBe(6);
    expect(FIN).toBe(60);
    expect(HEX.cells.length).toBe(61);
    for (const path of HEX.paths) {
      expect(path.length).toBe(61);
      expect(new Set(path.map(key)).size).toBe(61);
      expect(path[FIN]).toEqual(HEX.center);
      for (let i = 1; i < path.length; i++) expect(hexDistance(path[i - 1], path[i])).toBe(1);
    }
  });
  it('homes sit at the middle of each of the six edges, four squares apart, anticlockwise from the bottom', () => {
    const homes = HEX.paths.map((p) => p[0]);
    const pts = homes.map(hexPoint);
    expect(pts[0].x).toBeCloseTo(0);
    expect(pts[0].y).toBeGreaterThan(0); // bottom
    const angles = pts.map(({ x, y }) => Math.round(((Math.atan2(-y, x) * 180) / Math.PI + 450) % 360));
    expect(angles).toEqual([0, 60, 120, 180, 240, 300]);
    for (const h of homes) expect(hexDistance(h, HEX.center)).toBe(4);
    // all six share the same outer ring; the next home is four steps along
    const outer0 = HEX.paths[0].slice(0, HEX.outerLen).map(key);
    for (let s = 1; s < 6; s++) expect(outer0[4 * s]).toBe(key(homes[s]));
  });
  it('the turn inward is from the square one behind home', () => {
    for (const path of HEX.paths) {
      expect(hexDistance(path[HEX.outerLen - 1], path[0])).toBe(1);
      expect(hexDistance(path[HEX.outerLen], HEX.center)).toBe(3);
    }
  });
  it('12 safe squares: six homes and six second-ring corners', () => {
    const rules = mergeRules({ board: 'hex' });
    expect(rules.safeSquares.length).toBe(12);
    for (const p of HEX.paths) expect(isSafe(rules, p[0])).toBe(true);
    expect(rules.safeSquares.slice(6).every((c) => hexDistance(c, HEX.center) === 3)).toBe(true);
    expect(isSafe(rules, HEX.center)).toBe(false);
  });
  it('seats spread evenly round the table', () => {
    expect(sidesFor(2, 'hex')).toEqual([0, 3]);
    expect(sidesFor(3, 'hex')).toEqual([0, 2, 4]);
    expect(sidesFor(5, 'hex')).toEqual([0, 1, 2, 3, 4]);
    expect(sidesFor(6, 'hex')).toEqual([0, 1, 2, 3, 4, 5]);
    expect(maxPlayersFor('hex')).toBe(6);
    expect(maxPlayersFor('square')).toBe(4);
  });
  it('six different colours and six different marks', () => {
    expect(new Set(PLAYER_COLORS).size).toBe(6);
    expect(new Set(PLAYER_MARKS).size).toBe(6);
  });
  it('square and plus boards keep their 49-step route', () => {
    expect(finishStep('square')).toBe(48);
    expect(finishStep('plus')).toBe(48);
    expect(finishStep('hex')).toBe(60);
  });
});

describe('Big table rules with 5 and 6 players', () => {
  it('creates 5- and 6-player games, one side each', () => {
    for (const n of [5, 6]) {
      const s = game(n);
      expect(s.players.map((p) => p.side)).toEqual(sidesFor(n, 'hex'));
      expect(new Set(s.players.map((p) => p.color)).size).toBe(n);
      expect(s.tokens.length).toBe(4 * n);
    }
  });
  it('rejects 5+ players on the four-home boards and 7 on the Big table', () => {
    expect(() => createGame({ players: humans(5), rules: { board: 'square' }, rand: seededRandom(1) })).toThrow(/Big table/);
    expect(() => createGame({ players: humans(6), rules: { board: 'plus' }, rand: seededRandom(1) })).toThrow();
    expect(() => game(7)).toThrow();
  });
  it('play passes round all six seats', () => {
    let s = game(6);
    const seen: number[] = [];
    for (let i = 0; i < 6; i++) {
      seen.push(s.turn.seat);
      s = applyAction(s, { type: 'throw', faces: F[3] }).state; // nobody on board → passes
    }
    expect(seen).toEqual([0, 1, 2, 3, 4, 5]);
    expect(s.turn.seat).toBe(0);
  });
  it('Saa Boo Three orders all six players', () => {
    const s = createGame({ players: humans(6), rules: { board: 'hex' }, rand: seededRandom(5) });
    expect([...s.order].sort()).toEqual([0, 1, 2, 3, 4, 5]);
  });
  it('a 1 enters a token on its own home', () => {
    let s = game(5);
    s = applyAction(s, { type: 'throw', faces: F[1] }).state;
    s = applyAction(s, { type: 'throw', faces: F[2] }).state;
    const enter = legalMoves(s).find((m) => m.enter)!;
    s = applyAction(s, { type: 'move', tokenId: enter.tokenId, value: 1 }).state;
    expect(cellOf(s.players[0].side, 0, 'hex')).toEqual(HEX.paths[0][0]);
  });
  it('cuts an opponent from a neighbouring home on a plain square', () => {
    for (const n of [5, 6]) {
      const s = game(n);
      // seat 1's token two steps past its home (plain square); seat 0 lands on it
      s.tokens.find((t) => t.id === '1-0')!.step = 2;
      const to = stepOnto(s, 0, 1, 2);
      expect(isSafe(s.rules, cellOf(1, 2, 'hex'))).toBe(false);
      s.tokens.find((t) => t.id === '0-0')!.step = to - 3;
      let t = applyAction(s, { type: 'throw', faces: F[3] }).state;
      expect(isLegal(t, '0-0', 3)!.capture).toEqual(['1-0']);
      t = applyAction(t, { type: 'move', tokenId: '0-0', value: 3 }).state;
      expect(t.tokens.find((x) => x.id === '1-0')!.step).toBe(-1);
      expect(t.players[0].hasCaptured).toBe(true);
    }
  });
  it('no cutting on another player\'s home (safe)', () => {
    const s = game(6);
    s.tokens.find((t) => t.id === '2-0')!.step = 0;
    const to = stepOnto(s, 0, 2, 0);
    s.tokens.find((t) => t.id === '0-0')!.step = to - 2;
    const t = applyAction(s, { type: 'throw', faces: F[2] }).state;
    expect(isLegal(t, '0-0', 2)!.capture).toEqual([]);
  });
  it('before cutting, tokens keep circling the 24-square outer ring; after, they turn inside', () => {
    const s = game(6);
    s.tokens[0].step = 22;
    expect(isLegal(applyAction(s, { type: 'throw', faces: F[4] }).state, '0-0', 4)!.to).toBe(2);
    s.players[0].hasCaptured = true;
    expect(isLegal(applyAction(s, { type: 'throw', faces: F[4] }).state, '0-0', 4)!.to).toBe(26);
  });
  it('needs the exact throw to reach the centre at step 60; all home wins', () => {
    const s = game(5, { tokensPerPlayer: 1 });
    s.tokens[0].step = FIN - 3;
    s.players[0].hasCaptured = true;
    expect(applyAction(s, { type: 'throw', faces: F[4] }).state.turn.seat).toBe(1); // overshoot → turn passes
    const t = applyAction(s, { type: 'throw', faces: F[3] }).state;
    const r = applyAction(t, { type: 'move', tokenId: '0-0', value: 3 });
    expect(r.state.tokens[0].step).toBe(FIN);
    expect(r.state.status).toBe('finished');
    expect(r.state.result!.ranking[0]).toBe(0);
  });
  it('"All placed" ranks all six players', () => {
    let s = game(6, { tokensPerPlayer: 1, playUntil: 'all' });
    for (let seat = 0; seat < 5; seat++) {
      s.players[s.turn.seat].hasCaptured = true;
      s.tokens.find((t) => t.seat === s.turn.seat)!.step = FIN - 2;
      s = applyAction(s, { type: 'throw', faces: F[2] }).state;
      s = applyAction(s, { type: 'move', tokenId: `${seat}-0`, value: 2 }).state;
    }
    expect(s.status).toBe('finished');
    expect(s.result!.ranking).toEqual([0, 1, 2, 3, 4, 5]);
  });
  it('a saved 6-player game round-trips through JSON with the same moves and hash', () => {
    let s = game(6);
    s = applyAction(s, { type: 'throw', faces: F[1] }).state;
    s = applyAction(s, { type: 'throw', faces: F[2] }).state;
    const copy = JSON.parse(JSON.stringify(s)) as GameState;
    expect(legalMoves(copy)).toEqual(legalMoves(s));
    expect(stateHash(copy)).toBe(stateHash(s));
  });
});

describe('Big table bots', () => {
  const levels: BotLevel[] = ['beginner', 'easy', 'medium', 'hard', 'expert', 'medium'];
  function play(n: number, seed: number, lv: BotLevel[] = levels) {
    const rand = seededRandom(seed);
    let s = createGame({
      players: Array.from({ length: n }, (_, i) => ({ id: `b${i}`, name: lv[i], kind: 'bot' as const, botLevel: lv[i] })),
      rules: { board: 'hex', maxTurns: 4000 },
      rand,
    });
    let guard = 0;
    while (s.status === 'playing' && guard++ < 60000) {
      if (s.turn.phase === 'throw') s = applyAction(s, { type: 'throw', faces: randomFaces(rand) }).state;
      else {
        const m = chooseMove(s, s.players[s.turn.seat].botLevel!, rand)!;
        expect(isLegal(s, m.tokenId, m.value)).not.toBeNull();
        s = applyAction(s, { type: 'move', tokenId: m.tokenId, value: m.value }).state;
      }
    }
    return s;
  }
  it('five bots of mixed levels finish legal games', () => {
    for (const seed of [1, 2]) {
      const s = play(5, seed);
      expect(s.status).toBe('finished');
      expect(s.result!.ranking.length).toBe(5);
    }
  }, 120000);
  it('six bots of every level finish legal games', () => {
    for (const seed of [3, 4]) {
      const s = play(6, seed);
      expect(s.status).toBe('finished');
      expect(s.result!.draw).toBe(false);
    }
  }, 120000);
  it('a bot takes a cut on the Big table when it can (medium and up)', () => {
    for (const level of ['medium', 'hard', 'expert'] as BotLevel[]) {
      const s = game(6);
      s.players[0].kind = 'bot';
      s.players[0].botLevel = level;
      s.tokens.find((t) => t.id === '1-0')!.step = 2;
      const to = stepOnto(s, 0, 1, 2);
      s.tokens.find((t) => t.id === '0-0')!.step = to - 3;
      s.tokens.find((t) => t.id === '0-1')!.step = 1;
      const t = applyAction(s, { type: 'throw', faces: F[3] }).state;
      const m = chooseMove(t, level, seededRandom(2))!;
      expect(m.capture).toEqual(['1-0']);
    }
  });
  it('a bot brings a token home to the centre when the exact throw allows', () => {
    for (const level of ['easy', 'medium', 'hard', 'expert'] as BotLevel[]) {
      const s = game(5);
      s.players[0].hasCaptured = true;
      s.tokens.find((t) => t.id === '0-0')!.step = FIN - 4;
      s.tokens.find((t) => t.id === '0-1')!.step = 5;
      const t = applyAction(s, { type: 'throw', faces: F[4] }).state;
      expect(chooseMove(t, level, seededRandom(3))!.finish).toBe(true);
    }
  });
});
