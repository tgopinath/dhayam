import { useEffect, useState } from 'react';
import { COLOR_NAMES, DEFAULT_RULES, GEOMETRY, hexPoint, maxPlayersFor, sidesFor, PLAYER_COLORS, RULE_VARIANTS, throwDistribution, type BoardKind, type BotLevel, type RulesConfig } from '../engine';
import { BOT_AVATARS, BOT_LEVELS, BOT_NAMES } from '../ai/bot';
import { levelForXp, type PublicUser, type RoomSettings, type RoomView, type TableSize } from '../net/protocol';
import { api } from './api';
import { autoSignIn, call, firebaseConfigured, guestSignIn, providerSignIn, signOutUser } from './firebase';

const PROVIDERS = ((import.meta.env.VITE_SIGNIN_PROVIDERS as string | undefined) ?? 'google').split(',').map((x) => x.trim()).filter((x): x is 'google' | 'apple' => x === 'google' || x === 'apple');

function ProviderButtons({ onUser, onError, name, link }: { onUser: (u: PublicUser) => void; onError: (m: string) => void; name?: string; link?: boolean }) {
  if (!firebaseConfigured()) return null;
  const go = async (kind: 'google' | 'apple') => {
    try {
      const u = await providerSignIn(kind);
      const first = (u.displayName ?? '').split(' ')[0];
      const r = await call<{ user: PublicUser }>('profile', link ? {} : { name: name || first || undefined });
      net.connect();
      onUser(r.user);
    } catch (e: any) {
      if (e?.code !== 'auth/popup-closed-by-user') onError(e?.message ?? 'Sign-in failed');
    }
  };
  return (
    <>
      {PROVIDERS.includes('google') && <button className="btn google block" onClick={() => go('google')}><b>G</b> {link ? 'Link Google' : 'Continue with Google'}</button>}
      {PROVIDERS.includes('apple') && <button className="btn apple block" onClick={() => go('apple')}> {link ? 'Link Apple' : 'Sign in with Apple'}</button>}
    </>
  );
}
import { net } from './net';
import { sfx, unlockAudio } from './sound';
import { THEMES, TOKEN_STYLES, inSeason, localHistory, themeOpen, updateSettings, useSettings, type BoardTheme, type TokenStyle } from './store';
import { DailyGoals } from './DailyGoals';
import { localLevel, useProgress } from './progress';
import type { SavedGame } from './savegame';
import { Icon } from './icons';

export const AVATARS = ['🙂', '😎', '🦚', '🐘', '🐅', '🪷', '🥥', '🐓', '🦜', '🌾', '🌺', '🪔', '🎯', '👑', '🐒', '🐟'];

export function AppBar({ title, onBack, right }: { title: string; onBack?: () => void; right?: React.ReactNode }) {
  return (
    <header className="appbar">
      {onBack ? <button className="icon-btn" aria-label="Back" onClick={onBack}><Icon name="back" /></button> : <span className="appbar-logo">தா</span>}
      <h1>{title}</h1>
      <div className="appbar-right">{right}</div>
    </header>
  );
}

// ───────────────────────── splash / welcome ─────────────────────────

export function Splash() {
  return (
    <div className="splash">
      <div className="splash-mark">
        <div className="kolam-ring" />
        <span>தாயம்</span>
      </div>
      <h1>Dhayam</h1>
      <p>The Tamil game of the dayakattai</p>
    </div>
  );
}

