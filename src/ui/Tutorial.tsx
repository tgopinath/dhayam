/**
 * Step-by-step "How to play" tutorial with animated diagrams of the board — the square 7×7
 * or the plus-shaped cross, picked with the switch at the top.
 * Every diagram is drawn from the real engine data (route, safe squares, throw values),
 * so the tutorial can't drift from the rules the game actually plays.
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { DEFAULT_RULES, GEOMETRY, PLAYER_COLORS, type BoardKind, type Cell, type Geometry } from '../engine';
import { sfx } from './sound';

const W = 280; // mini-board width in SVG units, both layouts
const RED = PLAYER_COLORS[0];
const GOLD = PLAYER_COLORS[2];

const BoardCtx = createContext<Geometry>(GEOMETRY.square);

/** Everything a diagram needs to know about the board being taught. */
function useBoard() {
  const g = useContext(BoardCtx);
  const S = W / g.size;
  const plus = g.kind === 'plus';
  const xy = ([r, c]: Cell) => ({ x: c * S + S / 2, y: r * S + S / 2 });
  const pathD = (cells: Cell[], from?: { x: number; y: number }) => {
    const pts = cells.map(xy);
    const start = from ?? pts[0];
    return `M ${start.x} ${start.y} ` + pts.slice(from ? 0 : 1).map((p) => `L ${p.x} ${p.y}`).join(' ');
  };
  const route = [...g.paths[0].slice(0, 48), g.center];
  return {
    g, S, plus, xy, pathD, route,
    outer: g.outerLen,
    home: g.paths[0][0],
    goldHome: g.paths[2][0],
    tr: plus ? 8 : 12, // token radius
    redYard: { x: W / 2, y: W + 22 },
    goldYard: { x: W / 2, y: -22 },
    safe: g.safe,
    /** a safe square that isn't a home */
    plainSafe: g.safe.find((c) => !g.paths.some((p) => p[0][0] === c[0] && p[0][1] === c[1]))!,
  };
}

function Token({ x = 0, y = 0, color, r = 12, children }: { x?: number; y?: number; color: string; r?: number; children?: ReactNode }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <ellipse cx={1.5} cy={4} rx={r} ry={r * 0.7} fill="rgba(0,0,0,.3)" />
      <circle r={r} fill={color} stroke="#2b120b" strokeWidth={1.6} />
      <circle r={r * 0.62} fill="none" stroke="rgba(255,255,255,.55)" strokeWidth={1.4} />
      <ellipse cx={-4} cy={-5} rx={3.5} ry={2.4} fill="rgba(255,255,255,.55)" />
      {children}
    </g>
  );
}

/** A token that walks along `d` forever (SVG animateMotion). */
function Walker({ d, color, dur, keyTimes, keyPoints, begin = '0s' }: { d: string; color: string; dur: number; keyTimes?: string; keyPoints?: string; begin?: string }) {
  const { tr } = useBoard();
  return (
    <g>
      <Token color={color} r={tr} />
      <animateMotion dur={`${dur}s`} repeatCount="indefinite" path={d} begin={begin} calcMode={keyTimes ? 'linear' : 'paced'} {...(keyTimes ? { keyTimes, keyPoints } : {})} />
    </g>
  );
}

