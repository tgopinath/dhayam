import { describe, expect, it } from 'vitest';
import {
  CENTER, FINISH_STEP, GEOMETRY, OUTER_LEN, PATHS, applyAction, cellOf, createGame, isLegal, isSafe, key, legalMoves, randomFaces,
  saaBooThree, seededRandom, stateHash, targetStep, throwDistribution, throwValue, DEFAULT_RULES, type GameState, type PlayerInit,
} from './index';
import { chooseMove } from '../ai/bot';

const humans = (n: number): PlayerInit[] => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, kind: 'human' }));

function game(n = 2, rules = {}, seed = 1): GameState {
  return createGame({ players: humans(n), rules: { turnOrder: 'seat', ...rules }, rand: seededRandom(seed) });
}
/** faces that give `value` */
const F: Record<number, [number, number]> = { 1: [0, 1], 2: [1, 1], 3: [1, 2], 4: [2, 2], 5: [2, 3], 6: [3, 3], 12: [0, 0] };

describe('board', () => {
  it('each route visits all 49 squares exactly once and ends at the centre', () => {
    for (const path of PATHS) {
      expect(new Set(path.map(key)).size).toBe(49);
      expect(path[FINISH_STEP]).toEqual(CENTER);
    }
  });
  it('homes are mid-side and consecutive steps are orthogonal neighbours', () => {
    expect(PATHS.map((p) => p[0])).toEqual([[6, 3], [3, 6], [0, 3], [3, 0]]);
    for (const path of PATHS) for (let i = 1; i < path.length; i++) {
      const d = Math.abs(path[i][0] - path[i - 1][0]) + Math.abs(path[i][1] - path[i - 1][1]);
      // every step is to an orthogonal neighbour, except the diagonal step in through the crossed corner
      expect(d).toBe(i === OUTER_LEN ? 2 : 1);
    }
  });
  it('follows the agreed route: anticlockwise outside, in through the ✕, clockwise inside, up into the centre', () => {
    expect(PATHS[0].slice(22)).toEqual([
      [6, 1], [6, 2],
      [5, 1], [4, 1], [3, 1], [2, 1], [1, 1], [1, 2], [1, 3], [1, 4], [1, 5], [2, 5], [3, 5], [4, 5], [5, 5], [5, 4], [5, 3], [5, 2],
      [4, 2], [3, 2], [2, 2], [2, 3], [2, 4], [3, 4], [4, 4], [4, 3],
      [3, 3],
    ]);
  });
  it('the way in from the outer ring is a crossed square, on the 7×7 and the Big table', () => {
    expect(PATHS.map((p) => p[OUTER_LEN])).toEqual([[5, 1], [5, 5], [1, 5], [1, 1]]);
    for (const kind of ['square', 'hex'] as const) {
      const g = GEOMETRY[kind];
      const crossed = new Set(g.safe.slice(g.sides).map(key));
      for (const p of g.paths) expect(crossed.has(key(p[g.outerLen]))).toBe(true);
    }
  });
  it('default safe squares are the homes and crossed second-ring corners', () => {
    expect(isSafe(DEFAULT_RULES, [6, 3])).toBe(true);
    expect(isSafe(DEFAULT_RULES, [1, 5])).toBe(true);
    expect(isSafe(DEFAULT_RULES, [0, 0])).toBe(false);
  });
});

describe('dayakattai', () => {
  it('sums faces, double blank = 12', () => {
    expect(throwValue([0, 0], DEFAULT_RULES)).toBe(12);
    expect(throwValue([3, 3], DEFAULT_RULES)).toBe(6);
    expect(throwValue([0, 1], DEFAULT_RULES)).toBe(1);
  });
  it('distribution covers 1–6 and 12 and sums to 1', () => {
    const d = throwDistribution(DEFAULT_RULES);
    expect(d.map((x) => x.value)).toEqual([1, 2, 3, 4, 5, 6, 12]);
    expect(d.reduce((s, x) => s + x.p, 0)).toBeCloseTo(1);
  });
  it('rejects forged faces', () => {
    expect(() => applyAction(game(), { type: 'throw', faces: [4, 0] as any })).toThrow();
    expect(() => applyAction(game(), { type: 'throw', faces: [1.5, 0] as any })).toThrow();
  });
});

