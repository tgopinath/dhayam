import { describe, expect, it } from 'vitest';
import { applyAction, createGame, legalMoves, randomFaces, seededRandom, type GameState } from './index';
import { chooseMove } from '../ai/bot';
import { createTournament, nextMatch, recordWinner, roundName, simulateMatch, type Entrant } from './tournament';
import { LADDERS, SNAKES, createParama, paramaCell, paramaRanking, paramaThrow, type PPlayer } from './paramapadham';
import { GOALS, bump, claim, getProgress, goalsFor, mergeProgress } from '../ui/progress';
import { THEMES, inSeason, themeOpen } from '../ui/store';

const bots = (n: number): Entrant[] => Array.from({ length: n }, (_, i) => ({ name: `B${i}`, avatar: '🤖', kind: 'bot', botLevel: i % 2 ? 'easy' : 'medium' }));

describe('tournament', () => {
  it('builds a full 8-player bracket and plays it to a champion', () => {
    const rand = seededRandom(7);
    let t = createTournament(bots(8), { tokensPerPlayer: 2 }, rand, 1);
    expect(t.matches.length).toBe(7);
    expect(new Set(t.matches.filter((m) => m.round === 0).flatMap((m) => [m.a, m.b])).size).toBe(8);
    expect(roundName(8, 0)).toBe('Quarter-final');
    expect(roundName(8, 2)).toBe('Final');
    let played = 0;
    for (let m = nextMatch(t); m; m = nextMatch(t)) {
      const w = simulateMatch(t, m, rand);
      expect([m.a, m.b]).toContain(w);
      t = recordWinner(t, m.id, w);
      played++;
    }
    expect(played).toBe(7);
    expect(t.champion).not.toBeNull();
    expect(t.matches.find((m) => m.round === 2)!.winner).toBe(t.champion);
  });
  it('ignores a winner who is not in the match and repeated results', () => {
    const t = createTournament(bots(4), {}, seededRandom(1), 1);
    const m = nextMatch(t)!;
    const outsider = [0, 1, 2, 3].find((i) => i !== m.a && i !== m.b)!;
    expect(recordWinner(t, m.id, outsider)).toBe(t);
    const t2 = recordWinner(t, m.id, m.a!);
    expect(recordWinner(t2, m.id, m.b!)).toBe(t2);
    expect(t2.matches.find((x) => x.round === 1)!.a).toBe(m.a);
  });
  it('rejects sizes other than 4 and 8', () => {
    expect(() => createTournament(bots(6), {}, Math.random)).toThrow();
  });
});

describe('save and resume', () => {
  it('a JSON round-tripped game continues to the same end as the original', () => {
    const play = (s: GameState, rand: () => number, steps: number) => {
      for (let i = 0; i < steps && s.status === 'playing'; i++) {
        if (s.turn.phase === 'throw') s = applyAction(s, { type: 'throw', faces: randomFaces(rand) }).state;
        else {
          const m = chooseMove(s, 'medium', rand);
          s = applyAction(s, m ? { type: 'move', tokenId: m.tokenId, value: m.value } : { type: 'pass' }).state;
        }
      }
      return s;
    };
    const players = [0, 1, 2].map((i) => ({ id: `b${i}`, name: `B${i}`, kind: 'bot' as const, botLevel: 'medium' as const }));
    const mid = play(createGame({ players, rules: { board: 'plus' }, rand: seededRandom(3) }), seededRandom(4), 120);
    const restored: GameState = JSON.parse(JSON.stringify(mid));
    expect(legalMoves(restored)).toEqual(legalMoves(mid));
    const a = play(mid, seededRandom(9), 50000);
    const b = play(restored, seededRandom(9), 50000);
    expect(b.status).toBe('finished');
    expect(b.result).toEqual(a.result);
  });
});