export function Welcome({ onDone, onOffline }: { onDone: (u: PublicUser) => void; onOffline: () => void }) {
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState(AVATARS[Math.floor(Math.random() * 6)]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const online = firebaseConfigured();
  useEffect(() => {
    let open = true;
    void autoSignIn().then(async (u) => {
      if (!u) return;
      // No name is sent for someone who already plays: the server would replace the one they chose.
      let r = await call<{ user: PublicUser }>('profile', {});
      const first = (u.displayName ?? '').split(' ')[0];
      if (first && /^Guest\d{4}$/.test(r.user.username)) r = await call<{ user: PublicUser }>('profile', { name: first });
      if (open) onDone(r.user); // also connects
    }).catch((e) => open && setErr(e?.message ?? 'Sign-in failed'));
    return () => { open = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const guest = async () => {
    unlockAudio();
    setBusy(true);
    setErr(null);
    try {
      await guestSignIn();
      const r = await call<{ user: PublicUser }>('profile', { name, avatar });
      net.connect();
      onDone(r.user);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="welcome">
      <div className="welcome-hero">
        <div className="hero-board" aria-hidden>{Array.from({ length: 49 }, (_, i) => <i key={i} className={[3, 21, 27, 45, 8, 12, 36, 40].includes(i) ? 'x' : i === 24 ? 'c' : ''} />)}</div>
        <h1>Dhayam <span>தாயம்</span></h1>
        <p>Throw the dayakattai, cut your rivals, race to the centre.</p>
      </div>
      <div className="card form">
        <label className="field">
          <span>Your name</span>
          <input value={name} maxLength={24} placeholder="e.g. Kavya" onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="avatar-grid" role="radiogroup" aria-label="Avatar">
          {AVATARS.map((a) => <button key={a} role="radio" aria-checked={a === avatar} className={`avatar-pick ${a === avatar ? 'on' : ''}`} onClick={() => setAvatar(a)}>{a}</button>)}
        </div>
        <button className="btn primary block" disabled={busy || !online} onClick={guest}>{busy ? 'Starting…' : 'Play as guest'}</button>
        <ProviderButtons onUser={onDone} onError={setErr} name={name} />
        {!online && <p className="muted small">Online play isn't set up in this build yet — bots and pass-and-play work offline.</p>}
        {err && <p className="error">{err}</p>}
        <button className="btn ghost block" onClick={() => { unlockAudio(); onOffline(); }}>Play offline (bots & pass-and-play)</button>
        <p className="muted tiny">No phone number or email needed. Guests can link Google or Apple later from Profile.</p>
      </div>
    </div>
  );
}

// ───────────────────────── home / dashboard ─────────────────────────

export function Home({ user, go, saved, onContinue, onDiscard }: { user: PublicUser | null; go: (s: string) => void; saved?: SavedGame | null; onContinue?: () => void; onDiscard?: () => void }) {
  const [rooms, setRooms] = useState<{ code: string; host: string; players: number; maxPlayers: number }[]>([]);
  const [recent, setRecent] = useState<any[]>([]);
  useEffect(() => {
    if (!user) return;
    void api('/api/rooms/public').then((r) => setRooms(r.rooms)).catch(() => undefined);
    void api('/api/history').then((r) => setRecent(r.history.slice(0, 3))).catch(() => undefined);
  }, [user]);
  const local = localHistory().slice(0, 3);
  const cards: { id: string; title: string; sub: string; icon: string; tone: string; needsOnline?: boolean }[] = [
    { id: 'friends-room', title: 'Play with Friends', sub: 'Private room · code or link', icon: 'users', tone: 'maroon', needsOnline: true },
    { id: 'bots', title: 'Play with Bots', sub: 'Five levels, Beginner → Expert', icon: 'bot', tone: 'turmeric' },
    { id: 'quick', title: 'Quick Match', sub: 'Random opponents online', icon: 'bolt', tone: 'green', needsOnline: true },
    { id: 'local', title: 'Local Multiplayer', sub: 'Pass and play · 2–6 players', icon: 'device', tone: 'indigo' },
    { id: 'tournament', title: 'Tournament', sub: '4 or 8 players · knockout', icon: 'trophy', tone: 'saffron' },
    { id: 'parama', title: 'Paramapadham', sub: 'பரமபதம் · snakes & ladders', icon: 'ladder', tone: 'leaf' },
  ];
  return (
    <div className="screen home">
      <AppBar title="Dhayam" right={user ? <button className="user-chip" onClick={() => go('profile')}><span>{user.avatar}</span> Lv {user.level}</button> : <button className="chip" onClick={() => go('welcome')}>Sign in</button>} />
      <div className="scroll">
        {user && (
          <div className="hello">
            <div>
              <div className="muted small">Vanakkam,</div>
              <div className="hello-name">{user.username}</div>
            </div>
            <div className="hello-stats"><b>{user.rating}</b><span>rating</span></div>
            <div className="hello-stats"><b>{user.wins}</b><span>wins</span></div>
          </div>
        )}
        {saved && onContinue && (
          <div className="continue-card">
            <button className="grow continue-main" onClick={() => { sfx.click(); onContinue(); }}>
              <span className="continue-icon" aria-hidden><Icon name="play" size={22} /></span>
              <span className="grow">
                <b>Continue game</b>
                <span className="muted tiny block">{saved.tour ? saved.tour.label : saved.mode === 'bots' ? 'Vs bots' : 'Pass & play'} · turn {saved.state.turn.turnNumber + 1} · {saved.state.players.map((p) => p.avatar).join(' ')}</span>
              </span>
            </button>
            {onDiscard && <button className="icon-btn sm" aria-label="Discard saved game" onClick={() => { if (confirm('Discard the saved game?')) onDiscard(); }}><Icon name="close" size={16} /></button>}
          </div>
        )}
        <div className="mode-grid">
          {cards.map((c) => {
            const off = c.needsOnline && !user;
            return (
              <button key={c.id} className={`mode-card ${c.tone}`} onClick={() => { sfx.click(); go(off ? 'welcome' : c.id); }}>
                <span className="mode-icon"><Icon name={c.icon} size={28} /></span>
                <strong>{c.title}</strong>
                <span>{off ? 'Sign in to play online' : c.sub}</span>
              </button>
            );
          })}
        </div>
        <DailyGoals />
        <div className="row wrap">
          <button className="tile" onClick={() => go('howto')}><Icon name="book" /> How to play</button>
          <button className="tile" onClick={() => go('ranks')}><Icon name="trophy" /> Leaderboard</button>
          <button className="tile" onClick={() => go('history')}><Icon name="history" /> Recent games</button>
        </div>
        {rooms.length > 0 && (
          <section>
            <h3 className="section-title">Open public rooms</h3>
            {rooms.map((r) => (
              <button key={r.code} className="list-row" onClick={() => net.send({ t: 'room.join', code: r.code })}>
                <span className="avatar sm">🎲</span><span className="grow">{r.host}'s room</span><span className="muted">{r.players}/{r.maxPlayers}</span><span className="chip">Join</span>
              </button>
            ))}
          </section>
        )}
        {(recent.length > 0 || local.length > 0) && (
          <section>
            <h3 className="section-title">Recent games</h3>
            {recent.map((h) => <HistoryRow key={h.game_id} h={h} />)}
            {recent.length === 0 && local.map((g, i) => <LocalRow key={i} g={g} />)}
          </section>
        )}
      </div>
    </div>
  );
}

function HistoryRow({ h }: { h: any }) {
  const opp = (h.opponents as any[]).map((o) => o.avatar).join(' ');
  return (
    <div className="list-row">
      <span className={`result-dot ${h.result}`}>{h.result === 'win' ? 'W' : h.result === 'loss' ? 'L' : h.result === 'draw' ? 'D' : 'A'}</span>
      <span className="grow">{h.mode === 'bots' ? 'Vs bots' : h.mode === 'quick' ? 'Quick match' : 'Friends'} · #{h.placement} <span className="muted">{opp}</span></span>
      {h.rated !== 'none' && <span className={h.rating_change >= 0 ? 'up' : 'down'}>{h.rating_change >= 0 ? '+' : ''}{h.rating_change}</span>}
      <span className="muted small">{new Date(h.created_at).toLocaleDateString()}</span>
    </div>
  );
}
function LocalRow({ g }: { g: ReturnType<typeof localHistory>[number] }) {
  const winner = g.players[g.ranking[0]];
  const won = g.mySeat !== null && g.ranking[0] === g.mySeat;
  return (
    <div className="list-row">
      <span className={`result-dot ${g.mySeat === null ? 'draw' : won ? 'win' : 'loss'}`}>{g.mySeat === null ? '•' : won ? 'W' : 'L'}</span>
      <span className="grow">{g.mode === 'bots' ? 'Vs bots (offline)' : g.mode === 'parama' ? 'Paramapadham' : 'Pass & play'} · {winner?.avatar} {winner?.name} won</span>
      <span className="muted small">{new Date(g.at).toLocaleDateString()}</span>
    </div>
  );
}

// ───────────────────────── rules picker (documented variants only) ─────────────────────────

/** Seat-count choices: 2–4 on every board, 5–6 on the Big table. */
export const SEAT_OPTIONS = ([2, 3, 4, 5, 6] as TableSize[]).map((v) => ({ label: String(v), value: v }));
/** Rules for a table of `n`: five or six players move the game to the Big table board. */
export function rulesForSeats(rules: Partial<RulesConfig>, n: number): Partial<RulesConfig> {
  return n > maxPlayersFor(rules.board) ? { ...rules, board: 'hex' } : rules;
}

export function RulesPicker({ rules, onChange, disabled, players, onPlayers }: { rules: Partial<RulesConfig>; onChange: (r: Partial<RulesConfig>) => void; disabled?: boolean; players?: number; onPlayers?: (n: TableSize) => void }) {
  const [open, setOpen] = useState(false);
  const board = rules.board ?? 'square';
  return (
    <>
    <div className="card">
      <div className="setting board-setting">
        <div><div><b>Board</b></div><div className="muted tiny">Pick the board you grew up with — or the Big table for 5 or 6 players.</div></div>
      </div>
      <div className="board-pick three" role="radiogroup" aria-label="Board">
        {([['square', '7×7 square', '2–4 players'], ['plus', 'Plus (cross)', '2–4 players'], ['hex', 'Big table', '2–6 · our variant']] as const).map(([kind, label, sub]) => (
          <button key={kind} role="radio" aria-checked={board === kind} disabled={disabled} className={board === kind ? 'on' : ''} onClick={() => {
            onChange({ ...rules, board: kind });
            if (players && players > maxPlayersFor(kind)) onPlayers?.(maxPlayersFor(kind) as TableSize);
          }}>
            <BoardThumb kind={kind} />
            <span>{label}</span>
            <span className="muted tiny">{sub}</span>
          </button>
        ))}
      </div>
      {board === 'hex' && (
        <p className="muted tiny board-note">
          <b>Not a traditional board.</b> Thaayam boards have four homes, one per side. The Big table is our six-sided version of the 7×7
          spiral so five or six can play: a home in the middle of every side, the same throws, cuts, safe squares and inner gate — the route is 61 squares instead of 49.
        </p>
      )}
    </div>
    <div className="card">
      <button className="list-row plain" onClick={() => setOpen(!open)}><span className="grow"><b>House rules</b> <span className="muted small">{Object.keys(rules).some((k) => k !== 'board' && (rules as any)[k] !== (DEFAULT_RULES as any)[k]) ? 'custom' : 'traditional defaults'}</span></span><span>{open ? '▴' : '▾'}</span></button>
      {open && RULE_VARIANTS.filter((v) => v.key !== 'board').map((v) => {
        const cur = (rules as any)[v.key] ?? (DEFAULT_RULES as any)[v.key];
        return (
          <div key={v.key} className="setting">
            <div><div>{v.label}</div><div className="muted tiny">{v.help}</div></div>
            <div className="seg">
              {v.values.map((o) => <button key={String(o.value)} disabled={disabled} className={cur === o.value ? 'on' : ''} onClick={() => onChange({ ...rules, [v.key]: o.value })}>{o.label}</button>)}
            </div>
          </div>
        );
      })}
    </div>
    </>
  );
}

/** Small drawing of each board layout for the picker. */
function BoardThumb({ kind }: { kind: BoardKind }) {
  if (kind === 'hex') {
    const g = GEOMETRY.hex;
    const homes = new Set(g.paths.map((p) => p[0][0] * 32 + p[0][1]));
    return (
      <svg viewBox="-30 -30 60 60" width="64" height="64" aria-hidden>
        {g.cells.map((c) => {
          const { x, y } = hexPoint(c);
          const centre = c[0] === g.center[0] && c[1] === g.center[1];
          const ring = Math.round(Math.hypot(x, y));
          return <circle key={c.join('-')} cx={x * 3.6} cy={y * 3.6} r={2.9} fill={centre ? '#f6c343' : homes.has(c[0] * 32 + c[1]) ? '#e05a3a' : ring % 2 ? '#e9c88f' : '#d9ad6a'} />;
        })}
      </svg>
    );
  }
  const n = kind === 'plus' ? 13 : 7;
  const cells: JSX.Element[] = [];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (kind === 'plus' && !((r >= 5 && r <= 7) || (c >= 5 && c <= 7))) continue;
    const centre = kind === 'plus' ? r >= 5 && r <= 7 && c >= 5 && c <= 7 : r === 3 && c === 3;
    const home = kind === 'plus' ? (r === 12 && c === 6) || (r === 0 && c === 6) || (c === 12 && r === 6) || (c === 0 && r === 6) : (r === 6 && c === 3) || (r === 0 && c === 3) || (r === 3 && c === 6) || (r === 3 && c === 0);
    cells.push(<rect key={`${r}-${c}`} x={c * (60 / n) + 0.6} y={r * (60 / n) + 0.6} width={60 / n - 1.2} height={60 / n - 1.2} rx={1} fill={centre ? '#f6c343' : home ? '#e05a3a' : (r + c) % 2 ? '#e9c88f' : '#d9ad6a'} />);
  }
  return <svg viewBox="0 0 60 60" width="64" height="64" aria-hidden>{cells}</svg>;
}

export function Seg<T extends string | number>({ value, options, onChange }: { value: T; options: { label: string; value: T }[]; onChange: (v: T) => void }) {
  return <div className="seg">{options.map((o) => <button key={String(o.value)} className={o.value === value ? 'on' : ''} onClick={() => onChange(o.value)}>{o.label}</button>)}</div>;
}

// ───────────────────────── bots setup ─────────────────────────

export function BotSetup({ onBack, onStartLocal, online }: { onBack: () => void; onStartLocal: (bots: BotLevel[], rules: Partial<RulesConfig>) => void; online: boolean }) {
  const s = useSettings();
  const [count, setCount] = useState(3);
  const [levels, setLevels] = useState<BotLevel[]>(Array.from({ length: 5 }, () => s.botLevel));
  const [rules, setRules] = useState<Partial<RulesConfig>>({});
  const [rated, setRated] = useState(online);
  const pickCount = (n: number) => {
    setCount(n);
    setRules((r) => rulesForSeats(r, n + 1));
  };
  const start = () => {
    const bots = levels.slice(0, count);
    const r = rulesForSeats(rules, count + 1);
    updateSettings({ botLevel: bots[0] });
    if (rated && online) {
      net.send({ t: 'room.create', mode: 'bots', settings: { maxPlayers: (count + 1) as TableSize, turnSeconds: 0, rules: r }, bots: bots.map((level, i) => ({ seat: i + 1, level })), autoStart: true });
    } else onStartLocal(bots, r);
  };
  return (
    <div className="screen">
      <AppBar title="Play with Bots" onBack={onBack} />
      <div className="scroll">
        <div className="card">
          <div className="setting"><span>Opponents<span className="muted tiny block">4 or 5 use the Big table</span></span><Seg value={count} onChange={pickCount} options={[1, 2, 3, 4, 5].map((v) => ({ label: String(v), value: v }))} /></div>
          {Array.from({ length: count }, (_, i) => (
            <div key={i} className="bot-row">
              <span className="avatar sm">{BOT_AVATARS[i % BOT_AVATARS.length]}</span>
              <span className="grow"><b>{BOT_NAMES[i]}</b><span className="muted tiny block">{BOT_LEVELS.find((b) => b.level === levels[i])?.blurb}</span></span>
              <select value={levels[i]} onChange={(e) => setLevels(levels.map((l, j) => (j === i ? (e.target.value as BotLevel) : l)))} aria-label={`Difficulty for ${BOT_NAMES[i]}`}>
                {BOT_LEVELS.map((b) => <option key={b.level} value={b.level}>{b.label}</option>)}
              </select>
            </div>
          ))}
        </div>
        <RulesPicker rules={rules} onChange={setRules} players={count + 1} onPlayers={(n) => setCount(n - 1)} />
        {online && (
          <label className="card setting toggle">
            <span><b>Rated</b><span className="muted tiny block">Played on the server, counts toward your bot rating and achievements</span></span>
            <input type="checkbox" checked={rated} onChange={(e) => setRated(e.target.checked)} />
          </label>
        )}
        <button className="btn primary block big" onClick={start}>Start game</button>
      </div>
    </div>
  );
}

// ───────────────────────── local setup ─────────────────────────

export function LocalSetup({ onBack, onStart }: { onBack: () => void; onStart: (players: { name: string; color: string; avatar: string; bot: BotLevel | null }[], rules: Partial<RulesConfig>) => void }) {
  const s = useSettings();
  const [count, setCount] = useState<TableSize>(s.playerCount);
  const [names, setNames] = useState(() => Array.from({ length: 6 }, (_, i) => s.localNames[i] ?? `Player ${i + 1}`));
  const [colors, setColors] = useState([0, 1, 2, 3, 4, 5]);
  const [bots, setBots] = useState<(BotLevel | null)[]>([null, null, null, null, null, null]);
  const [rules, setRules] = useState<Partial<RulesConfig>>(() => rulesForSeats({}, s.playerCount));
  const [pass, setPass] = useState(s.passDevice);
  const pickCount = (n: TableSize) => {
    setCount(n);
    setRules((r) => rulesForSeats(r, n));
  };
  const cycleColor = (i: number) => {
    const used = new Set(colors.slice(0, count).filter((_, j) => j !== i));
    let c = colors[i];
    do c = (c + 1) % PLAYER_COLORS.length; while (used.has(c));
    setColors(colors.map((x, j) => (j === i ? c : x)));
  };
  return (
    <div className="screen">
      <AppBar title="Local Multiplayer" onBack={onBack} />
      <div className="scroll">
        <div className="card">
          <div className="setting"><span>Players<span className="muted tiny block">5 or 6 use the Big table</span></span><Seg value={count} onChange={pickCount} options={SEAT_OPTIONS} /></div>
          {Array.from({ length: count }, (_, i) => (
            <div key={i} className="bot-row">
              <button className="swatch" style={{ background: PLAYER_COLORS[colors[i]] }} aria-label={`Colour: ${COLOR_NAMES[colors[i]]}. Tap to change`} onClick={() => cycleColor(i)} />
              <input className="grow" value={names[i]} maxLength={16} aria-label={`Player ${i + 1} name`} onChange={(e) => setNames(names.map((n, j) => (j === i ? e.target.value : n)))} disabled={!!bots[i]} />
              <select value={bots[i] ?? 'human'} onChange={(e) => setBots(bots.map((b, j) => (j === i ? (e.target.value === 'human' ? null : (e.target.value as BotLevel)) : b)))} aria-label={`Player ${i + 1} type`}>
                <option value="human">Human</option>
                {BOT_LEVELS.map((b) => <option key={b.level} value={b.level}>Bot · {b.label}</option>)}
              </select>
            </div>
          ))}
        </div>
        <label className="card setting toggle">
          <span><b>Pass-the-device screen</b><span className="muted tiny block">Shows whose turn it is before each player throws</span></span>
          <input type="checkbox" checked={pass} onChange={(e) => setPass(e.target.checked)} />
        </label>
        <RulesPicker rules={rules} onChange={setRules} players={count} onPlayers={setCount} />
        <button className="btn primary block big" onClick={() => {
          updateSettings({ playerCount: count, localNames: names, passDevice: pass });
          onStart(Array.from({ length: count }, (_, i) => ({ name: bots[i] ? BOT_NAMES[i + 4] : names[i] || `Player ${i + 1}`, color: PLAYER_COLORS[colors[i]], avatar: bots[i] ? BOT_AVATARS[(i + 3) % BOT_AVATARS.length] : AVATARS[i + 2], bot: bots[i] })), rulesForSeats(rules, count));
        }} disabled={bots.slice(0, count).every((b) => b)}>Start game</button>
      </div>
    </div>
  );
}

// ───────────────────────── friends room: create / join ─────────────────────────

export function FriendsRoom({ onBack, initialCode }: { onBack: () => void; initialCode?: string }) {
  const s = useSettings();
  const [tab, setTab] = useState<'create' | 'join'>(initialCode ? 'join' : 'create');
  const [code, setCode] = useState(initialCode ?? '');
  const [max, setMax] = useState<TableSize>(s.playerCount);
  const [humans, setHumans] = useState(2);
  const [botLevel, setBotLevel] = useState<BotLevel>(s.botLevel);
  const [privacy, setPrivacy] = useState(s.privacy);
  const [timer, setTimer] = useState(s.turnSeconds);
  const [rules, setRules] = useState<Partial<RulesConfig>>(() => rulesForSeats({}, s.playerCount));
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => net.on((m) => m.t === 'error' && setErr(m.message)), []);
  const pickMax = (v: TableSize) => {
    setMax(v);
    setHumans(Math.min(humans, v));
    setRules((r) => rulesForSeats(r, v));
  };
  const create = () => {
    updateSettings({ playerCount: max, privacy, turnSeconds: timer, botLevel });
    const h = Math.min(humans, max);
    const bots = Array.from({ length: max - h }, (_, i) => ({ seat: h + i, level: botLevel }));
    net.send({ t: 'room.create', settings: { maxPlayers: max, privacy, turnSeconds: timer, rules: rulesForSeats(rules, max) }, bots });
  };
  return (
    <div className="screen">
      <AppBar title="Play with Friends" onBack={onBack} />
      <div className="scroll">
        <Seg value={tab} onChange={setTab} options={[{ label: 'Create room', value: 'create' }, { label: 'Join room', value: 'join' }]} />
        {tab === 'create' ? (
          <>
            <div className="card">
              <div className="setting"><span>Seats<span className="muted tiny block">5 or 6 use the Big table</span></span><Seg value={max} onChange={pickMax} options={SEAT_OPTIONS} /></div>
              <div className="setting"><span>People</span><Seg value={Math.min(humans, max)} onChange={setHumans} options={Array.from({ length: max - 1 }, (_, i) => ({ label: String(i + 2), value: i + 2 }))} /></div>
              {humans < max && (
                <div className="setting"><span>Fill other seats with</span>
                  <select value={botLevel} onChange={(e) => setBotLevel(e.target.value as BotLevel)}>{BOT_LEVELS.map((b) => <option key={b.level} value={b.level}>{b.label} bots</option>)}</select>
                </div>
              )}
              <div className="setting"><span>Privacy</span><Seg value={privacy} onChange={setPrivacy} options={[{ label: '🔒 Private', value: 'private' }, { label: '🌐 Public', value: 'public' }]} /></div>
              <div className="setting"><span>Turn timer</span><Seg value={timer} onChange={setTimer} options={[{ label: 'Off', value: 0 }, { label: '20s', value: 20 }, { label: '30s', value: 30 }, { label: '60s', value: 60 }]} /></div>
            </div>
            <RulesPicker rules={rules} onChange={setRules} players={max} onPlayers={(n) => { setMax(n); setHumans(Math.min(humans, n)); }} />
            <button className="btn primary block big" onClick={create}>Create room</button>
          </>
        ) : (
          <div className="card form">
            <label className="field">
              <span>Room code</span>
              <input className="code-input" value={code} maxLength={6} autoCapitalize="characters" autoComplete="off" placeholder="ABC234" onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
            </label>
            <button className="btn primary block" disabled={code.length !== 6} onClick={() => { setErr(null); net.send({ t: 'room.join', code }); }}>Join</button>
          </div>
        )}
        {err && <p className="error">{err}</p>}
      </div>
    </div>
  );
}

// ───────────────────────── lobby ─────────────────────────

export function Lobby({ room, me }: { room: RoomView; me: PublicUser }) {
  const isHost = room.hostId === me.id;
  const [friends, setFriends] = useState<any[]>([]);
  const [showInvite, setShowInvite] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => net.on((m) => m.t === 'error' && setErr(m.message)), []);
  useEffect(() => {
    if (showInvite) void api('/api/friends').then((r) => setFriends(r.friends)).catch(() => undefined);
  }, [showInvite]);
  const link = `${location.origin}/?room=${room.code}`;
  const mySeat = room.seats.findIndex((s) => s.kind === 'human' && s.userId === me.id);
  const mine = room.seats[mySeat];
  const occupied = room.seats.filter((s) => s.kind !== 'empty').length;
  const allReady = room.seats.every((s) => s.kind !== 'human' || s.ready || s.userId === room.hostId);
  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: 'Play Dhayam with me', text: `Join my Dhayam room: ${room.code}`, url: link });
      else {
        await navigator.clipboard.writeText(link);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }
    } catch {
      /* cancelled */
    }
  };
  return (
    <div className="screen">
      <AppBar title="Lobby" onBack={() => net.send({ t: 'room.leave' })} right={isHost ? <button className="chip" onClick={() => net.send({ t: 'room.close' })}>Close room</button> : null} />
      <div className="scroll">
        <div className="code-card">
          <span className="muted small">{room.club ? `🏠 Club table · ${room.club.name}` : room.settings.privacy === 'public' ? '🌐 Public room' : '🔒 Private room'} · code</span>
          <div className="room-code" aria-label={`Room code ${room.code.split('').join(' ')}`}>{room.code}</div>
          <div className="row">
            <button className="chip big" onClick={() => { void navigator.clipboard?.writeText(room.code); setCopied(true); setTimeout(() => setCopied(false), 1500); }}><Icon name="copy" size={16} /> {copied ? 'Copied' : 'Copy'}</button>
            <button className="chip big" onClick={share}><Icon name="share" size={16} /> Invite link</button>
            <button className="chip big" onClick={() => setShowInvite(true)}><Icon name="users" size={16} /> Friends</button>
          </div>
        </div>
        <div className="seats">
          {room.seats.map((s, i) => (
            <div key={i} className={`seat ${s.kind}`} style={{ ['--pc' as any]: PLAYER_COLORS[sidesFor(room.settings.maxPlayers, room.settings.rules.board)[i]] }}>
              {s.kind === 'empty' ? (
                <>
                  <span className="avatar sm empty">+</span>
                  <span className="grow muted">Open seat</span>
                  {mySeat >= 0 && <button className="chip" onClick={() => net.send({ t: 'room.seat', seat: i })}>Sit here</button>}
                  {isHost && <select className="chip" value="" onChange={(e) => e.target.value && net.send({ t: 'room.addBot', seat: i, level: e.target.value as BotLevel })} aria-label="Add bot"><option value="">+ Bot</option>{BOT_LEVELS.map((b) => <option key={b.level} value={b.level}>{b.label}</option>)}</select>}
                </>
              ) : s.kind === 'bot' ? (
                <>
                  <span className="avatar sm">{s.avatar}</span>
                  <span className="grow"><b>{s.name}</b> <span className="tag">{s.level} bot</span></span>
                  {isHost && <button className="icon-btn sm" aria-label={`Remove ${s.name}`} onClick={() => net.send({ t: 'room.removeBot', seat: i })}><Icon name="close" size={16} /></button>}
                </>
              ) : (
                <>
                  <span className="avatar sm">{s.avatar}<i className={`presence ${s.connected ? 'on' : ''}`} /></span>
                  <span className="grow"><b>{s.name}</b>{s.userId === room.hostId && <span className="tag">host</span>}{s.userId === me.id && <span className="tag">you</span>}
                    <span className="muted tiny block">{!s.connected ? 'Disconnected' : s.userId === room.hostId ? 'Ready' : s.ready ? 'Ready ✓' : 'Not ready'}</span></span>
                  {isHost && s.userId !== me.id && <button className="chip" onClick={() => net.send({ t: 'room.kick', userId: s.userId })}>Kick</button>}
                </>
              )}
            </div>
          ))}
        </div>
        {isHost && (
          <div className="card">
            <div className="setting"><span>Seats<span className="muted tiny block">5 or 6 use the Big table</span></span><Seg value={room.settings.maxPlayers} onChange={(v) => net.send({ t: 'room.settings', settings: { maxPlayers: v } })} options={SEAT_OPTIONS} /></div>
            {!room.club && <div className="setting"><span>Privacy</span><Seg value={room.settings.privacy} onChange={(v) => net.send({ t: 'room.settings', settings: { privacy: v } })} options={[{ label: 'Private', value: 'private' as const }, { label: 'Public', value: 'public' as const }]} /></div>}
            <div className="setting"><span>Turn timer</span><Seg value={room.settings.turnSeconds} onChange={(v) => net.send({ t: 'room.settings', settings: { turnSeconds: v } as Partial<RoomSettings> })} options={[{ label: 'Off', value: 0 }, { label: '20s', value: 20 }, { label: '30s', value: 30 }, { label: '60s', value: 60 }]} /></div>
          </div>
        )}
        <RulesPicker rules={room.settings.rules} disabled={!isHost} onChange={(r) => net.send({ t: 'room.settings', settings: room.settings.maxPlayers > maxPlayersFor(r.board) ? { rules: r, maxPlayers: 4 } : { rules: r } })} />
        {err && <p className="error">{err}</p>}
        {isHost ? (
          <button className="btn primary block big" disabled={occupied < 2 || !allReady} onClick={() => { setErr(null); net.send({ t: 'room.start' }); }}>
            {occupied < 2 ? 'Waiting for players…' : !allReady ? 'Waiting for everyone to be ready' : 'Start game'}
          </button>
        ) : mine?.kind === 'human' ? (
          <button className={`btn block big ${mine.ready ? '' : 'primary'}`} onClick={() => net.send({ t: 'room.ready', ready: !mine.ready })}>{mine.ready ? 'Not ready' : "I'm ready"}</button>
        ) : null}
      </div>
      {showInvite && (
        <div className="overlay" onClick={() => setShowInvite(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <h3>Invite friends</h3>
            {friends.length === 0 && <p className="muted">No friends yet — add some from the Friends tab, or share the link.</p>}
            {friends.map((f) => (
              <div key={f.id} className="list-row">
                <span className="avatar sm">{f.avatar}<i className={`presence ${f.online ? 'on' : ''}`} /></span>
                <span className="grow">{f.username}</span>
                <button className="chip" disabled={!f.online} onClick={() => net.send({ t: 'invite', userId: f.id })}>{f.online ? 'Invite' : 'Offline'}</button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ───────────────────────── quick match ─────────────────────────

export function QuickMatch({ onBack }: { onBack: () => void }) {
  const s = useSettings();
  const [players, setPlayers] = useState<TableSize>(s.playerCount);
  const [botFill, setBotFill] = useState<BotLevel | null>(s.botLevel);
  const [state, setState] = useState<'idle' | 'waiting'>('idle');
  const [waiting, setWaiting] = useState(0);
  const [secs, setSecs] = useState(0);
  useEffect(() => net.on((m) => {
    if (m.t === 'match.status') {
      setState(m.state === 'waiting' ? 'waiting' : 'idle');
      setWaiting(m.waiting);
    }
    if (m.t === 'error') setState('idle');
  }), []);
  useEffect(() => {
    if (state !== 'waiting') return setSecs(0);
    const iv = setInterval(() => setSecs((x) => x + 1), 1000);
    return () => clearInterval(iv);
  }, [state]);
  useEffect(() => () => net.send({ t: 'match.cancel' }), []);
  return (
    <div className="screen">
      <AppBar title="Quick Match" onBack={onBack} />
      <div className="scroll">
        {state === 'idle' ? (
          <>
            <div className="card">
              <div className="setting"><span>Players<span className="muted tiny block">5 or 6 play on the Big table</span></span><Seg value={players} onChange={setPlayers} options={SEAT_OPTIONS} /></div>
              <div className="setting"><span>If nobody's around after 20s</span>
                <select value={botFill ?? 'wait'} onChange={(e) => setBotFill(e.target.value === 'wait' ? null : (e.target.value as BotLevel))}>
                  <option value="wait">Keep waiting</option>
                  {BOT_LEVELS.map((b) => <option key={b.level} value={b.level}>Fill with {b.label} bots</option>)}
                </select>
              </div>
            </div>
            <button className="btn primary block big" onClick={() => { updateSettings({ playerCount: players }); net.send({ t: 'match.queue', players, botFill }); setState('waiting'); }}>Find a match</button>
          </>
        ) : (
          <div className="searching">
            <div className="radar"><span>🎲</span></div>
            <h2>Finding players…</h2>
            <p className="muted">{waiting} of {players} here · {secs}s</p>
            {botFill && secs >= 20 && <p className="muted small">Filling with bots…</p>}
            <button className="btn" onClick={() => { net.send({ t: 'match.cancel' }); setState('idle'); }}>Cancel</button>
          </div>
        )}
      </div>
    </div>
  );
}

// ───────────────────────── friends ─────────────────────────

export function Friends({ me }: { me: PublicUser | null }) {
  const [data, setData] = useState<{ friends: any[]; incoming: any[]; outgoing: any[] }>({ friends: [], incoming: [], outgoing: [] });
  const [recent, setRecent] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<any[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const load = () => {
    void api('/api/friends').then(setData).catch(() => undefined);
    void api('/api/recent-opponents').then((r) => setRecent(r.opponents)).catch(() => undefined);
  };
  useEffect(() => {
    if (!me) return;
    load();
    return net.on((m) => m.t === 'presence' && load());
  }, [me]);
  useEffect(() => {
    if (q.trim().length < 2) return setResults([]);
    const t = setTimeout(() => void api(`/api/users/search?q=${encodeURIComponent(q.trim())}`).then((r) => setResults(r.users)).catch(() => undefined), 250);
    return () => clearTimeout(t);
  }, [q]);
  if (!me) return <div className="screen"><AppBar title="Friends" /><div className="scroll"><p className="muted">Sign in (a guest account is fine) to add friends.</p></div></div>;
  const add = async (id: string) => {
    const r = await api('/api/friends/request', { body: { userId: id } }).catch((e) => ({ status: e.message }));
    setMsg(r.status === 'sent' ? 'Request sent' : r.status === 'accepted' ? 'You are now friends' : r.status === 'exists' ? 'Already requested' : r.status);
    load();
  };
  const friendIds = new Set([...data.friends, ...data.outgoing].map((f) => f.id));
  return (
    <div className="screen">
      <AppBar title="Friends" />
      <div className="scroll">
        <div className="card">
          <div className="muted tiny">Your player ID — share it so friends can find you</div>
          <div className="row"><code className="pid">{me.id.slice(0, 8)}…</code><button className="chip" onClick={() => void navigator.clipboard?.writeText(me.id)}>Copy ID</button></div>
        </div>
        <label className="search"><Icon name="search" /><input placeholder="Search by name or player ID" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        {msg && <p className="muted small">{msg}</p>}
        {results.map((u) => (
          <div key={u.id} className="list-row">
            <span className="avatar sm">{u.avatar}<i className={`presence ${u.online ? 'on' : ''}`} /></span>
            <span className="grow">{u.username} <span className="muted tiny">· {u.rating}</span></span>
            {friendIds.has(u.id) ? <span className="muted small">Added</span> : <button className="chip" onClick={() => add(u.id)}>Add</button>}
          </div>
        ))}
        {data.incoming.length > 0 && <h3 className="section-title">Requests</h3>}
        {data.incoming.map((u) => (
          <div key={u.id} className="list-row">
            <span className="avatar sm">{u.avatar}</span>
            <span className="grow">{u.username}</span>
            <button className="chip primary" onClick={async () => { await api('/api/friends/respond', { body: { userId: u.id, accept: true } }); load(); }}>Accept</button>
            <button className="chip" onClick={async () => { await api('/api/friends/respond', { body: { userId: u.id, accept: false } }); load(); }}>Decline</button>
          </div>
        ))}
        <h3 className="section-title">Friends ({data.friends.length})</h3>
        {data.friends.length === 0 && <p className="muted small">Search above, or add someone you played recently.</p>}
        {[...data.friends].sort((a, b) => Number(b.online) - Number(a.online)).map((u) => (
          <div key={u.id} className="list-row">
            <span className="avatar sm">{u.avatar}<i className={`presence ${u.online ? 'on' : ''}`} /></span>
            <span className="grow">{u.username}<span className="muted tiny block">{u.online ? 'Online' : 'Offline'} · {u.rating}</span></span>
            {net.room && u.online && <button className="chip" onClick={() => net.send({ t: 'invite', userId: u.id })}>Invite</button>}
            <button className="icon-btn sm" aria-label={`Remove ${u.username}`} onClick={async () => { await api(`/api/friends/${u.id}`, { method: 'DELETE' }); load(); }}><Icon name="close" size={16} /></button>
          </div>
        ))}
        {data.outgoing.length > 0 && <p className="muted small">Pending: {data.outgoing.map((u) => u.username).join(', ')}</p>}
        {recent.length > 0 && <h3 className="section-title">Recent opponents</h3>}
        {recent.map((o) => (
          <div key={o.userId} className="list-row">
            <span className="avatar sm">{o.avatar}<i className={`presence ${o.online ? 'on' : ''}`} /></span>
            <span className="grow">{o.name}</span>
            {friendIds.has(o.userId) ? <span className="muted small">Friend</span> : <button className="chip" onClick={() => add(o.userId)}>Add</button>}
          </div>
        ))}
      </div>
    </div>
  );
}

// ───────────────────────── leaderboard ─────────────────────────

export function Leaderboard({ me, onBack }: { me: PublicUser | null; onBack?: () => void }) {
  const [scope, setScope] = useState<'global' | 'friends'>('global');
  const [period, setPeriod] = useState<'week' | 'month' | 'all'>('all');
  const [kind, setKind] = useState<'pvp' | 'bot'>('pvp');
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => {
    if (!me) return;
    setRows(null);
    void api(`/api/leaderboard?scope=${scope}&period=${period}&kind=${kind}`).then((r) => setRows(r.rows)).catch(() => setRows([]));
  }, [scope, period, kind, me]);
  return (
    <div className="screen">
      <AppBar title="Leaderboard" onBack={onBack} />
      <div className="scroll">
        {!me ? <p className="muted">Sign in to see the leaderboard.</p> : (
          <>
            <Seg value={scope} onChange={setScope} options={[{ label: 'Global', value: 'global' }, { label: 'Friends', value: 'friends' }]} />
            <Seg value={period} onChange={setPeriod} options={[{ label: 'Weekly', value: 'week' }, { label: 'Monthly', value: 'month' }, { label: 'All-time', value: 'all' }]} />
            <Seg value={kind} onChange={setKind} options={[{ label: 'Vs people', value: 'pvp' }, { label: 'Vs bots', value: 'bot' }]} />
            {rows === null && <p className="muted">Loading…</p>}
            {rows?.length === 0 && <p className="muted">No ranked games in this period yet.</p>}
            <ol className="board-list">
              {rows?.map((r, i) => (
                <li key={r.user.id} className={r.user.id === me.id ? 'me' : ''}>
                  <span className={`rank r${i + 1}`}>{i + 1}</span>
                  <span className="avatar sm">{r.user.avatar}</span>
                  <span className="grow">{r.user.username}<span className="muted tiny block">Lv {r.user.level} · {r.wins} {r.wins === 1 ? "win" : "wins"}</span></span>
                  <b>{period === 'all' ? r.score : `${r.score >= 0 ? '+' : ''}${r.score}`}</b>
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    </div>
  );
}

// ───────────────────────── profile / history / settings / how-to ─────────────────────────

const ACHIEVEMENTS: Record<string, { name: string; icon: string; desc: string }> = {
  first_victory: { name: 'First Victory', icon: '🥇', desc: 'Win your first game' },
  winning_streak: { name: 'Winning Streak', icon: '🔥', desc: 'Win 3 in a row' },
  master_strategist: { name: 'Master Strategist', icon: '🧠', desc: 'Beat an Expert bot' },
  bot_slayer: { name: 'Bot Slayer', icon: '🤖', desc: 'Win 10 rated bot games' },
  multiplayer_champion: { name: 'Multiplayer Champion', icon: '👑', desc: 'Win 10 games vs people' },
  comeback_winner: { name: 'Comeback Winner', icon: '🌅', desc: 'Win after losing 3+ tokens' },
};

export function Profile({ me, go, onSignOut, onUser }: { me: PublicUser | null; go: (s: string) => void; onSignOut: () => void; onUser: (u: PublicUser) => void }) {
  const [info, setInfo] = useState<{ achievements: string[]; favouriteMode: string | null } | null>(null);
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState(me?.username ?? '');
  const [avatar, setAvatar] = useState(me?.avatar ?? '🙂');
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!me) return;
    void api('/api/me').then(setInfo).catch(() => undefined);
  }, [me?.id, me?.gamesPlayed]);
  if (!me) {
    return (
      <div className="screen"><AppBar title="Profile" right={<button className="icon-btn" aria-label="Settings" onClick={() => go('settings')}><Icon name="gear" /></button>} />
        <div className="scroll"><p className="muted">You're playing offline.</p><button className="btn primary" onClick={() => go('welcome')}>Sign in or play as guest</button></div></div>
    );
  }
  const winPct = me.gamesPlayed ? Math.round((me.wins / me.gamesPlayed) * 100) : 0;
  const lv = me.level;
  const nextXp = 50 * lv * lv;
  const prevXp = 50 * (lv - 1) * (lv - 1);
  return (
    <div className="screen">
      <AppBar title="Profile" right={<button className="icon-btn" aria-label="Settings" onClick={() => go('settings')}><Icon name="gear" /></button>} />
      <div className="scroll">
        <div className="profile-head">
          <div className="big-avatar">{me.avatar}</div>
          <div className="grow">
            <h2>{me.username}</h2>
            <div className="muted tiny">ID {me.id.slice(0, 8)} · {me.isGuest ? 'Guest' : 'Linked account'}</div>
            <div className="xpbar" aria-label={`Level ${lv}`}><i style={{ width: `${Math.min(100, ((me.xp - prevXp) / (nextXp - prevXp)) * 100)}%` }} /></div>
            <div className="muted tiny">Level {lv} · {me.xp} XP · next at {nextXp}</div>
          </div>
          <button className="chip" onClick={() => setEdit(!edit)}>Edit</button>
        </div>
        {edit && (
          <div className="card form">
            <label className="field"><span>Name</span><input value={name} maxLength={24} onChange={(e) => setName(e.target.value)} /></label>
            <div className="avatar-grid">{AVATARS.map((a) => <button key={a} className={`avatar-pick ${a === avatar ? 'on' : ''}`} onClick={() => setAvatar(a)}>{a}</button>)}</div>
            <button className="btn primary" onClick={async () => { const r = await api('/api/me', { method: 'PATCH', body: { username: name, avatar } }); onUser(r.user); setEdit(false); }}>Save</button>
          </div>
        )}
        <div className="stat-grid">
          <div><b>{me.gamesPlayed}</b><span>Games</span></div>
          <div><b>{me.wins}</b><span>Wins</span></div>
          <div><b>{me.losses}</b><span>Losses</span></div>
          <div><b>{winPct}%</b><span>Win rate</span></div>
          <div><b>{me.rating}</b><span>Rank rating</span></div>
          <div><b>{me.highestRating}</b><span>Highest</span></div>
          <div><b>{me.botRating}</b><span>Bot rating</span></div>
          <div><b>{me.bestStreak}</b><span>Best streak</span></div>
        </div>
        {info?.favouriteMode && <p className="muted small">Favourite mode: {info.favouriteMode === 'bots' ? 'Vs bots' : info.favouriteMode === 'quick' ? 'Quick match' : 'Friends'}</p>}
        <h3 className="section-title">Achievements</h3>
        <div className="achv-grid">
          {Object.entries(ACHIEVEMENTS).map(([id, a]) => {
            const got = info?.achievements.includes(id);
            return <div key={id} className={`achv ${got ? 'got' : ''}`}><span>{a.icon}</span><b>{a.name}</b><small>{a.desc}</small></div>;
          })}
        </div>
        <h3 className="section-title">Cosmetics</h3>
        <p className="muted small">Unlock board themes and token styles as you level up — they never change the rules.</p>
        <button className="btn block" onClick={() => go('settings')}>Choose board & tokens</button>
        <button className="btn block" onClick={() => go('history')}>Match history</button>
        {me.isGuest && PROVIDERS.length > 0 && (
          <div className="card">
            <b>Keep your progress</b>
            <p className="muted small">Link a Google or Apple account so you can sign in on another device.</p>
            <ProviderButtons onUser={onUser} onError={setErr} link />
            {err && <p className="error">{err}</p>}
          </div>
        )}
        <button className="btn ghost block" onClick={onSignOut}>{me.isGuest ? 'Sign out (guest progress is lost)' : 'Sign out'}</button>
      </div>
    </div>
  );
}

export function History({ me, onBack }: { me: PublicUser | null; onBack: () => void }) {
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => {
    if (me) void api('/api/history').then((r) => setRows(r.history)).catch(() => setRows([]));
  }, [me]);
  const local = localHistory();
  return (
    <div className="screen">
      <AppBar title="Game history" onBack={onBack} />
      <div className="scroll">
        {me && <h3 className="section-title">Online</h3>}
        {me && rows === null && <p className="muted">Loading…</p>}
        {me && rows?.length === 0 && <p className="muted small">No online games yet.</p>}
        {rows?.map((h) => <HistoryRow key={h.game_id} h={h} />)}
        <h3 className="section-title">On this device</h3>
        {local.length === 0 && <p className="muted small">No offline games yet.</p>}
        {local.map((g, i) => <LocalRow key={i} g={g} />)}
      </div>
    </div>
  );
}

export function SettingsScreen({ me, onBack }: { me: PublicUser | null; onBack: () => void }) {
  const s = useSettings();
  const prog = useProgress();
  const level = Math.max(me?.level ?? levelForXp(0), localLevel());
  const tog = (k: 'sound' | 'music' | 'haptics' | 'reducedMotion' | 'showRoute' | 'passDevice' | 'shapeMarks', label: string, help?: string) => (
    <label className="setting toggle">
      <span>{label}{help && <span className="muted tiny block">{help}</span>}</span>
      <input type="checkbox" checked={s[k]} onChange={(e) => updateSettings({ [k]: e.target.checked })} />
    </label>
  );
  return (
    <div className="screen">
      <AppBar title="Settings" onBack={onBack} />
      <div className="scroll">
        <div className="card">
          {tog('sound', 'Sound effects')}
          {tog('music', 'Music', 'Gentle tanpura drone in Mayamalavagowla')}
          {tog('haptics', 'Vibration')}
        </div>
        <div className="card">
          <div className="setting"><span>Animation speed</span><Seg value={s.animSpeed} onChange={(v) => updateSettings({ animSpeed: v })} options={[{ label: 'Slow', value: 0.5 }, { label: 'Normal', value: 1 }, { label: 'Fast', value: 2 }]} /></div>
          {tog('reducedMotion', 'Reduce motion', 'Tokens jump instead of hopping')}
          {tog('shapeMarks', 'Shapes on tokens', 'Colour-blind help: each player also gets a shape (● ▲ ■ ◆ ✚ ★). Always on for the Big table')}
          {tog('showRoute', 'Show route preview')}
          <div className="setting"><span>Drawings fade after</span><Seg value={s.annotateSeconds} onChange={(v) => updateSettings({ annotateSeconds: v })} options={[{ label: '3s', value: 3 }, { label: '4s', value: 4 }, { label: '6s', value: 6 }]} /></div>
        </div>
        <h3 className="section-title">Board theme</h3>
        <div className="theme-grid">
          {(Object.keys(THEMES) as BoardTheme[]).map((k) => {
            const t = THEMES[k];
            const locked = !themeOpen(k, level, prog.unlocks);
            return (
              <button key={k} className={`theme-pick ${s.boardTheme === k ? 'on' : ''}`} disabled={locked} onClick={() => updateSettings({ boardTheme: k })}>
                <span className="theme-swatch" style={{ background: `linear-gradient(135deg, ${t.frame}, ${t.frame2})` }}><i style={{ background: t.cell }} /><i style={{ background: t.inner }} /></span>
                {t.label}
                {locked ? <small>🔒 Lv {t.unlock}{t.earn ? ` or: ${t.earn.toLowerCase()}` : ''}</small> : inSeason(t) && level < t.unlock && !prog.unlocks.includes(k) ? <small>Free this festival</small> : null}
              </button>
            );
          })}
        </div>
        <h3 className="section-title">Token style</h3>
        <div className="theme-grid">
          {(Object.keys(TOKEN_STYLES) as TokenStyle[]).map((k) => {
            const t = TOKEN_STYLES[k];
            const locked = level < t.unlock;
            return <button key={k} className={`theme-pick ${s.tokenStyle === k ? 'on' : ''}`} disabled={locked} onClick={() => updateSettings({ tokenStyle: k })}>{t.label}{locked && <small>🔒 Lv {t.unlock}</small>}</button>;
          })}
        </div>
        <div className="card">
          <div className="setting"><span>Default bot difficulty</span>
            <select value={s.botLevel} onChange={(e) => updateSettings({ botLevel: e.target.value as BotLevel })}>{BOT_LEVELS.map((b) => <option key={b.level} value={b.level}>{b.label}</option>)}</select>
          </div>
          <div className="setting"><span>Default turn timer</span><Seg value={s.turnSeconds} onChange={(v) => updateSettings({ turnSeconds: v })} options={[{ label: 'Off', value: 0 }, { label: '20s', value: 20 }, { label: '30s', value: 30 }, { label: '60s', value: 60 }]} /></div>
          <div className="setting"><span>Default room privacy</span><Seg value={s.privacy} onChange={(v) => updateSettings({ privacy: v })} options={[{ label: 'Private', value: 'private' as const }, { label: 'Public', value: 'public' as const }]} /></div>
          <div className="setting"><span>Default player count</span><Seg value={s.playerCount} onChange={(v) => updateSettings({ playerCount: v })} options={SEAT_OPTIONS} /></div>
          {tog('passDevice', 'Pass-the-device screen', 'Local multiplayer')}
        </div>
        <p className="muted tiny center">Level {level} · board themes and tokens unlock with XP from games and daily goals. Pongal and Deepavali boards are free during their festivals.</p>
        <p className="muted tiny center">Dhayam v1.1 · rules engine shared by app and server</p>
      </div>
    </div>
  );
}

/** Numbered route of the bottom home on the Big table, drawn as hexagons. */
function HexRouteMini() {
  const g = GEOMETRY.hex;
  const path = g.paths[0];
  const stepAt = new Map(path.map((c, i) => [c[0] * 32 + c[1], i]));
  const U = 15;
  return (
    <svg className="route-hex" viewBox="-130 -118 260 236" role="img" aria-label="Big table route from the bottom home, numbered 1 to 61">
      {g.cells.map((c) => {
        const { x, y } = hexPoint(c);
        const st = stepAt.get(c[0] * 32 + c[1])!;
        const safe = g.safe.some(([a, b]) => a === c[0] && b === c[1]);
        const pts = Array.from({ length: 6 }, (_, i) => {
          const a = (Math.PI / 3) * i + Math.PI / 6;
          return `${(x * U + (U - 1) * Math.cos(a)).toFixed(1)},${(y * U + (U - 1) * Math.sin(a)).toFixed(1)}`;
        }).join(' ');
        const cls = st === g.finish ? 'goal' : st === 0 ? 'home' : safe ? 'safe' : st >= g.outerLen ? 'inner' : '';
        return (
          <g key={c.join('-')} className={cls}>
            <polygon points={pts} />
            <text x={x * U} y={y * U + 3.5} textAnchor="middle">{st + 1}</text>
          </g>
        );
      })}
    </svg>
  );
}

export function HowToPlay({ onBack, onTutorial }: { onBack: () => void; onTutorial: () => void }) {
  const dist = throwDistribution(DEFAULT_RULES);
  const [board, setBoard] = useState<BoardKind>('square');
  const g = GEOMETRY[board];
  const plus = board === 'plus';
  const path = g.paths[0];
  const stepAt = new Map(path.map((c, i) => [`${c[0]},${c[1]}`, i]));
  const centre = (r: number, c: number) => plus && r >= 5 && r <= 7 && c >= 5 && c <= 7;
  return (
    <div className="screen">
      <AppBar title="How to play" onBack={onBack} />
      <div className="scroll prose">
        <button className="tut-cta" onClick={onTutorial}><span>🎓</span><span className="grow"><b>Step-by-step tutorial</b><span className="muted tiny block">8 short steps with pictures of the board</span></span><span className="chip primary">Start</span></button>
        <p><b>Dhayam (தாயம்)</b> is a race game. Each player brings four tokens from their yard onto their home square and walks them round the board to the centre. First to bring every token to the centre wins.</p>
        <h3>Three boards</h3>
        <ul>
          <li><b>7×7 square</b> — the classic grid. Your home is the middle square of your side, and the route spirals inwards ring by ring.</li>
          <li><b>Plus (cross)</b> — four arms around a centre. Your home is the tip of your arm; you go round the outside of the cross, then up your own coloured lane.</li>
          <li><b>Big table (2–6 players)</b> — <i>our own extension, not a traditional board.</i> Real Thaayam boards have four homes, so they seat four. For five or six players we turned the 7×7 spiral into a hexagon of 61 hexagonal squares: a home in the middle of each of the six sides, safe squares on the six homes and the six corners of the second ring, and the same spiral route — 61 steps instead of 49.</li>
        </ul>
        <p>The square and plus routes are 49 steps long; every other rule is the same on all three boards. Pick the board when you set up a game — choosing 5 or 6 players picks the Big table for you. On the Big table every player also has a shape (● ▲ ■ ◆ ✚ ★) on their tokens and home, so you never need to tell colours apart.</p>
        <h3>The dayakattai</h3>
        <p>You throw two four-sided brass sticks. Each shows 0, 1, 2 or 3 marks; add them up. Two blanks count as <b>12</b>.</p>
        <div className="dist">{dist.map((d) => <div key={d.value}><i style={{ height: `${d.p * 300}px` }} /><b>{d.value}</b><small>{Math.round(d.p * 100)}%</small></div>)}</div>
        <ul>
          <li><b>1 is “Thayam”.</b> A 1 or a 5 brings a token out of the yard onto your home square.</li>
          <li><b>1, 5, 6 and 12 earn another throw.</b> Keep throwing; then use each number on any token.</li>
          <li>If none of your numbers can be used, your turn passes.</li>
        </ul>
        <h3>The route</h3>
        <div className="seg route-switch" role="radiogroup" aria-label="Board">
          {([['square', '7×7 square'], ['plus', 'Plus (cross)'], ['hex', 'Big table']] as const).map(([k, label]) => (
            <button key={k} role="radio" aria-checked={board === k} className={board === k ? 'on' : ''} onClick={() => { sfx.click(); setBoard(k); }}>{label}</button>
          ))}
        </div>
        <p>{board === 'hex'
          ? 'Go anticlockwise round the outer ring (24 squares, as on the 7×7). Just before your home, go inside through the crossed (✕) corner square: clockwise round the second, third and fourth rings, then into the centre. Numbers show the route from the bottom home:'
          : plus
          ? 'Go anticlockwise round the outside of the whole cross. When you are back beside your home, turn up the middle lane of your own arm and into the centre. Numbers show the route from the bottom home:'
          : 'Go anticlockwise round the outer ring. Just before your home, go inside through the crossed (✕) square, then clockwise round the second ring and clockwise round the third, and finally up into the centre. Numbers show the route from the bottom home:'}</p>
        {board === 'hex' ? <HexRouteMini /> : <div className={`route-mini ${plus ? 'plus' : ''}`}>
          {Array.from({ length: g.size * g.size }, (_, i) => {
            const r = Math.floor(i / g.size), c = i % g.size;
            if (centre(r, c)) return r === 6 && c === 6 ? <span key={i} className="goal">49</span> : <span key={i} className="goal" />;
            const st = stepAt.get(`${r},${c}`);
            const onBoard = g.cells.some(([a, b]) => a === r && b === c);
            if (!onBoard) return <span key={i} className="off" />;
            if (st === undefined) return <span key={i} className="other" />; // another player's lane
            const safe = g.safe.some(([a, b]) => a === r && b === c);
            return <span key={i} className={`${safe ? 'safe' : ''} ${st === 0 ? 'home' : ''} ${st >= g.outerLen ? 'inner' : ''}`}>{st + 1}</span>;
          })}
        </div>}
        <h3>Cutting and safe squares</h3>
        <ul>
          <li>Land exactly on an opponent to <b>cut</b> it — it goes back to their yard.</li>
          <li>Squares marked ✕ are <b>safe</b>: nobody can be cut there, and tokens may share them. On the 7×7 board they are the four homes and the four corners of the second ring; on the plus board, the four homes and the square eight steps along from each home; on the Big table, the six homes and the six corners of the second ring.</li>
          <li>Outside safe squares, two of your own tokens can't share a square.</li>
          <li><b>You must cut at least once before any token may go inside.</b> Until then your tokens keep circling the outer track (🔒 on your card turns into ⚔️ after your first cut).</li>
          <li><b>On the 7×7 and the Big table, the only way in from the outer ring is through the crossed (✕) corner square nearest your home.</b> A big enough throw may carry a token past it.</li>
          <li>You need the exact number to reach the centre.</li>
        </ul>
        <h3>Saa Boo Three</h3>
        <p>The first player is picked with the playground hand toss: everyone shows a palm up (🫴) or palm down (🫳). Whoever is the odd one out goes next in the order.</p>
        <h3>Saving, goals and tournaments</h3>
        <ul>
          <li>Games against bots and pass-and-play save after every move. Close the app any time and tap <b>Continue game</b> on Home.</li>
          <li>Online games keep your seat while you're away: open the app again within the reconnect window and you're back in the room.</li>
          <li>Three <b>daily goals</b> give free XP. Finish them all to unlock the Pongal and Deepavali boards.</li>
          <li><b>Tournament</b> runs a 4- or 8-player knockout of one-on-one games, against bots or friends on the same device.</li>
          <li><b>Paramapadham</b> is the Tamil snakes-and-ladders board, played with the same dayakattai.</li>
        </ul>
        <h3>Playing together</h3>
        <ul>
          <li>Tap ✏️ to draw on the board — arrows and circles fade after a few seconds and everyone in the room sees them.</li>
          <li>Tap 🎙 in an online game to talk with the other players.</li>
        </ul>
        <p className="muted small">Rules differ between families. The house-rules panel lets a room change only the variants we could find documented sources for — see docs/RULES.md.</p>
      </div>
    </div>
  );
}

export function signOut() {
  net.disconnect();
  void signOutUser();
}

export { PLAYER_COLORS };
