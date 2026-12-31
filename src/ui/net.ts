/**
 * Online layer on Firebase. Exposes the same message-style interface the screens use:
 *   net.send(ClientMsg)  → POST /api/game (or a Firestore write for drawings / voice signals)
 *   net.on(listener)     ← ServerMsg events derived from live Firestore snapshots
 * The server is authoritative; this module only mirrors documents and nudges the server's clock
 * (`tick`) when a bot move or turn deadline is due.
 */
import {
  addDoc, collection, deleteDoc, doc, onSnapshot, query, setDoc, updateDoc, where, type Unsubscribe,
} from 'firebase/firestore';
import { legalMoves, type GameEvent, type GameState } from '../engine';
import type { ClientMsg, PublicUser, ResultSummary, RoomView, SeatView, ServerMsg, TableSize } from '../net/protocol';
import { levelForXp } from '../net/protocol';
import { ApiError, call, fb, firebaseConfigured } from './firebase';

type Listener = (m: ServerMsg) => void;
const COL = { users: 'dhayam_users', rooms: 'dhayam_rooms', invites: 'dhayam_invites' };

function toPublic(u: any): PublicUser {
  return {
    id: u.uid, username: u.username, avatar: u.avatar, isGuest: u.isGuest, rating: u.rating, highestRating: u.highestRating, botRating: u.botRating,
    xp: u.xp, level: levelForXp(u.xp), gamesPlayed: u.gamesPlayed, wins: u.wins, losses: u.losses, currentStreak: u.currentStreak, bestStreak: u.bestStreak,
    createdAt: new Date(u.createdAt).toISOString(),
  };
}

class Net {
  status: 'offline' | 'connecting' | 'online' = 'offline';
  user: PublicUser | null = null;
  userDoc: any = null;
  room: RoomView | null = null;
  roomCode: string | null = null;
  lastGame: Extract<ServerMsg, { t: 'game' }> | null = null;
  online: string[] = [];
  /** local clock − server clock, estimated from snapshot arrival (ms) */
  offset = 0;
  private listeners = new Set<Listener>();
  private statusListeners = new Set<() => void>();
  private unsubs: Unsubscribe[] = [];
  private roomUnsubs: Unsubscribe[] = [];
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private tickTimer: ReturnType<typeof setTimeout> | null = null;
  private queueTimer: ReturnType<typeof setInterval> | null = null;
  private queueSize = 0;
  private lastSeq = -1;
  private lastGameId = '';
  private lastResult = '';
  private lastChat = '';
  private rawRoom: any = null;
  private strokeTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private offsetSamples: number[] = [];

  connect() {
    if (!firebaseConfigured()) return;
    const { auth, db } = fb();
    const u = auth.currentUser;
    if (!u || this.unsubs.length) return;
    this.setStatus('connecting');
    const started = Date.now();
    this.unsubs.push(onSnapshot(doc(db, COL.users, u.uid), async (snap) => {
      if (!snap.exists()) {
        try {
          await call('profile', {});
        } catch (e: any) {
          this.emit({ t: 'error', code: e.code ?? 'profile', message: e.message });
        }
        return;
      }
      const d = snap.data();
      this.userDoc = d;
      this.user = toPublic(d);
      if (this.status !== 'online') this.setStatus('online');
      this.emit({ t: 'welcome', user: this.user });
      if (d.matchRoom && this.queueTimer) {
        this.stopQueue();
        this.emit({ t: 'match.status', state: 'found', players: this.queueSize, waiting: 0 });
        void updateDoc(doc(db, COL.users, u.uid), { matchRoom: null }).catch(() => undefined);
      }
      if ((d.room ?? null) !== this.roomCode) this.watchRoom(d.room ?? null);
    }, (err) => {
      console.warn('user snapshot', err);
      this.setStatus('offline');
    }));
    this.unsubs.push(onSnapshot(query(collection(db, COL.invites), where('to', '==', u.uid)), (snap) => {
      for (const ch of snap.docChanges()) {
        if (ch.type !== 'added') continue;
        const inv = ch.doc.data();
        if (inv.at > started - 60_000) this.emit({ t: 'invite', from: { id: inv.from, username: inv.fromName, avatar: inv.fromAvatar }, code: inv.code });
        void deleteDoc(ch.doc.ref).catch(() => undefined);
      }
    }, () => undefined));
    const beat = () => void updateDoc(doc(db, COL.users, u.uid), { lastSeen: Date.now() }).catch(() => undefined);
    beat();
    this.heartbeat = setInterval(() => {
      beat();
      if (this.roomCode && this.rawRoom && this.rawRoom.status !== 'closed') void this.call('tick', { code: this.roomCode }, true);
    }, 15_000);
    addEventListener('online', this.onlineEv);
    addEventListener('offline', this.offlineEv);
  }