function MiniBoard({ children, highlight = [], dim = false, goldHome = true, pulseSafe = false }: { children?: ReactNode; highlight?: { cell: Cell; color: string }[]; dim?: boolean; goldHome?: boolean; pulseSafe?: boolean }) {
  const b = useBoard();
  const { g, S, plus, xy } = b;
  const isHome = (r: number, c: number) => g.paths.some((p) => p[0][0] === r && p[0][1] === c);
  const lane = (r: number, c: number) => plus && g.paths[0].slice(g.outerLen, 48).some(([a, d]) => a === r && d === c);
  const k = S / 40; // marker scale
  const ctr = xy(g.center);
  return (
    <svg className="tut-board" viewBox={`-48 -48 ${W + 96} ${W + 96}`} role="img" aria-label={plus ? 'Plus-shaped Dhayam board diagram' : 'Square 7 by 7 Dhayam board diagram'}>
      <rect x={-44} y={-44} width={W + 88} height={W + 88} rx={22} fill="#3a160f" />
      {plus ? (
        <>
          <rect x={5 * S - 3} y={-3} width={3 * S + 6} height={W + 6} rx={6} fill="#7a3b22" />
          <rect x={-3} y={5 * S - 3} width={W + 6} height={3 * S + 6} rx={6} fill="#7a3b22" />
        </>
      ) : (
        <rect x={-3} y={-3} width={W + 6} height={W + 6} rx={6} fill="#7a3b22" />
      )}
      {g.cells.map(([r, c]) => {
        const centreBlock = plus && r >= 5 && r <= 7 && c >= 5 && c <= 7;
        if (centreBlock) return null;
        const ring = Math.min(r, c, g.size - 1 - r, g.size - 1 - c);
        const home = r === b.home[0] && c === b.home[1] ? RED : goldHome && r === b.goldHome[0] && c === b.goldHome[1] ? GOLD : null;
        const hl = highlight.find((h) => h.cell[0] === r && h.cell[1] === c);
        const base = plus
          ? lane(r, c) ? '#f0b7a6' : (r + c) % 2 ? '#f6e7c8' : '#efdbb4'
          : ring === 0 ? ((r + c) % 2 ? '#f6e7c8' : '#efdbb4') : ring === 1 ? '#efdbb4' : '#ead0a0';
        return (
          <rect key={`${r}-${c}`} x={c * S + 1.5 * k} y={r * S + 1.5 * k} width={S - 3 * k} height={S - 3 * k} rx={4 * k}
            fill={hl ? hl.color : home ?? base}
            opacity={dim && !hl && !home ? 0.55 : 1} />
        );
      })}
      {plus ? (
        <rect x={5 * S + 1.5} y={5 * S + 1.5} width={3 * S - 3} height={3 * S - 3} rx={5} fill="#ead0a0" />
      ) : (
        <>
          <rect x={S - 1} y={S - 1} width={5 * S + 2} height={5 * S + 2} fill="none" stroke="#7a3b22" strokeWidth={2.5} rx={3} opacity={0.7} />
          <rect x={2 * S - 1} y={2 * S - 1} width={3 * S + 2} height={3 * S + 2} fill="none" stroke="#7a3b22" strokeWidth={2} rx={3} opacity={0.6} />
        </>
      )}
      {b.safe.map(([r, c]) => {
        const p = xy([r, c]);
        const home = isHome(r, c);
        const m = 12 * Math.min(1, k * 1.25);
        return (
          <g key={`${r}-${c}`} transform={`translate(${p.x} ${p.y})`} stroke={home ? '#fff8e6' : '#8e1b2c'} strokeWidth={plus ? 1.8 : 2.2} strokeLinecap="round" className={pulseSafe ? 'tut-pulse' : ''}>
            <line x1={-m} y1={-m} x2={m} y2={m} />
            <line x1={m} y1={-m} x2={-m} y2={m} />
          </g>
        );
      })}
      <g transform={`translate(${ctr.x} ${ctr.y})`}>
        {[0, 45, 90, 135].map((a) => <ellipse key={a} rx={4} ry={15} fill="#8e1b2c" opacity={0.25} transform={`rotate(${a})`} />)}
        <circle r={5} fill="#8e1b2c" opacity={0.5} />
      </g>
      {children}
    </svg>
  );
}

function Label({ x, y, children, anchor = 'middle', color = '#fff6e3' }: { x: number; y: number; children: ReactNode; anchor?: 'start' | 'middle' | 'end'; color?: string }) {
  return <text x={x} y={y} textAnchor={anchor} className="tut-label" fill={color}>{children}</text>;
}

function Kattai({ face }: { face: number }) {
  return (
    <div className="kattai sm" aria-hidden>
      <div className="kattai-face">{face === 0 ? <span className="kattai-blank" /> : Array.from({ length: face }, (_, i) => <span key={i} className="kattai-pip" />)}</div>
    </div>
  );
}

