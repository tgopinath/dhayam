/**
 * Rules tests for the THAAYAM CLUBS block (and a sanity check of THAAYAM CORE), run against the Firestore
 * emulator with `npm run test:rules`. Most writes go through the app's own data layer (src/clubs/clubData.ts),
 * so these tests check that the app's batches pass and that hand-made writes that break a limit are refused.
 * RULES_FILE=firebase/firestore.merged.rules runs them against the merged file before a deploy.
 */
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import {
  collection, deleteDoc, doc, getDoc, getDocs, increment, query, serverTimestamp, setDoc, Timestamp, updateDoc, where, writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ClubError, approve, closeClub, createClub, getClub, joinByCode, joinOpen, leaveClub, newInviteCode, postTable, react, recordResult,
  removeMember, requestJoin, setJoinMode, setPresence, setRole, setTableStatus, weeklyRanking, clubBoard, type Me,
} from '../../src/clubs/clubData';
import { clubWeek } from '../../src/clubs/shared';

let env: RulesTestEnvironment;
const PROJECT = 'demo-dhayam';

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: readFileSync(process.env.RULES_FILE ?? join(__dirname, '..', '..', 'firestore.rules'), 'utf8'), host: '127.0.0.1', port: 8287 },
  });
});
afterAll(async () => { await env?.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); });

const dbOf = (uid: string) => env.authenticatedContext(uid).firestore() as unknown as Firestore;
const anon = () => env.unauthenticatedContext().firestore() as unknown as Firestore;
const me = (uid: string, name = uid.toUpperCase()): Me => ({ uid, name, avatar: '🙂' });
const seed = (fn: (db: Firestore) => Promise<unknown>) => env.withSecurityRulesDisabled(async (ctx) => { await fn(ctx.firestore() as unknown as Firestore); });

async function inviteOf(cid: string) {
  let code = '';
  await seed(async (db) => { code = (await getDoc(doc(db, 'dhayam_clubs', cid, 'meta', 'invite'))).data()!.code; });
  return code;
}

/** Owner 'own' creates an open club; 'mem' joins. */
async function clubWithMember(joinMode: 'open' | 'approval' = 'open') {
  const cid = await createClub(dbOf('own'), me('own'), { name: 'Madurai Tigers', emblem: '🐅', joinMode });
  if (joinMode === 'open') await joinOpen(dbOf('mem'), me('mem'), cid);
  else await joinByCode(dbOf('mem'), me('mem'), await inviteOf(cid));
  return cid;
}

/** A finished club game written the way api/game.ts writes it (server only — rules disabled). */
async function serverGame(gid: string, over: Record<string, unknown> = {}) {
  await seed((db) => setDoc(doc(db, 'dhayam_games', gid), {
    room: 'ABCDEF', status: 'finished', rated: 'pvp', club: 'X', winner: 'own', ranking: [0, 1, 2],
    players: [{ id: 'own', name: 'OWN', kind: 'human' }, { id: 'mem', name: 'MEM', kind: 'human' }, { id: 'bot:2', name: 'Kannan', kind: 'bot' }],
    playerIds: ['own', 'mem'], completedAt: Date.now(), ...over,
  }));
}

