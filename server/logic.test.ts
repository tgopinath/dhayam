import { describe, expect, it } from 'vitest';
import {
  BOT_FILL_MS, createRoom, friendRequest, friendRespond, join, leave, matchMaybe, parseState, profile, queueJoin, roomAction,
  type Ctx, type FriendDoc, type HistoryDoc, type QueueDoc, type Repo, type RoomDoc, type UserDoc,
} from './logic';
import { legalMoves } from '../src/engine';
import { eloChanges } from './rating';

/** In-memory stand-in for Firestore; each `run` behaves like one committed transaction. */
class MemRepo implements Repo {
  users = new Map<string, UserDoc>();
  rooms = new Map<string, RoomDoc>();
  queues = new Map<number, QueueDoc>();
  friends = new Map<string, FriendDoc>();
  moves = new Map<string, unknown[]>();
  games = new Map<string, any>();
  history = new Map<string, HistoryDoc[]>();
  invites: any[] = [];
  private c = <T>(x: T): T => (x == null ? (null as T) : structuredClone(x));
  getUser = async (uid: string) => this.c(this.users.get(uid) ?? null);
  setUser = (u: UserDoc) => void this.users.set(u.uid, this.c(u));
  getRoom = async (code: string) => this.c(this.rooms.get(code) ?? null);
  setRoom = (r: RoomDoc) => void this.rooms.set(r.code, this.c(r));
  getQueue = async (size: number) => this.c(this.queues.get(size) ?? { entries: [] });
  setQueue = (size: number, q: QueueDoc) => void this.queues.set(size, this.c(q));
  getFriend = async (a: string, b: string) => this.c(this.friends.get(`${a}/${b}`) ?? null);
  setFriend = (a: string, b: string, f: FriendDoc | null) => void (f ? this.friends.set(`${a}/${b}`, f) : this.friends.delete(`${a}/${b}`));
  addMove = (g: string, seq: number, d: unknown) => {
    const list = this.moves.get(g) ?? [];
    if ((list as any[]).some((m: any) => m.seq === seq)) throw new Error('duplicate move seq');
    list.push({ seq, ...(d as any) });
    this.moves.set(g, list);
  };
  setGame = (g: string, d: unknown) => void this.games.set(g, { ...(this.games.get(g) ?? {}), ...(d as any) });
  addHistory = (uid: string, h: HistoryDoc) => void this.history.set(uid, [h, ...(this.history.get(uid) ?? [])]);
  addInvite = (i: any) => void this.invites.push(i);
  clubs = new Map<string, { name: string; members: Set<string> }>();
  clubMembership = async (clubId: string, uid: string) => {
    const c = this.clubs.get(clubId);
    return c && c.members.has(uid) ? { clubName: c.name } : null;
  };
}

let clock = 1_700_000_000_000;
const ctxFor = (repo: MemRepo, uid: string): Ctx => ({ repo, uid, isAnonymous: true, now: (clock += 10), botDelayScale: 0 });

async function player(repo: MemRepo, uid: string, name: string) {
  await profile(ctxFor(repo, uid), { name });
  return {
    uid,
    do: (action: string, body: any = {}) => roomAction(ctxFor(repo, uid), action, body),
    expectErr: async (action: string, body: any, code: string) => {
      await expect(roomAction(ctxFor(repo, uid), action, body)).rejects.toMatchObject({ code });
    },
  };
}

/** Plays every turn (humans by first legal move, bots via tick) until the game ends. */
async function playOut(repo: MemRepo, code: string, uids: string[]) {
  for (let i = 0; i < 30000; i++) {
    const r = repo.rooms.get(code)!;
    if (r.status !== 'playing') return r;
    const st = parseState(r)!;
    const seat = r.seats[r.game!.roomSeats[st.turn.seat]];
    const uid = seat.kind === 'human' && !seat.autoplay ? seat.userId : null;
    if (uid && uids.includes(uid)) {
      if (st.turn.phase === 'throw') await roomAction(ctxFor(repo, uid), 'throw', { seq: st.seq });
      else {
        const m = legalMoves(st)[0];
        await roomAction(ctxFor(repo, uid), 'move', { seq: st.seq, tokenId: m.tokenId, value: m.value });
      }
    } else {
      clock = Math.max(clock, r.nextAutoAt ?? clock) + 1;
      await roomAction(ctxFor(repo, uids[0]), 'tick', { code });
    }
  }
  throw new Error('game did not finish');
}

