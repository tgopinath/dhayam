/**
 * Clubs data layer on Firestore. Every write here is a batch/transaction shaped exactly as the
 * THAAYAM CLUBS block of firestore.rules expects; the rules tests run these same functions.
 *
 *   dhayam_clubs/{cid}                     public card: name, nameKey, emblem, joinMode, ownerId, memberCount,
 *                                          lastMember, games, week {key, games}, lastGame, createdAt
 *     members/{uid}                        uid, name, avatar, role, via, joinedAt, lastReactAt?, reacts?
 *     requests/{uid}  bans/{uid}           approval requests; removed people
 *     presence/{uid}                       name, avatar, state 'lobby'|'playing', at (server time)
 *     reactions/{uid_n}                    from, name, avatar, key, at
 *     tables/{roomCode}                    code, hostId, hostName, size, status 'open'|'playing', at
 *     games/{gameId}                       copy of the server's finished dhayam_games doc (+ week, by, at)
 *     stats/all                            wins {uid: n}, last
 *     meta/invite                          code
 *   dhayam_club_codes/{code}   {clubId}    invite-code lookup (get only)
 *   dhayam_club_names/{nameKey} {clubId}   unique names
 *   dhayam_club_owners/{uid}  {clubId}     one owned club per person
 *   dhayam_club_users/{uid}   {clubs: []}  my club ids
 */
import {
  arrayRemove, arrayUnion, collection, deleteDoc, doc, getDoc, getDocs, increment, limit, onSnapshot, orderBy, query,
  runTransaction, serverTimestamp, setDoc, updateDoc, where, writeBatch, type Firestore, type Unsubscribe,
} from 'firebase/firestore';
import {
  CLUB_MAX_JOINED, CLUB_MAX_MEMBERS, boardFromGames, clubWeek, nameKey, nameProblem, randomCode, rankClubs,
  type ClubGameRecord, type ClubRole, type JoinMode,
} from './shared';

export interface Me { uid: string; name: string; avatar: string }
export interface Club {
  id: string; name: string; nameKey: string; emblem: string; joinMode: JoinMode; ownerId: string; memberCount: number;
  games: number; week: { key: number; games: number }; lastGame: string; lastMember: string;
}
export interface Member { uid: string; name: string; avatar: string; role: ClubRole; via: string; joinedAt?: any; lastReactAt?: any; reacts?: number }
export interface Presence { uid: string; name: string; avatar: string; state: 'lobby' | 'playing'; at: number }
export interface Reaction { id: string; from: string; name: string; avatar: string; key: string; at: number }
export interface Table { code: string; hostId: string; hostName: string; size: number; status: 'open' | 'playing'; at: number }

export class ClubError extends Error {
  constructor(public code: 'length' | 'chars' | 'spaces' | 'blocked' | 'nameTaken' | 'ownsOne' | 'tooMany' | 'badCode' | 'full' | 'banned' | 'failed' | 'slowDown', message?: string) {
    super(message ?? code);
  }
}

const C = { clubs: 'dhayam_clubs', codes: 'dhayam_club_codes', names: 'dhayam_club_names', owners: 'dhayam_club_owners', users: 'dhayam_club_users', games: 'dhayam_games' };
const ms = (t: any): number => (t && typeof t.toMillis === 'function' ? t.toMillis() : typeof t === 'number' ? t : Date.now());
const label = (s: string, max: number) => (s || '?').slice(0, max);
const clubOf = (id: string, d: any): Club => ({ id, ...d });

// ───────────────────────── create / join / leave ─────────────────────────