describe('creating clubs', () => {
  it('the app batch creates a club with owner, unique name, invite code and stats', async () => {
    const cid = await createClub(dbOf('own'), me('own'), { name: 'Madurai Tigers', emblem: '🐅', joinMode: 'open' });
    const c = await getClub(dbOf('x'), cid);
    expect(c).toMatchObject({ name: 'Madurai Tigers', memberCount: 1, ownerId: 'own', games: 0, week: { key: clubWeek(Date.now()), games: 0 } });
    expect(await inviteOf(cid)).toMatch(/^[A-HJKMNP-Z2-9]{6}$/);
  });

  it('accepts Tamil names', async () => {
    await assertSucceeds(createClub(dbOf('own'), me('own'), { name: 'மதுரை புலிகள்', emblem: '🐅', joinMode: 'open' }));
  });

  it('refuses a second club for the same owner and a taken name', async () => {
    await createClub(dbOf('own'), me('own'), { name: 'Kovai Kings', emblem: '🐅', joinMode: 'open' });
    await expect(createClub(dbOf('own'), me('own'), { name: 'Other Name', emblem: '🐅', joinMode: 'open' })).rejects.toMatchObject({ code: 'ownsOne' });
    await expect(createClub(dbOf('b'), me('b'), { name: 'kovai kings', emblem: '🐅', joinMode: 'open' })).rejects.toMatchObject({ code: 'nameTaken' });
  });

  it('rules refuse blocked, badly formed or impersonating names even when the app check is skipped', async () => {
    const raw = (uid: string, name: string, code: string) => {
      const db = dbOf(uid);
      const cid = `club${Math.random().toString(36).slice(2, 12)}`;
      const key = name.toLowerCase();
      const b = writeBatch(db);
      b.set(doc(db, 'dhayam_clubs', cid), { name, nameKey: key, emblem: '🐅', joinMode: 'open', ownerId: uid, memberCount: 1, lastMember: uid, games: 0, week: { key: clubWeek(Date.now()), games: 0 }, lastGame: '', createdAt: serverTimestamp() });
      b.set(doc(db, 'dhayam_clubs', cid, 'members', uid), { uid, name: 'OWN', avatar: '🙂', role: 'owner', via: 'owner', joinedAt: serverTimestamp() });
      b.set(doc(db, 'dhayam_club_names', key), { clubId: cid });
      b.set(doc(db, 'dhayam_club_owners', uid), { clubId: cid });
      b.set(doc(db, 'dhayam_clubs', cid, 'stats', 'all'), { wins: {}, last: '' });
      b.set(doc(db, 'dhayam_clubs', cid, 'meta', 'invite'), { code });
      b.set(doc(db, 'dhayam_club_codes', code), { clubId: cid });
      return b.commit();
    };
    // control: the same hand-made batch passes with a good name
    await assertSucceeds(raw('good', 'Nellai Stars 2', 'ABCDEF'));
    const bad = ['Fu ck club', 'The shit', 'Club<script>', 'ab', 'Two  spaces', ' Lead space', 'Official Thaayam', 'Punda Gang', 'x'.repeat(25), 'தேவடியா கிளப்', 'Emoji 🎲 club'];
    for (const [i, name] of bad.entries()) await assertFails(raw(`o${i}`, name, 'GHJKMN'));
  });

  it('refuses a club with a forged member count or a fake owner', async () => {
    const db = dbOf('own');
    const b = writeBatch(db);
    b.set(doc(db, 'dhayam_clubs', 'clubforged1'), { name: 'Forged Club', nameKey: 'forged club', emblem: '🐅', joinMode: 'open', ownerId: 'own', memberCount: 40, lastMember: 'own', games: 0, week: { key: clubWeek(Date.now()), games: 0 }, lastGame: '', createdAt: serverTimestamp() });
    b.set(doc(db, 'dhayam_clubs', 'clubforged1', 'members', 'own'), { uid: 'own', name: 'OWN', avatar: '🙂', role: 'owner', via: 'owner', joinedAt: serverTimestamp() });
    b.set(doc(db, 'dhayam_club_names', 'forged club'), { clubId: 'clubforged1' });
    b.set(doc(db, 'dhayam_club_owners', 'own'), { clubId: 'clubforged1' });
    await assertFails(b.commit());
    await assertFails(setDoc(doc(dbOf('x'), 'dhayam_clubs', 'clubforged2', 'members', 'x'), { uid: 'x', name: 'X', avatar: '🙂', role: 'owner', via: 'owner', joinedAt: serverTimestamp() }));
  });
});

describe('reading', () => {
  it('signed-in people read the club card; only members read what is inside', async () => {
    const cid = await clubWithMember();
    await assertSucceeds(getDoc(doc(dbOf('stranger'), 'dhayam_clubs', cid)));
    await assertFails(getDoc(doc(anon(), 'dhayam_clubs', cid)));
    for (const sub of ['members', 'presence', 'reactions', 'tables', 'games', 'stats']) {
      await assertFails(getDocs(collection(dbOf('stranger'), 'dhayam_clubs', cid, sub)));
      await assertSucceeds(getDocs(collection(dbOf('mem'), 'dhayam_clubs', cid, sub)));
    }
    await assertFails(getDoc(doc(dbOf('stranger'), 'dhayam_clubs', cid, 'meta', 'invite')));
    await assertSucceeds(getDoc(doc(dbOf('mem'), 'dhayam_clubs', cid, 'meta', 'invite')));
    // codes can be looked up one at a time but never listed
    await assertFails(getDocs(collection(dbOf('stranger'), 'dhayam_club_codes')));
    await assertSucceeds(getDoc(doc(dbOf('stranger'), 'dhayam_club_codes', await inviteOf(cid))));
    // join requests: admins list them; members do not
    await assertSucceeds(getDocs(collection(dbOf('own'), 'dhayam_clubs', cid, 'requests')));
    await assertFails(getDocs(collection(dbOf('mem'), 'dhayam_clubs', cid, 'requests')));
  });

  it('weekly ranking across clubs is a plain query on week.key', async () => {
    const cid = await clubWithMember();
    await seed((db) => updateDoc(doc(db, 'dhayam_clubs', cid), { week: { key: clubWeek(Date.now()), games: 3 } }));
    const ranked = await weeklyRanking(dbOf('stranger'));
    expect(ranked.map((c) => c.id)).toEqual([cid]);
  });
});

