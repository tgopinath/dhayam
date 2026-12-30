import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { PLAYER_MARKS, finishStep, type GameEvent, type Move } from '../engine';
import { EMOJIS, QUICK_CHAT, type Stroke } from '../net/protocol';
import { Board, MarkShape } from './Board';
import { Dice } from './Dice';
import { Annotate, annotationBus } from './Annotate';
import type { GameController } from './controllers';
import { net } from './net';
import { voice } from './voice';
import { haptic, sfx } from './sound';
import { pushLocalHistory, updateSettings, useSettings } from './store';
import { Icon } from './icons';
import { Tutorial } from './Tutorial';
import { btEvent, btResult } from './baniantree';
import { GAME_XP, WIN_XP, addXp, bump } from './progress';

interface Toast { id: number; text: string; tone: 'info' | 'good' | 'bad' }
interface Bubble { id: number; seat: number; text: string }

function useController(c: GameController) {
  return useSyncExternalStore(c.subscribe.bind(c), () => c.snapshot());
}
function useVoice() {
  const [, f] = useState(0);
  useEffect(() => voice.onChange(() => f((x) => x + 1)), []);
  return voice;
}

export function Game({ controller, mode, onExit, onRematch, onDiscard, onFinished, label, exitLabel }: {
  controller: GameController;
  mode: 'local' | 'bots' | 'online';
  /** leave the game (a local game stays saved and can be continued from Home) */
  onExit: () => void;
  onRematch?: () => void;
  /** quit and throw the saved game away */
  onDiscard?: () => void;
  /** called once with the final ranking (game seats) */
  onFinished?: (ranking: number[]) => void;
  label?: string;
  exitLabel?: string;
}) {
  const snap = useController(controller);
  const settings = useSettings();
  const v = useVoice();
  const { state, legal, events, mySeats, room, result } = snap;
  const [selected, setSelected] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [rollKey, setRollKey] = useState(0);
  const [paused, setPaused] = useState(false);
  const [howTo, setHowTo] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [pen, setPen] = useState(false);
  const [intro, setIntro] = useState(state.saaBoo.length > 0 && state.seq === 0);
  const [passTo, setPassTo] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const savedResult = useRef(false);

  const turnPlayer = state.players[state.turn.seat];
  const myTurn = mySeats.includes(state.turn.seat) && state.status === 'playing';
  const humansHere = mode === 'local' ? state.players.filter((p) => p.kind === 'human').length : 1;
  const viewSeat = mode === 'online' ? mySeats[0] ?? 0 : mode === 'bots' ? mySeats[0] ?? 0 : null;
  const rotateSide = viewSeat !== null ? state.players[viewSeat].side : 0;
  const speed = settings.animSpeed;
  const social = mode === 'online' && state.players.filter((p) => p.kind === 'human').length > 1;

  const toast = (text: string, tone: Toast['tone'] = 'info') => {
    const id = Math.random();
    setToasts((t) => [...t.slice(-2), { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 2600);
  };
  const bubble = (seat: number, text: string) => {
    const id = Math.random();
    setBubbles((b) => [...b, { id, seat, text }]);
    setTimeout(() => setBubbles((b) => b.filter((x) => x.id !== id)), 3200);
  };

  // events → sound, toasts
  useEffect(() => {
    for (const e of events as GameEvent[]) {
      btEvent(e, mySeats, humansHere === 1);
      if (humansHere === 1 && 'seat' in e && mySeats.includes(e.seat)) {
        if (e.kind === 'capture') bump('cut3', e.victims.length);
        if (e.kind === 'finish') bump('home4');
        if (e.kind === 'throw' && e.dice.value === 12) bump('twelve');
      }
      const who = (seat: number) => (mySeats.includes(seat) && humansHere === 1 ? 'You' : state.players[seat].name);
      switch (e.kind) {
        case 'throw':
          setRollKey((k) => k + 1);
          sfx.dice();
          if (settings.haptics) haptic(18);
          break;
        case 'enter':
          sfx.enter();
          break;
        case 'capture': {
          setTimeout(() => sfx.capture(), 300 / speed);
          const victimSeat = Number(e.victims[0].split('-')[0]);
          const mine = mySeats.includes(victimSeat) && humansHere === 1;
          toast(`${who(e.seat)} cut ${mine ? 'your' : `${state.players[victimSeat].name}'s`} token!`, mine ? 'bad' : 'good');
          if (settings.haptics) haptic(40);
          break;
        }
        case 'finish':
          setTimeout(() => sfx.finish(), 300 / speed);
          toast(`${who(e.seat)} brought a token home 🏠`, 'good');
          break;
        case 'noMove':
          if (mySeats.includes(e.seat)) toast(`${who(e.seat)}: no move for ${e.lost.join(', ')}`);
          break;
        case 'turn':
          if (mySeats.includes(e.seat)) {
            sfx.turn();
            if (mode === 'local' && humansHere > 1 && settings.passDevice) setPassTo(e.seat);
          }
          setSelected(null);
          break;
        case 'gameOver':
          break;
      }
    }
  }, [events]);

  // chat / reactions / strokes (online)
  useEffect(() => {
    if (mode !== 'online') return;
    return net.on((m) => {
      if (m.t === 'chat') {
        const gs = room?.gameSeats.findIndex((rs) => (room.seats[rs] as any)?.userId === m.from) ?? -1;
        sfx.chat();
        bubble(gs, m.emoji ?? m.text ?? '');
      }
      if (m.t === 'draw') annotationBus.emit(m.stroke, m.from);
    });
  }, [mode, room]);

  // result
  useEffect(() => {
    if (!result || savedResult.current) return;
    savedResult.current = true;
    const mine = mySeats[0];
    const won = result.ranking[0] !== undefined && mySeats.includes(result.ranking[0]);
    if (humansHere === 1 && mine !== undefined) (won ? sfx.victory : sfx.defeat)();
    else sfx.victory();
    if (mode !== 'online') {
      pushLocalHistory({ at: new Date().toISOString(), mode: mode === 'local' ? 'local' : 'bots', players: state.players.map((p) => ({ name: p.name, avatar: p.avatar, kind: p.kind, botLevel: p.botLevel })), ranking: result.ranking, mySeat: humansHere === 1 ? mine ?? null : null });
    }
    btResult({ mode, soloHuman: humansHere === 1 && mine !== undefined, won, draw: result.draw, players: state.players.length, botLevels: state.players.map((p) => p.botLevel) });
    // daily goals and on-device XP (online XP comes from the server)
    const soloWin = humansHere === 1 && won && !result.draw;
    bump('play2');
    if (state.rules.board === 'plus') bump('plus1');
    if (soloWin) {
      bump('win1');
      if (state.players.some((p) => p.botLevel === 'hard' || p.botLevel === 'expert')) bump('beatHard');
    }
    if (mode !== 'online') addXp(GAME_XP + (soloWin ? WIN_XP : 0));
    onFinished?.(result.ranking);
  }, [result]);

  // turn timer tick
  useEffect(() => {
    if (!room?.turnDeadline) return;
    const iv = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(iv);
  }, [room?.turnDeadline]);

  useEffect(() => {
    controller.pause(paused || howTo || intro || passTo !== null);
  }, [paused, howTo, intro, passTo]);
  useEffect(() => () => voice.leave(), []);

  useEffect(() => {
    if (snap.error) toast(snap.error, 'bad');
  }, [snap.error]);

  const onMove = (m: Move) => {
    setSelected(null);
    sfx.click();
    controller.move(m.tokenId, m.value);
  };
  const canThrow = myTurn && state.turn.phase === 'throw';
  const secondsLeft = room?.turnDeadline ? Math.max(0, Math.ceil((room.turnDeadline - now) / 1000)) : null;
  const FINISH_STEP = finishStep(state.rules.board);
  const showMarks = state.rules.board === 'hex' || settings.shapeMarks;
  const homeCount = (seat: number) => state.tokens.filter((t) => t.seat === seat && t.step === FINISH_STEP).length;
  const onBoard = (seat: number) => state.tokens.filter((t) => t.seat === seat && t.step >= 0 && t.step < FINISH_STEP).length;

  const status = useMemo(() => {
    if (state.status !== 'playing') return 'Game over';
    if (snap.thinking !== null) return `${state.players[snap.thinking].name} is thinking…`;
    if (!myTurn) return `${turnPlayer.name}'s turn`;
    if (state.turn.phase === 'throw') return state.turn.pending.length ? 'Bonus! Throw again' : 'Your turn — throw the dayakattai';
    return legal.length ? 'Tap a glowing token to move' : 'No move';
  }, [state, myTurn, legal, snap.thinking]);

  const sendStroke = (s: Stroke) => {
    if (mode === 'online') net.send({ t: 'draw', stroke: s });
  };
  const me = mySeats.length ? state.players[mySeats[0]] : null;
  const penColor = mode === 'local' ? turnPlayer.color : me?.color ?? '#ffffff';

  const seatUser = (gs: number) => (room ? room.seats[room.gameSeats[gs]] : null);
  const share = async () => {
    const winner = result ? state.players[result.ranking[0]] : null;
    const text = `I just played Dhayam (தாயம்)! ${winner ? `${winner.name} won` : ''} 🎲`;
    try {
      if (navigator.share) await navigator.share({ title: 'Dhayam', text, url: location.origin });
      else {
        await navigator.clipboard.writeText(`${text} ${location.origin}`);
        toast('Result copied', 'good');
      }
    } catch {
      /* cancelled */
    }
  };

  return (
    <div className={`game theme-${settings.boardTheme}`}>
      <header className="game-bar">
        <button className="icon-btn" aria-label="Menu" onClick={() => setPaused(true)}><Icon name="menu" /></button>
        <div className="game-title">
          <strong>{label ? label : mode === 'online' ? (room?.mode === 'bots' ? 'Vs bots · rated' : room?.mode === 'quick' ? 'Quick match' : `Room ${room?.code ?? ''}`) : mode === 'bots' ? 'Vs bots' : 'Pass & play'}</strong>
          <span>Turn {state.turn.turnNumber + 1}</span>
        </div>
        <button className={`icon-btn ${pen ? 'on' : ''}`} aria-pressed={pen} aria-label="Draw on the board" onClick={() => setPen((p) => !p)}><Icon name="pen" /></button>
        {social && (
          <button className={`icon-btn ${v.active ? 'on' : ''}`} aria-label={v.active ? 'Leave voice' : 'Join voice chat'} onClick={() => (v.active ? voice.leave() : void voice.join())}><Icon name={v.active ? 'mic' : 'micOff'} /></button>
        )}
        {social && <button className="icon-btn" aria-label="Chat" onClick={() => setChatOpen(true)}><Icon name="chat" /></button>}
        <button className="icon-btn" aria-label={settings.sound ? 'Mute sound' : 'Unmute sound'} onClick={() => updateSettings({ sound: !settings.sound })}><Icon name={settings.sound ? 'sound' : 'soundOff'} /></button>
      </header>

      {v.error && <div className="banner bad">{v.error}</div>}
      {v.active && (
        <div className="voice-bar">
          <span className="dot live" /> Voice on · {v.peers.size} connected
          <button className="chip" onClick={() => voice.toggleMute()}>{v.muted ? 'Unmute' : 'Mute'}</button>
        </div>
      )}

      <div className={`players ${state.players.length > 4 ? 'many' : ''}`}>
        {state.players.map((p) => {
          const su = seatUser(p.seat);
          const speaking = su?.kind === 'human' ? (voice.levels.get(su.userId) ?? 0) > 0.15 : false;
          const away = su?.kind === 'human' && !su.connected;
          const isTurn = state.turn.seat === p.seat && state.status === 'playing';
          return (
            <div key={p.seat} className={`pcard ${isTurn ? 'turn' : ''} ${p.finishedRank ? 'done' : ''}`} style={{ ['--pc' as any]: p.color }}>
              <div className={`avatar ${speaking ? 'speaking' : ''}`}>
                {p.avatar}
                {showMarks && <svg className="pmark" viewBox="-11 -11 22 22" aria-hidden><MarkShape mark={PLAYER_MARKS[p.side % PLAYER_MARKS.length]} r={8} /></svg>}
                {isTurn && secondsLeft !== null && <svg className="timer-ring" viewBox="0 0 44 44"><circle cx="22" cy="22" r="20" style={{ strokeDashoffset: 126 - (126 * secondsLeft) / (room!.settings.turnSeconds || 1) }} /></svg>}
              </div>
              <div className="pmeta">
                <span className="pname">{p.name}{mySeats.includes(p.seat) && humansHere === 1 && p.name !== 'You' ? ' (you)' : ''}</span>
                <span className="pstats">
                  🏠{homeCount(p.seat)} · ♟{onBoard(p.seat)} {state.rules.captureBeforeInner && <span title={p.hasCaptured ? 'Has cut — may go inside' : 'Must cut before going inside'}>{p.hasCaptured ? '⚔️' : '🔒'}</span>}
                  {p.kind === 'bot' && <span className="tag">{p.botLevel}</span>}
                  {away && <span className="tag warn">{su?.kind === 'human' && su.autoplay ? 'auto' : 'reconnecting'}</span>}
                </span>
              </div>
              {isTurn && secondsLeft !== null && <span className="secs">{secondsLeft}s</span>}
              {bubbles.filter((b) => b.seat === p.seat).map((b) => <div key={b.id} className="bubble">{b.text}</div>)}
            </div>
          );
        })}
      </div>

      <div className="board-wrap">
        <Board
          state={state}
          legal={legal}
          canAct={myTurn && !pen}
          selected={selected}
          onSelect={setSelected}
          onMove={onMove}
          theme={settings.boardTheme}
          tokenStyle={settings.tokenStyle}
          speed={speed}
          reducedMotion={settings.reducedMotion}
          events={events}
          rotateSide={rotateSide}
          showRoute={settings.showRoute}
          shapeMarks={settings.shapeMarks}
        />
        <Annotate active={pen} color={penColor} rotateDeg={rotateSide * (state.rules.board === 'hex' ? 60 : 90)} seconds={settings.annotateSeconds} onStroke={sendStroke} />
        {pen && <div className="pen-hint">Draw on the board — it fades in {settings.annotateSeconds}s</div>}
      </div>

      <div className="toasts" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className={`toast ${t.tone}`}>{t.text}</div>)}
      </div>

      <footer className="tray" style={{ ['--pc' as any]: turnPlayer.color }}>
        <Dice dice={state.turn.lastThrow} rollKey={rollKey} speed={speed} reduced={settings.reducedMotion} />
        <div className="tray-mid">
          <div className="status">{status}</div>
          <div className="pending">
            {state.turn.pending.map((v2, i) => <span key={i} className={`pv ${state.rules.bonusValues.includes(v2) ? 'bonus' : ''}`}>{v2}</span>)}
          </div>
        </div>
        <button className="throw-btn" disabled={!canThrow} onClick={() => { sfx.click(); controller.throwDice(); }} aria-label="Throw the dayakattai">
          {snap.thinking !== null ? <span className="thinking"><i /><i /><i /></span> : 'Throw'}
        </button>
      </footer>

      {howTo && <Tutorial board={state.rules.board} onClose={() => setHowTo(false)} />}

      {intro && <SaaBooIntro state={state} onDone={() => setIntro(false)} />}

      {passTo !== null && !intro && (
        <div className="overlay">
          <div className="sheet center" style={{ ['--pc' as any]: state.players[passTo].color }}>
            <div className="big-avatar">{state.players[passTo].avatar}</div>
            <h2>Pass to {state.players[passTo].name}</h2>
            <p className="muted">Hand the device over. Tap when ready.</p>
            <button className="btn primary" onClick={() => setPassTo(null)}>I'm ready</button>
          </div>
        </div>
      )}

      {chatOpen && (
        <div className="overlay" onClick={() => setChatOpen(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <h3>Quick chat</h3>
            <div className="emoji-row">
              {EMOJIS.map((e) => <button key={e} className="emoji" onClick={() => { net.send({ t: 'chat', emoji: e }); setChatOpen(false); }}>{e}</button>)}
            </div>
            <div className="quick-list">
              {QUICK_CHAT.map((q) => <button key={q} className="chip big" onClick={() => { net.send({ t: 'chat', text: q }); setChatOpen(false); }}>{q}</button>)}
            </div>
          </div>
        </div>
      )}

      {paused && (
        <div className="overlay">
          <div className="sheet center">
            <h2>{mode === 'online' ? 'Menu' : 'Paused'}</h2>
            {mode === 'online' && <p className="muted">Online games keep running while this menu is open.</p>}
            <button className="btn primary" onClick={() => setPaused(false)}>Resume</button>
            <button className="btn" onClick={() => { setPaused(false); setHowTo(true); }}>🎓 How to play</button>
            <div className="row">
              <button className="chip big" onClick={() => updateSettings({ music: !settings.music })}>{settings.music ? '🎵 Music on' : '🎵 Music off'}</button>
              <button className="chip big" onClick={() => updateSettings({ animSpeed: settings.animSpeed >= 2 ? 0.5 : settings.animSpeed * 2 })}>⏩ Speed ×{settings.animSpeed}</button>
            </div>
            {mode === 'online' && room && room.hostId === net.user?.id && room.settings.allowBotReplace && (
              <div className="host-tools">
                {room.seats.map((s, i) => s.kind === 'human' && !s.connected ? (
                  <button key={i} className="chip big" onClick={() => net.send({ t: 'room.replaceWithBot', seat: i })}>🤖 Replace {s.name} with a bot</button>
                ) : null)}
              </div>
            )}
            {mode !== 'online' && <button className="btn" onClick={onExit}>💾 Save & exit</button>}
            <button className="btn danger" onClick={() => { if (mode === 'online') net.send({ t: 'room.leave' }); (onDiscard ?? onExit)(); }}>{mode === 'online' ? 'Leave game (counts as a loss)' : 'Quit game'}</button>
            {mode !== 'online' && <p className="muted tiny">Games on this device save after every move — continue any time from Home.</p>}
          </div>
        </div>
      )}

      {result && (
        <div className="overlay result-overlay">
          <div className="sheet center result">
            {(() => {
              const won = humansHere === 1 && mySeats.includes(result.ranking[0]);
              const lost = humansHere === 1 && !won;
              return (
                <>
                  <div className={`result-emblem ${won ? 'win' : lost ? 'lose' : ''}`}>{result.draw ? '🤝' : won ? '🏆' : lost ? '🪷' : '🏆'}</div>
                  <h2>{result.draw ? 'A draw' : won ? 'You won!' : `${state.players[result.ranking[0]].name} wins!`}</h2>
                  {won && <div className="confetti" aria-hidden>{Array.from({ length: 24 }, (_, i) => <i key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 6) * 0.12}s` }} />)}</div>}
                </>
              );
            })()}
            <ol className="ranking">
              {result.ranking.map((seat, i) => {
                const p = state.players[seat];
                const ch = result.changes.find((c) => c.userId === p.id);
                return (
                  <li key={seat} style={{ ['--pc' as any]: p.color }}>
                    <span className="place">{i + 1}</span>
                    <span className="avatar sm">{p.avatar}</span>
                    <span className="grow">{p.name}</span>
                    {ch && result.rated !== 'none' && <span className={ch.ratingChange >= 0 ? 'up' : 'down'}>{ch.ratingChange >= 0 ? '+' : ''}{ch.ratingChange}</span>}
                    {ch && <span className="xp">+{ch.xp} XP</span>}
                  </li>
                );
              })}
            </ol>
            {result.changes.filter((c) => c.userId === net.user?.id).flatMap((c) => c.achievements).map((a) => <div key={a} className="achv-pop">🏅 Achievement unlocked: {a.replace(/_/g, ' ')}</div>)}
            {mode === 'online' && result.rated === 'none' && <p className="muted small">Unrated game{state.players.some((p) => p.kind === 'bot') ? '' : ' (someone left)'}.</p>}
            {mode !== 'online' && <p className="muted small">Offline games aren't ranked. Play online to climb the leaderboard.</p>}
            <div className="row">
              {onRematch && <button className="btn primary" onClick={onRematch}>{mode === 'online' ? `Rematch${room?.rematchVotes.length ? ` (${room.rematchVotes.length})` : ''}` : 'Play again'}</button>}
              <button className="btn" onClick={share}>Share</button>
            </div>
            <button className={exitLabel ? 'btn primary' : 'btn ghost'} onClick={() => { if (mode === 'online') net.send({ t: 'room.leave' }); onExit(); }}>{exitLabel ?? 'Home'}</button>
          </div>
        </div>
      )}
    </div>
  );
}

function SaaBooIntro({ state, onDone }: { state: Parameters<typeof Board>[0]['state']; onDone: () => void }) {
  const [round, setRound] = useState(0);
  const rounds = state.saaBoo;
  useEffect(() => {
    if (round >= rounds.length) {
      const t = setTimeout(onDone, 1100);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => setRound((r) => r + 1), 650);
    return () => clearTimeout(t);
  }, [round]);
  const r = rounds[Math.min(round, rounds.length - 1)];
  const first = state.players[state.order[0]];
  return (
    <div className="overlay" onClick={onDone}>
      <div className="sheet center saaboo">
        <h2>Saa… Boo… Three!</h2>
        <p className="muted">Palms up or down — the odd one out takes the next turn.</p>
        <div className="hands">
          {r.hands.map((h) => (
            <div key={`${round}-${h.seat}`} className={`hand ${r.picked === h.seat ? 'picked' : ''}`} style={{ ['--pc' as any]: state.players[h.seat].color }}>
              <span className="hand-emoji">{h.palm ? '🫴' : '🫳'}</span>
              <span className="small">{state.players[h.seat].name}</span>
            </div>
          ))}
        </div>
        {round >= rounds.length && <h3 className="pop">{first.avatar} {first.name} starts!</h3>}
        <button className="btn ghost small" onClick={onDone}>Skip</button>
      </div>
    </div>
  );
}
