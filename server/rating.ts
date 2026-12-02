/** Multi-player Elo: every pair of players is a mini-match decided by finishing order. */
import type { BotLevel } from '../src/engine/index.js';

export const BOT_ELO: Record<BotLevel, number> = { beginner: 800, easy: 1000, medium: 1200, hard: 1400, expert: 1600 };

export function eloChanges(ratings: number[], ranking: number[], k = 32): number[] {
  const n = ratings.length;
  const place = new Map(ranking.map((seat, i) => [seat, i]));
  return ratings.map((ri, i) => {
    let sum = 0;
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const s = place.get(i)! < place.get(j)! ? 1 : 0;
      const e = 1 / (1 + 10 ** ((ratings[j] - ri) / 400));
      sum += s - e;
    }
    return Math.round((k / (n - 1)) * sum);
  });
}