  private onlineEv = () => this.status === 'offline' && this.user && this.setStatus('online');
  private offlineEv = () => this.setStatus('offline');

  disconnect() {
    for (const u of [...this.unsubs, ...this.roomUnsubs]) u();
    this.unsubs = [];
    this.roomUnsubs = [];
    if (this.heartbeat) clearInterval(this.heartbeat);
    if (this.tickTimer) clearTimeout(this.tickTimer);
    this.stopQueue();
    removeEventListener('online', this.onlineEv);
    removeEventListener('offline', this.offlineEv);
    this.user = null;
    this.userDoc = null;
    this.room = null;
    this.roomCode = null;
    this.lastGame = null;
    this.setStatus('offline');
  }

  // ───────────────────────── room mirror ─────────────────────────

  private watchRoom(code: string | null) {
    for (const u of this.roomUnsubs) u();
    this.roomUnsubs = [];
    if (this.tickTimer) clearTimeout(this.tickTimer);
    const had = this.roomCode;
    this.roomCode = code;
    this.rawRoom = null;
    this.lastSeq = -1;
    this.lastGameId = '';
    this.lastResult = '';
    if (!code) {
      if (had) {
        this.room = null;
        this.lastGame = null;
        this.emit({ t: 'room.left', reason: 'left' });
      }
      return;
    }
    const { db, auth } = fb();
    const me = auth.currentUser!.uid;
    const joinedAt = Date.now();
    this.roomUnsubs.push(onSnapshot(doc(db, COL.rooms, code), (snap) => {
      if (!snap.exists()) return;
      const r = snap.data();
      this.rawRoom = r;
      this.sampleOffset(r.updatedAt);
      if (r.status === 'closed') {
        this.room = null;
        this.lastGame = null;
        this.emit({ t: 'room.left', reason: 'closed' });
        return;
      }
      this.room = this.view(r);
      this.emit({ t: 'room', room: this.room });
      if (r.game) {
        const state: GameState = JSON.parse(r.game.stateJson);
        const fresh = r.game.id !== this.lastGameId;
        if (fresh || state.seq !== this.lastSeq) {
          const events: GameEvent[] = fresh && this.lastGameId === '' && state.seq > 0 ? [] : JSON.parse(r.game.eventsJson ?? '[]');
          this.lastSeq = state.seq;
          this.lastGameId = r.game.id;
          this.lastGame = { t: 'game', state, legal: legalMoves(state), events, gameId: r.game.id };
          this.emit(this.lastGame);
        }
      }
      if (r.result && r.result.gameId !== this.lastResult) {
        this.lastResult = r.result.gameId;
        this.emit({ t: 'result', result: r.result as ResultSummary });
      }
      if (r.chat && r.chat.id !== this.lastChat) {
        const first = this.lastChat === '';
        this.lastChat = r.chat.id;
        if (!first || r.chat.at > joinedAt - 5000) this.emit({ t: 'chat', from: r.chat.from, name: r.chat.name, text: r.chat.text ?? undefined, emoji: r.chat.emoji ?? undefined, at: r.chat.at });
      }
      this.scheduleTick(r);
    }, (err) => console.warn('room snapshot', err)));
    this.roomUnsubs.push(onSnapshot(query(collection(db, COL.rooms, code, 'strokes'), where('at', '>', joinedAt - 10_000)), (snap) => {
      for (const ch of snap.docChanges()) {
        if (ch.type === 'removed') continue;
        const s = ch.doc.data();
        if (s.from === me) continue;
        const points: [number, number][] = [];
        for (let i = 0; i + 1 < s.pts.length; i += 2) points.push([s.pts[i], s.pts[i + 1]]);
        this.emit({ t: 'draw', from: s.from, stroke: { id: ch.doc.id, color: s.color, width: s.width, points, done: s.done } });
      }
    }, () => undefined));
    this.roomUnsubs.push(onSnapshot(query(collection(db, COL.rooms, code, 'signals'), where('to', '==', me)), (snap) => {
      for (const ch of snap.docChanges()) {
        if (ch.type !== 'added') continue;
        const s = ch.doc.data();
        try {
          this.emit({ t: 'rtc', from: s.from, data: JSON.parse(s.data) });
        } catch {
          /* ignore */
        }
        void deleteDoc(ch.doc.ref).catch(() => undefined);
      }
    }, () => undefined));
  }