describe('joining and leaving', () => {
  it('open clubs: join bumps memberCount; joining without the count is refused', async () => {
    const cid = await clubWithMember();
    expect((await getClub(dbOf('own'), cid))!.memberCount).toBe(2);
    await assertFails(setDoc(doc(dbOf('c'), 'dhayam_clubs', cid, 'members', 'c'), { uid: 'c', name: 'C', avatar: '🙂', role: 'member', via: 'open', joinedAt: serverTimestamp() }));
    // cannot join as admin, or add someone else
    const db = dbOf('c');
    const b = writeBatch(db);
    b.set(doc(db, 'dhayam_clubs', cid, 'members', 'c'), { uid: 'c', name: 'C', avatar: '🙂', role: 'admin', via: 'open', joinedAt: serverTimestamp() });
    b.update(doc(db, 'dhayam_clubs', cid), { memberCount: increment(1), lastMember: 'c' });
    await assertFails(b.commit());
    const b2 = writeBatch(db);
    b2.set(doc(db, 'dhayam_clubs', cid, 'members', 'd'), { uid: 'd', name: 'D', avatar: '🙂', role: 'member', via: 'open', joinedAt: serverTimestamp() });
    b2.update(doc(db, 'dhayam_clubs', cid), { memberCount: increment(1), lastMember: 'd' });
    await assertFails(b2.commit());
    // count bumped by 2 for one member
    const b3 = writeBatch(db);
    b3.set(doc(db, 'dhayam_clubs', cid, 'members', 'c'), { uid: 'c', name: 'C', avatar: '🙂', role: 'member', via: 'open', joinedAt: serverTimestamp() });
    b3.update(doc(db, 'dhayam_clubs', cid), { memberCount: increment(2), lastMember: 'c' });
    await assertFails(b3.commit());
  });

  it('approval clubs need an approved request or the invite code', async () => {
    const cid = await createClub(dbOf('own'), me('own'), { name: 'Vaigai Kites', emblem: '🪷', joinMode: 'approval' });
    await expect(joinOpen(dbOf('c'), me('c'), cid)).rejects.toBeInstanceOf(ClubError);
    await requestJoin(dbOf('c'), me('c'), cid);
    await assertFails(approve(dbOf('c'), cid, { uid: 'c', name: 'C', avatar: '🙂' })); // cannot approve yourself
    await approve(dbOf('own'), cid, { uid: 'c', name: 'C', avatar: '🙂' });
    expect((await getClub(dbOf('own'), cid))!.memberCount).toBe(2);
    await assertFails(approve(dbOf('own'), cid, { uid: 'z', name: 'Z', avatar: '🙂' })); // no request from z
    await joinByCode(dbOf('d'), me('d'), await inviteOf(cid));
    expect((await getClub(dbOf('own'), cid))!.memberCount).toBe(3);
    await expect(joinByCode(dbOf('e'), me('e'), 'ZZZZZZ')).rejects.toMatchObject({ code: 'badCode' });
    // open requests are impossible on an open club
    await setJoinMode(dbOf('own'), cid, 'open');
    await assertFails(requestJoin(dbOf('f'), me('f'), cid));
  });

  it('a new invite code retires the old one', async () => {
    const cid = await clubWithMember();
    const old = await inviteOf(cid);
    await assertFails(newInviteCode(dbOf('mem'), cid, old));
    const fresh = await newInviteCode(dbOf('own'), cid, old);
    await expect(joinByCode(dbOf('c'), me('c'), old)).rejects.toMatchObject({ code: 'badCode' });
    await joinByCode(dbOf('c'), me('c'), fresh);
  });

  it('the 50-member cap holds', async () => {
    const cid = await clubWithMember();
    await seed((db) => updateDoc(doc(db, 'dhayam_clubs', cid), { memberCount: 50 }));
    const db = dbOf('late');
    const b = writeBatch(db);
    b.set(doc(db, 'dhayam_clubs', cid, 'members', 'late'), { uid: 'late', name: 'L', avatar: '🙂', role: 'member', via: 'open', joinedAt: serverTimestamp() });
    b.update(doc(db, 'dhayam_clubs', cid), { memberCount: increment(1), lastMember: 'late' });
    await assertFails(b.commit());
    await expect(joinOpen(dbOf('late'), me('late'), cid)).rejects.toMatchObject({ code: 'full' });
  });

  it('members leave; the owner cannot leave but can close the club when alone', async () => {
    const cid = await clubWithMember();
    await assertFails(leaveClub(dbOf('own'), me('own'), cid));
    const club = (await getClub(dbOf('own'), cid))!;
    await assertFails(closeClub(dbOf('own'), me('own'), club)); // someone else is still in
    await leaveClub(dbOf('mem'), me('mem'), cid);
    expect((await getClub(dbOf('own'), cid))!.memberCount).toBe(1);
    await closeClub(dbOf('own'), me('own'), (await getClub(dbOf('own'), cid))!);
    expect(await getClub(dbOf('own'), cid)).toBeNull();
    // the name and the owner slot are free again
    await createClub(dbOf('own'), me('own'), { name: 'Madurai Tigers', emblem: '🐅', joinMode: 'open' });
  });
});

