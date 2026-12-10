import { useEffect, useMemo, useRef, useState } from 'react';
import type { BotLevel, PlayerInit, RulesConfig } from './engine';
import { BOT_AVATARS, BOT_NAMES } from './ai/bot';
import type { PublicUser, ServerMsg } from './net/protocol';
import { restoredUser } from './ui/firebase';
import { net } from './ui/net';
import { setAudio, sfx, unlockAudio } from './ui/sound';
import { getSettings, useSettings } from './ui/store';
import { LocalController, OnlineController, type GameController } from './ui/controllers';
import { Game } from './ui/Game';
import { Icon } from './ui/icons';
import { Tutorial, markTutorialSeen, tutorialSeen } from './ui/Tutorial';
import {
  AVATARS, BotSetup, Friends, FriendsRoom, History, Home, HowToPlay, Leaderboard, LocalSetup, Lobby, Profile, QuickMatch, SettingsScreen, Splash, Welcome, signOut,
} from './ui/screens';

type Screen = 'splash' | 'welcome' | 'home' | 'friends' | 'ranks' | 'profile' | 'settings' | 'history' | 'howto' | 'friends-room' | 'bots' | 'local' | 'quick' | 'game';
const TABS: { id: Screen; label: string; icon: string }[] = [
  { id: 'home', label: 'Play', icon: 'play' },
  { id: 'friends', label: 'Friends', icon: 'users' },
  { id: 'ranks', label: 'Ranks', icon: 'trophy' },
  { id: 'profile', label: 'Profile', icon: 'user' },
];

function useNet() {
  const [, f] = useState(0);
  useEffect(() => {
    const a = net.onStatus(() => f((x) => x + 1));
    const b = net.on(() => f((x) => x + 1));
    return () => {
      a();
      b();
    };
  }, []);
  return net;
}