describe('paramapadham', () => {
  const pl = (n: number): PPlayer[] => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, avatar: '🙂', color: '#000', kind: 'human' }));
  it('maps squares boustrophedon from the bottom-left', () => {
    expect(paramaCell(1)).toEqual([9, 0]);
    expect(paramaCell(10)).toEqual([9, 9]);
    expect(paramaCell(11)).toEqual([8, 9]);
    expect(paramaCell(100)).toEqual([0, 0]);
  });
  it('needs a 1 to come on, gives bonus throws and follows ladders and snakes', () => {
    let s = createParama(pl(2));
    s = paramaThrow(s, [1, 1]); // 2: stays off, turn passes
    expect(s.pos).toEqual([0, 0]);
    expect(s.turn).toBe(1);
    s = paramaThrow(s, [0, 1]); // 1: enters, bonus throw
    expect(s.pos[1]).toBe(1);
    expect(s.turn).toBe(1);
    s = paramaThrow(s, [1, 2]); // 3 → square 4 = ladder to 14
    expect(s.pos[1]).toBe(LADDERS.find((l) => l.from === 4)!.to);
    expect(s.events.some((e) => e.kind === 'ladder')).toBe(true);
    s = { ...s, pos: [13, 0], turn: 0 };
    s = paramaThrow(s, [2, 2]); // 4 → 17 = snake
    expect(s.pos[0]).toBe(SNAKES.find((x) => x.from === 17)!.to);
  });
  it('needs the exact number for 100 and ends there', () => {
    let s = { ...createParama(pl(2)), pos: [97, 5], turn: 0 };
    s = paramaThrow(s, [2, 2]); // 4 overshoots
    expect(s.pos[0]).toBe(97);
    s = { ...s, turn: 0 };
    s = paramaThrow(s, [1, 2]); // 3 → 100
    expect(s.status).toBe('finished');
    expect(s.winner).toBe(0);
    expect(paramaRanking(s)[0]).toBe(0);
    expect(paramaThrow(s, [1, 1])).toBe(s);
  });
  it('ladders go up, snakes go down, and none share a square', () => {
    for (const l of LADDERS) expect(l.to).toBeGreaterThan(l.from);
    for (const x of SNAKES) expect(x.to).toBeLessThan(x.from);
    const ends = [...LADDERS, ...SNAKES].flatMap((x) => [x.from]);
    expect(new Set(ends).size).toBe(ends.length);
  });
  it('a random game always finishes', () => {
    const rand = seededRandom(11);
    let s = createParama(pl(4));
    for (let i = 0; i < 20000 && s.status === 'playing'; i++) s = paramaThrow(s, randomFaces(rand));
    expect(s.status).toBe('finished');
  });
});

describe('daily goals and themes', () => {
  it('gives three distinct goals per day, stable for the date', () => {
    for (const d of ['2026-12-15', '2027-01-14', '2027-11-08']) {
      const g = goalsFor(d);
      expect(g.length).toBe(3);
      expect(new Set(g).size).toBe(3);
      expect(['win1', 'play2']).toContain(g[0]);
      expect(goalsFor(d)).toEqual(g);
    }
  });
  it('claims only finished goals and unlocks the Pongal board after a full day', () => {
    const p = getProgress();
    const before = p.xp;
    const first = p.goals[0].id;
    expect(claim(first)).toBeNull();
    for (const g of p.goals) bump(g.id, GOALS[g.id].target);
    const results = getProgress().goals.map((g) => claim(g.id)!);
    expect(results.every(Boolean)).toBe(true);
    expect(results[2].swept).toBe(true);
    expect(results[2].unlocked).toBe('pongal');
    expect(getProgress().xp).toBeGreaterThan(before);
    expect(claim(first)).toBeNull();
    mergeProgress({ xp: 1, unlocks: ['deepavali', 7] });
    expect(getProgress().unlocks).toEqual(['pongal', 'deepavali']);
    expect(getProgress().xp).toBeGreaterThan(1);
  });
  it('festival boards are free in season and otherwise need a level or reward', () => {
    expect(inSeason(THEMES.pongal, new Date(2027, 0, 14))).toBe(true);
    expect(inSeason(THEMES.pongal, new Date(2027, 2, 14))).toBe(false);
    expect(inSeason(THEMES.deepavali, new Date(2026, 10, 8))).toBe(true);
    expect(themeOpen('deepavali', 1, [], new Date(2027, 5, 1))).toBe(false);
    expect(themeOpen('deepavali', 1, ['deepavali'], new Date(2027, 5, 1))).toBe(true);
    expect(themeOpen('deepavali', 5, [], new Date(2027, 5, 1))).toBe(true);
    expect(themeOpen('rosewood', 1, [])).toBe(true);
  });
});
