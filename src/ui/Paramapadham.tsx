import { useEffect, useRef, useState } from 'react';
import { PLAYER_COLORS, randomFaces } from '../engine';
import { LADDERS, PP_SIZE, SNAKES, createParama, paramaCell, paramaRanking, paramaThrow, type PEvent, type PState } from '../engine/paramapadham';
import { BOT_AVATARS, BOT_NAMES } from '../ai/bot';
import type { PublicUser } from '../net/protocol';
import { AVATARS, AppBar, Seg } from './screens';
import { Dice } from './Dice';
import { haptic, sfx } from './sound';
import { pushLocalHistory, useSettings } from './store';
import { GAME_XP, WIN_XP, addXp, bump, recordParamaWin } from './progress';
import { btTrophy } from './baniantree';

const CELL = 60;
const SIZE = CELL * 10;
const rand = () => {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] / 2 ** 32;
};
const centre = (n: number) => {
  const [r, c] = paramaCell(n);
  return { x: c * CELL + CELL / 2, y: r * CELL + CELL / 2 };
};
// cell colours in the bright, hand-painted style of printed Paramapadham sheets
const PALETTE = ['#f6d36b', '#f3a65a', '#9fd27a', '#7cc4e0', '#f29bb0', '#c9b3ef'];

function Ladder({ from, to }: { from: number; to: number }) {
  const a = centre(from), b = centre(to);
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const nx = (-dy / len) * 11, ny = (dx / len) * 11;
  const rungs = Math.max(2, Math.floor(len / 26));
  return (
    <g strokeLinecap="round">
      {[1, -1].map((s) => <line key={s} x1={a.x + nx * s} y1={a.y + ny * s} x2={b.x + nx * s} y2={b.y + ny * s} stroke="#6b3a17" strokeWidth={5} />)}
      {Array.from({ length: rungs }, (_, i) => {
        const t = (i + 0.5) / rungs;
        const x = a.x + dx * t, y = a.y + dy * t;
        return <line key={i} x1={x + nx} y1={y + ny} x2={x - nx} y2={y - ny} stroke="#a0662e" strokeWidth={3.5} />;
      })}
    </g>
  );
}

function Snake({ from, to, i }: { from: number; to: number; i: number }) {
  const h = centre(from), t = centre(to);
  const dx = t.x - h.x, dy = t.y - h.y;
  const len = Math.hypot(dx, dy);
  const nx = -dy / len, ny = dx / len;
  const w = Math.min(40, len / 4) * (i % 2 ? 1 : -1);
  const d = `M ${h.x} ${h.y} C ${h.x + dx * 0.3 + nx * w} ${h.y + dy * 0.3 + ny * w}, ${h.x + dx * 0.7 - nx * w} ${h.y + dy * 0.7 - ny * w}, ${t.x} ${t.y}`;
  const colors = ['#1f7a4d', '#7a1c2b', '#2457a6', '#6b3a8e'];
  const col = colors[i % colors.length];
  const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
  return (
    <g>
      <path d={d} stroke="#1a0d05" strokeWidth={13} fill="none" strokeLinecap="round" opacity={0.6} />
      <path d={d} stroke={col} strokeWidth={10} fill="none" strokeLinecap="round" />
      <path d={d} stroke="#f6c343" strokeWidth={2.5} fill="none" strokeDasharray="3 9" strokeLinecap="round" />
      <g transform={`translate(${h.x} ${h.y}) rotate(${ang + 180})`}>
        <path d="M 16 0 L 24 -3 M 16 0 L 24 3" stroke="#c0392b" strokeWidth={1.6} />
        <ellipse rx={11} ry={8} fill={col} stroke="#1a0d05" strokeWidth={1.5} />
        <circle cx={4} cy={-3.5} r={1.8} fill="#fffaf0" />
        <circle cx={4} cy={3.5} r={1.8} fill="#fffaf0" />
      </g>
    </g>
  );
}

type Setup = { name: string; bot: boolean }[];