export async function createClub(db: Firestore, me: Me, opts: { name: string; emblem: string; joinMode: JoinMode }): Promise<string> {
  const name = opts.name.trim().replace(/\s+/g, ' ');
  const problem = nameProblem(name);
  if (problem) throw new ClubError(problem);
  const key = nameKey(name);
  if ((await getDoc(doc(db, C.owners, me.uid))).exists()) throw new ClubError('ownsOne');
  if ((await getDoc(doc(db, C.names, key))).exists()) throw new ClubError('nameTaken');
  const mine = await myClubIds(db, me.uid);
  if (mine.length >= CLUB_MAX_JOINED) throw new ClubError('tooMany');
  const cid = doc(collection(db, C.clubs)).id;
  let code = randomCode();
  for (let i = 0; i < 5 && (await getDoc(doc(db, C.codes, code))).exists(); i++) code = randomCode();
  const b = writeBatch(db);
  b.set(doc(db, C.clubs, cid), {
    name, nameKey: key, emblem: opts.emblem, joinMode: opts.joinMode, ownerId: me.uid, memberCount: 1, lastMember: me.uid,
    games: 0, week: { key: clubWeek(Date.now()), games: 0 }, lastGame: '', createdAt: serverTimestamp(),
  });
  b.set(doc(db, C.clubs, cid, 'members', me.uid), { uid: me.uid, name: label(me.name, 24), avatar: label(me.avatar, 8), role: 'owner', via: 'owner', joinedAt: serverTimestamp() });
  b.set(doc(db, C.names, key), { clubId: cid });
  b.set(doc(db, C.owners, me.uid), { clubId: cid });
  b.set(doc(db, C.clubs, cid, 'stats', 'all'), { wins: {}, last: '' });
  b.set(doc(db, C.clubs, cid, 'meta', 'invite'), { code });
  b.set(doc(db, C.codes, code), { clubId: cid });
  b.set(doc(db, C.users, me.uid), { clubs: arrayUnion(cid) }, { merge: true });
  await b.commit().catch(rethrow);
  return cid;
}

function rethrow(e: any): never {
  if (e instanceof ClubError) throw e;
  throw new ClubError('failed', e?.message);
}

async function joinWith(db: Firestore, me: Me, cid: string, via: string) {
  const club = await getClub(db, cid);
  if (!club) throw new ClubError('badCode');
  if (club.memberCount >= CLUB_MAX_MEMBERS) throw new ClubError('full');
  if ((await myClubIds(db, me.uid)).length >= CLUB_MAX_JOINED) throw new ClubError('tooMany');
  if ((await getDoc(doc(db, C.clubs, cid, 'bans', me.uid)).catch(() => null))?.exists()) throw new ClubError('banned');
  const b = writeBatch(db);
  b.set(doc(db, C.clubs, cid, 'members', me.uid), { uid: me.uid, name: label(me.name, 24), avatar: label(me.avatar, 8), role: 'member', via, joinedAt: serverTimestamp() });
  b.update(doc(db, C.clubs, cid), { memberCount: increment(1), lastMember: me.uid });
  b.set(doc(db, C.users, me.uid), { clubs: arrayUnion(cid) }, { merge: true });
  await b.commit().catch(rethrow);
}

export const joinOpen = (db: Firestore, me: Me, cid: string) => joinWith(db, me, cid, 'open');

export async function joinByCode(db: Firestore, me: Me, rawCode: string): Promise<string> {
  const code = rawCode.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const snap = code.length === 6 ? await getDoc(doc(db, C.codes, code)).catch(() => null) : null;
  const cid = snap?.exists() ? (snap.data().clubId as string) : null;
  if (!cid) throw new ClubError('badCode');
  if ((await getDoc(doc(db, C.clubs, cid, 'members', me.uid)).catch(() => null))?.exists()) return cid;
  await joinWith(db, me, cid, code);
  return cid;
}

export async function requestJoin(db: Firestore, me: Me, cid: string) {
  await setDoc(doc(db, C.clubs, cid, 'requests', me.uid), { uid: me.uid, name: label(me.name, 24), avatar: label(me.avatar, 8), at: serverTimestamp() }).catch(rethrow);
}

export async function hasRequested(db: Firestore, uid: string, cid: string) {
  return (await getDoc(doc(db, C.clubs, cid, 'requests', uid)).catch(() => null))?.exists() ?? false;
}

export async function approve(db: Firestore, cid: string, req: { uid: string; name: string; avatar: string }) {
  const b = writeBatch(db);
  b.set(doc(db, C.clubs, cid, 'members', req.uid), { uid: req.uid, name: label(req.name, 24), avatar: label(req.avatar, 8), role: 'member', via: 'approved', joinedAt: serverTimestamp() });
  b.delete(doc(db, C.clubs, cid, 'requests', req.uid));
  b.update(doc(db, C.clubs, cid), { memberCount: increment(1), lastMember: req.uid });
  await b.commit().catch(rethrow);
}

export const decline = (db: Firestore, cid: string, uid: string) => deleteDoc(doc(db, C.clubs, cid, 'requests', uid)).catch(rethrow);