describe('roles', () => {
  it('owner promotes; admins remove members but not admins; members manage nobody; removed people are banned', async () => {
    const cid = await clubWithMember();
    await joinOpen(dbOf('c'), me('c'), cid);
    await joinOpen(dbOf('d'), me('d'), cid);
    await assertFails(removeMember(dbOf('mem'), me('mem'), cid, 'c'));
    await assertFails(setRole(dbOf('mem'), cid, 'mem', 'admin')); // cannot promote yourself
    await setRole(dbOf('own'), cid, 'mem', 'admin');
    await assertFails(setRole(dbOf('mem'), cid, 'c', 'admin')); // admins do not promote
    await setRole(dbOf('own'), cid, 'd', 'admin');
    await assertFails(removeMember(dbOf('mem'), me('mem'), cid, 'd')); // admin cannot remove an admin
    await assertFails(removeMember(dbOf('mem'), me('mem'), cid, 'own'));
    await removeMember(dbOf('mem'), me('mem'), cid, 'c');
    expect((await getClub(dbOf('own'), cid))!.memberCount).toBe(3);
    await expect(joinOpen(dbOf('c'), me('c'), cid)).rejects.toMatchObject({ code: 'banned' });
    await assertFails(requestJoin(dbOf('c'), me('c'), cid));
    await removeMember(dbOf('own'), me('own'), cid, 'd'); // owner can remove an admin
    await assertFails(setJoinMode(dbOf('c'), cid, 'approval'));
    await setJoinMode(dbOf('mem'), cid, 'approval');
  });
});

describe('presence', () => {
  it('only you write your presence, stamped with server time, at most every 10 s', async () => {
    const cid = await clubWithMember();
    await assertSucceeds(setPresence(dbOf('mem'), me('mem'), cid, 'lobby'));
    await assertFails(setPresence(dbOf('mem'), me('mem'), cid, 'lobby')); // too soon, same state
    await assertSucceeds(setPresence(dbOf('mem'), me('mem'), cid, 'playing')); // state change is fine
    await assertFails(setDoc(doc(dbOf('own'), 'dhayam_clubs', cid, 'presence', 'mem'), { name: 'MEM', avatar: '🙂', state: 'lobby', at: serverTimestamp() }));
    await assertFails(setDoc(doc(dbOf('own'), 'dhayam_clubs', cid, 'presence', 'own'), { name: 'OWN', avatar: '🙂', state: 'lobby', at: Timestamp.fromMillis(Date.now() + 3_600_000) }));
    await assertFails(setPresence(dbOf('stranger'), me('stranger'), cid, 'lobby'));
  });
});