// ───────────────────────── the eight steps ─────────────────────────

function BoardGoal() {
  const { xy, home, route, redYard, goldYard, g, tr } = useBoard();
  const ctr = xy(g.center);
  const h = xy(home), a = xy(route[1]), z = xy(route[2]);
  return (
    <MiniBoard highlight={[{ cell: home, color: RED }]}>
      {[0, 1, 2, 3].map((i) => <Token key={i} x={redYard.x + (i - 1.5) * 30} y={redYard.y} color={RED} r={10} />)}
      {[0, 1, 2, 3].map((i) => <Token key={i} x={goldYard.x + (i - 1.5) * 30} y={goldYard.y} color={GOLD} r={10} />)}
      <Label x={ctr.x} y={ctr.y + 32}>Goal</Label>
      <path d={`M ${z.x + 30} ${z.y + 4} Q ${a.x + 14} ${a.y + 2} ${h.x + tr + 4} ${h.y}`} stroke="#f6c343" strokeWidth={2.5} fill="none" markerEnd="url(#tut-arrow)" />
      <Label x={W + 6} y={z.y - 14} anchor="end" color="#f6c343">Your home</Label>
      <Label x={-30} y={redYard.y + 4} anchor="start" color="#f1dfba">Yard</Label>
      <ArrowDefs />
    </MiniBoard>
  );
}

function ArrowDefs() {
  return (
    <defs>
      <marker id="tut-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M0 0 L10 5 L0 10 z" fill="#f6c343" />
      </marker>
    </defs>
  );
}

function DiceArt() {
  const rows: { f: [number, number]; v: number; note: string }[] = [
    { f: [0, 1], v: 1, note: 'Thayam — brings a token out' },
    { f: [1, 1], v: 2, note: 'add the marks' },
    { f: [2, 3], v: 5, note: 'throw again' },
    { f: [0, 0], v: 12, note: 'two blanks = 12' },
  ];
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((x) => (x + 1) % rows.length), 1600);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="tut-dice">
      {rows.map((r, k) => (
        <div key={k} className={`tut-dice-row ${k === i ? 'on' : ''}`}>
          <div className="tut-bars"><Kattai face={r.f[0]} /><Kattai face={r.f[1]} /></div>
          <b className={DEFAULT_RULES.bonusValues.includes(r.v) ? 'bonus' : ''}>{r.v}</b>
          <span>{r.note}</span>
        </div>
      ))}
    </div>
  );
}

function EnterArt() {
  const b = useBoard();
  const home = b.xy(b.home);
  const RED_YARD = b.redYard;
  return (
    <MiniBoard highlight={[{ cell: b.home, color: RED }]} goldHome={false} dim>
      {[1, 2, 3].map((i) => <Token key={i} x={RED_YARD.x + (i - 1) * 30} y={RED_YARD.y} color={RED} r={10} />)}
      <Walker color={RED} dur={2.4} d={`M ${RED_YARD.x - 30} ${RED_YARD.y} L ${home.x} ${home.y} L ${home.x} ${home.y}`} keyTimes="0;0.45;1" keyPoints="0;1;1" />
      <g transform={`translate(${home.x + 46} ${home.y - 30})`}>
        <rect x={-34} y={-18} width={68} height={36} rx={10} fill="#f6c343" />
        <text y={8} textAnchor="middle" className="tut-big">1 / 5</text>
      </g>
    </MiniBoard>
  );
}

function BonusArt() {
  const seq = [5, 1, 3];
  const [n, setN] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setN((x) => (x + 1) % (seq.length + 2)), 1100);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="tut-bonus">
      <div className="tut-chips">
        {seq.slice(0, Math.min(n, seq.length)).map((v, i) => (
          <span key={i} className={`pv ${DEFAULT_RULES.bonusValues.includes(v) ? 'bonus' : ''}`}>{v}</span>
        ))}
      </div>
      <div className="tut-steps">
        <span className={n >= 1 ? 'on' : ''}>Throw <b>5</b> → throw again</span>
        <span className={n >= 2 ? 'on' : ''}>Throw <b>1</b> → throw again</span>
        <span className={n >= 3 ? 'on' : ''}>Throw <b>3</b> → stop</span>
        <span className={n >= 4 ? 'on' : ''}>Now use <b>5</b>, <b>1</b> and <b>3</b> on any tokens</span>
      </div>
    </div>
  );
}

