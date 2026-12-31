/**
 * Server-authoritative Dhayam logic, written against a tiny storage interface (`Repo`) so it runs
 * inside a Firestore transaction in production (api/game.ts) and against an in-memory store in tests.
 *
 * The server generates every throw, validates every action with the shared engine, uses `seq` to
 * reject replayed/duplicate actions, and is the only writer of rooms, results and ratings.
 * Bots and turn timers advance on `tick`, which any room member's app calls when `nextAutoAt` passes;
 * the transaction guarantees only one step happens per due time.
 */
import { randomInt } from 'node:crypto';
import {
  EngineError, applyAction, createGame, maxPlayersFor, randomFaces, type Action, type BotLevel, type GameEvent, type GameState, type PlayerInit,
} from '../src/engine/index.js';
import { BOT_AVATARS, BOT_NAMES, chooseMove, thinkingDelay } from '../src/ai/bot.js';
import { DEFAULT_ROOM_SETTINGS, EMOJIS, QUICK_CHAT, levelForXp, type PublicUser, type ResultSummary, type RoomSettings, type TableSize } from '../src/net/protocol.js';
import { BOT_ELO, eloChanges } from './rating.js';

// ───────────────────────── documents ─────────────────────────

export interface Period { key: string; pvpWins: number; pvpGain: number; botWins: number; botGain: number }

export interface UserDoc {
  uid: string;
  username: string;
  usernameLower: string;
  avatar: string;
  isGuest: boolean;
  rating: number;
  highestRating: number;
  botRating: number;
  xp: number;
  gamesPlayed: number;
  wins: number;
  losses: number;
  currentStreak: number;
  bestStreak: number;
  botWins: number;
  pvpWins: number;
  achievements: string[];
  modes: Record<string, number>;
  week: Period;
  month: Period;
  room: string | null; // current room code
  matchRoom: string | null; // set when quick match finds a game
  createdAt: number;
  lastSeen: number;
}

export type Seat =
  | { kind: 'empty' }
  | { kind: 'human'; userId: string; name: string; avatar: string; ready: boolean; autoplay: boolean; misses: number }
  | { kind: 'bot'; level: BotLevel; name: string; avatar: string };

export interface LiveGame {
  id: string;
  stateJson: string; // GameState as JSON (Firestore can't store nested arrays)
  eventsJson: string; // events of the last applied action, for animation/sound
  roomSeats: number[];
  lost: number[];
  leavers: string[];
  replaced: Record<string, string>; // game seat → replaced user id
  rated: 'none' | 'pvp' | 'bot';
}

export interface ChatMsg { id: string; from: string; name: string; text: string | null; emoji: string | null; at: number }

export interface RoomDoc {
  code: string;
  hostId: string;
  mode: 'friends' | 'bots' | 'quick';
  status: 'lobby' | 'playing' | 'finished' | 'closed';
  settings: RoomSettings;
  seats: Seat[];
  memberIds: string[]; // humans seated (for security rules)
  banned: string[];
  voice: string[];
  rematch: string[];
  seen: Record<string, number>; // uid → last heartbeat
  game: LiveGame | null;
  result: ResultSummary | null;
  chat: ChatMsg | null;
  nextAutoAt: number | null;
  turnDeadline: number | null;
  createdAt: number;
  updatedAt: number;
  /** club id when the table was started from a club (only club members may join), else null/absent */
  club?: string | null;
  clubName?: string | null;
}

export interface QueueDoc { entries: { uid: string; botFill: BotLevel | null; since: number }[] }
export interface FriendDoc { status: 'accepted' | 'incoming' | 'outgoing'; at: number }
export interface HistoryDoc {
  gameId: string; result: 'win' | 'loss' | 'draw' | 'abandoned'; placement: number; mode: string; rated: string;
  ratingChange: number; captures: number; opponents: { userId: string | null; name: string; avatar: string; kind: string; botLevel: string | null }[]; createdAt: number;
}
export interface InviteDoc { from: string; fromName: string; fromAvatar: string; to: string; code: string; at: number }

export interface Repo {
  getUser(uid: string): Promise<UserDoc | null>;
  setUser(u: UserDoc): void;
  getRoom(code: string): Promise<RoomDoc | null>;
  setRoom(r: RoomDoc): void;
  getQueue(size: number): Promise<QueueDoc>;
  setQueue(size: number, q: QueueDoc): void;
  getFriend(uid: string, other: string): Promise<FriendDoc | null>;
  setFriend(uid: string, other: string, f: FriendDoc | null): void;
  addMove(gameId: string, seq: number, data: unknown): void;
  setGame(gameId: string, data: unknown): void;
  addHistory(uid: string, h: HistoryDoc): void;
  addInvite(inv: InviteDoc): void;
  /** Club membership (dhayam_clubs/{clubId}/members/{uid}); returns the club's name, or null if not a member. */
  clubMembership(clubId: string, uid: string): Promise<{ clubName: string } | null>;
}

export class GameError extends Error {
  constructor(public code: string, message: string, public status = 400) {
    super(message);
  }
}