  private sampleOffset(serverMs: number) {
    if (typeof serverMs !== 'number') return;
    this.offsetSamples = [...this.offsetSamples.slice(-9), Date.now() - serverMs];
    // the smallest sample has the least network delay in it
    this.offset = Math.min(...this.offsetSamples);
  }

  /** local time of a server timestamp */
  local(serverMs: number | null): number | null {
    return serverMs === null ? null : serverMs + this.offset;
  }

  private view(r: any): RoomView {
    const now = Date.now() - this.offset;
    const seats: SeatView[] = r.seats.map((s: any) =>
      s.kind === 'human'
        ? { kind: 'human', userId: s.userId, name: s.name, avatar: s.avatar, ready: s.ready, connected: now - (r.seen?.[s.userId] ?? 0) < 30_000, awaySince: r.seen?.[s.userId] ?? null, autoplay: s.autoplay }
        : s,
    );
    return {
      id: r.code, code: r.code, hostId: r.hostId, status: r.status, mode: r.mode, settings: r.settings, seats,
      gameSeats: r.game?.roomSeats ?? [], voice: r.voice ?? [], turnDeadline: this.local(r.turnDeadline ?? null), rematchVotes: r.rematch ?? [],
      club: r.club ? { id: r.club, name: r.clubName ?? '' } : null,
    };
  }

  private scheduleTick(r: any) {
    if (this.tickTimer) clearTimeout(this.tickTimer);
    if (r.status !== 'playing' || !r.nextAutoAt) return;
    const due = r.nextAutoAt + this.offset;
    const code = r.code;
    let tries = 0;
    const fire = async () => {
      if (this.roomCode !== code) return;
      const before = this.rawRoom?.nextAutoAt;
      await this.call('tick', { code }, true);
      // if the server thought it was early (clock skew), try again shortly
      setTimeout(() => {
        if (this.roomCode === code && this.rawRoom?.nextAutoAt === before && this.rawRoom?.status === 'playing' && tries++ < 6) void fire();
      }, 900);
    };
    this.tickTimer = setTimeout(fire, Math.max(0, due - Date.now()) + 120 + Math.random() * 300);
  }

  // ───────────────────────── sending ─────────────────────────

  private async call(action: string, body: Record<string, unknown> = {}, quiet = false) {
    try {
      return await call(action, body);
    } catch (e: any) {
      const code = e instanceof ApiError ? e.code : 'error';
      if (!quiet && code !== 'stale') this.emit({ t: 'error', code, message: e.message });
      return null;
    }
  }

  send(m: ClientMsg) {
    if (!firebaseConfigured()) return this.emit({ t: 'error', code: 'config', message: 'Online play is not set up yet' });
    const code = this.roomCode ?? undefined;
    switch (m.t) {
      case 'room.create': return void this.call('createRoom', { settings: m.settings, mode: m.mode, bots: m.bots, autoStart: m.autoStart, club: m.club });
      case 'room.join': return void this.call('join', { code: m.code });
      case 'room.leave': return void this.call('leave');
      case 'room.seat': return void this.call('seat', { code, seat: m.seat });
      case 'room.ready': return void this.call('ready', { code, ready: m.ready });
      case 'room.addBot': return void this.call('addBot', { code, seat: m.seat, level: m.level });
      case 'room.removeBot': return void this.call('removeBot', { code, seat: m.seat });
      case 'room.kick': return void this.call('kick', { code, userId: m.userId });
      case 'room.settings': return void this.call('settings', { code, settings: m.settings });
      case 'room.close': return void this.call('close', { code });
      case 'room.start': return void this.call('start', { code });
      case 'room.replaceWithBot': return void this.call('replaceWithBot', { code, seat: m.seat });
      case 'room.rematch': return void this.call('rematch', { code });
      case 'game.throw': return void this.call('throw', { code, seq: m.seq });
      case 'game.move': return void this.call('move', { code, seq: m.seq, tokenId: m.tokenId, value: m.value });
      case 'chat': return void this.call('chat', { code, text: m.text, emoji: m.emoji });
      case 'voice.join': return void this.call('voice', { code, on: true });
      case 'voice.leave': return void this.call('voice', { code, on: false });
      case 'invite': return void this.call('invite', { userId: m.userId });
      case 'match.queue': return void this.queue(m.players, m.botFill);
      case 'match.cancel':
        this.stopQueue();
        void this.call('queueLeave', {}, true);
        return this.emit({ t: 'match.status', state: 'cancelled', players: 0, waiting: 0 });
      case 'draw': return this.draw(m.stroke);
      case 'rtc': {
        if (!code) return;
        const { db, auth } = fb();
        return void addDoc(collection(db, COL.rooms, code, 'signals'), { from: auth.currentUser!.uid, to: m.to, data: JSON.stringify(m.data), at: Date.now() }).catch((e) => console.warn('signal', e));
      }
      case 'ping': case 'hello': return;
    }
  }