describe('rooms on Firestore logic', () => {
  it('creates a 6-character room, joins, blocks taken seats, host-only controls, kick bans', async () => {
    const repo = new MemRepo();
    const a = await player(repo, 'ua', 'Asha');
    const b = await player(repo, 'ub', 'Bala');
    const { code } = await createRoom(ctxFor(repo, 'ua'), { settings: { maxPlayers: 3 } });
    expect(code).toMatch(/^[A-Z2-9]{6}$/);
    await join(ctxFor(repo, 'ub'), code);
    expect(repo.rooms.get(code)!.memberIds).toEqual(['ua', 'ub']);
    expect(repo.users.get('ub')!.room).toBe(code);
    await b.expectErr('seat', { seat: 0 }, 'seat');
    await b.do('seat', { seat: 2 });
    expect(repo.rooms.get(code)!.seats[2]).toMatchObject({ userId: 'ub' });
    await b.expectErr('addBot', { seat: 1, level: 'easy' }, 'host');
    await expect(join(ctxFor(repo, 'ub'), 'ZZZZZZ')).rejects.toMatchObject({ code: 'notfound' });
    await a.do('kick', { userId: 'ub' });
    expect(repo.users.get('ub')!.room).toBeNull();
    await expect(join(ctxFor(repo, 'ub'), code)).rejects.toMatchObject({ code: 'banned' });
    // non-members cannot act on the room
    await expect(roomAction(ctxFor(repo, 'ub'), 'start', { code })).rejects.toMatchObject({ code: 'noroom' });
  });

  it('plays a full 2 humans + bot game, rejecting stale, out-of-turn and duplicate actions; saves results', async () => {
    const repo = new MemRepo();
    const a = await player(repo, 'ua', 'Devi');
    const b = await player(repo, 'ub', 'Elan');
    const { code } = await createRoom(ctxFor(repo, 'ua'), { settings: { maxPlayers: 4, turnSeconds: 0, rules: { tokensPerPlayer: 2, turnOrder: 'seat' } } });
    await join(ctxFor(repo, 'ub'), code);
    await a.do('addBot', { seat: 2, level: 'medium' });
    await a.expectErr('start', {}, 'ready');
    await b.do('ready', { ready: true });
    await a.do('start');
    const r = repo.rooms.get(code)!;
    expect(r.status).toBe('playing');
    const st = parseState(r)!;
    expect(st.turn.seat).toBe(0);
    await b.expectErr('throw', { seq: st.seq }, 'turn');
    await a.expectErr('throw', { seq: st.seq + 5 }, 'stale');
    // the same request twice (double tap / replay): second one is stale
    await a.do('throw', { seq: st.seq });
    await a.expectErr('throw', { seq: st.seq }, 'stale');
    const done = await playOut(repo, code, ['ua', 'ub']);
    expect(done.status).toBe('finished');
    expect(done.result!.rated).toBe('pvp');
    expect(done.result!.ranking.length).toBe(3);
    const ch = done.result!.changes;
    expect(ch.find((c) => c.userId === 'ua')!.ratingChange + ch.find((c) => c.userId === 'ub')!.ratingChange).toBe(0);
    expect(repo.history.get('ua')![0].gameId).toBe(done.result!.gameId);
    expect(repo.users.get('ua')!.gamesPlayed).toBe(1);
    expect((repo.moves.get(done.result!.gameId) ?? []).length).toBeGreaterThan(5);
    expect(repo.games.get(done.result!.gameId).status).toBe('finished');
  });

  it('bots act only when due; a vs-bots room is rated against bot ratings', async () => {
    const repo = new MemRepo();
    await player(repo, 'ua', 'Fathima');
    const { code } = await createRoom(ctxFor(repo, 'ua'), { mode: 'bots', settings: { maxPlayers: 2, turnSeconds: 0, rules: { tokensPerPlayer: 2, captureBeforeInner: false } }, bots: [{ seat: 1, level: 'expert' }], autoStart: true });
    const r0 = repo.rooms.get(code)!;
    expect(r0.status).toBe('playing');
    // a tick before nextAutoAt changes nothing
    if (r0.nextAutoAt) {
      const seq0 = parseState(r0)!.seq;
      const early: Ctx = { ...ctxFor(repo, 'ua'), now: r0.nextAutoAt - 50_000 };
      await roomAction(early, 'tick', { code });
      expect(parseState(repo.rooms.get(code)!)!.seq).toBe(seq0);
    }
    const done = await playOut(repo, code, ['ua']);
    expect(done.result!.rated).toBe('bot');
    expect(repo.users.get('ua')!.rating).toBe(1200); // people rating untouched
  });

  it('a player who leaves mid-game gets a loss, the game becomes unrated, and an empty room closes', async () => {
    const repo = new MemRepo();
    await player(repo, 'ua', 'Lakshmi');
    const { code } = await createRoom(ctxFor(repo, 'ua'), { mode: 'bots', settings: { maxPlayers: 2, turnSeconds: 0 }, bots: [{ seat: 1, level: 'easy' }], autoStart: true });
    await leave(ctxFor(repo, 'ua'));
    const r = repo.rooms.get(code)!;
    expect(r.status).toBe('closed');
    expect(repo.history.get('ua')![0]).toMatchObject({ result: 'abandoned', rated: 'none', ratingChange: 0 });
    expect(repo.users.get('ua')!.losses).toBe(1);
  });

  it('turn timer auto-plays a human, and an away player is put on auto-play after the reconnect window', async () => {
    const repo = new MemRepo();
    const a = await player(repo, 'ua', 'Mani');
    const b = await player(repo, 'ub', 'Nila');
    const { code } = await createRoom(ctxFor(repo, 'ua'), { settings: { maxPlayers: 2, turnSeconds: 20, reconnectSeconds: 60, rules: { turnOrder: 'seat' } } });
    await join(ctxFor(repo, 'ub'), code);
    await b.do('ready', { ready: true });
    await a.do('start');
    let r = repo.rooms.get(code)!;
    const seq = parseState(r)!.seq;
    expect(r.turnDeadline).not.toBeNull();
    clock = r.nextAutoAt! + 5;
    await b.do('tick'); // b's app nudges the clock after a's deadline passes
    r = repo.rooms.get(code)!;
    expect(parseState(r)!.seq).toBe(seq + 1);
    expect((r.seats[0] as any).misses).toBe(1);
    clock += 61_000; // a vanished
    await b.do('tick');
    expect((repo.rooms.get(code)!.seats[0] as any).autoplay).toBe(true);
  });

  it('quick match pairs two players, and fills with bots after waiting', async () => {
    const repo = new MemRepo();
    await player(repo, 'ua', 'Gokul');
    await player(repo, 'ub', 'Hema');
    expect((await queueJoin(ctxFor(repo, 'ua'), 2, null)).code).toBeNull();
    const m = await queueJoin(ctxFor(repo, 'ub'), 2, null);
    expect(m.code).toMatch(/^[A-Z2-9]{6}$/);
    expect(repo.users.get('ua')!.matchRoom).toBe(m.code);
    expect(repo.rooms.get(m.code!)!.status).toBe('playing');
    await player(repo, 'uc', 'Indu');
    await queueJoin(ctxFor(repo, 'uc'), 3, 'easy');
    expect((await matchMaybe(ctxFor(repo, 'uc'), 3)).code).toBeNull();
    clock += BOT_FILL_MS + 1;
    const f = await matchMaybe(ctxFor(repo, 'uc'), 3);
    expect(repo.rooms.get(f.code!)!.seats.filter((s) => s.kind === 'bot').length).toBe(2);
  });

  it('chat only accepts quick messages/emoji; voice list controls who may signal', async () => {
    const repo = new MemRepo();
    const a = await player(repo, 'ua', 'Jaya');
    const { code } = await createRoom(ctxFor(repo, 'ua'), { settings: { maxPlayers: 2 } });
    await a.expectErr('chat', { text: 'free text' }, 'chat');
    await a.do('chat', { emoji: '🔥' });
    expect(repo.rooms.get(code)!.chat!.emoji).toBe('🔥');
    await a.do('voice', { on: true });
    expect(repo.rooms.get(code)!.voice).toEqual(['ua']);
    await a.do('voice', { on: false });
    expect(repo.rooms.get(code)!.voice).toEqual([]);
  });

  it('friend requests become friendships when accepted (or when both ask)', async () => {
    const repo = new MemRepo();
    await player(repo, 'ua', 'Kavin');
    await player(repo, 'ub', 'Latha');
    expect(await friendRequest(ctxFor(repo, 'ua'), 'ub')).toBe('sent');
    expect(repo.friends.get('ub/ua')!.status).toBe('incoming');
    await friendRespond(ctxFor(repo, 'ub'), 'ua', true);
    expect(repo.friends.get('ua/ub')!.status).toBe('accepted');
    await player(repo, 'uc', 'Mala');
    await friendRequest(ctxFor(repo, 'ua'), 'uc');
    expect(await friendRequest(ctxFor(repo, 'uc'), 'ua')).toBe('accepted');
  });
});