export const ONLINE_MS = 45_000;
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const secureRand = () => randomInt(0, 2 ** 32) / 2 ** 32;
export const BOT_FILL_MS = 20_000;
export const AVATARS = ['🙂', '😎', '🦚', '🐘', '🐅', '🪷', '🥥', '🐓', '🦜', '🌾', '🌺', '🪔', '🎯', '👑', '🐒', '🐟'];

export interface Ctx {
  repo: Repo;
  uid: string;
  isAnonymous: boolean;
  now: number;
  /** test hook: scale bot thinking delays */
  botDelayScale?: number;
}

// ───────────────────────── helpers ─────────────────────────

const BAD_WORDS = /(fuck|shit|bitch|cunt|nigg|rape)/i;
export function cleanName(raw: unknown, fallback = 'Player'): string {
  const name = String(raw ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 24);
  if (name.length < 2 || BAD_WORDS.test(name)) return fallback;
  return name;
}
const cleanAvatar = (a: unknown, fallback: string) => (AVATARS.includes(String(a)) ? String(a) : fallback);

export function weekKey(ms: number) {
  const d = new Date(ms);
  const day = (d.getUTCDay() + 6) % 7; // Monday = 0
  const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day));
  return monday.toISOString().slice(0, 10);
}
export const monthKey = (ms: number) => new Date(ms).toISOString().slice(0, 7);
const emptyPeriod = (key: string): Period => ({ key, pvpWins: 0, pvpGain: 0, botWins: 0, botGain: 0 });

export function toPublicUser(u: UserDoc): PublicUser {
  return {
    id: u.uid, username: u.username, avatar: u.avatar, isGuest: u.isGuest, rating: u.rating, highestRating: u.highestRating, botRating: u.botRating,
    xp: u.xp, level: levelForXp(u.xp), gamesPlayed: u.gamesPlayed, wins: u.wins, losses: u.losses, currentStreak: u.currentStreak, bestStreak: u.bestStreak,
    createdAt: new Date(u.createdAt).toISOString(),
  };
}

export function parseState(r: RoomDoc): GameState | null {
  return r.game ? (JSON.parse(r.game.stateJson) as GameState) : null;
}

async function me(ctx: Ctx): Promise<UserDoc> {
  const u = await ctx.repo.getUser(ctx.uid);
  if (!u) throw new GameError('profile', 'Create your profile first');
  return u;
}

async function myRoom(ctx: Ctx, code?: unknown): Promise<RoomDoc> {
  const u = await me(ctx);
  const c = String(code ?? u.room ?? '').toUpperCase();
  const r = c ? await ctx.repo.getRoom(c) : null;
  if (!r || r.status === 'closed' || !r.memberIds.includes(ctx.uid)) throw new GameError('noroom', 'You are not in a room');
  return r;
}

function asHost(ctx: Ctx, r: RoomDoc) {
  if (r.hostId !== ctx.uid) throw new GameError('host', 'Only the host can do that');
}

function touch(ctx: Ctx, r: RoomDoc) {
  r.memberIds = r.seats.filter((s) => s.kind === 'human').map((s) => (s as any).userId);
  r.updatedAt = ctx.now;
  ctx.repo.setRoom(r);
}

const humanSeat = (r: RoomDoc, uid: string) => r.seats.findIndex((s) => s.kind === 'human' && s.userId === uid);
const isConnected = (r: RoomDoc, uid: string, now: number) => now - (r.seen[uid] ?? 0) < 30_000;

export function sanitizeSettings(s: any): RoomSettings {
  const maxPlayers = [2, 3, 4, 5, 6].includes(Number(s?.maxPlayers)) ? (Number(s.maxPlayers) as TableSize) : 4;
  const rules: any = {};
  const r = s?.rules ?? {};
  if ([2, 4, 6].includes(r.tokensPerPlayer)) rules.tokensPerPlayer = r.tokensPerPlayer;
  for (const k of ['captureBeforeInner', 'captureBonusThrow', 'allowOwnStacking'] as const) if (typeof r[k] === 'boolean') rules[k] = r[k];
  if (['circle', 'block'].includes(r.innerGate)) rules.innerGate = r.innerGate;
  if (['first', 'all'].includes(r.playUntil)) rules.playUntil = r.playUntil;
  if (['saaBooThree', 'seat'].includes(r.turnOrder)) rules.turnOrder = r.turnOrder;
  if (['square', 'plus', 'hex'].includes(r.board)) rules.board = r.board;
  // Five or six seats only fit the six-home Big table board.
  if (maxPlayers > maxPlayersFor(rules.board)) rules.board = 'hex';
  return {
    maxPlayers,
    privacy: s?.privacy === 'public' ? 'public' : 'private',
    turnSeconds: [0, 15, 20, 25, 30, 45, 60].includes(Number(s?.turnSeconds)) ? Number(s.turnSeconds) : 30,
    reconnectSeconds: Math.max(15, Math.min(300, Number(s?.reconnectSeconds) || 60)),
    allowBotReplace: s?.allowBotReplace !== false,
    rules,
  };
}