export async function leaveClub(db: Firestore, me: Me, cid: string) {
  const b = writeBatch(db);
  b.delete(doc(db, C.clubs, cid, 'members', me.uid));
  b.update(doc(db, C.clubs, cid), { memberCount: increment(-1), lastMember: me.uid });
  await b.commit().catch(rethrow);
  await deleteDoc(doc(db, C.clubs, cid, 'presence', me.uid)).catch(() => undefined);
  await setDoc(doc(db, C.users, me.uid), { clubs: arrayRemove(cid) }, { merge: true }).catch(() => undefined);
}

/** Remove a member (owner/admin). Also bans them, so they cannot simply rejoin an open club. */
export async function removeMember(db: Firestore, me: Me, cid: string, uid: string) {
  const b = writeBatch(db);
  b.delete(doc(db, C.clubs, cid, 'members', uid));
  b.update(doc(db, C.clubs, cid), { memberCount: increment(-1), lastMember: uid });
  b.set(doc(db, C.clubs, cid, 'bans', uid), { by: me.uid, at: serverTimestamp() });
  await b.commit().catch(rethrow);
  await deleteDoc(doc(db, C.clubs, cid, 'presence', uid)).catch(() => undefined);
}

export const setRole = (db: Firestore, cid: string, uid: string, role: 'admin' | 'member') => updateDoc(doc(db, C.clubs, cid, 'members', uid), { role }).catch(rethrow);
export const setJoinMode = (db: Firestore, cid: string, joinMode: JoinMode) => updateDoc(doc(db, C.clubs, cid), { joinMode }).catch(rethrow);

/** Owner closes the club once they are the only member. */
export async function closeClub(db: Firestore, me: Me, club: Club) {
  const invite = await getDoc(doc(db, C.clubs, club.id, 'meta', 'invite')).catch(() => null);
  const b = writeBatch(db);
  b.delete(doc(db, C.clubs, club.id, 'members', me.uid));
  b.delete(doc(db, C.clubs, club.id));
  b.delete(doc(db, C.names, club.nameKey));
  b.delete(doc(db, C.owners, me.uid));
  if (invite?.exists()) b.delete(doc(db, C.codes, invite.data().code));
  await b.commit().catch(rethrow);
  await deleteDoc(doc(db, C.clubs, club.id, 'presence', me.uid)).catch(() => undefined);
  await setDoc(doc(db, C.users, me.uid), { clubs: arrayRemove(club.id) }, { merge: true }).catch(() => undefined);
}

export async function newInviteCode(db: Firestore, cid: string, old: string | null) {
  const code = randomCode();
  const b = writeBatch(db);
  b.set(doc(db, C.codes, code), { clubId: cid });
  b.set(doc(db, C.clubs, cid, 'meta', 'invite'), { code });
  if (old) b.delete(doc(db, C.codes, old));
  await b.commit().catch(rethrow);
  return code;
}

// ───────────────────────── presence / reactions / tables ─────────────────────────

export function setPresence(db: Firestore, me: Me, cid: string, state: 'lobby' | 'playing') {
  return setDoc(doc(db, C.clubs, cid, 'presence', me.uid), { name: label(me.name, 24), avatar: label(me.avatar, 8), state, at: serverTimestamp() });
}
export const clearPresence = (db: Firestore, uid: string, cid: string) => deleteDoc(doc(db, C.clubs, cid, 'presence', uid));

/** Send a fixed reaction. `reacts` is my member doc's current counter (the new reaction id is uid_(reacts+1)). */
export async function react(db: Firestore, me: Me, cid: string, key: string, reacts: number | undefined) {
  const n = (reacts ?? 0) + 1;
  const b = writeBatch(db);
  b.update(doc(db, C.clubs, cid, 'members', me.uid), { lastReactAt: serverTimestamp(), reacts: increment(1) });
  b.set(doc(db, C.clubs, cid, 'reactions', `${me.uid}_${n}`), { from: me.uid, name: label(me.name, 24), avatar: label(me.avatar, 8), key, at: serverTimestamp() });
  await b.commit().catch(() => {
    throw new ClubError('slowDown');
  });
}

export const postTable = (db: Firestore, me: Me, cid: string, code: string, size: number) =>
  setDoc(doc(db, C.clubs, cid, 'tables', code), { code, hostId: me.uid, hostName: label(me.name, 24), size, status: 'open', at: serverTimestamp() });
export const setTableStatus = (db: Firestore, cid: string, code: string, status: 'open' | 'playing') => updateDoc(doc(db, C.clubs, cid, 'tables', code), { status });
export const removeTable = (db: Firestore, cid: string, code: string) => deleteDoc(doc(db, C.clubs, cid, 'tables', code));