function RouteArt() {
  const { route, outer, pathD, xy, home } = useBoard();
  const outerCells = route.slice(0, outer);
  const inner = route.slice(outer - 1);
  const arrows = [0, 1, 2, 3].map((i) => Math.round((outer * (i + 0.15)) / 4));
  return (
    <MiniBoard goldHome={false}>
      <path d={pathD(outerCells)} stroke={RED} strokeWidth={4} fill="none" strokeLinejoin="round" opacity={0.85} />
      <path d={pathD(inner)} stroke="#2b0f12" strokeWidth={3} strokeDasharray="5 5" fill="none" strokeLinejoin="round" />
      {arrows.map((k) => {
        const a = xy(route[k]), b = xy(route[k + 1]);
        return <line key={k} x1={a.x} y1={a.y} x2={(a.x + b.x) / 2} y2={(a.y + b.y) / 2} stroke="#fff6e3" strokeWidth={3} markerEnd="url(#tut-arrow)" />;
      })}
      <Walker color={RED} dur={12} d={pathD(route)} />
      <Label x={xy(home).x} y={W + 26}>Start</Label>
      <ArrowDefs />
    </MiniBoard>
  );
}

function CutArt() {
  const { route, pathD, xy, tr, goldYard: GOLD_YARD } = useBoard();
  const from = 1, to = 4; // red on step 1 throws 3 and lands on a gold token
  const d = pathD(route.slice(from, to + 1));
  const victim = xy(route[to]);
  return (
    <MiniBoard dim highlight={[{ cell: route[to], color: '#f3b9a6' }]}>
      <g>
        <Token x={victim.x} y={victim.y} color={GOLD} r={tr} />
        <animate attributeName="opacity" values="1;1;0;0" keyTimes="0;0.5;0.56;1" dur="3.2s" repeatCount="indefinite" />
      </g>
      <g>
        <Token x={GOLD_YARD.x} y={GOLD_YARD.y} color={GOLD} r={10} />
        <animate attributeName="opacity" values="0;0;1;1" keyTimes="0;0.56;0.6;1" dur="3.2s" repeatCount="indefinite" />
      </g>
      <g transform={`translate(${victim.x} ${victim.y})`}>
        <circle r={16} fill="none" stroke="#ffcf4a" strokeWidth={4} opacity={0}>
          <animate attributeName="opacity" values="0;0;1;0;0" keyTimes="0;0.5;0.55;0.75;1" dur="3.2s" repeatCount="indefinite" />
          <animate attributeName="r" values="10;10;14;30;30" keyTimes="0;0.5;0.55;0.75;1" dur="3.2s" repeatCount="indefinite" />
        </circle>
      </g>
      <Walker color={RED} dur={3.2} d={d} keyTimes="0;0.5;1" keyPoints="0;1;1" />
      <Label x={victim.x - 10} y={victim.y - 26} anchor="end" color="#f6c343">Cut!</Label>
      <Label x={GOLD_YARD.x + 30} y={GOLD_YARD.y + 4} anchor="start" color="#f1dfba">back to yard</Label>
    </MiniBoard>
  );
}

function SafeArt() {
  const { xy, plainSafe, plus } = useBoard();
  const p = xy(plainSafe);
  const r = plus ? 7 : 10, o = plus ? 5 : 8;
  return (
    <MiniBoard pulseSafe>
      <Token x={p.x - o} y={p.y - o * 0.75} color={GOLD} r={r} />
      <Token x={p.x + o} y={p.y + o * 0.75} color={RED} r={r} />
      <Label x={p.x} y={p.y + 36} color="#f6c343">Safe — both stay</Label>
    </MiniBoard>
  );
}