describe('Big table rooms (5–6 seats)', () => {
  it('a 6-seat room uses the Big table board, seats three people + three bots and plays to the end', async () => {
    const repo = new MemRepo();
    const a = await player(repo, 'ua', 'Oviya');
    const b = await player(repo, 'ub', 'Pari');
    const c = await player(repo, 'uc', 'Ravi');
    const { code } = await createRoom(ctxFor(repo, 'ua'), { settings: { maxPlayers: 6, turnSeconds: 0, rules: { board: 'square', tokensPerPlayer: 2, turnOrder: 'seat' } } });
    const r0 = repo.rooms.get(code)!;
    expect(r0.seats.length).toBe(6);
    expect(r0.settings.rules.board).toBe('hex'); // 6 seats force the six-home board
    await join(ctxFor(repo, 'ub'), code);
    await join(ctxFor(repo, 'uc'), code);
    for (const seat of [3, 4, 5]) await a.do('addBot', { seat, level: seat === 5 ? 'expert' : 'medium' });
    await b.do('ready', { ready: true });
    await c.do('ready', { ready: true });
    await a.do('start');
    const st = parseState(repo.rooms.get(code)!)!;
    expect(st.players.length).toBe(6);
    expect(st.rules.board).toBe('hex');
    expect(st.players.map((p) => p.side)).toEqual([0, 1, 2, 3, 4, 5]);
    const done = await playOut(repo, code, ['ua', 'ub', 'uc']);
    expect(done.status).toBe('finished');
    expect(done.result!.ranking.length).toBe(6);
    expect(done.result!.rated).toBe('pvp');
  }, 60000);

  it('5 seats are allowed; 7 are not; shrinking back to 4 seats needs the extra seats free', async () => {
    const repo = new MemRepo();
    const a = await player(repo, 'ua', 'Selvi');
    const { code } = await createRoom(ctxFor(repo, 'ua'), { settings: { maxPlayers: 5 } });
    expect(repo.rooms.get(code)!.seats.length).toBe(5);
    expect(repo.rooms.get(code)!.settings.rules.board).toBe('hex');
    await a.do('addBot', { seat: 4, level: 'easy' });
    await a.expectErr('settings', { settings: { maxPlayers: 4, rules: { board: 'square' } } }, 'seats');
    await a.do('removeBot', { seat: 4 });
    await a.do('settings', { settings: { maxPlayers: 4, rules: { board: 'square' } } });
    expect(repo.rooms.get(code)!.seats.length).toBe(4);
    expect(repo.rooms.get(code)!.settings.rules.board).toBe('square');
    await player(repo, 'ub', 'Uma');
    const { code: c7 } = await createRoom(ctxFor(repo, 'ub'), { settings: { maxPlayers: 7 as any } });
    expect(repo.rooms.get(c7)!.seats.length).toBe(4); // an invalid size falls back to the default
  });

  it('quick match has 5- and 6-player tables that bot-fill on the Big table', async () => {
    const repo = new MemRepo();
    await player(repo, 'ua', 'Tamil');
    await queueJoin(ctxFor(repo, 'ua'), 6, 'medium');
    clock += BOT_FILL_MS + 1;
    const f = await matchMaybe(ctxFor(repo, 'ua'), 6);
    const room = repo.rooms.get(f.code!)!;
    expect(room.seats.filter((s) => s.kind === 'bot').length).toBe(5);
    expect(parseState(room)!.rules.board).toBe('hex');
    await expect(queueJoin(ctxFor(repo, 'ub'), 7, null)).rejects.toMatchObject({ code: 'size' });
  });
});