  private async queue(players: TableSize, botFill: Parameters<Net['send']>[0] extends { botFill: infer B } ? B : any) {
    this.stopQueue();
    this.queueSize = players;
    const r = await this.call('queue', { players, botFill });
    if (!r) return this.emit({ t: 'match.status', state: 'cancelled', players, waiting: 0 });
    if (r.code) return this.emit({ t: 'match.status', state: 'found', players, waiting: 0 });
    this.emit({ t: 'match.status', state: 'waiting', players, waiting: r.waiting });
    this.queueTimer = setInterval(async () => {
      const t = await this.call('queueTick', { players }, true);
      if (t && !t.code) this.emit({ t: 'match.status', state: 'waiting', players, waiting: t.waiting });
    }, 5000);
  }
  private stopQueue() {
    if (this.queueTimer) clearInterval(this.queueTimer);
    this.queueTimer = null;
  }

  /** Strokes: one Firestore doc per stroke, updated at most every 250 ms while drawing. */
  private draw(s: { id: string; color: string; width: number; points: [number, number][]; done: boolean }) {
    const code = this.roomCode;
    if (!code) return;
    const write = () => {
      const { db, auth } = fb();
      void setDoc(doc(db, COL.rooms, code, 'strokes', s.id), {
        from: auth.currentUser!.uid, color: s.color, width: s.width, pts: s.points.slice(0, 400).flat(), done: s.done, at: Date.now(),
      }).catch((e) => console.warn('stroke', e));
    };
    const pending = this.strokeTimers.get(s.id);
    if (s.done) {
      if (pending) clearTimeout(pending);
      this.strokeTimers.delete(s.id);
      return write();
    }
    if (pending) return;
    this.strokeTimers.set(s.id, setTimeout(() => {
      this.strokeTimers.delete(s.id);
      write();
    }, 250));
  }

  on(l: Listener) {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  }
  onStatus(l: () => void) {
    this.statusListeners.add(l);
    return () => void this.statusListeners.delete(l);
  }
  private emit(m: ServerMsg) {
    for (const l of this.listeners) l(m);
  }
  private setStatus(s: Net['status']) {
    this.status = s;
    for (const l of this.statusListeners) l();
  }
}

export const net = new Net();

/** API calls used by screens (friends, search, leaderboard, public rooms, profile). */
export const api = {
  profile: (name?: string, avatar?: string) => call<{ user: PublicUser }>('profile', { name, avatar }),
  friends: () => call<{ friends: any[]; incoming: any[]; outgoing: any[] }>('friends'),
  friendRequest: (userId: string) => call<{ status: string }>('friendRequest', { userId }),
  friendRespond: (userId: string, accept: boolean) => call('friendRespond', { userId, accept }),
  friendRemove: (userId: string) => call('friendRemove', { userId }),
  search: (q: string) => call<{ users: any[] }>('search', { q }),
  leaderboard: (scope: string, period: string, kind: string) => call<{ rows: any[] }>('leaderboard', { scope, period, kind }),
  publicRooms: () => call<{ rooms: { code: string; host: string; players: number; maxPlayers: number }[] }>('publicRooms'),
};