function GateArt() {
  const { route, outer, pathD, xy, g, plus } = useBoard();
  const gateCellA = route[outer - 1], gateCellB = route[outer];
  const gateA = xy(gateCellA), gateB = xy(gateCellB);
  const loop = pathD([...route.slice(outer - 6, outer), ...route.slice(0, 6)]);
  const ctr = xy(g.center);
  return (
    <MiniBoard dim highlight={[{ cell: gateCellA, color: '#f3b9a6' }, { cell: gateCellB, color: '#f3b9a6' }]} goldHome={false}>
      <line x1={gateA.x} y1={gateA.y} x2={gateB.x} y2={gateB.y} stroke="#8e1b2c" strokeWidth={4} strokeDasharray="4 4" />
      <text x={(gateA.x + gateB.x) / 2 - (plus ? 24 : 22)} y={(gateA.y + gateB.y) / 2 + (plus ? 4 : 6)} fontSize={plus ? 12 : 18}>🔒</text>
      <Walker color={RED} dur={5} d={loop} />
      <g transform={`translate(${ctr.x} ${ctr.y})`}>
        <rect x={-34} y={-58} width={68} height={24} rx={8} fill="#f6c343" />
        <text y={-41} textAnchor="middle" className="tut-small">exact throw</text>
      </g>
      <Label x={W / 2} y={W + 26} anchor="middle" color="#f6c343">Cut once to open the way in</Label>
    </MiniBoard>
  );
}

const STEPS: { title: string; art: () => JSX.Element; body: ReactNode[] | ((k: BoardKind) => ReactNode[]) }[] = [
  {
    title: 'The board and your goal',
    art: BoardGoal,
    body: (k) => [
      k === 'plus'
        ? 'This is the plus-shaped (cross) board: four arms around a centre. Your home is the tip of your arm — the red one at the bottom. Opponents sit on the other arms.'
        : 'Dhayam is played on a square 7×7 board. Your home square is in the middle of your side — the red one at the bottom. Opponents sit on the other sides.',
      'Each player has 4 tokens waiting in the yard. Walk all of them round the board and into the centre to win.',
    ],
  },
  {
    title: 'Throw the dayakattai',
    art: DiceArt,
    body: [
      'Instead of a dice you throw two long brass sticks. Each shows 0, 1, 2 or 3 marks — add them up.',
      'Two blanks together count as 12, the best throw of all.',
    ],
  },
  {
    title: 'Enter with a 1 or a 5',
    art: EnterArt,
    body: [
      'A throw of 1 — thayam — or 5 brings a token out of your yard onto your home square.',
      'Until you throw a 1 or a 5, nothing can move. Keep throwing!',
    ],
  },
  {
    title: 'Bonus throws',
    art: BonusArt,
    body: [
      'Throw 1, 5, 6 or 12 and you throw again. Keep going until you get a 2, 3 or 4.',
      'Then spend each number on any of your tokens, in any order. A number you can’t use is lost.',
    ],
  },
  {
    title: 'The route',
    art: RouteArt,
    body: (k) => k === 'plus' ? [
      'Go anticlockwise round the outside of the whole cross. When you are back beside your home, turn up the middle lane of your own arm into the centre.',
      'The lane in your colour is yours alone — nobody else walks it. The full trip is 49 steps, the same as on the 7×7 board.',
    ] : [
      'Go anticlockwise round the outer ring. Just before your home, go inside through the crossed ✕ square and spiral clockwise round the inner rings into the centre.',
      'Your route touches every one of the 49 squares exactly once.',
    ],
  },
  {
    title: 'Cut your opponents',
    art: CutArt,
    body: [
      'Land exactly on an opponent’s token and you cut it — it goes all the way back to their yard.',
      'Watch out: the same can happen to you.',
    ],
  },
  {
    title: 'Safe squares ✕',
    art: SafeArt,
    body: (k) => [
      k === 'plus'
        ? 'Squares marked ✕ — the four homes and the square eight steps along from each home — are safe. Nobody can be cut there, and tokens can share them.'
        : 'Squares marked ✕ — the four homes and the four crossed corners of the second ring — are safe. Nobody can be cut there, and tokens can share them.',
      'On a plain square, two of your own tokens can’t stand together.',
    ],
  },
  {
    title: 'Open the gate, finish exactly',
    art: GateArt,
    body: (k) => [
      `You must cut at least one opponent before any token may go inside${k === 'plus' ? '' : ', and the only way in is through the crossed ✕ square'}. Until then your tokens keep circling the outer track.`,
      'To reach the centre you need the exact number. First to bring every token home wins!',
    ],
  },
];