export function ParamapadhamScreen({ me, onBack }: { me: PublicUser | null; onBack: () => void }) {
  const [count, setCount] = useState<2 | 3 | 4>(2);
  const [rows, setRows] = useState<Setup>(() => [{ name: me?.username ?? 'You', bot: false }, { name: BOT_NAMES[0], bot: true }, { name: BOT_NAMES[1], bot: true }, { name: BOT_NAMES[2], bot: true }]);
  const [game, setGameState] = useState<{ s: PState; id: number } | null>(null);
  const setGame = (s: PState | null) => setGameState(s ? { s, id: Date.now() } : null);
  if (game) return <ParamaGame key={game.id} initial={game.s} onBack={() => setGame(null)} onAgain={() => setGame(createParama(game.s.players))} />;
  const set = (i: number, p: Partial<Setup[number]>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return (
    <div className="screen">
      <AppBar title="Paramapadham" onBack={onBack} />
      <div className="scroll">
        <div className="card prose">
          <p><b>பரமபதம்</b> is the Tamil snakes-and-ladders board, played through the night of Vaikunta Ekadasi. Ladders are virtues that lift you; snakes are vices that pull you down. Reach square 100 — Paramapadham — to win.</p>
          <ul className="small">
            <li>Throw the dayakattai. A <b>1 (thayam)</b> brings you onto the board.</li>
            <li>1, 5, 6 and 12 give another throw.</li>
            <li>You need the exact number to land on 100.</li>
          </ul>
        </div>
        <div className="card">
          <div className="setting"><span>Players</span><Seg value={count} onChange={setCount} options={[{ label: '2', value: 2 as const }, { label: '3', value: 3 as const }, { label: '4', value: 4 as const }]} /></div>
          {rows.slice(0, count).map((r, i) => (
            <div key={i} className="bot-row">
              <span className="swatch" style={{ background: PLAYER_COLORS[i] }} />
              <input className="grow" value={r.name} maxLength={16} aria-label={`Player ${i + 1} name`} onChange={(e) => set(i, { name: e.target.value })} />
              <select value={r.bot ? 'bot' : 'human'} aria-label={`Player ${i + 1} type`} onChange={(e) => set(i, { bot: e.target.value === 'bot' })}>
                <option value="human">Human</option>
                <option value="bot">Bot</option>
              </select>
            </div>
          ))}
        </div>
        <button className="btn primary block big" disabled={rows.slice(0, count).every((r) => r.bot)} onClick={() => {
          sfx.click();
          setGame(createParama(rows.slice(0, count).map((r, i) => ({
            name: (r.name.trim() || `Player ${i + 1}`).slice(0, 16),
            avatar: i === 0 && !r.bot ? me?.avatar ?? AVATARS[0] : r.bot ? BOT_AVATARS[i % BOT_AVATARS.length] : AVATARS[(i + 2) % AVATARS.length],
            color: PLAYER_COLORS[i],
            kind: r.bot ? 'bot' : 'human',
          }))));
        }}>Start</button>
      </div>
    </div>
  );
}

function ParamaGame({ initial, onBack, onAgain }: { initial: PState; onBack: () => void; onAgain: () => void }) {
  const settings = useSettings();
  const [s, setS] = useState(initial);
  const [shown, setShown] = useState<number[]>(initial.pos);
  const [busy, setBusy] = useState(false);
  const [rollKey, setRollKey] = useState(0);
  const [toast, setToast] = useState<{ id: number; text: string; tone: string } | null>(null);
  const done = useRef(false);
  const speed = settings.animSpeed;
  const humans = s.players.filter((p) => p.kind === 'human').length;
  const cur = s.players[s.turn];

  const say = (text: string, tone = 'info') => {
    const id = Math.random();
    setToast({ id, text, tone });
    setTimeout(() => setToast((t) => (t?.id === id ? null : t)), 2600);
  };

  const doThrow = () => {
    if (busy || s.status !== 'playing') return;
    const n = paramaThrow(s, randomFaces(rand));
    setRollKey((k) => k + 1);
    sfx.dice();
    if (settings.haptics) haptic(18);
    if (n.lastThrow?.value === 12 && n.players[s.turn].kind === 'human' && humans === 1) bump('twelve');
    setS(n);
    animate(n.events, n);
  };

  const animate = (events: PEvent[], next: PState) => {
    const frames: { seat: number; pos: number; ev?: PEvent }[] = [];
    for (const e of events) {
      if (e.kind === 'enter') frames.push({ seat: e.seat, pos: 1, ev: e });
      if (e.kind === 'move') for (let p = e.from + 1; p <= e.to; p++) frames.push({ seat: e.seat, pos: p });
      if (e.kind === 'ladder' || e.kind === 'snake') frames.push({ seat: e.seat, pos: e.to, ev: e });
      if (e.kind === 'stay') say(`${next.players[e.seat].name}: ${next.pos[e.seat] === 0 ? 'need a 1 to start' : `${e.value} is too many`}`);
    }
    if (!frames.length || settings.reducedMotion) {
      setShown(next.pos);
      for (const f of frames) if (f.ev) react(f.ev, next);
      return;
    }
    setBusy(true);
    let i = 0;
    const step = () => {
      const f = frames[i++];
      setShown((sh) => sh.map((p, k) => (k === f.seat ? f.pos : p)));
      if (f.ev) react(f.ev, next);
      else sfx.step();
      if (i < frames.length) setTimeout(step, (f.ev ? 420 : 140) / speed);
      else setTimeout(() => setBusy(false), 250 / speed);
    };
    setTimeout(step, 450 / speed);
  };

  const react = (e: PEvent, next: PState) => {
    const who = next.players[e.seat].name;
    if (e.kind === 'enter') sfx.enter();
    if (e.kind === 'ladder') {
      sfx.finish();
      say(`🪜 ${who} climbs the ladder of ${e.ta} (${e.en}) to ${e.to}!`, 'good');
    }
    if (e.kind === 'snake') {
      sfx.capture();
      if (settings.haptics) haptic(40);
      say(`🐍 ${e.ta} (${e.en}) bites ${who} — down to ${e.to}`, 'bad');
    }
  };

  // bots throw by themselves
  useEffect(() => {
    if (s.status !== 'playing' || busy || cur.kind !== 'bot') return;
    const t = setTimeout(doThrow, 800 / speed);
    return () => clearTimeout(t);
  }, [s, busy]);

  // end of game
  useEffect(() => {
    if (s.status !== 'finished' || busy || done.current) return;
    done.current = true;
    const mine = humans === 1 ? s.players.findIndex((p) => p.kind === 'human') : -1;
    const won = mine >= 0 && s.winner === mine;
    (mine < 0 || won ? sfx.victory : sfx.defeat)();
    bump('parama1');
    bump('play2');
    if (won) {
      bump('win1');
      recordParamaWin();
      btTrophy('paramapadham', 'Reached Paramapadham', '🪜');
    }
    addXp(GAME_XP + (won ? WIN_XP : 0));
    pushLocalHistory({ at: new Date().toISOString(), mode: 'parama', players: s.players.map((p) => ({ name: p.name, avatar: p.avatar, kind: p.kind })), ranking: paramaRanking(s), mySeat: mine >= 0 ? mine : null });
  }, [s, busy]);

  const canThrow = s.status === 'playing' && !busy && cur.kind === 'human';
  // tokens per cell, so several can share a square
  const byCell = new Map<number, number[]>();
  shown.forEach((p, seat) => {
    if (p > 0) byCell.set(p, [...(byCell.get(p) ?? []), seat]);
  });
  return (
    <div className="game parama">
      <header className="game-bar">
        <button className="icon-btn" aria-label="Back" onClick={() => { if (s.status !== 'playing' || confirm('Leave this game?')) onBack(); }}>←</button>
        <div className="game-title"><strong>Paramapadham</strong><span>பரமபதம்</span></div>
      </header>
      <div className="players">
        {s.players.map((p, i) => (
          <div key={i} className={`pcard ${s.turn === i && s.status === 'playing' ? 'turn' : ''}`} style={{ ['--pc' as any]: p.color }}>
            <div className="avatar">{p.avatar}</div>
            <div className="pmeta"><span className="pname">{p.name}</span><span className="pstats">{shown[i] === 0 ? 'Waiting for a 1' : `Square ${shown[i]}`}{p.kind === 'bot' && <span className="tag">bot</span>}</span></div>
          </div>
        ))}
      </div>
      <div className="board-wrap">
        <svg className="board pp-board" viewBox={`-12 -12 ${SIZE + 24} ${SIZE + 24}`} role="img" aria-label="Paramapadham board, squares 1 to 100">
          <rect x={-12} y={-12} width={SIZE + 24} height={SIZE + 24} rx={20} fill="#4a1f14" />
          {Array.from({ length: PP_SIZE }, (_, i) => {
            const n = i + 1;
            const [r, c] = paramaCell(n);
            const top = n === PP_SIZE;
            return (
              <g key={n}>
                <rect x={c * CELL + 1.5} y={r * CELL + 1.5} width={CELL - 3} height={CELL - 3} rx={5} fill={top ? '#fff1b8' : PALETTE[(r * 3 + c) % PALETTE.length]} opacity={top ? 1 : 0.9} />
                <text x={c * CELL + 6} y={r * CELL + 17} className="pp-num">{n}</text>
              </g>
            );
          })}
          <g transform={`translate(${centre(100).x} ${centre(100).y})`}>
            <circle r={24} fill="none" stroke="#b3261e" strokeWidth={2} strokeDasharray="2 4" />
            <text y={8} textAnchor="middle" className="pp-top">பரமபதம்</text>
          </g>
          {LADDERS.map((l) => <Ladder key={l.from} from={l.from} to={l.to} />)}
          {SNAKES.map((x, i) => <Snake key={x.from} from={x.from} to={x.to} i={i} />)}
          {[...byCell.entries()].flatMap(([cell, seats]) => seats.map((seat, k) => {
            const c = centre(cell);
            const off = seats.length > 1 ? [[-11, -9], [11, -9], [-11, 11], [11, 11]][k] : [0, 4];
            return (
              <g key={seat} className="pp-token" style={{ transform: `translate(${c.x + off[0]}px, ${c.y + off[1]}px)` }}>
                <circle r={13} fill={s.players[seat].color} stroke="#1a0d05" strokeWidth={2.5} />
                <circle r={13} fill="url(#ppShine)" />
              </g>
            );
          }))}
          <defs>
            <radialGradient id="ppShine" cx="35%" cy="30%" r="65%"><stop offset="0" stopColor="#fff" stopOpacity=".7" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></radialGradient>
          </defs>
        </svg>
      </div>
      <div className="pp-start" aria-label="Players not yet on the board">
        {s.players.map((p, i) => shown[i] === 0 && <span key={i} className="pp-wait" style={{ background: p.color }} title={p.name} />)}
      </div>
      <div className="toasts" aria-live="polite">{toast && <div className={`toast ${toast.tone}`}>{toast.text}</div>}</div>
      <footer className="tray" style={{ ['--pc' as any]: cur.color }}>
        <Dice dice={s.lastThrow} rollKey={rollKey} speed={speed} reduced={settings.reducedMotion} />
        <div className="tray-mid">
          <div className="status">{s.status !== 'playing' ? 'Game over' : cur.kind === 'bot' ? `${cur.name} is throwing…` : `${humans > 1 ? `${cur.name}: ` : ''}throw the dayakattai`}</div>
        </div>
        <button className="throw-btn" disabled={!canThrow} onClick={() => { sfx.click(); doThrow(); }} aria-label="Throw the dayakattai">Throw</button>
      </footer>
      {s.status === 'finished' && !busy && (
        <div className="overlay result-overlay">
          <div className="sheet center result">
            <div className="result-emblem win">🪷</div>
            <h2>{s.players[s.winner!].name} reached Paramapadham!</h2>
            <ol className="ranking">
              {paramaRanking(s).map((seat, i) => (
                <li key={seat} style={{ ['--pc' as any]: s.players[seat].color }}>
                  <span className="place">{i + 1}</span><span className="avatar sm">{s.players[seat].avatar}</span><span className="grow">{s.players[seat].name}</span><span className="muted small">{s.pos[seat] || '—'}</span>
                </li>
              ))}
            </ol>
            <div className="row">
              <button className="btn primary" onClick={onAgain}>Play again</button>
              <button className="btn" onClick={onBack}>Done</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
