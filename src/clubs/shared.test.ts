import { describe, expect, it } from 'vitest';
import { BLOCKED, REACTIONS, STR, boardFromGames, clubWeek, generateNames, nameProblem, rankClubs, weekStartMs } from './shared';

describe('club helpers', () => {
  it('validates names: length, characters, spaces, block list; Tamil allowed', () => {
    expect(nameProblem('Madurai Tigers')).toBeNull();
    expect(nameProblem('மதுரை புலிகள்')).toBeNull();
    expect(nameProblem('ab')).toBe('length');
    expect(nameProblem('x'.repeat(25))).toBe('length');
    expect(nameProblem('Club!')).toBe('chars');
    expect(nameProblem(' Lead')).toBe('chars');
    expect(nameProblem('Two  spaces')).toBe('spaces');
    expect(nameProblem('Fu ck Club')).toBe('blocked');
    expect(nameProblem('Official Club')).toBe('blocked');
    expect(nameProblem('Kooth i Gang')).toBe('blocked');
    expect(BLOCKED.every((w) => w === w.toLowerCase())).toBe(true);
  });

  it('generated names are always valid, in English and Tamil', () => {
    let seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const lang of ['en', 'ta'] as const) {
      const names = generateNames(8, lang, rand);
      expect(names.length).toBe(8);
      for (const n of names) expect(nameProblem(n)).toBeNull();
    }
  });

  it('weeks start on Monday 00:00 UTC', () => {
    const mon = Date.UTC(2026, 11, 28); // Monday 28 Dec 2026
    expect(clubWeek(mon)).toBe(clubWeek(mon + 6 * 86_400_000 + 86_399_000));
    expect(clubWeek(mon - 1)).toBe(clubWeek(mon) - 1);
    expect(weekStartMs(clubWeek(mon))).toBe(mon);
  });

  it('builds the club leaderboard from finished game records (bots and non-members left out)', () => {
    const p = (id: string, kind = 'human') => ({ id, name: id.toUpperCase(), kind });
    const games = [
      { gameId: 'g1', winner: 'a', players: [p('a'), p('b'), p('bot:2', 'bot')], playerIds: ['a', 'b'], completedAt: 1, week: 1 },
      { gameId: 'g2', winner: 'b', players: [p('a'), p('b')], playerIds: ['a', 'b'], completedAt: 2, week: 1 },
      { gameId: 'g3', winner: 'b', players: [p('b'), p('x')], playerIds: ['b', 'x'], completedAt: 3, week: 1 },
      { gameId: 'g4', winner: null, players: [p('a'), p('bot:1', 'bot')], playerIds: ['a'], completedAt: 4, week: 1 },
    ];
    const rows = boardFromGames(games, new Set(['a', 'b']));
    expect(rows.map((r) => [r.id, r.wins, r.games])).toEqual([['b', 2, 3], ['a', 1, 3]]);
  });

  it('ranks clubs by this week only', () => {
    const r = rankClubs([{ id: 1, week: { key: 5, games: 2 } }, { id: 2, week: { key: 4, games: 9 } }, { id: 3, week: { key: 5, games: 7 } }, { id: 4, week: { key: 5, games: 0 } }], 5);
    expect(r.map((c) => c.id)).toEqual([3, 1]);
  });

  it('every string and reaction exists in both languages', () => {
    for (const v of Object.values(STR)) expect(v.en && v.ta).toBeTruthy();
    for (const r of REACTIONS) expect(r.en && r.ta).toBeTruthy();
  });
});