export default function App() {
  const settings = useSettings();
  const n = useNet();
  const [screen, setScreen] = useState<Screen>('splash');
  const [user, setUser] = useState<PublicUser | null>(null);
  const [local, setLocal] = useState<{ c: GameController; mode: 'local' | 'bots'; again: () => void; id: number } | null>(null);
  const [online, setOnline] = useState<OnlineController | null>(null);
  const [tutorial, setTutorial] = useState(false);
  const [invite, setInvite] = useState<Extract<ServerMsg, { t: 'invite' }> | null>(null);
  const pendingCode = useRef<string | null>(new URLSearchParams(location.search).get('room')?.toUpperCase() ?? null);

  useEffect(() => setAudio({ sound: settings.sound, music: settings.music }), [settings.sound, settings.music]);

  // history-based navigation → Android back button & browser back work
  const go = (s: string) => {
    sfx.click();
    history.pushState({ s }, '');
    setScreen(s as Screen);
  };
  const back = () => history.back();
  useEffect(() => {
    const onPop = (e: PopStateEvent) => setScreen((e.state?.s as Screen) ?? 'home');
    addEventListener('popstate', onPop);
    return () => removeEventListener('popstate', onPop);
  }, []);

  // boot
  useEffect(() => {
    const t = setTimeout(async () => {
      if (await restoredUser().catch(() => null)) {
        net.connect();
        history.replaceState({ s: 'home' }, '');
        setScreen('home');
      } else {
        history.replaceState({ s: 'welcome' }, '');
        setScreen('welcome');
      }
    }, 1300);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => net.on((m) => {
    if (m.t === 'welcome') {
      setUser(m.user);
      if (pendingCode.current) {
        net.send({ t: 'room.join', code: pendingCode.current });
        pendingCode.current = null;
        history.replaceState({ s: 'home' }, '', location.pathname);
      }
    }
    if (m.t === 'invite') {
      sfx.chat();
      setInvite(m);
    }
    if (m.t === 'game' && !online) setOnline(new OnlineController(m));
    if (m.t === 'room.left') {
      setOnline((o) => {
        o?.dispose();
        return null;
      });
    }
  }), [online]);

  // online game ends → when room returns to lobby (rematch) keep controller; when room gone drop it
  useEffect(() => {
    if (online && n.room?.status === 'lobby') {
      online.dispose();
      setOnline(null);
    }
  }, [n.room?.status]);

  const startLocal = (players: PlayerInit[], rules: Partial<RulesConfig>, mode: 'local' | 'bots') => {
    unlockAudio();
    const make = () => new LocalController(players, rules, () => getSettings().animSpeed);
    const again = () => setLocal((cur) => {
      cur?.c.dispose();
      return { c: make(), mode, again, id: Date.now() };
    });
    setLocal({ c: make(), mode, again, id: Date.now() });
    go('game');
  };
  const exitLocal = () => {
    local?.c.dispose();
    setLocal(null);
    history.replaceState({ s: 'home' }, '');
    setScreen('home');
  };

  const me = user ?? n.user;
  const view = useMemo(() => {
    // An online room takes over the screen: lobby or game.
    if (n.room && me && n.room.status !== 'closed') {
      if (n.room.status === 'lobby') return <Lobby room={n.room} me={me} />;
      if (online) return <Game key={online.snapshot().state.players.map((p) => p.id).join()} controller={online} mode="online" onExit={() => setScreen('home')} onRematch={() => net.send({ t: 'room.rematch' })} />;
    }
    switch (screen) {
      case 'splash': return <Splash />;
      case 'welcome': return <Welcome onDone={(u) => { setUser(u); net.connect(); history.replaceState({ s: 'home' }, ''); setScreen('home'); if (!tutorialSeen()) setTutorial(true); }} onOffline={() => { history.replaceState({ s: 'home' }, ''); setScreen('home'); if (!tutorialSeen()) setTutorial(true); }} />;
      case 'friends': return <Friends me={me} />;
      case 'ranks': return <Leaderboard me={me} />;
      case 'profile': return <Profile me={me} go={go} onUser={(u) => setUser(u)} onSignOut={() => { signOut(); setUser(null); history.replaceState({ s: 'welcome' }, ''); setScreen('welcome'); }} />;
      case 'settings': return <SettingsScreen me={me} onBack={back} />;
      case 'history': return <History me={me} onBack={back} />;
      case 'howto': return <HowToPlay onBack={back} onTutorial={() => setTutorial(true)} />;
      case 'friends-room': return <FriendsRoom onBack={back} />;
      case 'quick': return <QuickMatch onBack={back} />;
      case 'bots':
        return <BotSetup onBack={back} online={!!me && n.status === 'online'} onStartLocal={(bots: BotLevel[], rules) => startLocal([
          { id: 'me', name: me?.username ?? 'You', avatar: me?.avatar ?? AVATARS[0], kind: 'human' },
          ...bots.map((level, i) => ({ id: `bot${i}`, name: BOT_NAMES[i], avatar: BOT_AVATARS[i], kind: 'bot' as const, botLevel: level })),
        ], rules, 'bots')} />;
      case 'local':
        return <LocalSetup onBack={back} onStart={(ps, rules) => startLocal(ps.map((p, i) => ({ id: `p${i}`, name: p.name, avatar: p.avatar, color: p.color, kind: p.bot ? 'bot' : 'human', botLevel: p.bot ?? undefined })), rules, 'local')} />;
      case 'game':
        if (local) return <Game key={local.id} controller={local.c} mode={local.mode} onExit={exitLocal} onRematch={local.again} />;
        return <Home user={me} go={go} />;
      default: return <Home user={me} go={go} />;
    }
  }, [screen, me, n.room, online, local, n.status]);

  const inGame = (n.room && n.room.status !== 'lobby' && online) || (screen === 'game' && local);
  const showTabs = !inGame && !(n.room && n.room.status === 'lobby') && ['home', 'friends', 'ranks', 'profile'].includes(screen);

  return (
    <div className={`app ${settings.reducedMotion ? 'reduced' : ''}`} onPointerDown={unlockAudio}>
      {me && n.status !== 'online' && screen !== 'splash' && screen !== 'welcome' && !(screen === 'game' && local) && (
        <div className="banner">{n.status === 'connecting' ? 'Connecting…' : 'Offline — reconnecting. Bots and pass-and-play still work.'}</div>
      )}
      <main className="view">{view}</main>
      {showTabs && (
        <nav className="tabs">
          {TABS.map((t) => (
            <button key={t.id} className={screen === t.id ? 'on' : ''} onClick={() => { if (screen !== t.id) { history.replaceState({ s: t.id }, ''); setScreen(t.id); sfx.click(); } }} aria-current={screen === t.id}>
              <Icon name={t.icon} /><span>{t.label}</span>
            </button>
          ))}
        </nav>
      )}
      {tutorial && (
        <Tutorial
          onClose={() => { markTutorialSeen(); setTutorial(false); }}
          onPractice={(board) => {
            markTutorialSeen();
            setTutorial(false);
            startLocal([
              { id: 'me', name: me?.username ?? 'You', avatar: me?.avatar ?? AVATARS[0], kind: 'human' },
              { id: 'bot0', name: BOT_NAMES[0], avatar: BOT_AVATARS[0], kind: 'bot', botLevel: 'beginner' },
            ], { tokensPerPlayer: 2, board }, 'bots');
          }}
        />
      )}
      {invite && (
        <div className="invite-pop">
          <span className="avatar sm">{invite.from.avatar}</span>
          <span className="grow"><b>{invite.from.username}</b> invited you to play</span>
          <button className="chip primary" onClick={() => { net.send({ t: 'room.join', code: invite.code }); setInvite(null); }}>Join</button>
          <button className="icon-btn sm" aria-label="Dismiss" onClick={() => setInvite(null)}><Icon name="close" size={16} /></button>
        </div>
      )}
    </div>
  );
}