function botSeat(r: RoomDoc, level: BotLevel): Seat {
  if (!['beginner', 'easy', 'medium', 'hard', 'expert'].includes(level)) throw new GameError('level', 'Unknown bot level');
  const used = new Set(r.seats.map((s) => (s.kind === 'empty' ? '' : s.name)));
  const name = BOT_NAMES.find((n) => !used.has(n)) ?? 'Bot';
  return { kind: 'bot', level, name, avatar: BOT_AVATARS[BOT_NAMES.indexOf(name) % BOT_AVATARS.length] ?? '🤖' };
}

const humanOf = (u: UserDoc, ready: boolean): Seat => ({ kind: 'human', userId: u.uid, name: u.username, avatar: u.avatar, ready, autoplay: false, misses: 0 });

// ───────────────────────── profile & friends ─────────────────────────

export async function profile(ctx: Ctx, body: { name?: string; avatar?: string }): Promise<PublicUser> {
  const existing = await ctx.repo.getUser(ctx.uid);
  if (existing) {
    if (body.name !== undefined) {
      existing.username = cleanName(body.name, existing.username);
      existing.usernameLower = existing.username.toLowerCase();
    }
    if (body.avatar !== undefined) existing.avatar = cleanAvatar(body.avatar, existing.avatar);
    existing.isGuest = ctx.isAnonymous;
    existing.lastSeen = ctx.now;
    ctx.repo.setUser(existing);
    return toPublicUser(existing);
  }
  const username = cleanName(body.name, `Guest${randomInt(1000, 9999)}`);
  const u: UserDoc = {
    uid: ctx.uid, username, usernameLower: username.toLowerCase(), avatar: cleanAvatar(body.avatar, AVATARS[randomInt(AVATARS.length)]), isGuest: ctx.isAnonymous,
    rating: 1200, highestRating: 1200, botRating: 1200, xp: 0, gamesPlayed: 0, wins: 0, losses: 0, currentStreak: 0, bestStreak: 0, botWins: 0, pvpWins: 0,
    achievements: [], modes: {}, week: emptyPeriod(weekKey(ctx.now)), month: emptyPeriod(monthKey(ctx.now)), room: null, matchRoom: null, createdAt: ctx.now, lastSeen: ctx.now,
  };
  ctx.repo.setUser(u);
  return toPublicUser(u);
}

export async function friendRequest(ctx: Ctx, other: string): Promise<'sent' | 'accepted' | 'exists'> {
  if (other === ctx.uid) return 'exists';
  if (!(await ctx.repo.getUser(other))) throw new GameError('nouser', 'No such player');
  await me(ctx);
  const mine = await ctx.repo.getFriend(ctx.uid, other);
  if (mine?.status === 'accepted' || mine?.status === 'outgoing') return 'exists';
  if (mine?.status === 'incoming') {
    ctx.repo.setFriend(ctx.uid, other, { status: 'accepted', at: ctx.now });
    ctx.repo.setFriend(other, ctx.uid, { status: 'accepted', at: ctx.now });
    return 'accepted';
  }
  ctx.repo.setFriend(ctx.uid, other, { status: 'outgoing', at: ctx.now });
  ctx.repo.setFriend(other, ctx.uid, { status: 'incoming', at: ctx.now });
  return 'sent';
}

export async function friendRespond(ctx: Ctx, other: string, accept: boolean) {
  const mine = await ctx.repo.getFriend(ctx.uid, other);
  if (mine?.status !== 'incoming') throw new GameError('friend', 'No request from that player');
  ctx.repo.setFriend(ctx.uid, other, accept ? { status: 'accepted', at: ctx.now } : null);
  ctx.repo.setFriend(other, ctx.uid, accept ? { status: 'accepted', at: ctx.now } : null);
}

export async function friendRemove(ctx: Ctx, other: string) {
  ctx.repo.setFriend(ctx.uid, other, null);
  ctx.repo.setFriend(other, ctx.uid, null);
}

export async function invite(ctx: Ctx, to: string) {
  const u = await me(ctx);
  const r = await myRoom(ctx);
  const f = await ctx.repo.getFriend(ctx.uid, to);
  if (f?.status !== 'accepted') throw new GameError('friend', 'You can only invite friends');
  ctx.repo.addInvite({ from: u.uid, fromName: u.username, fromAvatar: u.avatar, to, code: r.code, at: ctx.now });
}

// ───────────────────────── rooms ─────────────────────────