describe('turns and entry', () => {
  it('a non-entry throw with nobody on board passes the turn', () => {
    const r = applyAction(game(), { type: 'throw', faces: F[3] });
    expect(r.state.turn.seat).toBe(1);
    expect(r.events.some((e) => e.kind === 'noMove')).toBe(true);
  });
  it('a 1 (thayam) gives a bonus throw, then lets a token enter', () => {
    let s = applyAction(game(), { type: 'throw', faces: F[1] }).state;
    expect(s.turn.phase).toBe('throw');
    s = applyAction(s, { type: 'throw', faces: F[3] }).state;
    expect(s.turn.phase).toBe('move');
    expect(s.turn.pending).toEqual([1, 3]);
    const enter = legalMoves(s).find((m) => m.enter)!;
    s = applyAction(s, { type: 'move', tokenId: enter.tokenId, value: 1 }).state;
    expect(s.tokens.find((t) => t.id === enter.tokenId)!.step).toBe(0);
    s = applyAction(s, { type: 'move', tokenId: enter.tokenId, value: 3 }).state;
    expect(s.tokens.find((t) => t.id === enter.tokenId)!.step).toBe(3);
    expect(s.turn.seat).toBe(1);
  });
  it('a 5 also brings a token onto the home square and keeps its extra throw; other values do not', () => {
    let s = applyAction(game(), { type: 'throw', faces: F[5] }).state;
    expect(s.turn.phase).toBe('throw');
    s = applyAction(s, { type: 'throw', faces: F[3] }).state;
    expect(legalMoves(s).filter((m) => m.enter).map((m) => [m.value, m.to])).toEqual([[5, 0]]);
    s = applyAction(s, { type: 'move', tokenId: '0-0', value: 5 }).state;
    expect(s.tokens.find((t) => t.id === '0-0')!.step).toBe(0);
    for (const v of [2, 3, 4, 6, 12]) expect(targetStep(game(), game().tokens[0], v)).toBeNull();
  });
  it('rejects out-of-phase and illegal actions, and seq increments', () => {
    const s0 = game();
    expect(() => applyAction(s0, { type: 'move', tokenId: '0-0', value: 1 })).toThrow();
    const s1 = applyAction(s0, { type: 'throw', faces: F[2] }).state;
    expect(s1.seq).toBe(1);
    const s2 = applyAction(applyAction(s1, { type: 'throw', faces: F[1] }).state, { type: 'throw', faces: F[2] }).state;
    expect(() => applyAction(s2, { type: 'move', tokenId: '1-0', value: 4 })).toThrow();
    expect(() => applyAction(s2, { type: 'throw', faces: F[2] })).toThrow();
  });
});

