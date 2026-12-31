/**
 * App-wide club glue: presence heartbeat, the language choice, and keeping a club table's
 * listing and result in step with the online room (any player records the finished game).
 */
import { useEffect, useState } from 'react';
import type { RoomView } from '../net/protocol';
import { fb } from '../ui/firebase';
import { clearPresence, postTable, recordResult, removeTable, setPresence, setTableStatus, type Me } from './clubData';
import { PRESENCE_BEAT_MS, type Lang } from './shared';

// ───────────────────────── language ─────────────────────────

const LANG_KEY = 'dhayam.clubLang';
const langListeners = new Set<(l: Lang) => void>();
export function getLang(): Lang {
  try {
    return localStorage.getItem(LANG_KEY) === 'ta' ? 'ta' : 'en';
  } catch {
    return 'en';
  }
}
export function setLang(l: Lang) {
  try {
    localStorage.setItem(LANG_KEY, l);
  } catch {
    /* private mode */
  }
  langListeners.forEach((f) => f(l));
}
export function useLang(): [Lang, (l: Lang) => void] {
  const [l, set] = useState<Lang>(getLang);
  useEffect(() => {
    langListeners.add(set);
    return () => void langListeners.delete(set);
  }, []);
  return [l, setLang];
}

// ───────────────────────── presence ─────────────────────────

/** One heartbeat at a time: the club lobby you are looking at, or the club table you are playing. */
class PresenceBeat {
  private cid: string | null = null;
  private state: 'lobby' | 'playing' = 'lobby';
  private me: Me | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;

  set(me: Me, cid: string, state: 'lobby' | 'playing') {
    if (this.cid === cid && this.state === state && this.timer) return;
    if (this.cid && this.cid !== cid && this.me) void clearPresence(fb().db, this.me.uid, this.cid).catch(() => undefined);
    this.cid = cid;
    this.state = state;
    this.me = me;
    const beat = () => this.cid && this.me && void setPresence(fb().db, this.me, this.cid, this.state).catch(() => undefined);
    beat();
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(beat, PRESENCE_BEAT_MS);
  }

  stop(cid: string) {
    if (this.cid !== cid) return;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.me) void clearPresence(fb().db, this.me.uid, cid).catch(() => undefined);
    this.cid = null;
  }

  current() {
    return this.cid;
  }

  /** Lobby screens hold the heartbeat while mounted (React may remount them, so count holders). */
  private holders = new Map<string, number>();
  enterLobby(me: Me, cid: string) {
    this.holders.set(cid, (this.holders.get(cid) ?? 0) + 1);
    this.set(me, cid, 'lobby');
  }
  leaveLobby(cid: string, stillPlaying: () => boolean) {
    this.holders.set(cid, Math.max(0, (this.holders.get(cid) ?? 1) - 1));
    setTimeout(() => {
      // leaving the lobby for a club table keeps the heartbeat going (as "playing")
      if (!this.holders.get(cid) && !stillPlaying()) this.stop(cid);
    }, 1500);
  }
}
export const presence = new PresenceBeat();

// ───────────────────────── club tables ─────────────────────────

const posted = new Set<string>();
const recorded = new Set<string>();

/** Called by the app whenever the online room changes. */
export function syncClubRoom(room: RoomView | null, me: Me | null, prev: { code: string; club: string; host: boolean } | null) {
  if (!me) return null;
  const db = fb().db;
  // the room went away: the host takes the listing down
  if (prev && (!room || room.code !== prev.code)) {
    if (prev.host) void removeTable(db, prev.club, prev.code).catch(() => undefined);
    presence.stop(prev.club);
  }
  if (!room?.club) return null;
  const cid = room.club.id;
  const host = room.hostId === me.uid;
  if (host && room.status === 'lobby' && !posted.has(room.code)) {
    posted.add(room.code);
    void postTable(db, me, cid, room.code, room.settings.maxPlayers).catch(() => posted.delete(room.code));
  }
  if (host && room.status === 'playing') void setTableStatus(db, cid, room.code, 'playing').catch(() => undefined);
  if (host && room.status === 'finished') void removeTable(db, cid, room.code).catch(() => undefined);
  if (room.status === 'playing') presence.set(me, cid, 'playing');
  return { code: room.code, club: cid, host };
}

/** Any player of a finished club table records it (the first one wins; the rest are no-ops). */
export async function recordClubGame(room: RoomView | null, me: Me | null, gameId: string) {
  if (!room?.club || !me || recorded.has(gameId)) return false;
  recorded.add(gameId);
  // the server writes the game doc in the same transaction as the result; give snapshots a moment
  for (let i = 0; i < 3; i++) {
    if (await recordResult(fb().db, me, room.club.id, gameId)) return true;
    await new Promise((r) => setTimeout(r, 800 + Math.random() * 600));
  }
  return false;
}