describe('club tables', () => {
  it('only club members start or join a club table; the finished game doc carries club, winner and playerIds', async () => {
    const repo = new MemRepo();
    repo.clubs.set('club12345', { name: 'Madurai Tigers', members: new Set(['ua', 'ub']) });
    const a = await player(repo, 'ua', 'Kavin');
    const b = await player(repo, 'ub', 'Mala');
    await player(repo, 'uc', 'Outsider');
    await expect(createRoom(ctxFor(repo, 'uc'), { club: 'club12345', settings: { maxPlayers: 3 } })).rejects.toMatchObject({ code: 'club' });
    await expect(createRoom(ctxFor(repo, 'ua'), { club: 'bad/id', settings: { maxPlayers: 3 } })).rejects.toMatchObject({ code: 'club' });
    const { code } = await createRoom(ctxFor(repo, 'ua'), { club: 'club12345', settings: { maxPlayers: 3, privacy: 'public', turnSeconds: 0, rules: { tokensPerPlayer: 2 } } });
    const room = repo.rooms.get(code)!;
    expect(room.club).toBe('club12345');
    expect(room.clubName).toBe('Madurai Tigers');
    expect(room.settings.privacy).toBe('private'); // club tables never show in public rooms
    await expect(join(ctxFor(repo, 'uc'), code)).rejects.toMatchObject({ code: 'club' });
    await join(ctxFor(repo, 'ub'), code);
    await a.do('addBot', { seat: 2, level: 'easy' });
    await b.do('ready', { ready: true });
    await a.do('start');
    const started = repo.games.get(repo.rooms.get(code)!.game!.id);
    expect(started).toMatchObject({ club: 'club12345', playerIds: ['ua', 'ub'], status: 'playing' });
    const done = await playOut(repo, code, ['ua', 'ub']);
    const g = repo.games.get(done.result!.gameId);
    expect(g.status).toBe('finished');
    expect(g.club).toBe('club12345');
    expect(g.playerIds.sort()).toEqual(['ua', 'ub']);
    const winnerSeat = done.result!.ranking[0];
    const st = parseState(done)!;
    expect(g.winner).toBe(st.players[winnerSeat].kind === 'human' ? st.players[winnerSeat].id : null);
    expect(typeof g.completedAt).toBe('number');
  });

  it('ordinary rooms have no club', async () => {
    const repo = new MemRepo();
    await player(repo, 'ua', 'Nila');
    const { code } = await createRoom(ctxFor(repo, 'ua'), { mode: 'bots', settings: { maxPlayers: 2, turnSeconds: 0, rules: { tokensPerPlayer: 2 } }, bots: [{ seat: 1, level: 'beginner' }], autoStart: true });
    expect(repo.rooms.get(code)!.club).toBeNull();
    expect(repo.games.get(repo.rooms.get(code)!.game!.id).club).toBeNull();
  });
});

describe('rating', () => {
  it('pairwise Elo is zero-sum for equal ratings and rewards the winner', () => {
    const ch = eloChanges([1200, 1200, 1200], [1, 0, 2]);
    expect(ch[1]).toBeGreaterThan(0);
    expect(ch[2]).toBeLessThan(0);
    expect(ch.reduce((a, b) => a + b, 0)).toBe(0);
  });
});