describe('reactions', () => {
  it('fixed keys only, from yourself, one every 3 s', async () => {
    const cid = await clubWithMember();
    await assertSucceeds(react(dbOf('mem'), me('mem'), cid, 'e_vanakkam', 0));
    await expect(react(dbOf('mem'), me('mem'), cid, 'p_gg', 1)).rejects.toMatchObject({ code: 'slowDown' });
    await expect(react(dbOf('own'), me('own'), cid, 'free text!', 0)).rejects.toMatchObject({ code: 'slowDown' });
    // a reaction without bumping lastReactAt, with a forged sender, or with extra text
    const db = dbOf('own');
    await assertFails(setDoc(doc(db, 'dhayam_clubs', cid, 'reactions', 'own_1'), { from: 'own', name: 'OWN', avatar: '🙂', key: 'e_fire', at: serverTimestamp() }));
    const b = writeBatch(db);
    b.update(doc(db, 'dhayam_clubs', cid, 'members', 'own'), { lastReactAt: serverTimestamp(), reacts: increment(1) });
    b.set(doc(db, 'dhayam_clubs', cid, 'reactions', 'own_1'), { from: 'mem', name: 'MEM', avatar: '🙂', key: 'e_fire', at: serverTimestamp() });
    await assertFails(b.commit());
    const b2 = writeBatch(db);
    b2.update(doc(db, 'dhayam_clubs', cid, 'members', 'own'), { lastReactAt: serverTimestamp(), reacts: increment(1) });
    b2.set(doc(db, 'dhayam_clubs', cid, 'reactions', 'own_1'), { from: 'own', name: 'OWN', avatar: '🙂', key: 'e_fire', text: 'hello', at: serverTimestamp() });
    await assertFails(b2.commit());
    // two reactions in one batch
    const b3 = writeBatch(db);
    b3.update(doc(db, 'dhayam_clubs', cid, 'members', 'own'), { lastReactAt: serverTimestamp(), reacts: increment(1) });
    b3.set(doc(db, 'dhayam_clubs', cid, 'reactions', 'own_1'), { from: 'own', name: 'OWN', avatar: '🙂', key: 'e_fire', at: serverTimestamp() });
    b3.set(doc(db, 'dhayam_clubs', cid, 'reactions', 'own_2'), { from: 'own', name: 'OWN', avatar: '🙂', key: 'e_fire', at: serverTimestamp() });
    await assertFails(b3.commit());
    await assertSucceeds(react(dbOf('own'), me('own'), cid, 'e_fire', 0));
    await new Promise((r) => setTimeout(r, 3100));
    await assertSucceeds(react(dbOf('mem'), me('mem'), cid, 'p_gg', 1));
    await expect(react(dbOf('stranger'), me('stranger'), cid, 'e_fire', 0)).rejects.toMatchObject({ code: 'slowDown' });
  });
});

describe('tables', () => {
  it('members post tables; only the host updates them', async () => {
    const cid = await clubWithMember();
    await assertSucceeds(postTable(dbOf('mem'), me('mem'), cid, 'ABCDEF', 4));
    await assertFails(postTable(dbOf('stranger'), me('stranger'), cid, 'GHJKMN', 4));
    await assertFails(postTable(dbOf('own'), me('own'), cid, 'GHJKMN', 9));
    await assertFails(setTableStatus(dbOf('own'), cid, 'ABCDEF', 'playing'));
    await assertSucceeds(setTableStatus(dbOf('mem'), cid, 'ABCDEF', 'playing'));
    await assertSucceeds(deleteDoc(doc(dbOf('own'), 'dhayam_clubs', cid, 'tables', 'ABCDEF'))); // owner tidies
  });
});

