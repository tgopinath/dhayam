/**
 * The one server endpoint: POST /api/game { action, ...args }
 * Authorization: Bearer <Firebase ID token>
 *
 * Clients read rooms/users live from Firestore; every write that matters happens here, inside a
 * Firestore transaction, validated by the same rules engine the app uses (firebase-admin bypasses the
 * security rules, which deny these writes to clients).
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type Firestore, type Transaction } from 'firebase-admin/firestore';
import {
  GameError, ONLINE_MS, createRoom, friendRemove, friendRequest, friendRespond, invite, join, leave, matchMaybe, monthKey, profile, queueJoin, queueLeave,
  roomAction, toPublicUser, weekKey, type Ctx, type FriendDoc, type QueueDoc, type Repo, type RoomDoc, type UserDoc,
} from '../server/logic.js';
import { EngineError } from '../src/engine/index.js';

export const COL = { users: 'dhayam_users', rooms: 'dhayam_rooms', games: 'dhayam_games', queue: 'dhayam_queue', invites: 'dhayam_invites', clubs: 'dhayam_clubs' };

function app() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  // Local e2e/dev against the Firebase emulators: no key needed (firebase-admin reads *_EMULATOR_HOST).
  if (!raw && process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    return initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-dhayam' });
  }
  if (!raw) throw new GameError('notConfigured', 'Server is missing FIREBASE_SERVICE_ACCOUNT', 500);
  const json = JSON.parse(raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'));
  return initializeApp({ credential: cert(json) });
}
const db = (): Firestore => getFirestore(app());

/** Transaction-scoped repo: reads go through the transaction, writes are buffered and applied at the end. */
class TxRepo implements Repo {
  private writes = new Map<string, { ref: FirebaseFirestore.DocumentReference; data: any | null; merge?: boolean }>();
  private cache = new Map<string, any>();
  constructor(private tx: Transaction, private d: Firestore) {}
  private async read<T>(ref: FirebaseFirestore.DocumentReference): Promise<T | null> {
    const k = ref.path;
    if (this.writes.has(k)) return structuredClone(this.writes.get(k)!.data);
    if (!this.cache.has(k)) {
      const s = await this.tx.get(ref);
      this.cache.set(k, s.exists ? s.data() : null);
    }
    return structuredClone(this.cache.get(k));
  }
  private write(ref: FirebaseFirestore.DocumentReference, data: any | null) {
    this.writes.set(ref.path, { ref, data: data === null ? null : structuredClone(data) });
  }
  getUser = (uid: string) => this.read<UserDoc>(this.d.collection(COL.users).doc(uid));
  setUser = (u: UserDoc) => this.write(this.d.collection(COL.users).doc(u.uid), u);
  getRoom = (code: string) => this.read<RoomDoc>(this.d.collection(COL.rooms).doc(code));
  setRoom = (r: RoomDoc) => this.write(this.d.collection(COL.rooms).doc(r.code), r);
  getQueue = async (size: number) => (await this.read<QueueDoc>(this.d.collection(COL.queue).doc(`q${size}`))) ?? { entries: [] };
  setQueue = (size: number, q: QueueDoc) => this.write(this.d.collection(COL.queue).doc(`q${size}`), q);
  getFriend = (uid: string, other: string) => this.read<FriendDoc>(this.d.collection(COL.users).doc(uid).collection('friends').doc(other));
  setFriend = (uid: string, other: string, f: FriendDoc | null) => this.write(this.d.collection(COL.users).doc(uid).collection('friends').doc(other), f);
  addMove = (gameId: string, seq: number, data: unknown) => this.write(this.d.collection(COL.games).doc(gameId).collection('moves').doc(String(seq).padStart(6, '0')), data);
  setGame = (gameId: string, data: unknown) => this.writes.set(`${COL.games}/${gameId}`, { ref: this.d.collection(COL.games).doc(gameId), data, merge: true });
  addHistory = (uid: string, h: any) => this.write(this.d.collection(COL.users).doc(uid).collection('history').doc(h.gameId), h);
  addInvite = (inv: any) => this.write(this.d.collection(COL.invites).doc(), inv);
  clubMembership = async (clubId: string, uid: string) => {
    const m = await this.read<{ role: string }>(this.d.collection(COL.clubs).doc(clubId).collection('members').doc(uid));
    if (!m) return null;
    const c = await this.read<{ name: string }>(this.d.collection(COL.clubs).doc(clubId));
    return c ? { clubName: c.name } : null;
  };
  commit() {
    for (const { ref, data, merge } of this.writes.values()) {
      if (data === null) this.tx.delete(ref);
      else this.tx.set(ref, data, merge ? { merge: true } : {});
    }
  }
}

