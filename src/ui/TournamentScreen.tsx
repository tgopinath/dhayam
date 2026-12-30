import { useState } from 'react';
import type { BotLevel, RulesConfig } from '../engine';
import { createTournament, nextMatch, recordWinner, roundName, roundsFor, simulateMatch, type Entrant, type TMatch, type Tournament, type TournamentSize } from '../engine/tournament';
import { BOT_AVATARS, BOT_LEVELS, BOT_NAMES } from '../ai/bot';
import type { PublicUser } from '../net/protocol';
import { AVATARS, AppBar, RulesPicker, Seg } from './screens';
import { clearTour, loadTour, saveTour } from './tourStore';
import { sfx } from './sound';
import { btTrophy } from './baniantree';
import { recordTournamentWin } from './progress';

const rand = () => {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] / 2 ** 32;
};

/** Called when the device owner (entrant 0) has won the whole tournament. */
export function celebrateChampion(t: Tournament) {
  if (t.champion !== 0) return;
  recordTournamentWin();
  btTrophy('tournament', t.size === 8 ? 'Won an 8-player tournament' : 'Tournament champion', '🏆');
}

export function TournamentScreen({ me, onBack, onPlay }: { me: PublicUser | null; onBack: () => void; onPlay: (t: Tournament, m: TMatch) => void }) {
  const [t, setT] = useState<Tournament | null>(() => loadTour());
  const [note, setNote] = useState<string | null>(null);
  const update = (n: Tournament | null) => {
    if (n) saveTour(n);
    else clearTour();
    setT(n);
  };
  if (!t) return <TournamentSetup me={me} onBack={onBack} onCreate={(n) => { sfx.click(); update(n); }} />;

  const next = nextMatch(t);
  const name = (i: number | null) => (i === null ? null : t.entrants[i]);
  const playNext = () => {
    if (!next) return;
    const a = t.entrants[next.a!], b = t.entrants[next.b!];
    if (a.kind === 'bot' && b.kind === 'bot') {
      const w = simulateMatch(t, next, rand);
      const n = recordWinner(t, next.id, w);
      sfx.finish();
      setNote(`${t.entrants[w].avatar} ${t.entrants[w].name} beat ${t.entrants[w === next.a ? next.b! : next.a!].name}`);
      update(n);
      if (n.champion !== null) celebrateChampion(n);
      return;
    }
    setNote(null);
    onPlay(t, next);
  };
  const rounds = Array.from({ length: roundsFor(t.size) }, (_, r) => t.matches.filter((m) => m.round === r));
  const champ = name(t.champion);
  return (
    <div className="screen">
      <AppBar title="Tournament" onBack={onBack} right={<button className="chip" onClick={() => { if (confirm(t.champion === null ? 'End this tournament? Its bracket will be cleared.' : 'Start a new tournament?')) update(null); }}>{t.champion === null ? 'End' : 'New'}</button>} />
      <div className="scroll">
        {champ ? (
          <div className="champ-card">
            <div className="result-emblem win">🏆</div>
            <h2>{t.champion === 0 ? 'You are the champion!' : `${champ.name} is the champion`}</h2>
            <p className="muted small">{champ.avatar} {t.size}-player knockout · {t.rules.board === 'plus' ? 'plus board' : t.rules.board === 'hex' ? 'Big table' : '7×7 board'}</p>
            <button className="btn primary block" onClick={() => update(null)}>New tournament</button>
          </div>
        ) : next && (
          <div className="card next-match">
            <span className="muted tiny">{roundName(t.size, next.round)} · next match</span>
            <div className="vs">
              <span><i className="avatar sm">{name(next.a)!.avatar}</i>{name(next.a)!.name}</span>
              <b>vs</b>
              <span><i className="avatar sm">{name(next.b)!.avatar}</i>{name(next.b)!.name}</span>
            </div>
            <button className="btn primary block big" onClick={playNext}>
              {name(next.a)!.kind === 'bot' && name(next.b)!.kind === 'bot' ? 'Play it out (bots)' : 'Play match'}
            </button>
          </div>
        )}
        {note && <p className="muted small center" aria-live="polite">{note}</p>}
        <div className="bracket" role="list" aria-label="Bracket">
          {rounds.map((ms, r) => (
            <div key={r} className="bracket-round" role="listitem">
              <h4>{roundName(t.size, r)}</h4>
              {ms.map((m) => (
                <div key={m.id} className={`bracket-match ${next?.id === m.id ? 'now' : ''}`}>
                  {[m.a, m.b].map((e, k) => {
                    const en = name(e);
                    return (
                      <div key={k} className={`bm-row ${m.winner !== null && m.winner === e ? 'won' : m.winner !== null ? 'out' : ''}`}>
                        <span className="bm-av">{en?.avatar ?? '·'}</span>
                        <span className="grow">{en?.name ?? 'To be decided'}</span>
                        {en?.kind === 'bot' && <span className="tag">{en.botLevel}</span>}
                        {m.winner !== null && m.winner === e && <span aria-label="winner">✓</span>}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          ))}
        </div>
        <p className="muted tiny center">One-on-one Thaayam matches. Matches between two bots are played out instantly; yours open on the board. Progress saves on this device.</p>
      </div>
    </div>
  );
}

function TournamentSetup({ me, onBack, onCreate }: { me: PublicUser | null; onBack: () => void; onCreate: (t: Tournament) => void }) {
  const [size, setSize] = useState<TournamentSize>(4);
  const [rows, setRows] = useState<{ name: string; bot: BotLevel | null }[]>(() =>
    Array.from({ length: 8 }, (_, i) => (i === 0 ? { name: me?.username ?? 'You', bot: null } : { name: BOT_NAMES[i - 1], bot: i < 3 ? 'easy' : i < 6 ? 'medium' : 'hard' })),
  );
  const [rules, setRules] = useState<Partial<RulesConfig>>({});
  const set = (i: number, p: Partial<(typeof rows)[number]>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const start = () => {
    const entrants: Entrant[] = rows.slice(0, size).map((r, i) => ({
      name: (r.name.trim() || (r.bot ? BOT_NAMES[i] : `Player ${i + 1}`)).slice(0, 16),
      avatar: i === 0 ? me?.avatar ?? AVATARS[0] : r.bot ? BOT_AVATARS[(i - 1) % BOT_AVATARS.length] : AVATARS[(i + 2) % AVATARS.length],
      kind: r.bot ? 'bot' : 'human',
      botLevel: r.bot ?? undefined,
    }));
    onCreate(createTournament(entrants, { ...rules, playUntil: 'first' }, rand));
  };
  return (
    <div className="screen">
      <AppBar title="New tournament" onBack={onBack} />
      <div className="scroll">
        <div className="card">
          <div className="setting"><span>Players</span><Seg value={size} onChange={setSize} options={[{ label: '4', value: 4 as const }, { label: '8', value: 8 as const }]} /></div>
          <p className="muted tiny">Knockout: {size === 8 ? 'quarter-finals, semi-finals and a final' : 'semi-finals and a final'}. Friends on this device play pass-and-play.</p>
          {rows.slice(0, size).map((r, i) => (
            <div key={i} className="bot-row">
              <span className="avatar sm">{i === 0 ? me?.avatar ?? AVATARS[0] : r.bot ? BOT_AVATARS[(i - 1) % BOT_AVATARS.length] : AVATARS[(i + 2) % AVATARS.length]}</span>
              <input className="grow" value={r.name} maxLength={16} aria-label={`Player ${i + 1} name`} onChange={(e) => set(i, { name: e.target.value })} />
              {i === 0 ? <span className="tag">you</span> : (
                <select value={r.bot ?? 'human'} aria-label={`Player ${i + 1} type`} onChange={(e) => set(i, { bot: e.target.value === 'human' ? null : (e.target.value as BotLevel) })}>
                  <option value="human">Human</option>
                  {BOT_LEVELS.map((b) => <option key={b.level} value={b.level}>Bot · {b.label}</option>)}
                </select>
              )}
            </div>
          ))}
        </div>
        <RulesPicker rules={rules} onChange={setRules} />
        <button className="btn primary block big" onClick={start}>Start tournament</button>
      </div>
    </div>
  );
}
