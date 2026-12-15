/* ---------- Baniantree account (games.baniantreee.com) ----------
   When Thaayam runs inside the games site, the SDK (loaded by index.html)
   awards trophies, posts total wins as the best score and keeps a small set of
   counters in the player's account. On its own the SDK keeps them in this
   browser. Everything here is optional and silent: the game never waits on it. */
import type { BotLevel, GameEvent } from '../engine';
import { cloudProgress, mergeProgress, onProgressChange } from './progress';

interface BtSdk {
  ready(): Promise<{ embedded: boolean }>;
  trophy(id: string, title: string, emoji: string): Promise<boolean>;
  score(n: number): Promise<boolean>;
  save(data: unknown): Promise<boolean>;
  load(): Promise<unknown>;
}
const sdk = (): BtSdk | undefined => (window as unknown as { Baniantree?: BtSdk }).Baniantree;

const KEY = 'dhayam.account';
const ZERO = { games: 0, wins: 0, botWins: 0, expertWins: 0, online: 0, onlineWins: 0, party: 0 };
type Counters = typeof ZERO;
let C: Counters = { ...ZERO };
try {
  const d = JSON.parse(localStorage.getItem(KEY) ?? '{}');
  for (const k of Object.keys(ZERO) as (keyof Counters)[]) if (Number.isFinite(d[k])) C[k] = d[k];
} catch {
  /* ignore */
}

/** Award a Baniantree trophy (once). Safe to call anywhere. */
export function btTrophy(id: string, title: string, emoji: string) {
  award(id, title, emoji);
}

function award(id: string, title: string, emoji: string) {
  try {
    sdk()?.trophy(id, title, emoji)?.catch(() => {});
  } catch {
    /* ignore */
  }
}
function btScore(n: number) {
  try {
    if (n > 0) sdk()?.score(n)?.catch(() => {});
  } catch {
    /* ignore */
  }
}

let cloudReady = false;
let cloudTimer: ReturnType<typeof setTimeout> | undefined;
function cloudSave() {
  if (!cloudReady) return;
  clearTimeout(cloudTimer);
  cloudTimer = setTimeout(() => {
    try {
      sdk()?.save({ v: 1, ...C, prog: cloudProgress() })?.catch(() => {});
    } catch {
      /* ignore */
    }
  }, 1500);
}
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(C));
  } catch {
    /* ignore */
  }
  cloudSave();
}

/** A game event seen by a lone local player (bots or online). */
export function btEvent(e: GameEvent, mySeats: number[], soloHuman: boolean) {
  if (!soloHuman || !('seat' in e) || !mySeats.includes(e.seat)) return;
  if (e.kind === 'capture') award('first-cut', 'First cut', '⚔️');
  if (e.kind === 'playerDone') award('all-home', 'All tokens home', '🏠');
}

/** A finished game. won = the lone local player came first. */
export function btResult(o: { mode: 'local' | 'bots' | 'online'; soloHuman: boolean; won: boolean; draw: boolean; players: number; botLevels: (BotLevel | undefined)[] }) {
  try {
    C.games++;
    if (o.mode === 'local' && !o.soloHuman) {
      C.party++;
      award('party', 'Pass-and-play party', '🎉');
    }
    if (o.mode === 'online' && o.soloHuman) {
      C.online++;
      award('online', 'Online room played', '🌐');
    }
    if (o.soloHuman && o.won && !o.draw) {
      C.wins++;
      award('first-win', 'First win', '🎲');
      if (o.mode === 'bots') {
        C.botWins++;
        if (o.botLevels.includes('expert')) {
          C.expertWins++;
          award('beat-expert', 'Expert bot beaten', '👑');
        }
      }
      if (o.mode === 'online') {
        C.onlineWins++;
        award('online-win', 'Online winner', '🏆');
      }
      if (o.players >= 4) award('full-board', 'Won a four-player game', '🪷');
      if (C.wins >= 10) award('ten-wins', 'Ten wins', '🔟');
      btScore(C.wins);
    }
    save();
  } catch {
    /* ignore */
  }
}

async function cloudLoad() {
  try {
    const bt = sdk();
    if (!bt || !(await bt.ready()).embedded) return;
    const d = (await bt.load()) as Record<string, unknown> | null;
    if (d && d.v === 1) {
      for (const k of Object.keys(ZERO) as (keyof Counters)[]) {
        const n = d[k];
        if (typeof n === 'number' && Number.isFinite(n)) C[k] = Math.max(C[k], n);
      }
      mergeProgress(d.prog);
    }
    cloudReady = true;
    save();
    btScore(C.wins);
  } catch {
    /* ignore */
  }
}

export function initBaniantree() {
  onProgressChange(() => cloudSave());
  try {
    if (sdk()) cloudLoad();
    else document.getElementById('btsdk')?.addEventListener('load', () => cloudLoad());
  } catch {
    /* ignore */
  }
}