describe('club results', () => {
  it('a player records a finished club game; counters move once; the leaderboard follows', async () => {
    const cid = await clubWithMember();
    await joinOpen(dbOf('watcher'), me('watcher'), cid);
    await serverGame('G1', { club: cid, winner: 'own' });
    expect(await recordResult(dbOf('watcher'), me('watcher'), cid, 'G1')).toBe(false); // did not play
    expect(await recordResult(dbOf('mem'), me('mem'), cid, 'G1')).toBe(true);
    expect(await recordResult(dbOf('own'), me('own'), cid, 'G1')).toBe(false); // already recorded
    const c = (await getClub(dbOf('own'), cid))!;
    expect(c.games).toBe(1);
    expect(c.week).toEqual({ key: clubWeek(Date.now()), games: 1 });
    await serverGame('G2', { club: cid, winner: 'mem' });
    await serverGame('G3', { club: cid, winner: 'mem' });
    await serverGame('G4', { club: cid, winner: null }); // a bot won
    for (const g of ['G2', 'G3', 'G4']) expect(await recordResult(dbOf('own'), me('own'), cid, g)).toBe(true);
    const members = (await getDocs(collection(dbOf('own'), 'dhayam_clubs', cid, 'members'))).docs.map((d) => d.data() as any);
    const week = await clubBoard(dbOf('own'), cid, 'week', members);
    expect(week.map((r) => [r.id, r.wins, r.games])).toEqual([['mem', 2, 4], ['own', 1, 4]]);
    const all = await clubBoard(dbOf('own'), cid, 'all', members);
    expect(all.map((r) => [r.id, r.wins])).toEqual([['mem', 2], ['own', 1]]);
    expect((await getClub(dbOf('own'), cid))!.week.games).toBe(4);
  });

  it('refuses tampered, unfinished, other-club and counter-only writes', async () => {
    const cid = await clubWithMember();
    await serverGame('G1', { club: cid, winner: 'own' });
    const db = dbOf('mem');
    const forged = (over: Record<string, unknown>, statsWinner: string | null = 'mem') => {
      const b = writeBatch(db);
      b.set(doc(db, 'dhayam_clubs', cid, 'games', 'G1'), {
        gameId: 'G1', winner: 'mem', players: [{ id: 'own', name: 'OWN', kind: 'human' }, { id: 'mem', name: 'MEM', kind: 'human' }, { id: 'bot:2', name: 'Kannan', kind: 'bot' }],
        playerIds: ['own', 'mem'], completedAt: 0, week: 0, by: 'mem', at: serverTimestamp(), ...over,
      });
      b.update(doc(db, 'dhayam_clubs', cid), { games: increment(1), lastGame: 'G1' });
      if (statsWinner) b.update(doc(db, 'dhayam_clubs', cid, 'stats', 'all'), { [`wins.${statsWinner}`]: increment(1), last: 'G1' });
      return b.commit();
    };
    await assertFails(forged({})); // winner says mem; the server says own
    // counters alone
    await assertFails(updateDoc(doc(db, 'dhayam_clubs', cid), { games: increment(1), lastGame: 'G1' }));
    await assertFails(updateDoc(doc(db, 'dhayam_clubs', cid, 'stats', 'all'), { 'wins.mem': increment(5), last: 'G1' }));
    await serverGame('G5', { club: cid, status: 'playing' });
    expect(await recordResult(db, me('mem'), cid, 'G5')).toBe(false);
    await serverGame('G6', { club: 'someOtherClub1' });
    expect(await recordResult(db, me('mem'), cid, 'G6')).toBe(false);
    await serverGame('G7', { club: cid, status: 'abandoned' });
    expect(await recordResult(db, me('mem'), cid, 'G7')).toBe(false);
    // clients can never write the server's game docs
    await assertFails(setDoc(doc(db, 'dhayam_games', 'G8'), { club: cid, status: 'finished', winner: 'mem', playerIds: ['mem'], players: [], completedAt: Date.now() }));
    expect((await getClub(dbOf('own'), cid))!.games).toBe(0);
  });
});

describe('THAAYAM CORE block still works', () => {
  it('own heartbeat only; rooms readable only by seated members', async () => {
    await seed(async (db) => {
      await setDoc(doc(db, 'dhayam_users', 'u1'), { uid: 'u1', lastSeen: 1, matchRoom: null });
      await setDoc(doc(db, 'dhayam_rooms', 'ABCDEF'), { code: 'ABCDEF', memberIds: ['u1'], voice: [] });
    });
    await assertSucceeds(updateDoc(doc(dbOf('u1'), 'dhayam_users', 'u1'), { lastSeen: 2 }));
    await assertFails(updateDoc(doc(dbOf('u2'), 'dhayam_users', 'u1'), { lastSeen: 2 }));
    await assertSucceeds(getDoc(doc(dbOf('u1'), 'dhayam_rooms', 'ABCDEF')));
    await assertFails(getDoc(doc(dbOf('u2'), 'dhayam_rooms', 'ABCDEF')));
    await assertFails(getDocs(query(collection(dbOf('u2'), 'dhayam_invites'), where('to', '==', 'u1'))));
  });
});