export async function inTx<T>(uid: string, isAnonymous: boolean, fn: (ctx: Ctx) => Promise<T>): Promise<T> {
  const d = db();
  return d.runTransaction(async (tx) => {
    const repo = new TxRepo(tx, d);
    const out = await fn({ repo, uid, isAnonymous, now: Date.now() });
    repo.commit();
    return out;
  });
}

// best-effort per-instance rate limit
const hits = new Map<string, number[]>();
function limited(uid: string, max = 40, windowMs = 10_000) {
  const now = Date.now();
  const h = (hits.get(uid) ?? []).filter((t) => now - t < windowMs);
  h.push(now);
  hits.set(uid, h);
  return h.length > max;
}

async function usersById(ids: string[]) {
  if (!ids.length) return [];
  const snaps = await db().getAll(...ids.map((id) => db().collection(COL.users).doc(id)));
  return snaps.filter((s) => s.exists).map((s) => s.data() as UserDoc);
}
const withOnline = (u: UserDoc) => ({ ...toPublicUser(u), online: Date.now() - (u.lastSeen ?? 0) < ONLINE_MS });

const ROOM_ACTIONS = new Set(['seat', 'ready', 'addBot', 'removeBot', 'kick', 'settings', 'close', 'start', 'replaceWithBot', 'rematch', 'chat', 'voice', 'throw', 'move', 'tick']);

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('cache-control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    const token = (req.headers.authorization ?? '').replace(/^Bearer /, '');
    if (!token) throw new GameError('auth', 'Sign in first', 401);
    let decoded;
    try {
      decoded = await getAuth(app()).verifyIdToken(token);
    } catch {
      throw new GameError('auth', 'Please sign in again', 401);
    }
    const uid = decoded.uid;
    const anon = decoded.firebase?.sign_in_provider === 'anonymous';
    if (limited(uid)) throw new GameError('rate', 'Slow down a little', 429);
    const body = (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body) ?? {};
    const action = String(body.action ?? '');
    const tx = <T>(fn: (ctx: Ctx) => Promise<T>) => inTx(uid, anon, fn);

    let out: unknown = { ok: true };
    if (ROOM_ACTIONS.has(action)) await tx((ctx) => roomAction(ctx, action, body));
    else switch (action) {
      case 'profile': out = { user: await tx((ctx) => profile(ctx, body)) }; break;
      case 'createRoom': out = await tx((ctx) => createRoom(ctx, body)); break;
      case 'join': out = await tx((ctx) => join(ctx, body.code)); break;
      case 'leave': await tx((ctx) => leave(ctx)); break;
      case 'queue': out = await tx((ctx) => queueJoin(ctx, Number(body.players), body.botFill ?? null)); break;
      case 'queueTick': out = await tx((ctx) => matchMaybe(ctx, Number(body.players))); break;
      case 'queueLeave': await tx((ctx) => queueLeave(ctx)); break;
      case 'invite': await tx((ctx) => invite(ctx, String(body.userId))); break;
      case 'friendRequest': out = { status: await tx((ctx) => friendRequest(ctx, String(body.userId))) }; break;
      case 'friendRespond': await tx((ctx) => friendRespond(ctx, String(body.userId), !!body.accept)); break;
      case 'friendRemove': await tx((ctx) => friendRemove(ctx, String(body.userId))); break;
      case 'friends': {
        const snap = await db().collection(COL.users).doc(uid).collection('friends').get();
        const byStatus: Record<string, string[]> = { accepted: [], incoming: [], outgoing: [] };
        snap.forEach((d) => byStatus[(d.data() as FriendDoc).status]?.push(d.id));
        out = {
          friends: (await usersById(byStatus.accepted)).map(withOnline),
          incoming: (await usersById(byStatus.incoming)).map(withOnline),
          outgoing: (await usersById(byStatus.outgoing)).map(withOnline),
        };
        break;
      }
      case 'search': {
        const q = String(body.q ?? '').trim().toLowerCase().slice(0, 40);
        if (q.length < 2) { out = { users: [] }; break; }
        const snap = await db().collection(COL.users).where('usernameLower', '>=', q).where('usernameLower', '<', q + '').limit(20).get();
        const list = snap.docs.map((d) => d.data() as UserDoc);
        const byId = await usersById([String(body.q).trim()].filter((x) => /^[A-Za-z0-9]{20,40}$/.test(x)));
        out = { users: [...byId, ...list].filter((u) => u.uid !== uid).map(withOnline) };
        break;
      }
      case 'publicRooms': {
        const snap = await db().collection(COL.rooms).where('status', '==', 'lobby').where('settings.privacy', '==', 'public').limit(30).get();
        out = {
          rooms: snap.docs.map((d) => d.data() as RoomDoc)
            .filter((r) => Date.now() - r.updatedAt < 10 * 60_000 && r.seats.some((s) => s.kind === 'empty'))
            .map((r) => ({ code: r.code, host: (r.seats.find((s) => s.kind === 'human' && s.userId === r.hostId) as any)?.name ?? 'Host', players: r.seats.filter((s) => s.kind !== 'empty').length, maxPlayers: r.settings.maxPlayers })),
        };
        break;
      }
      case 'leaderboard': {
        const kind = body.kind === 'bot' ? 'bot' : 'pvp';
        const period = ['week', 'month'].includes(body.period) ? body.period : 'all';
        let pool: UserDoc[];
        if (body.scope === 'friends') {
          const snap = await db().collection(COL.users).doc(uid).collection('friends').where('status', '==', 'accepted').get();
          pool = await usersById([uid, ...snap.docs.map((d) => d.id)]);
        } else if (period === 'all') {
          const snap = await db().collection(COL.users).orderBy(kind === 'pvp' ? 'rating' : 'botRating', 'desc').limit(200).get();
          pool = snap.docs.map((d) => d.data() as UserDoc);
        } else {
          const key = period === 'week' ? weekKey(Date.now()) : monthKey(Date.now());
          const snap = await db().collection(COL.users).where(`${period}.key`, '==', key).limit(500).get();
          pool = snap.docs.map((d) => d.data() as UserDoc);
        }
        const rows = pool.filter((u) => u.gamesPlayed > 0).map((u) => {
          if (period === 'all') return { user: toPublicUser(u), score: kind === 'pvp' ? u.rating : u.botRating, wins: kind === 'pvp' ? u.pvpWins : u.botWins };
          const per = period === 'week' ? u.week : u.month;
          const current = per.key === (period === 'week' ? weekKey(Date.now()) : monthKey(Date.now()));
          return { user: toPublicUser(u), score: current ? (kind === 'pvp' ? per.pvpGain : per.botGain) : 0, wins: current ? (kind === 'pvp' ? per.pvpWins : per.botWins) : 0 };
        });
        if (period !== 'all') rows.sort((a, b) => b.wins - a.wins || b.score - a.score);
        else rows.sort((a, b) => b.score - a.score || b.wins - a.wins);
        out = { rows: rows.filter((r) => period === 'all' || r.wins > 0 || r.score !== 0).slice(0, 100) };
        break;
      }
      default:
        throw new GameError('unknown', 'Unknown action');
    }
    return res.status(200).json(out);
  } catch (e: any) {
    if (e instanceof GameError) return res.status(e.status).json({ error: e.message, code: e.code });
    if (e instanceof EngineError) return res.status(400).json({ error: e.message, code: e.code });
    console.error('[api/game]', e);
    return res.status(500).json({ error: 'Server error', code: 'server' });
  }
}