describe('capturing and safe squares', () => {
  function placed(steps: Record<string, number>, rules = {}): GameState {
    const s = game(2, rules);
    for (const t of s.tokens) if (t.id in steps) t.step = steps[t.id];
    return s;
  }
  it('landing on an opponent on a plain square cuts it home and opens the gate', () => {
    // seat1 (side 2, top) step 2 = cell (0,1). seat0 step 15 = (0,1)? find it.
    const target = cellOf(2, 2);
    const s0step = PATHS[0].findIndex((c) => c[0] === target[0] && c[1] === target[1]);
    let s = placed({ '0-0': s0step - 3, '1-0': 2 });
    s = applyAction(s, { type: 'throw', faces: F[3] }).state;
    const mv = isLegal(s, '0-0', 3)!;
    expect(mv.capture).toEqual(['1-0']);
    s = applyAction(s, { type: 'move', tokenId: '0-0', value: 3 }).state;
    expect(s.tokens.find((t) => t.id === '1-0')!.step).toBe(-1);
    expect(s.players[0].hasCaptured).toBe(true);
  });
  it('tokens on safe squares cannot be cut and can share', () => {
    // opponent on our 2nd-ring safe corner? use outer home of side 1 (3,6) = seat0 step 6
    const s = game(2);
    const home1 = cellOf(1, 0);
    const step = PATHS[0].findIndex((c) => key(c) === key(home1));
    for (const t of s.tokens) { if (t.id === '0-0') t.step = step - 2; if (t.id === '1-0') t.step = PATHS[2].findIndex((c) => key(c) === key(home1)); }
    const after = applyAction(s, { type: 'throw', faces: F[2] }).state;
    expect(isLegal(after, '0-0', 2)!.capture).toEqual([]);
  });
  it('own tokens may not stack on a plain square by default', () => {
    let s = placed({ '0-0': 3, '0-1': 1 });
    s = applyAction(s, { type: 'throw', faces: F[2] }).state;
    expect(isLegal(s, '0-1', 2)).toBeNull();
  });
});

describe('inner gate and finishing', () => {
  it('before cutting, a token keeps circling the outer ring', () => {
    const s = game();
    s.tokens[0].step = 22;
    const t = applyAction(s, { type: 'throw', faces: F[4] }).state;
    expect(isLegal(t, '0-0', 4)!.to).toBe(2);
  });
  it('no board or old setting lets an uncut player inside, whatever the throw', () => {
    for (const board of ['square', 'plus', 'hex'] as const) {
      const outer = GEOMETRY[board].outerLen;
      const s = game(2, { board, captureBeforeInner: false });
      for (let from = 0; from < outer; from++) for (const v of [1, 2, 3, 4, 5, 6, 12]) {
        s.tokens[0].step = from;
        expect(targetStep(s, s.tokens[0], v)!).toBeLessThan(outer);
      }
    }
  });
  it('after cutting it goes inside; block variant stops at gate', () => {
    const s = game();
    s.tokens[0].step = 22;
    s.players[0].hasCaptured = true;
    expect(isLegal(applyAction(s, { type: 'throw', faces: F[4] }).state, '0-0', 4)!.to).toBe(26);
    const b = game(2, { innerGate: 'block' });
    b.tokens[0].step = 22;
    expect(applyAction(b, { type: 'throw', faces: F[4] }).state.turn.seat).toBe(1); // no move → passes
  });
  it('needs the exact throw to reach the centre; all home wins', () => {
    const s = game(2, { tokensPerPlayer: 1 });
    s.tokens[0].step = 45;
    s.players[0].hasCaptured = true;
    const over = applyAction(s, { type: 'throw', faces: F[4] }).state;
    expect(over.turn.seat).toBe(1);
    const t = applyAction(s, { type: 'throw', faces: F[3] }).state;
    const r = applyAction(t, { type: 'move', tokenId: '0-0', value: 3 });
    expect(r.state.status).toBe('finished');
    expect(r.state.result!.ranking[0]).toBe(0);
  });
});

describe('saa boo three', () => {
  it('produces a full, deterministic ordering', () => {
    const a = saaBooThree([0, 1, 2, 3], seededRandom(7));
    const b = saaBooThree([0, 1, 2, 3], seededRandom(7));
    expect(a).toEqual(b);
    expect([...a.order].sort()).toEqual([0, 1, 2, 3]);
  });
});