// ───────────────────────── results ─────────────────────────

/**
 * Record a finished club game from the server's dhayam_games doc. Any member who played it may do this;
 * the rules check every field against that doc, so the result cannot be altered. Returns false when it was
 * already recorded (or is not a finished club game).
 */
export async function recordResult(db: Firestore, me: Me, cid: string, gameId: string): Promise<boolean> {
  try {
    return await runTransaction(db, async (tx) => {
      const recRef = doc(db, C.clubs, cid, 'games', gameId);
      const g = await tx.get(doc(db, C.games, gameId));
      const club = await tx.get(doc(db, C.clubs, cid));
      const already = await tx.get(recRef).catch(() => null);
      if (already?.exists()) return false;
      if (!g.exists() || !club.exists()) return false;
      const gd = g.data();
      if (gd.club !== cid || gd.status !== 'finished' || !gd.playerIds?.includes(me.uid)) return false;
      const week = clubWeek(gd.completedAt);
      const cw = club.data().week as { key: number; games: number };
      const nextWeek = week > cw.key ? { key: week, games: 1 } : week === cw.key ? { key: week, games: cw.games + 1 } : cw;
      const rec: ClubGameRecord & { by: string; at: unknown } = {
        gameId, winner: gd.winner ?? null, players: gd.players, playerIds: gd.playerIds, completedAt: gd.completedAt, week, by: me.uid, at: serverTimestamp(),
      };
      tx.set(recRef, rec);
      tx.update(doc(db, C.clubs, cid), { games: increment(1), week: nextWeek, lastGame: gameId });
      if (rec.winner) tx.update(doc(db, C.clubs, cid, 'stats', 'all'), { [`wins.${rec.winner}`]: increment(1), last: gameId });
      return true;
    });
  } catch {
    return false;
  }
}

// ───────────────────────── reads ─────────────────────────

export async function getClub(db: Firestore, cid: string): Promise<Club | null> {
  const s = await getDoc(doc(db, C.clubs, cid)).catch(() => null);
  return s?.exists() ? clubOf(s.id, s.data()) : null;
}

export async function myClubIds(db: Firestore, uid: string): Promise<string[]> {
  const s = await getDoc(doc(db, C.users, uid)).catch(() => null);
  return (s?.exists() ? (s.data().clubs as string[]) : []) ?? [];
}