async function newCode(ctx: Ctx): Promise<string> {
  for (let i = 0; i < 12; i++) {
    let code = '';
    for (let j = 0; j < 6; j++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
    const ex = await ctx.repo.getRoom(code);
    if (!ex || ex.status === 'closed') return code;
  }
  throw new GameError('code', 'Could not create a room code', 500);
}

export async function createRoom(ctx: Ctx, body: { settings?: Partial<RoomSettings>; mode?: string; bots?: { seat: number; level: BotLevel }[]; autoStart?: boolean; club?: unknown }) {
  const u = await me(ctx);
  const clubId = body.club == null || body.club === '' ? null : String(body.club);
  let clubName: string | null = null;
  if (clubId !== null) {
    if (!/^[A-Za-z0-9]{8,32}$/.test(clubId)) throw new GameError('club', 'Unknown club');
    const m = await ctx.repo.clubMembership(clubId, u.uid);
    if (!m) throw new GameError('club', 'Only club members can start a club table');
    clubName = m.clubName;
  }
  if (u.room) await leave(ctx);
  const settings = sanitizeSettings({ ...DEFAULT_ROOM_SETTINGS, ...(body.settings ?? {}) });
  const mode = body.mode === 'bots' ? 'bots' : 'friends';
  if (mode === 'bots' || clubId) settings.privacy = 'private';
  const r: RoomDoc = {
    code: await newCode(ctx), hostId: u.uid, mode, status: 'lobby', settings,
    seats: Array.from({ length: settings.maxPlayers }, () => ({ kind: 'empty' }) as Seat),
    memberIds: [u.uid], banned: [], voice: [], rematch: [], seen: { [u.uid]: ctx.now }, game: null, result: null, chat: null,
    nextAutoAt: null, turnDeadline: null, createdAt: ctx.now, updatedAt: ctx.now, club: clubId, clubName,
  };
  r.seats[0] = humanOf(u, true);
  for (const b of body.bots ?? []) {
    if (!(b.seat > 0 && b.seat < r.seats.length) || r.seats[b.seat].kind !== 'empty') throw new GameError('seat', 'That seat is taken');
    r.seats[b.seat] = botSeat(r, b.level);
  }
  const fresh = (await ctx.repo.getUser(u.uid))!;
  fresh.room = r.code;
  fresh.matchRoom = null;
  ctx.repo.setUser(fresh);
  if (body.autoStart) startGame(ctx, r);
  touch(ctx, r);
  return { code: r.code };
}

export async function join(ctx: Ctx, rawCode: unknown) {
  const code = String(rawCode ?? '').toUpperCase().trim();
  if (!/^[A-Z2-9]{6}$/.test(code)) throw new GameError('notfound', 'No open room with that code');
  const u = await me(ctx);
  const r = await ctx.repo.getRoom(code);
  if (!r || r.status === 'closed') throw new GameError('notfound', 'No open room with that code');
  if (r.banned.includes(u.uid)) throw new GameError('banned', 'The host removed you from this room');
  if (humanSeat(r, u.uid) < 0) {
    if (r.status !== 'lobby') throw new GameError('started', 'That game has already started');
    if (r.club && !(await ctx.repo.clubMembership(r.club, u.uid))) throw new GameError('club', 'This table is for club members');
    const free = r.seats.findIndex((s) => s.kind === 'empty');
    if (free < 0) throw new GameError('full', 'That room is full');
    if (u.room && u.room !== code) await leave(ctx);
    r.seats[free] = humanOf(u, false);
  }
  r.seen[u.uid] = ctx.now;
  const fresh = (await ctx.repo.getUser(u.uid))!;
  fresh.room = code;
  fresh.matchRoom = null;
  ctx.repo.setUser(fresh);
  touch(ctx, r);
  return { code };
}

export async function leave(ctx: Ctx) {
  const u = await me(ctx);
  const code = u.room;
  u.room = null;
  ctx.repo.setUser(u);
  if (!code) return;
  const r = await ctx.repo.getRoom(code);
  if (!r) return;
  await removeHuman(ctx, r, u.uid);
}

async function removeHuman(ctx: Ctx, r: RoomDoc, uid: string) {
  r.voice = r.voice.filter((x) => x !== uid);
  r.rematch = r.rematch.filter((x) => x !== uid);
  const idx = humanSeat(r, uid);
  if (idx >= 0) {
    if (r.status === 'playing' && r.game) {
      r.game.leavers.push(uid);
      r.game.rated = 'none';
      replaceWithBot(ctx, r, idx);
    } else r.seats[idx] = { kind: 'empty' };
  }
  const humans = r.seats.filter((s) => s.kind === 'human') as Extract<Seat, { kind: 'human' }>[];
  if (!humans.length) {
    if (r.status === 'playing' && r.game) await finalize(ctx, r, true);
    r.status = 'closed';
    r.nextAutoAt = null;
  } else if (r.hostId === uid) {
    r.hostId = (humans.find((h) => isConnected(r, h.userId, ctx.now)) ?? humans[0]).userId;
  }
  touch(ctx, r);
}

function replaceWithBot(ctx: Ctx, r: RoomDoc, roomSeat: number) {
  const seat = r.seats[roomSeat];
  if (seat.kind !== 'human') return;
  r.seats[roomSeat] = { kind: 'empty' };
  const nb = botSeat(r, 'medium') as Extract<Seat, { kind: 'bot' }>;
  r.seats[roomSeat] = nb;
  if (r.game) {
    const gs = r.game.roomSeats.indexOf(roomSeat);
    if (gs >= 0) {
      const st = parseState(r)!;
      st.players[gs] = { ...st.players[gs], kind: 'bot', botLevel: 'medium', name: nb.name, avatar: nb.avatar, id: `bot:${roomSeat}` };
      r.game.stateJson = JSON.stringify(st);
      r.game.eventsJson = '[]';
      r.game.replaced[String(gs)] = seat.userId;
      if (!r.game.leavers.includes(seat.userId)) r.game.leavers.push(seat.userId);
      r.game.rated = 'none';
      schedule(ctx, r);
    }
  }
}

export async function roomAction(ctx: Ctx, action: string, body: any) {
  const r = await myRoom(ctx, body.code);
  r.seen[ctx.uid] = ctx.now;
  switch (action) {
    case 'seat': {
      if (r.status !== 'lobby') throw new GameError('started', 'The game has started');
      const to = Number(body.seat);
      if (!(to >= 0 && to < r.seats.length) || r.seats[to].kind !== 'empty') throw new GameError('seat', 'That seat is taken');
      const from = humanSeat(r, ctx.uid);
      r.seats[to] = r.seats[from];
      r.seats[from] = { kind: 'empty' };
      break;
    }
    case 'ready': {
      const s = r.seats[humanSeat(r, ctx.uid)];
      if (s?.kind === 'human') s.ready = !!body.ready;
      break;
    }
    case 'addBot': {
      asHost(ctx, r);
      if (r.status !== 'lobby') throw new GameError('started', 'The game has started');
      const seat = Number(body.seat);
      if (!(seat >= 0 && seat < r.seats.length) || r.seats[seat].kind !== 'empty') throw new GameError('seat', 'That seat is taken');
      r.seats[seat] = botSeat(r, body.level);
      break;
    }
    case 'removeBot': {
      asHost(ctx, r);
      if (r.status !== 'lobby') throw new GameError('started', 'The game has started');
      if (r.seats[body.seat]?.kind === 'bot') r.seats[body.seat] = { kind: 'empty' };
      break;
    }
    case 'kick': {
      asHost(ctx, r);
      const who = String(body.userId);
      if (who === ctx.uid) throw new GameError('kick', 'You cannot kick yourself');
      r.banned.push(who);
      const ku = await ctx.repo.getUser(who);
      if (ku && ku.room === r.code) {
        ku.room = null;
        ctx.repo.setUser(ku);
      }
      await removeHuman(ctx, r, who);
      return;
    }
    case 'settings': {
      asHost(ctx, r);
      if (r.status !== 'lobby') throw new GameError('started', 'Settings are locked once the game starts');
      const next = sanitizeSettings({ ...r.settings, ...body.settings, rules: { ...r.settings.rules, ...(body.settings?.rules ?? {}) } });
      if (r.seats.slice(next.maxPlayers).some((s) => s.kind !== 'empty')) throw new GameError('seats', 'Free the extra seats first');
      if (r.club) next.privacy = 'private'; // club tables never appear in public rooms
      r.settings = next;
      r.seats = r.seats.slice(0, next.maxPlayers);
      while (r.seats.length < next.maxPlayers) r.seats.push({ kind: 'empty' });
      break;
    }
    case 'close': {
      asHost(ctx, r);
      if (r.status === 'playing' && r.game) await finalize(ctx, r, true);
      r.status = 'closed';
      r.nextAutoAt = null;
      for (const uid of r.memberIds) {
        const mu = await ctx.repo.getUser(uid);
        if (mu && mu.room === r.code) {
          mu.room = null;
          ctx.repo.setUser(mu);
        }
      }
      break;
    }
    case 'start':
      asHost(ctx, r);
      startGame(ctx, r);
      break;
    case 'replaceWithBot': {
      asHost(ctx, r);
      const seat = r.seats[body.seat];
      if (!seat || seat.kind !== 'human') throw new GameError('seat', 'No player in that seat');
      if (!r.settings.allowBotReplace) throw new GameError('settings', 'Bot replacement is off for this room');
      if (r.status === 'playing' && isConnected(r, seat.userId, ctx.now - r.settings.reconnectSeconds * 1000 + 30_000)) throw new GameError('wait', 'Give them a chance to reconnect first');
      const ru = await ctx.repo.getUser(seat.userId);
      if (ru && ru.room === r.code) {
        ru.room = null;
        ctx.repo.setUser(ru);
      }
      replaceWithBot(ctx, r, body.seat);
      break;
    }
    case 'rematch': {
      if (r.status !== 'finished') throw new GameError('state', 'The game is still on');
      if (!r.rematch.includes(ctx.uid)) r.rematch.push(ctx.uid);
      const humans = r.seats.filter((s) => s.kind === 'human' && isConnected(r, s.userId, ctx.now)) as Extract<Seat, { kind: 'human' }>[];
      if (humans.every((h) => r.rematch.includes(h.userId))) {
        r.status = 'lobby';
        for (const h of humans) h.ready = true;
        startGame(ctx, r, true);
      }
      break;
    }
    case 'chat': {
      if (r.chat && r.chat.from === ctx.uid && ctx.now - r.chat.at < 600) throw new GameError('rate', 'Slow down a little');
      const text = body.text && QUICK_CHAT.includes(body.text) ? body.text : null;
      const emoji = body.emoji && EMOJIS.includes(body.emoji) ? body.emoji : null;
      if (!text && !emoji) throw new GameError('chat', 'Use the quick messages or emoji');
      const u = await me(ctx);
      r.chat = { id: `${ctx.now}-${randomInt(1e6)}`, from: ctx.uid, name: u.username, text, emoji, at: ctx.now };
      break;
    }
    case 'voice':
      r.voice = r.voice.filter((x) => x !== ctx.uid);
      if (body.on) r.voice.push(ctx.uid);
      break;
    case 'throw':
    case 'move': {
      if (!r.game || r.status !== 'playing') throw new GameError('state', 'No game in progress');
      const st = parseState(r)!;
      if (Number(body.seq) !== st.seq) throw new GameError('stale', 'That action is out of date');
      const roomSeat = r.game.roomSeats[st.turn.seat];
      const seat = r.seats[roomSeat];
      if (seat.kind !== 'human' || seat.userId !== ctx.uid) throw new GameError('turn', 'It is not your turn');
      seat.misses = 0;
      seat.autoplay = false;
      const a: Action = action === 'throw' ? { type: 'throw', faces: randomFaces(secureRand) } : { type: 'move', tokenId: String(body.tokenId), value: Number(body.value) };
      await apply(ctx, r, st, a, ctx.uid);
      break;
    }
    case 'tick':
      await tick(ctx, r);
      break;
    default:
      throw new GameError('unknown', 'Unknown action');
  }
  touch(ctx, r);
}

// ───────────────────────── games ─────────────────────────

export function startGame(ctx: Ctx, r: RoomDoc, rematch = false) {
  if (r.status !== 'lobby') throw new GameError('state', 'Game already started');
  const occupied = r.seats.map((s, i) => ({ s, i })).filter(({ s }) => s.kind !== 'empty');
  if (occupied.length < 2) throw new GameError('players', 'Need at least 2 players (add a bot?)');
  if (!rematch && occupied.some(({ s }) => s.kind === 'human' && !s.ready && s.userId !== r.hostId)) throw new GameError('ready', 'Waiting for everyone to be ready');
  const players: PlayerInit[] = occupied.map(({ s, i }) =>
    s.kind === 'human' ? { id: s.userId, name: s.name, avatar: s.avatar, kind: 'human' } : { id: `bot:${i}`, name: (s as any).name, avatar: (s as any).avatar, kind: 'bot', botLevel: (s as any).level },
  );
  const state = createGame({ players, rules: r.settings.rules, rand: secureRand });
  const humans = occupied.filter(({ s }) => s.kind === 'human').length;
  const rated: LiveGame['rated'] = humans >= 2 ? 'pvp' : humans === 1 && occupied.length > 1 ? 'bot' : 'none';
  const id = `${r.code}-${ctx.now.toString(36)}`;
  r.game = { id, stateJson: JSON.stringify(state), eventsJson: JSON.stringify(state.log), roomSeats: occupied.map(({ i }) => i), lost: players.map(() => 0), leavers: [], replaced: {}, rated };
  r.status = 'playing';
  r.result = null;
  r.rematch = [];
  ctx.repo.setGame(id, {
    room: r.code, status: 'playing', rated, club: r.club ?? null, playerIds: players.filter((p) => p.kind === 'human').map((p) => p.id),
    players: players.map((p) => ({ id: p.id, name: p.name, kind: p.kind })), createdAt: ctx.now,
  });
  schedule(ctx, r, (1500 + state.saaBoo.length * 500) * Math.min(1, ctx.botDelayScale ?? 1));
}

async function apply(ctx: Ctx, r: RoomDoc, st: GameState, action: Action, actorId: string | null) {
  const g = r.game!;
  const seat = st.turn.seat;
  const { state, events } = applyAction(st, action);
  for (const e of events) if (e.kind === 'capture') for (const v of e.victims) g.lost[Number(v.split('-')[0])] += 1;
  g.stateJson = JSON.stringify(state);
  g.eventsJson = JSON.stringify(events);
  ctx.repo.addMove(g.id, state.seq, { seat, actor: actorId, action, at: ctx.now });
  if (state.status === 'finished') await finalize(ctx, r, false);
  else schedule(ctx, r);
}

/** Next automatic step: bot / auto-play delay, or the human turn deadline. */
export function schedule(ctx: Ctx, r: RoomDoc, extra = 0) {
  r.nextAutoAt = null;
  r.turnDeadline = null;
  const st = parseState(r);
  if (!st || r.status !== 'playing' || st.status !== 'playing') return;
  const seat = r.seats[r.game!.roomSeats[st.turn.seat]];
  const scale = ctx.botDelayScale ?? 1;
  if (seat.kind === 'bot' || (seat.kind === 'human' && seat.autoplay)) {
    const level: BotLevel = seat.kind === 'bot' ? seat.level : 'medium';
    r.nextAutoAt = ctx.now + ((st.turn.phase === 'throw' ? 600 : thinkingDelay(level)) * scale + extra);
  } else if (r.settings.turnSeconds > 0) {
    r.turnDeadline = ctx.now + r.settings.turnSeconds * 1000 + extra;
    r.nextAutoAt = r.turnDeadline;
  }
}

/** Heartbeat + clock: host migration, away players, bots and timeouts. One game step at most. */
export async function tick(ctx: Ctx, r: RoomDoc) {
  const window = r.settings.reconnectSeconds * 1000;
  const away = (uid: string) => ctx.now - (r.seen[uid] ?? 0) > window;
  const humans = r.seats.map((s, i) => ({ s, i })).filter(({ s }) => s.kind === 'human') as { s: Extract<Seat, { kind: 'human' }>; i: number }[];
  if (humans.some(({ s }) => s.userId === r.hostId) && away(r.hostId)) {
    const next = humans.find(({ s }) => !away(s.userId));
    if (next) r.hostId = next.s.userId;
  }
  for (const { s, i } of humans) {
    if (!away(s.userId)) continue;
    if (r.status === 'lobby') {
      r.seats[i] = { kind: 'empty' };
      const lu = await ctx.repo.getUser(s.userId);
      if (lu && lu.room === r.code) {
        lu.room = null;
        ctx.repo.setUser(lu);
      }
    } else if (r.status === 'playing' && !s.autoplay) {
      s.autoplay = true;
      schedule(ctx, r);
    }
  }
  if (r.status !== 'playing' || !r.game || r.nextAutoAt === null || ctx.now < r.nextAutoAt) return;
  const st = parseState(r)!;
  const seat = r.seats[r.game.roomSeats[st.turn.seat]];
  let level: BotLevel = 'medium';
  if (seat.kind === 'bot') level = seat.level;
  else if (seat.kind === 'human' && !seat.autoplay) {
    seat.misses += 1;
    if (seat.misses >= 3) seat.autoplay = true;
  }
  if (st.turn.phase === 'throw') return apply(ctx, r, st, { type: 'throw', faces: randomFaces(secureRand) }, null);
  const m = chooseMove(st, level, secureRand);
  return apply(ctx, r, st, m ? { type: 'move', tokenId: m.tokenId, value: m.value } : { type: 'pass' }, null);
}

export async function finalize(ctx: Ctx, r: RoomDoc, abandoned: boolean) {
  const g = r.game!;
  const st = parseState(r)!;
  r.nextAutoAt = null;
  r.turnDeadline = null;
  const ranking = st.result?.ranking ?? st.players.map((p) => p.seat);
  const draw = st.result?.draw ?? false;
  const rated = abandoned ? 'none' : g.rated;
  const uidOf = (seat: number) => (st.players[seat].kind === 'human' ? st.players[seat].id : g.replaced[String(seat)]);
  const seats = st.players.map((p) => p.seat).filter((s) => uidOf(s));
  const users = new Map<number, UserDoc>();
  for (const s of seats) {
    const u = await ctx.repo.getUser(uidOf(s)!);
    if (u) users.set(s, u);
  }
  const playing = seats.filter((s) => !g.leavers.includes(uidOf(s)!) && users.has(s));
  const delta = new Map<number, number>();
  if (rated === 'pvp' && !draw && playing.length >= 2) {
    const rel = ranking.filter((s) => playing.includes(s)).map((s) => playing.indexOf(s));
    const ch = eloChanges(playing.map((s) => users.get(s)!.rating), rel);
    playing.forEach((s, i) => delta.set(s, ch[i]));
  } else if (rated === 'bot' && !draw) {
    for (const s of playing) {
      const ratings = st.players.map((p) => (p.seat === s ? users.get(s)!.botRating : p.kind === 'bot' ? BOT_ELO[p.botLevel ?? 'medium'] : 1200));
      delta.set(s, eloChanges(ratings, ranking)[s]);
    }
  }
  const summary: ResultSummary = { gameId: g.id, ranking, draw, rated, changes: [] };
  const XP_BY_PLACE = [100, 60, 40, 30];
  const wk = weekKey(ctx.now), mk = monthKey(ctx.now);
  for (const [s, u] of users) {
    const p = st.players[s];
    const left = g.leavers.includes(u.uid);
    const placement = ranking.indexOf(s) + 1;
    const result: HistoryDoc['result'] = left ? 'abandoned' : draw ? 'draw' : placement === 1 ? 'win' : 'loss';
    const xp = left ? 0 : (draw ? 40 : XP_BY_PLACE[placement - 1] ?? 30) + p.captures * 10;
    const ratingChange = delta.get(s) ?? 0;
    const myRated = left ? 'none' : rated;
    const won = result === 'win';
    const mode = r.mode;
    u.gamesPlayed += 1;
    u.wins += won ? 1 : 0;
    u.losses += result === 'loss' || result === 'abandoned' ? 1 : 0;
    u.xp += xp;
    if (myRated === 'pvp') u.rating += ratingChange;
    if (myRated === 'bot') u.botRating += ratingChange;
    u.highestRating = Math.max(u.highestRating, u.rating);
    u.currentStreak = won ? u.currentStreak + 1 : 0;
    u.bestStreak = Math.max(u.bestStreak, u.currentStreak);
    if (won && myRated === 'pvp') u.pvpWins += 1;
    if (won && myRated === 'bot') u.botWins += 1;
    u.modes[mode] = (u.modes[mode] ?? 0) + 1;
    if (u.week.key !== wk) u.week = emptyPeriod(wk);
    if (u.month.key !== mk) u.month = emptyPeriod(mk);
    for (const per of [u.week, u.month]) {
      if (myRated === 'pvp') { per.pvpGain += ratingChange; per.pvpWins += won ? 1 : 0; }
      if (myRated === 'bot') { per.botGain += ratingChange; per.botWins += won ? 1 : 0; }
    }
    const want: string[] = [];
    if (won) {
      want.push('first_victory');
      if (u.currentStreak >= 3) want.push('winning_streak');
      if (st.players.some((o) => o.kind === 'bot' && o.botLevel === 'expert')) want.push('master_strategist');
      if (g.lost[s] >= 3) want.push('comeback_winner');
      if (u.botWins >= 10) want.push('bot_slayer');
      if (u.pvpWins >= 10) want.push('multiplayer_champion');
    }
    const fresh = want.filter((a) => !u.achievements.includes(a));
    u.achievements.push(...fresh);
    ctx.repo.setUser(u);
    ctx.repo.addHistory(u.uid, {
      gameId: g.id, result, placement, mode, rated: myRated, ratingChange, captures: p.captures, createdAt: ctx.now,
      opponents: st.players.filter((o) => o.seat !== s).map((o) => ({ userId: o.kind === 'human' ? o.id : uidOf(o.seat) ?? null, name: o.name, avatar: o.avatar, kind: o.kind, botLevel: o.botLevel ?? null })),
    });
    summary.changes.push({ userId: u.uid, ratingChange, xp, achievements: fresh });
  }
  const winnerSeat = draw ? null : ranking[0];
  ctx.repo.setGame(g.id, {
    room: r.code, status: abandoned ? 'abandoned' : 'finished', rated, winner: winnerSeat !== null ? uidOf(winnerSeat) ?? null : null,
    ranking, players: st.players.map((p) => ({ id: uidOf(p.seat) ?? p.id, name: p.name, kind: p.kind })), completedAt: ctx.now,
    // for club results (checked by firestore.rules): the club, and every person who played a seat
    club: r.club ?? null, playerIds: seats.map((s) => uidOf(s)!),
  });
  r.status = 'finished';
  r.result = summary;
}

// ───────────────────────── quick match ─────────────────────────

/** Quick-match queues, one per table size; 5 and 6 are played on the Big table board. */
export const QUEUE_SIZES = [2, 3, 4, 5, 6];

export async function queueJoin(ctx: Ctx, players: number, botFill: BotLevel | null) {
  if (!QUEUE_SIZES.includes(players)) throw new GameError('size', 'Choose 2 to 6 players');
  const u = await me(ctx);
  if (u.room) throw new GameError('inroom', 'Leave your room first');
  for (const size of QUEUE_SIZES) {
    const q = await ctx.repo.getQueue(size);
    const before = q.entries.length;
    q.entries = q.entries.filter((e) => e.uid !== u.uid && ctx.now - e.since < 10 * 60_000);
    if (size === players) q.entries.push({ uid: u.uid, botFill, since: ctx.now });
    if (size === players || q.entries.length !== before) ctx.repo.setQueue(size, q);
  }
  u.matchRoom = null;
  ctx.repo.setUser(u);
  return matchMaybe(ctx, players);
}

export async function queueLeave(ctx: Ctx) {
  for (const size of QUEUE_SIZES) {
    const q = await ctx.repo.getQueue(size);
    const n = q.entries.length;
    q.entries = q.entries.filter((e) => e.uid !== ctx.uid);
    if (q.entries.length !== n) ctx.repo.setQueue(size, q);
  }
}

/** Pair waiting players; after BOT_FILL_MS the oldest waiter's bot preference fills the gaps. */
export async function matchMaybe(ctx: Ctx, size: number): Promise<{ waiting: number; code: string | null }> {
  if (!QUEUE_SIZES.includes(size)) throw new GameError('size', 'Choose 2 to 6 players');
  const q = await ctx.repo.getQueue(size);
  const oldest = q.entries[0];
  const botsOk = oldest && oldest.botFill && ctx.now - oldest.since >= BOT_FILL_MS;
  if (q.entries.length < size && !botsOk) return { waiting: q.entries.length, code: null };
  if (!oldest) return { waiting: 0, code: null };
  const group = q.entries.splice(0, size);
  ctx.repo.setQueue(size, q);
  const users = (await Promise.all(group.map((e) => ctx.repo.getUser(e.uid)))).filter(Boolean) as UserDoc[];
  const settings = sanitizeSettings({ maxPlayers: size, privacy: 'public', turnSeconds: 25 });
  const r: RoomDoc = {
    code: await newCode(ctx), hostId: users[0].uid, mode: 'quick', status: 'lobby', settings,
    seats: Array.from({ length: size }, () => ({ kind: 'empty' }) as Seat), memberIds: [], banned: [], voice: [], rematch: [],
    seen: Object.fromEntries(users.map((u) => [u.uid, ctx.now])), game: null, result: null, chat: null, nextAutoAt: null, turnDeadline: null, createdAt: ctx.now, updatedAt: ctx.now,
  };
  users.forEach((u, i) => (r.seats[i] = humanOf(u, true)));
  for (let s = users.length; s < size; s++) r.seats[s] = botSeat(r, oldest.botFill ?? 'medium');
  for (const u of users) {
    u.room = r.code;
    u.matchRoom = r.code;
    ctx.repo.setUser(u);
  }
  startGame(ctx, r);
  touch(ctx, r);
  return { waiting: 0, code: r.code };
}

export { EngineError };
export type { GameEvent };
