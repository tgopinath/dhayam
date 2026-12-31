/** Clubs: list / find / weekly ranking, create and join, and each club's hang-out lobby. */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { BotLevel } from '../engine';
import { BOT_LEVELS } from '../ai/bot';
import type { PublicUser, TableSize } from '../net/protocol';
import { AppBar, Seg, rulesForSeats } from '../ui/screens';
import { Icon } from '../ui/icons';
import { fb, firebaseConfigured } from '../ui/firebase';
import { net } from '../ui/net';
import { sfx } from '../ui/sound';
import {
  ClubError, approve, clubBoard, clubHistory, closeClub, createClub, decline, joinByCode, joinOpen, leaveClub, myClubs,
  newInviteCode, openClubs, react, removeMember, removeTable, requestJoin, searchClubs, setJoinMode, setRole, watchLobby, weeklyRanking,
  type Club, type LobbyState, type Me,
} from './clubData';
import { presence, useLang } from './clubLive';
import {
  CLUB_MAX_MEMBERS, EMBLEMS, PRESENCE_ONLINE_MS, REACTIONS, REACT_GAP_MS, TABLE_STALE_MS, generateNames, nameProblem, tr,
  type ClubGameRecord, type JoinMode, type Lang, type StrKey,
} from './shared';

const meOf = (u: PublicUser): Me => ({ uid: u.id, name: u.username, avatar: u.avatar });
const errKey = (e: unknown): StrKey => {
  const c = e instanceof ClubError ? e.code : 'failed';
  const map: Record<string, StrKey> = {
    length: 'badLength', chars: 'badChars', spaces: 'badSpaces', blocked: 'badBlocked', nameTaken: 'nameTaken', ownsOne: 'ownsOne',
    tooMany: 'tooMany', badCode: 'badCode', full: 'full', banned: 'banned', slowDown: 'slowDown',
  };
  return map[c] ?? 'failed';
};

function LangToggle({ lang, setLang }: { lang: Lang; setLang: (l: Lang) => void }) {
  return (
    <button className="chip lang-toggle" aria-label={lang === 'en' ? 'தமிழில் காட்டு' : 'Show in English'} onClick={() => setLang(lang === 'en' ? 'ta' : 'en')}>
      {lang === 'en' ? 'தமிழ்' : 'EN'}
    </button>
  );
}

// ───────────────────────── clubs home ─────────────────────────

