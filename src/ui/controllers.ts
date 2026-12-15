/**
 * A game screen talks to one controller. LocalController runs the engine and bots on the device
 * (pass-and-play, offline bots). OnlineController mirrors the server, which owns the truth.
 */
import { applyAction, createGame, legalMoves, randomFaces, type GameEvent, type GameState, type Move, type PlayerInit, type RulesConfig } from '../engine';
import { chooseMove, thinkingDelay } from '../ai/bot';
import type { ResultSummary, RoomView } from '../net/protocol';
import { net } from './net';

export interface Snapshot {
  state: GameState;
  legal: Move[];
  events: GameEvent[];
  mySeats: number[]; // game seats this device may act for
  room: RoomView | null;
  result: ResultSummary | null;
  thinking: number | null; // bot seat currently thinking
  error: string | null;
}

export interface GameController {
  kind: 'local' | 'online';
  snapshot(): Snapshot;
  subscribe(fn: () => void): () => void;
  throwDice(): void;
  move(tokenId: string, value: number): void;
  pause(p: boolean): void;
  dispose(): void;
}

const cryptoRand = () => {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] / 2 ** 32;
};

export class LocalController implements GameController {
  kind = 'local' as const;
  private s: Snapshot;
  private subs = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private paused = false;

  constructor(players: PlayerInit[], rules: Partial<RulesConfig>, private speed: () => number, private opts: { resume?: GameState; onState?: (s: GameState) => void } = {}) {
    const state = opts.resume ?? createGame({ players, rules, rand: cryptoRand });
    this.s = {
      state,
      legal: legalMoves(state),
      events: opts.resume ? [] : state.log,
      mySeats: state.players.filter((p) => p.kind === 'human').map((p) => p.seat),
      room: null,
      result: null,
      thinking: null,
      error: null,
    };
    this.schedule(opts.resume ? 900 : 1200 + state.saaBoo.length * 500);
    opts.onState?.(state);
  }

  snapshot() {
    return this.s;
  }
  subscribe(fn: () => void) {
    this.subs.add(fn);
    return () => void this.subs.delete(fn);
  }
  private emit() {
    for (const f of this.subs) f();
  }

  private act(a: Parameters<typeof applyAction>[1]) {
    try {
      const { state, events } = applyAction(this.s.state, a);
      this.s = { ...this.s, state, legal: legalMoves(state), events, error: null, thinking: null };
      if (state.status === 'finished') this.s.result = { gameId: 'local', ranking: state.result!.ranking, draw: state.result!.draw, rated: 'none', changes: [] };
      this.opts.onState?.(state);
    } catch (e: any) {
      this.s = { ...this.s, error: e.message, events: [] };
    }
    this.emit();
    this.schedule();
  }

  private schedule(extra = 0) {
    if (this.timer) clearTimeout(this.timer);
    const st = this.s.state;
    if (this.paused || st.status !== 'playing') return;
    const p = st.players[st.turn.seat];
    if (p.kind !== 'bot') return;
    const level = p.botLevel ?? 'medium';
    const delay = (st.turn.phase === 'throw' ? 650 : thinkingDelay(level)) / this.speed() + extra;
    this.s = { ...this.s, thinking: p.seat, events: [] };
    this.emit();
    this.timer = setTimeout(() => {
      const cur = this.s.state;
      if (cur.turn.phase === 'throw') return this.act({ type: 'throw', faces: randomFaces(cryptoRand) });
      const m = chooseMove(cur, level, cryptoRand);
      this.act(m ? { type: 'move', tokenId: m.tokenId, value: m.value } : { type: 'pass' });
    }, delay);
  }

  throwDice() {
    const st = this.s.state;
    if (!this.s.mySeats.includes(st.turn.seat) || st.turn.phase !== 'throw') return;
    this.act({ type: 'throw', faces: randomFaces(cryptoRand) });
  }
  move(tokenId: string, value: number) {
    if (!this.s.mySeats.includes(this.s.state.turn.seat)) return;
    this.act({ type: 'move', tokenId, value });
  }
  pause(p: boolean) {
    this.paused = p;
    if (p && this.timer) clearTimeout(this.timer);
    if (!p) this.schedule();
  }
  dispose() {
    if (this.timer) clearTimeout(this.timer);
    this.subs.clear();
  }
}

export class OnlineController implements GameController {
  kind = 'online' as const;
  private s: Snapshot;
  private subs = new Set<() => void>();
  private off: () => void;

  constructor(initial: NonNullable<typeof net.lastGame>) {
    this.s = this.fromGame(initial, initial.events, null);
    this.off = net.on((m) => {
      if (m.t === 'game') this.s = this.fromGame(m, m.events, this.s.result);
      else if (m.t === 'room') this.s = { ...this.s, room: m.room, mySeats: this.mine(m.room), events: [] };
      else if (m.t === 'result') this.s = { ...this.s, result: m.result, events: [] };
      else if (m.t === 'error') this.s = { ...this.s, error: m.message, events: [] };
      else return;
      this.emit();
    });
  }

  private mine(room: RoomView | null): number[] {
    const me = net.user?.id;
    if (!room || !me) return [];
    return room.gameSeats.map((rs, gs) => ({ rs, gs })).filter(({ rs }) => {
      const seat = room.seats[rs];
      return seat?.kind === 'human' && seat.userId === me;
    }).map(({ gs }) => gs);
  }

  private fromGame(m: NonNullable<typeof net.lastGame>, events: GameEvent[], result: ResultSummary | null): Snapshot {
    const room = net.room;
    const st = m.state;
    const cur = st.players[st.turn.seat];
    return { state: st, legal: m.legal, events, mySeats: this.mine(room), room, result: st.status === 'finished' ? result : null, thinking: cur?.kind === 'bot' ? cur.seat : null, error: null };
  }

  snapshot() {
    return this.s;
  }
  subscribe(fn: () => void) {
    this.subs.add(fn);
    return () => void this.subs.delete(fn);
  }
  private emit() {
    for (const f of this.subs) f();
  }
  throwDice() {
    net.send({ t: 'game.throw', seq: this.s.state.seq });
  }
  move(tokenId: string, value: number) {
    net.send({ t: 'game.move', seq: this.s.state.seq, tokenId, value });
  }
  pause() {
    /* online games can't be paused; the menu is just an overlay */
  }
  dispose() {
    this.off();
    this.subs.clear();
  }
}