export function Tutorial({ onClose, onPractice, board: initialBoard = 'square' }: { onClose: () => void; onPractice?: (board: BoardKind) => void; board?: BoardKind }) {
  const [i, setI] = useState(0);
  // The diagrams teach the two traditional boards; the Big table uses the same rules as the 7×7 (see How to play).
  const [board, setBoard] = useState<BoardKind>(initialBoard === 'hex' ? 'square' : initialBoard);
  const body = typeof STEPS[i].body === 'function' ? (STEPS[i].body as (k: BoardKind) => ReactNode[])(board) : (STEPS[i].body as ReactNode[]);
  const step = STEPS[i];
  const Art = step.art;
  const last = i === STEPS.length - 1;
  const go = (n: number) => {
    sfx.click();
    setI(Math.max(0, Math.min(STEPS.length - 1, n)));
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go(i + 1);
      if (e.key === 'ArrowLeft') go(i - 1);
      if (e.key === 'Escape') onClose();
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [i]);
  // swipe between steps
  const [touchX, setTouchX] = useState<number | null>(null);
  return (
    <div className="overlay tut-overlay" role="dialog" aria-modal="true" aria-labelledby="tut-title">
      <div className="tut" onTouchStart={(e) => setTouchX(e.touches[0].clientX)} onTouchEnd={(e) => {
        if (touchX === null) return;
        const dx = e.changedTouches[0].clientX - touchX;
        if (Math.abs(dx) > 50) go(i + (dx < 0 ? 1 : -1));
        setTouchX(null);
      }}>
        <div className="tut-head">
          <span className="muted small">How to play: step {i + 1} of {STEPS.length}</span>
          <button className="btn small" onClick={onClose}>{last ? 'Close' : 'Skip tutorial'}</button>
        </div>
        <div className="seg tut-boardswitch" role="radiogroup" aria-label="Board to learn">
          {([['square', '7×7 square'], ['plus', 'Plus (cross)']] as const).map(([k, label]) => (
            <button key={k} role="radio" aria-checked={board === k} className={board === k ? 'on' : ''} onClick={() => { sfx.click(); setBoard(k); }}>{label}</button>
          ))}
        </div>
        <h2 id="tut-title" className="tut-title">{step.title}</h2>
        <BoardCtx.Provider value={GEOMETRY[board]}>
          <div className="tut-art" key={`${i}-${board}`}><Art /></div>
        </BoardCtx.Provider>
        <div className="tut-body">{body.map((p, k) => <p key={k}>{p}</p>)}</div>
        <div className="tut-dots" role="tablist" aria-label="Tutorial steps">
          {STEPS.map((s, k) => <button key={k} role="tab" aria-selected={k === i} aria-label={`Step ${k + 1}: ${s.title}`} className={k === i ? 'on' : ''} onClick={() => go(k)} />)}
        </div>
        <div className="tut-nav">
          <button className="btn" disabled={i === 0} onClick={() => go(i - 1)}>Back</button>
          {!last && <button className="btn primary" onClick={() => go(i + 1)}>Next</button>}
          {last && onPractice && <button className="btn primary" onClick={() => onPractice(board)}>Play a practice game</button>}
          {last && !onPractice && <button className="btn primary" onClick={onClose}>Let’s play</button>}
        </div>
      </div>
    </div>
  );
}

const SEEN_KEY = 'dhayam.tutorialSeen';
export function tutorialSeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === '1';
  } catch {
    return true;
  }
}
export function markTutorialSeen() {
  try {
    localStorage.setItem(SEEN_KEY, '1');
  } catch {
    /* private mode */
  }
}
