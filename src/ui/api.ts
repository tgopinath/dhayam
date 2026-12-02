/**
 * Screen-facing data helpers on Firebase. Keeps the old `api(path)` call shape used by the screens,
 * mapping each path to an /api/game action or a direct Firestore read (own history, own profile).
 */
import { collection, doc, getDoc, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { ApiError, call, fb, firebaseConfigured } from './firebase';
import { net } from './net';

export { ApiError };

async function history() {
  const uid = fb().auth.currentUser?.uid;
  if (!uid) return [];
  const snap = await getDocs(query(collection(fb().db, 'dhayam_users', uid, 'history'), orderBy('createdAt', 'desc'), limit(30)));
  return snap.docs.map((d) => {
    const h = d.data();
    return { game_id: h.gameId, result: h.result, placement: h.placement, mode: h.mode, rated: h.rated, rating_change: h.ratingChange, captures: h.captures, opponents: h.opponents, created_at: h.createdAt };
  });
}

async function meDoc() {
  const uid = fb().auth.currentUser?.uid;
  if (!uid) throw new ApiError(401, 'auth', 'Sign in first');
  const d = net.userDoc ?? (await getDoc(doc(fb().db, 'dhayam_users', uid))).data();
  if (!d) throw new ApiError(401, 'profile', 'No profile');
  const modes = Object.entries((d.modes ?? {}) as Record<string, number>).sort((a, b) => b[1] - a[1]);
  return { achievements: d.achievements ?? [], favouriteMode: modes[0]?.[0] ?? null };
}

export async function api<T = any>(path: string, init: { method?: string; body?: any } = {}): Promise<T> {
  if (!firebaseConfigured()) throw new ApiError(0, 'config', 'Online play is not set up yet');
  const url = new URL(path, 'http://x');
  const p = url.pathname;
  const method = init.method ?? (init.body ? 'POST' : 'GET');
  const r = async (): Promise<any> => {
    if (p === '/api/rooms/public') return call('publicRooms');
    if (p === '/api/history') return { history: await history() };
    if (p === '/api/recent-opponents') {
      const seen = new Map<string, any>();
      for (const h of await history()) for (const o of h.opponents ?? []) if (o.userId && !seen.has(o.userId)) seen.set(o.userId, { ...o, online: false });
      return { opponents: [...seen.values()].slice(0, 12) };
    }
    if (p === '/api/friends' && method === 'GET') return call('friends');
    if (p === '/api/friends/request') return call('friendRequest', { userId: init.body.userId });
    if (p === '/api/friends/respond') return call('friendRespond', { userId: init.body.userId, accept: init.body.accept });
    if (p.startsWith('/api/friends/') && method === 'DELETE') return call('friendRemove', { userId: p.split('/').pop() });
    if (p === '/api/users/search') return call('search', { q: url.searchParams.get('q') ?? '' });
    if (p === '/api/leaderboard') return call('leaderboard', Object.fromEntries(url.searchParams));
    if (p === '/api/me' && method === 'GET') return { user: net.user, ...(await meDoc()) };
    if (p === '/api/me' && method === 'PATCH') return call('profile', { name: init.body.username, avatar: init.body.avatar });
    throw new ApiError(404, 'notfound', 'Unknown request');
  };
  return r();
}