/** My clubs, with the ones I was removed from (or that closed) pruned from my list. */
export async function myClubs(db: Firestore, uid: string): Promise<(Club & { role: ClubRole })[]> {
  const ids = await myClubIds(db, uid);
  const out: (Club & { role: ClubRole })[] = [];
  const stale: string[] = [];
  await Promise.all(ids.map(async (id) => {
    const m = await getDoc(doc(db, C.clubs, id, 'members', uid)).catch(() => null);
    const c = m?.exists() ? await getClub(db, id) : null;
    if (c && m) out.push({ ...c, role: m.data()!.role });
    else stale.push(id);
  }));
  if (stale.length) await setDoc(doc(db, C.users, uid), { clubs: arrayRemove(...stale) }, { merge: true }).catch(() => undefined);
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export async function openClubs(db: Firestore): Promise<Club[]> {
  const s = await getDocs(query(collection(db, C.clubs), where('joinMode', '==', 'open'), limit(40)));
  return s.docs.map((d) => clubOf(d.id, d.data())).filter((c) => c.memberCount < CLUB_MAX_MEMBERS).sort((a, b) => b.memberCount - a.memberCount);
}

export async function searchClubs(db: Firestore, q: string): Promise<Club[]> {
  const k = q.trim().toLowerCase();
  if (k.length < 2) return [];
  const s = await getDocs(query(collection(db, C.clubs), where('nameKey', '>=', k), where('nameKey', '<', k + ''), limit(20)));
  return s.docs.map((d) => clubOf(d.id, d.data()));
}

/** Weekly ranking across clubs (equality on week.key only, so no composite index is needed). */
export async function weeklyRanking(db: Firestore, now = Date.now()): Promise<Club[]> {
  const w = clubWeek(now);
  const s = await getDocs(query(collection(db, C.clubs), where('week.key', '==', w), limit(200)));
  return rankClubs(s.docs.map((d) => clubOf(d.id, d.data())), w).slice(0, 50);
}

export async function clubHistory(db: Firestore, cid: string, n = 30): Promise<ClubGameRecord[]> {
  const s = await getDocs(query(collection(db, C.clubs, cid, 'games'), orderBy('completedAt', 'desc'), limit(n)));
  return s.docs.map((d) => d.data() as ClubGameRecord);
}

/** Club leaderboard. Week: wins and games from this week's records. All time: wins from stats/all. */
export async function clubBoard(db: Firestore, cid: string, period: 'week' | 'all', members: Member[], now = Date.now()) {
  const ids = new Set(members.map((m) => m.uid));
  if (period === 'week') {
    const s = await getDocs(query(collection(db, C.clubs, cid, 'games'), where('week', '==', clubWeek(now)), limit(500)));
    return boardFromGames(s.docs.map((d) => d.data() as ClubGameRecord), ids).filter((r) => r.wins > 0 || r.games > 0);
  }
  const st = await getDoc(doc(db, C.clubs, cid, 'stats', 'all'));
  const wins = (st.data()?.wins ?? {}) as Record<string, number>;
  return members.map((m) => ({ id: m.uid, name: m.name, wins: wins[m.uid] ?? 0, games: -1 }))
    .filter((r) => r.wins > 0).sort((a, b) => b.wins - a.wins || a.name.localeCompare(b.name));
}

// ───────────────────────── live lobby ─────────────────────────

export interface LobbyState {
  club: Club | null;
  members: Member[];
  presence: Presence[];
  reactions: Reaction[];
  tables: Table[];
  requests: { uid: string; name: string; avatar: string }[];
  invite: string | null;
  gone: boolean;
}

/** Live view of one club's hang-out. Calls `on` on every change; returns an unsubscribe. */
export function watchLobby(db: Firestore, uid: string, cid: string, on: (s: LobbyState) => void): Unsubscribe {
  const s: LobbyState = { club: null, members: [], presence: [], reactions: [], tables: [], requests: [], invite: null, gone: false };
  const emit = () => on({ ...s });
  const subs: Unsubscribe[] = [];
  let adminSubs: Unsubscribe[] = [];
  const quiet = () => undefined;
  subs.push(onSnapshot(doc(db, C.clubs, cid), (d) => {
    s.club = d.exists() ? clubOf(d.id, d.data()) : null;
    if (!d.exists()) s.gone = true;
    emit();
  }, quiet));
  subs.push(onSnapshot(collection(db, C.clubs, cid, 'members'), (q) => {
    s.members = q.docs.map((d) => d.data() as Member).sort((a, b) => rank(a.role) - rank(b.role) || a.name.localeCompare(b.name));
    const mine = s.members.find((m) => m.uid === uid);
    if (!mine) s.gone = true;
    const admin = mine && (mine.role === 'owner' || mine.role === 'admin');
    if (admin && !adminSubs.length) {
      adminSubs.push(onSnapshot(collection(db, C.clubs, cid, 'requests'), (r) => {
        s.requests = r.docs.map((x) => x.data() as any);
        emit();
      }, quiet));
    } else if (!admin && adminSubs.length) {
      adminSubs.forEach((u) => u());
      adminSubs = [];
      s.requests = [];
    }
    emit();
  }, () => {
    s.gone = true;
    emit();
  }));
  subs.push(onSnapshot(collection(db, C.clubs, cid, 'presence'), (q) => {
    s.presence = q.docs.map((d) => ({ uid: d.id, ...(d.data() as any), at: ms(d.data().at) }));
    emit();
  }, quiet));
  subs.push(onSnapshot(query(collection(db, C.clubs, cid, 'reactions'), orderBy('at', 'desc'), limit(30)), (q) => {
    s.reactions = q.docs.map((d) => ({ id: d.id, ...(d.data() as any), at: ms(d.data({ serverTimestamps: 'estimate' }).at) }));
    emit();
  }, quiet));
  subs.push(onSnapshot(collection(db, C.clubs, cid, 'tables'), (q) => {
    s.tables = q.docs.map((d) => ({ ...(d.data() as any), at: ms(d.data({ serverTimestamps: 'estimate' }).at) }));
    emit();
  }, quiet));
  subs.push(onSnapshot(doc(db, C.clubs, cid, 'meta', 'invite'), (d) => {
    s.invite = d.exists() ? d.data().code : null;
    emit();
  }, quiet));
  return () => {
    subs.forEach((u) => u());
    adminSubs.forEach((u) => u());
  };
}

const rank = (r: ClubRole) => (r === 'owner' ? 0 : r === 'admin' ? 1 : 2);