export function ClubsScreen({ me, onOpen }: { me: PublicUser | null; onOpen: (cid: string) => void }) {
  const [lang, setLang] = useLang();
  const t = (k: StrKey) => tr(lang, k);
  const [tab, setTab] = useState<'mine' | 'find' | 'rank'>('mine');
  const [mine, setMine] = useState<(Club & { role: string })[] | null>(null);
  const [open, setOpen] = useState<Club[]>([]);
  const [ranked, setRanked] = useState<Club[] | null>(null);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Club[] | null>(null);
  const [code, setCode] = useState('');
  const [creating, setCreating] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [asked, setAsked] = useState<Record<string, boolean>>({});
  const online = firebaseConfigured() && !!me;

  const reload = () => {
    if (!online || !me) return;
    void myClubs(fb().db, me.id).then(setMine).catch(() => setMine([]));
  };
  useEffect(reload, [me?.id]);
  useEffect(() => {
    if (!online) return;
    if (tab === 'find') void openClubs(fb().db).then(setOpen).catch(() => setOpen([]));
    if (tab === 'rank') void weeklyRanking(fb().db).then(setRanked).catch(() => setRanked([]));
  }, [tab, online]);
  useEffect(() => {
    if (!online || tab !== 'find') return;
    const h = setTimeout(() => {
      if (q.trim().length < 2) return setFound(null);
      void searchClubs(fb().db, q).then(setFound).catch(() => setFound([]));
    }, 300);
    return () => clearTimeout(h);
  }, [q, tab, online]);

  if (!online || !me) {
    return (
      <div className="screen">
        <AppBar title={t('clubs')} right={<LangToggle lang={lang} setLang={setLang} />} />
        <div className="scroll"><p className="muted">{firebaseConfigured() ? t('signIn') : t('offline')}</p></div>
      </div>
    );
  }
  const mineIds = new Set((mine ?? []).map((c) => c.id));
  const joinClub = async (c: Club) => {
    setErr(null);
    try {
      if (c.joinMode === 'open') {
        await joinOpen(fb().db, meOf(me), c.id);
        sfx.click();
        onOpen(c.id);
      } else {
        await requestJoin(fb().db, meOf(me), c.id);
        setAsked((a) => ({ ...a, [c.id]: true }));
      }
    } catch (e) {
      setErr(t(errKey(e)));
    }
  };
  const byCode = async () => {
    setErr(null);
    try {
      const cid = await joinByCode(fb().db, meOf(me), code);
      setCode('');
      onOpen(cid);
    } catch (e) {
      setErr(t(errKey(e)));
    }
  };
  const clubRow = (c: Club, right: React.ReactNode, sub?: string) => (
    <div key={c.id} className="list-row club-row">
      <span className="avatar sm club-emblem">{c.emblem}</span>
      <span className="grow"><b className="club-name">{c.name}</b>
        <span className="muted tiny block">{sub ?? `${c.memberCount}/${CLUB_MAX_MEMBERS} ${t('membersCount')} · ${c.joinMode === 'open' ? t('open') : t('approval')}`}</span></span>
      {right}
    </div>
  );

  return (
    <div className="screen clubs">
      <AppBar title={t('clubs')} right={<LangToggle lang={lang} setLang={setLang} />} />
      <div className="scroll">
        <Seg value={tab} onChange={(v) => { setErr(null); setTab(v); }} options={[{ label: t('myClubs'), value: 'mine' }, { label: t('openClubs'), value: 'find' }, { label: lang === 'en' ? 'Ranking' : 'தரவரிசை', value: 'rank' }]} />
        {err && <p className="error" role="alert">{err}</p>}
        {tab === 'mine' && (
          <>
            {mine === null && <p className="muted">…</p>}
            {mine?.length === 0 && <p className="muted">{t('noClubs')}</p>}
            {mine?.map((c) => (
              <button key={c.id} className="list-row club-row" onClick={() => { sfx.click(); onOpen(c.id); }}>
                <span className="avatar sm club-emblem">{c.emblem}</span>
                <span className="grow"><b className="club-name">{c.name}</b>
                  <span className="muted tiny block">{c.memberCount}/{CLUB_MAX_MEMBERS} {t('membersCount')} · {t(c.role as StrKey)}</span></span>
                <Icon name="back" size={18} />
              </button>
            ))}
            <div className="card form">
              <label className="field">
                <span>{t('code')}</span>
                <input className="code-input" aria-label={t('code')} value={code} maxLength={6} autoCapitalize="characters" autoComplete="off" placeholder="ABC234"
                  onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
              </label>
              <button className="btn block" disabled={code.length !== 6} onClick={byCode}>{t('joinCode')}</button>
            </div>
            <button className="btn primary block big" onClick={() => setCreating(true)}><Icon name="plus" size={18} /> {t('create')}</button>
            <p className="muted tiny">{t('rules')}</p>
          </>
        )}
        {tab === 'find' && (
          <>
            <label className="search"><Icon name="search" size={18} /><input aria-label={t('search')} placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} /></label>
            {(found ?? open).map((c) => clubRow(c, mineIds.has(c.id)
              ? <button className="chip" onClick={() => onOpen(c.id)}>{t('hangout')}</button>
              : asked[c.id] ? <span className="tag">{t('requested')}</span>
              : <button className="chip primary" disabled={c.memberCount >= CLUB_MAX_MEMBERS} onClick={() => joinClub(c)}>{c.joinMode === 'open' ? t('join') : t('request')}</button>))}
            {(found ?? open).length === 0 && <p className="muted">—</p>}
          </>
        )}
        {tab === 'rank' && (
          <>
            <h3 className="section-title">{t('ranking')}</h3>
            <p className="muted tiny">{t('rankingNote')}</p>
            {ranked === null && <p className="muted">…</p>}
            {ranked?.length === 0 && <p className="muted">—</p>}
            <ol className="board-list">
              {ranked?.map((c, i) => (
                <li key={c.id} className={mineIds.has(c.id) ? 'me' : ''}>
                  <span className={`rank r${i + 1}`}>{i + 1}</span>
                  <span className="avatar sm">{c.emblem}</span>
                  <span className="grow"><span className="club-name">{c.name}</span><span className="muted tiny block">{c.memberCount} {t('membersCount')}</span></span>
                  <b>{c.week.games} <span className="muted tiny">{t('points')}</span></b>
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
      {creating && <CreateClubSheet lang={lang} me={me} onClose={() => setCreating(false)} onCreated={(cid) => { setCreating(false); reload(); onOpen(cid); }} />}
    </div>
  );
}

function CreateClubSheet({ lang, me, onClose, onCreated }: { lang: Lang; me: PublicUser; onClose: () => void; onCreated: (cid: string) => void }) {
  const t = (k: StrKey) => tr(lang, k);
  const [name, setName] = useState('');
  const [emblem, setEmblem] = useState(EMBLEMS[0]);
  const [mode, setMode] = useState<JoinMode>('open');
  const [ideas, setIdeas] = useState(() => generateNames(4, lang));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => setIdeas(generateNames(4, lang)), [lang]);
  const clean = name.trim().replace(/\s+/g, ' ');
  const problem = clean ? nameProblem(clean) : null;
  const msg: Record<string, StrKey> = { length: 'badLength', chars: 'badChars', spaces: 'badSpaces', blocked: 'badBlocked' };
  const create = async () => {
    setBusy(true);
    setErr(null);
    try {
      onCreated(await createClub(fb().db, meOf(me), { name: clean, emblem, joinMode: mode }));
    } catch (e) {
      setErr(t(errKey(e)));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label={t('create')} onClick={(e) => e.stopPropagation()}>
        <h3>{t('create')}</h3>
        <label className="field">
          <span>{t('name')}</span>
          <input value={name} maxLength={24} placeholder={ideas[0]} onChange={(e) => setName(e.target.value)} aria-invalid={!!problem} />
        </label>
        {problem && <p className="error tiny">{t(msg[problem])}</p>}
        <div className="muted small">{t('suggest')}</div>
        <div className="name-ideas">
          {ideas.map((n) => <button key={n} className="chip" onClick={() => setName(n)}>{n}</button>)}
          <button className="chip" onClick={() => setIdeas(generateNames(4, lang))}>↻ {t('more')}</button>
        </div>
        <div className="muted small">{t('emblem')}</div>
        <div className="avatar-grid emblem-grid" role="radiogroup" aria-label={t('emblem')}>
          {EMBLEMS.map((e) => <button key={e} role="radio" aria-checked={e === emblem} className={`avatar-pick ${e === emblem ? 'on' : ''}`} onClick={() => setEmblem(e)}>{e}</button>)}
        </div>
        <div className="setting"><span>{t('whoJoins')}</span><Seg value={mode} onChange={setMode} options={[{ label: t('anyone'), value: 'open' }, { label: t('approval'), value: 'approval' }]} /></div>
        {err && <p className="error" role="alert">{err}</p>}
        <button className="btn primary block big" disabled={busy || !clean || !!problem} onClick={create}>{t('create')}</button>
      </div>
    </div>
  );
}

// ───────────────────────── club lobby / hang-out ─────────────────────────

export function ClubLobby({ me, clubId, onBack }: { me: PublicUser; clubId: string; onBack: () => void }) {
  const [lang, setLang] = useLang();
  const t = (k: StrKey) => tr(lang, k);
  const [s, setS] = useState<LobbyState | null>(null);
  const [tab, setTab] = useState<'hang' | 'tables' | 'board' | 'members'>('hang');
  const [err, setErr] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const [starting, setStarting] = useState(false);
  const db = fb().db;
  const my = meOf(me);

  useEffect(() => watchLobby(db, me.id, clubId, setS), [clubId, me.id]);
  useEffect(() => {
    presence.enterLobby(my, clubId);
    const tick = setInterval(() => setNow(Date.now()), 10_000);
    return () => {
      clearInterval(tick);
      presence.leaveLobby(clubId, () => net.room?.club?.id === clubId);
    };
  }, [clubId]);
  useEffect(() => net.on((m) => m.t === 'error' && setErr(m.message)), []);

  if (!s || !s.club) {
    return (
      <div className="screen"><AppBar title={t('clubs')} onBack={onBack} />
        <div className="scroll"><p className="muted">{s?.gone ? t('banned') : '…'}</p></div></div>
    );
  }
  if (s.gone) {
    return (
      <div className="screen"><AppBar title={s.club.name} onBack={onBack} />
        <div className="scroll"><p className="muted">{t('banned')}</p></div></div>
    );
  }
  const club = s.club;
  const mine = s.members.find((m) => m.uid === me.id);
  const isAdmin = mine?.role === 'owner' || mine?.role === 'admin';
  const memberIds = new Set(s.members.map((m) => m.uid));
  const online = s.presence.filter((p) => memberIds.has(p.uid) && now - p.at < PRESENCE_ONLINE_MS).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="screen club-lobby">
      <AppBar title={`${club.emblem} ${club.name}`} onBack={onBack} right={<LangToggle lang={lang} setLang={setLang} />} />
      <div className="scroll">
        <div className="club-head">
          <span className="muted small">{club.memberCount}/{CLUB_MAX_MEMBERS} {t('membersCount')} · {club.week.games} {t('points')} {lang === 'en' ? 'this week' : 'இந்த வாரம்'}</span>
        </div>
        <Seg value={tab} onChange={(v) => { setErr(null); setTab(v); }} options={[
          { label: t('hangout'), value: 'hang' }, { label: t('tables'), value: 'tables' }, { label: t('board'), value: 'board' }, { label: t('members'), value: 'members' },
        ]} />
        {err && <p className="error" role="alert">{err}</p>}
        {tab === 'hang' && <Hangout lang={lang} s={s} me={me} online={online} now={now} onStart={() => setStarting(true)} onError={setErr} />}
        {tab === 'tables' && <Tables lang={lang} s={s} me={me} now={now} onStart={() => setStarting(true)} />}
        {tab === 'board' && <ClubBoard lang={lang} club={club} s={s} me={me} />}
        {tab === 'members' && <Members lang={lang} s={s} me={me} isAdmin={!!isAdmin} onError={setErr} onGone={onBack} />}
      </div>
      {starting && <StartTableSheet lang={lang} clubId={clubId} onClose={() => setStarting(false)} />}
    </div>
  );
}

function Hangout({ lang, s, me, online, now, onStart, onError }: { lang: Lang; s: LobbyState; me: PublicUser; online: LobbyState['presence']; now: number; onStart: () => void; onError: (m: string | null) => void }) {
  const t = (k: StrKey) => tr(lang, k);
  const last = useRef(0);
  const [cool, setCool] = useState(false);
  const mine = s.members.find((m) => m.uid === me.id);
  const send = async (key: string) => {
    if (Date.now() - last.current < REACT_GAP_MS) return onError(t('slowDown'));
    onError(null);
    last.current = Date.now();
    setCool(true);
    setTimeout(() => setCool(false), REACT_GAP_MS);
    sfx.click();
    try {
      await react(fb().db, meOf(me), s.club!.id, key, mine?.reacts);
    } catch (e) {
      onError(tr(lang, errKey(e)));
    }
  };
  const open = s.tables.filter((x) => x.status === 'open' && now - x.at < TABLE_STALE_MS);
  return (
    <>
      <section className="card">
        <h3 className="section-title">{t('onlineNow')} · {online.length}</h3>
        {online.length <= 1 && <p className="muted small">{t('nobodyOnline')}</p>}
        <div className="online-strip" aria-label={t('onlineNow')}>
          {online.map((p) => (
            <div key={p.uid} className="online-pill" title={p.name}>
              <span className="avatar sm">{p.avatar}<i className="presence on" /></span>
              <span className="tiny online-name">{p.uid === me.id ? t('you') : p.name}</span>
              <span className="tiny muted">{p.state === 'playing' ? t('playing') : t('inLobby')}</span>
            </div>
          ))}
        </div>
      </section>
      {open.length > 0 && (
        <section className="card">
          <h3 className="section-title">{t('openTables')}</h3>
          {open.map((x) => <TableRow key={x.code} lang={lang} table={x} />)}
        </section>
      )}
      <button className="btn primary block big" onClick={onStart}><Icon name="play" size={18} /> {t('startTable')}</button>
      <section className="card">
        <h3 className="section-title">{t('reactions')}</h3>
        <div className="react-emoji" role="group" aria-label={t('reactions')}>
          {REACTIONS.filter((r) => r.emoji).map((r) => (
            <button key={r.key} className="emoji" disabled={cool} aria-label={r[lang]} title={r[lang]} onClick={() => send(r.key)}>{r.emoji}</button>
          ))}
        </div>
        <div className="quick-list">
          {REACTIONS.filter((r) => !r.emoji).map((r) => (
            <button key={r.key} className="chip" disabled={cool} onClick={() => send(r.key)}>{r[lang]}</button>
          ))}
        </div>
        <ul className="react-feed" aria-live="polite">
          {s.reactions.length === 0 && <li className="muted small">{t('noReactions')}</li>}
          {s.reactions.map((r) => {
            const def = REACTIONS.find((x) => x.key === r.key);
            if (!def) return null;
            return (
              <li key={r.id}>
                <span className="avatar xs">{r.avatar}</span>
                <b>{r.from === me.id ? t('you') : r.name}</b>
                <span className={def.emoji ? 'react-big' : 'react-phrase'}>{def.emoji ?? def[lang]}</span>
                <span className="muted tiny">{ago(now, r.at, lang)}</span>
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}

function ago(now: number, at: number, lang: Lang) {
  const m = Math.max(0, Math.round((now - at) / 60_000));
  if (m < 1) return lang === 'en' ? 'now' : 'இப்போது';
  if (m < 60) return lang === 'en' ? `${m}m` : `${m} நி`;
  const h = Math.round(m / 60);
  return lang === 'en' ? `${h}h` : `${h} மணி`;
}

function TableRow({ lang, table }: { lang: Lang; table: LobbyState['tables'][number] }) {
  const t = (k: StrKey) => tr(lang, k);
  return (
    <div className="list-row">
      <span className="avatar sm">🎲</span>
      <span className="grow"><b>{table.hostName}</b><span className="muted tiny block">{table.size} {t('seats').toLowerCase()} · {table.code}</span></span>
      {table.status === 'open'
        ? <button className="chip primary" onClick={() => { sfx.click(); net.send({ t: 'room.join', code: table.code }); }}>{t('join')}</button>
        : <span className="tag">{t('inPlay')}</span>}
    </div>
  );
}

function Tables({ lang, s, me, now, onStart }: { lang: Lang; s: LobbyState; me: PublicUser; now: number; onStart: () => void }) {
  const t = (k: StrKey) => tr(lang, k);
  const [hist, setHist] = useState<ClubGameRecord[] | null>(null);
  useEffect(() => {
    void clubHistory(fb().db, s.club!.id).then(setHist).catch(() => setHist([]));
  }, [s.club?.games]);
  const live = s.tables.filter((x) => now - x.at < TABLE_STALE_MS);
  const stale = s.tables.filter((x) => now - x.at >= TABLE_STALE_MS);
  useEffect(() => {
    // anyone may tidy up a listing that is hours old
    for (const x of stale) void removeTable(fb().db, s.club!.id, x.code).catch(() => undefined);
  }, [stale.length]);
  return (
    <>
      <button className="btn primary block big" onClick={onStart}><Icon name="play" size={18} /> {t('startTable')}</button>
      <section className="card">
        <h3 className="section-title">{t('openTables')}</h3>
        {live.length === 0 && <p className="muted small">{t('noTables')}</p>}
        {live.map((x) => <TableRow key={x.code} lang={lang} table={x} />)}
      </section>
      <section className="card">
        <h3 className="section-title">{t('history')}</h3>
        {hist === null && <p className="muted">…</p>}
        {hist?.length === 0 && <p className="muted small">{t('noHistory')}</p>}
        {hist?.map((g) => {
          const w = g.players.find((p) => p.id === g.winner);
          return (
            <div key={g.gameId} className="list-row history-row">
              <span className="avatar sm">{w ? '🏆' : '🤖'}</span>
              <span className="grow">
                <b>{w ? `${w.id === me.id ? t('you') : w.name} ${t('won')}` : t('draw')}</b>
                <span className="muted tiny block">{g.players.map((p) => p.name).join(' · ')}</span>
              </span>
              <span className="muted tiny">{new Date(g.completedAt).toLocaleDateString(lang === 'ta' ? 'ta-IN' : 'en-IN', { day: 'numeric', month: 'short' })}</span>
            </div>
          );
        })}
      </section>
    </>
  );
}

function ClubBoard({ lang, club, s, me }: { lang: Lang; club: Club; s: LobbyState; me: PublicUser }) {
  const t = (k: StrKey) => tr(lang, k);
  const [period, setPeriod] = useState<'week' | 'all'>('week');
  const [rows, setRows] = useState<{ id: string; name: string; wins: number; games: number }[] | null>(null);
  const avatars = useMemo(() => new Map(s.members.map((m) => [m.uid, m.avatar])), [s.members]);
  useEffect(() => {
    setRows(null);
    void clubBoard(fb().db, club.id, period, s.members).then(setRows).catch(() => setRows([]));
  }, [period, club.games, s.members.length]);
  return (
    <>
      <Seg value={period} onChange={setPeriod} options={[{ label: t('week'), value: 'week' }, { label: t('allTime'), value: 'all' }]} />
      {rows === null && <p className="muted">…</p>}
      {rows?.length === 0 && <p className="muted">{t('noWins')}</p>}
      <ol className="board-list club-board">
        {rows?.map((r, i) => (
          <li key={r.id} className={r.id === me.id ? 'me' : ''}>
            <span className={`rank r${i + 1}`}>{i + 1}</span>
            <span className="avatar sm">{avatars.get(r.id) ?? '🙂'}</span>
            <span className="grow">{r.name}{r.id === me.id && <span className="tag">{t('you')}</span>}
              {r.games >= 0 && <span className="muted tiny block">{r.games} {t('games')}</span>}</span>
            <b>{r.wins} <span className="muted tiny">{t('wins')}</span></b>
          </li>
        ))}
      </ol>
    </>
  );
}

function Members({ lang, s, me, isAdmin, onError, onGone }: { lang: Lang; s: LobbyState; me: PublicUser; isAdmin: boolean; onError: (m: string | null) => void; onGone: () => void }) {
  const t = (k: StrKey) => tr(lang, k);
  const club = s.club!;
  const db = fb().db;
  const mine = s.members.find((m) => m.uid === me.id)!;
  const [copied, setCopied] = useState(false);
  const run = (f: () => Promise<unknown>) => async () => {
    onError(null);
    try {
      await f();
    } catch (e) {
      onError(t(errKey(e)));
    }
  };
  const share = async () => {
    if (!s.invite) return;
    const text = lang === 'en' ? `Join my Thaayam club "${club.name}" with code ${s.invite}` : `என் தாயம் கிளப் "${club.name}" இல் சேர குறியீடு: ${s.invite}`;
    try {
      if (navigator.share) await navigator.share({ title: club.name, text });
      else {
        await navigator.clipboard.writeText(s.invite);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }
    } catch {
      /* cancelled */
    }
  };
  return (
    <>
      {s.invite && (
        <div className="code-card">
          <span className="muted small">{t('invite')}</span>
          <div className="room-code" aria-label={`${t('invite')} ${s.invite.split('').join(' ')}`}>{s.invite}</div>
          <div className="row">
            <button className="chip big" onClick={share}><Icon name="share" size={16} /> {copied ? t('copied') : t('copy')}</button>
            {isAdmin && <button className="chip big" onClick={run(() => newInviteCode(db, club.id, s.invite))}>↻</button>}
          </div>
        </div>
      )}
      {isAdmin && (
        <div className="card">
          <div className="setting"><span>{t('whoJoins')}</span>
            <Seg value={club.joinMode} onChange={(v) => void run(() => setJoinMode(db, club.id, v))()} options={[{ label: t('anyone'), value: 'open' as JoinMode }, { label: t('approval'), value: 'approval' as JoinMode }]} />
          </div>
        </div>
      )}
      {isAdmin && s.requests.length > 0 && (
        <section className="card">
          <h3 className="section-title">{t('requests')}</h3>
          {s.requests.map((r) => (
            <div key={r.uid} className="list-row">
              <span className="avatar sm">{r.avatar}</span>
              <span className="grow">{r.name}</span>
              <button className="chip primary" disabled={club.memberCount >= CLUB_MAX_MEMBERS} onClick={run(() => approve(db, club.id, r))}>{t('approve')}</button>
              <button className="chip" onClick={run(() => decline(db, club.id, r.uid))}>{t('decline')}</button>
            </div>
          ))}
        </section>
      )}
      <section className="card">
        <h3 className="section-title">{t('members')} · {s.members.length}</h3>
        {s.members.map((m) => {
          const canRemove = m.uid !== me.id && m.role !== 'owner' && isAdmin && (mine.role === 'owner' || m.role === 'member');
          return (
            <div key={m.uid} className="list-row member-row">
              <span className="avatar sm">{m.avatar}</span>
              <span className="grow"><b>{m.name}</b>{m.uid === me.id && <span className="tag">{t('you')}</span>}
                <span className={`tag role-${m.role}`}>{t(m.role)}</span></span>
              {mine.role === 'owner' && m.uid !== me.id && (
                <button className="chip" onClick={run(() => setRole(db, club.id, m.uid, m.role === 'admin' ? 'member' : 'admin'))}>{m.role === 'admin' ? t('removeAdmin') : t('makeAdmin')}</button>
              )}
              {canRemove && <button className="chip danger" onClick={() => { if (confirm(`${t('kick')} ${m.name}?`)) void run(() => removeMember(db, meOf(me), club.id, m.uid))(); }}>{t('kick')}</button>}
            </div>
          );
        })}
      </section>
      {mine.role !== 'owner' && <button className="btn block" onClick={() => { if (confirm(`${t('leave')}?`)) void run(async () => { await leaveClub(db, meOf(me), club.id); onGone(); })(); }}>{t('leave')}</button>}
      {mine.role === 'owner' && (club.memberCount === 1
        ? <button className="btn block danger" onClick={() => { if (confirm(`${t('deleteClub')}?`)) void run(async () => { await closeClub(db, meOf(me), club); onGone(); })(); }}>{t('deleteClub')}</button>
        : <p className="muted tiny">{t('ownerLeave')}</p>)}
    </>
  );
}

function StartTableSheet({ lang, clubId, onClose }: { lang: Lang; clubId: string; onClose: () => void }) {
  const t = (k: StrKey) => tr(lang, k);
  const [max, setMax] = useState<TableSize>(4);
  const [people, setPeople] = useState(2);
  const [level, setLevel] = useState<BotLevel>('medium');
  const start = () => {
    const h = Math.min(people, max);
    const bots = Array.from({ length: max - h }, (_, i) => ({ seat: h + i, level }));
    sfx.click();
    net.send({ t: 'room.create', club: clubId, settings: { maxPlayers: max, privacy: 'private', turnSeconds: 30, rules: rulesForSeats({}, max) }, bots });
    onClose();
  };
  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label={t('startTable')} onClick={(e) => e.stopPropagation()}>
        <h3>{t('startTable')}</h3>
        <div className="setting"><span>{t('seats')}<span className="muted tiny block">{lang === 'en' ? '5 or 6 use the Big table' : '5 அல்லது 6 பேருக்கு பெரிய மேசை'}</span></span>
          <Seg value={max} onChange={(v) => { setMax(v); setPeople(Math.min(people, v)); }} options={[2, 3, 4, 5, 6].map((n) => ({ label: String(n), value: n as TableSize }))} /></div>
        <div className="setting"><span>{t('people')}</span>
          <Seg value={Math.min(people, max)} onChange={setPeople} options={Array.from({ length: max - 1 }, (_, i) => ({ label: String(i + 2), value: i + 2 }))} /></div>
        {people < max && (
          <div className="setting"><span>{t('bots')}</span>
            <select value={level} onChange={(e) => setLevel(e.target.value as BotLevel)}>{BOT_LEVELS.map((b) => <option key={b.level} value={b.level}>{b.label}</option>)}</select></div>
        )}
        <button className="btn primary block big" onClick={start}>{t('startTable')}</button>
      </div>
    </div>
  );
}