describe('full bot matches', () => {
  it('four bots of every level finish legal games', () => {
    for (const seed of [1, 2, 3]) {
      const rand = seededRandom(seed);
      let s = createGame({
        players: (['beginner', 'medium', 'hard', 'expert'] as const).map((lv, i) => ({ id: `b${i}`, name: lv, kind: 'bot', botLevel: lv })),
        rules: { maxTurns: 2000 },
        rand,
      });
      let guard = 0;
      while (s.status === 'playing' && guard++ < 20000) {
        if (s.turn.phase === 'throw') s = applyAction(s, { type: 'throw', faces: randomFaces(rand) }).state;
        else {
          const m = chooseMove(s, s.players[s.turn.seat].botLevel!, rand)!;
          expect(isLegal(s, m.tokenId, m.value)).not.toBeNull();
          s = applyAction(s, { type: 'move', tokenId: m.tokenId, value: m.value }).state;
        }
      }
      expect(s.status).toBe('finished');
    }
  }, 60000);

  it('expert beats beginner most of the time', () => {
    let wins = 0;
    for (let seed = 10; seed < 30; seed++) {
      const rand = seededRandom(seed);
      let s = createGame({ players: [{ id: 'e', name: 'E', kind: 'bot', botLevel: 'expert' }, { id: 'b', name: 'B', kind: 'bot', botLevel: 'beginner' }], rules: { maxTurns: 1500 }, rand });
      while (s.status === 'playing') {
        if (s.turn.phase === 'throw') s = applyAction(s, { type: 'throw', faces: randomFaces(rand) }).state;
        else { const m = chooseMove(s, s.players[s.turn.seat].botLevel!, rand)!; s = applyAction(s, { type: 'move', tokenId: m.tokenId, value: m.value }).state; }
      }
      if (s.result!.ranking[0] === 0) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(13);
  }, 60000);

  it('same state gives same legal moves and hash after JSON round-trip (client/server parity)', () => {
    let s = game(4);
    s = applyAction(s, { type: 'throw', faces: F[1] }).state;
    s = applyAction(s, { type: 'throw', faces: F[2] }).state;
    const copy = JSON.parse(JSON.stringify(s));
    expect(legalMoves(copy)).toEqual(legalMoves(s));
    expect(stateHash(copy)).toBe(stateHash(s));
  });
});

describe('plus board', () => {
  it('has a 49-step route per side that never repeats a square and ends at the centre', async () => {
    const { GEOMETRY } = await import('./board.js');
    const g = GEOMETRY.plus;
    for (const path of g.paths) {
      expect(path.length).toBe(49);
      expect(new Set(path.map(([r, c]) => r * 32 + c)).size).toBe(49);
      expect(path[48]).toEqual(g.center);
      // every step but the last moves to a neighbouring square (diagonals allowed at the arm corners)
      for (let i = 1; i < 48; i++) {
        const [a, b] = path[i - 1], [c, d] = path[i];
        expect(Math.max(Math.abs(a - c), Math.abs(b - d))).toBe(1);
      }
    }
    // all four sides share the same outer track
    const ring = (s: number) => new Set(g.paths[s].slice(0, g.outerLen).map(([r, c]) => r * 32 + c));
    expect([...ring(1)].every((k) => ring(0).has(k))).toBe(true);
  });

  it('bots play full games to a winner on the plus board', () => {
    for (const seed of [1, 2, 3]) {
      const rand = seededRandom(seed);
      let s = createGame({
        players: (['medium', 'hard', 'expert'] as const).map((lv, i) => ({ id: `b${i}`, name: lv, kind: 'bot', botLevel: lv })),
        rules: { board: 'plus', maxTurns: 3000 },
        rand,
      });
      expect(s.rules.safeSquares).toContainEqual([12, 6]);
      let guard = 0;
      while (s.status === 'playing' && guard++ < 30000) {
        if (s.turn.phase === 'throw') s = applyAction(s, { type: 'throw', faces: randomFaces(rand) }).state;
        else {
          const m = chooseMove(s, s.players[s.turn.seat].botLevel!, rand)!;
          expect(isLegal(s, m.tokenId, m.value)).not.toBeNull();
          s = applyAction(s, { type: 'move', tokenId: m.tokenId, value: m.value }).state;
        }
      }
      expect(s.status).toBe('finished');
      expect(s.result?.draw).toBe(false);
    }
  }, 60000);
});
