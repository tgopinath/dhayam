import { useState } from 'react';
import { levelForXp } from '../net/protocol';
import { GOALS, GOAL_XP, SWEEP_XP, claim, useProgress } from './progress';
import { THEMES, seasonalTheme, updateSettings, useSettings, type BoardTheme } from './store';
import { btTrophy } from './baniantree';
import { sfx } from './sound';

/** Today's three goals with free rewards (XP and festival board themes). */
export function DailyGoals() {
  const p = useProgress();
  const settings = useSettings();
  const [msg, setMsg] = useState<string | null>(null);
  const lv = levelForXp(p.xp);
  const next = 50 * lv * lv, prev = 50 * (lv - 1) * (lv - 1);
  const season = seasonalTheme();
  const onClaim = (id: keyof typeof GOALS) => {
    const r = claim(id);
    if (!r) return;
    sfx.finish();
    let text = `+${r.xp} XP`;
    if (r.swept) {
      text += ' · all goals done today!';
      btTrophy('daily-sweep', 'All daily goals in a day', '📿');
    }
    if (r.unlocked) {
      const t = THEMES[r.unlocked as BoardTheme];
      text += ` · ${t?.label ?? r.unlocked} board unlocked 🎉`;
      btTrophy(`theme-${r.unlocked}`, `${t?.label ?? r.unlocked} board`, r.unlocked === 'deepavali' ? '🪔' : '🍚');
    }
    setMsg(text);
    setTimeout(() => setMsg(null), 3200);
  };
  return (
    <section className="card goals" aria-label="Daily goals">
      <div className="goals-head">
        <b>Today's goals</b>
        <span className="muted tiny">Lv {lv} · {p.xp} XP{p.streak > 1 ? ` · 🔥 ${p.streak}-day streak` : ''}</span>
      </div>
      <div className="xpbar" aria-hidden><i style={{ width: `${Math.min(100, ((p.xp - prev) / (next - prev)) * 100)}%` }} /></div>
      {p.goals.map((g) => {
        const def = GOALS[g.id];
        const done = g.progress >= def.target;
        return (
          <div key={g.id} className={`goal ${g.claimed ? 'claimed' : done ? 'done' : ''}`}>
            <span className="goal-icon" aria-hidden>{def.icon}</span>
            <span className="grow">
              <span className="small">{def.label}</span>
              <span className="goal-bar" aria-hidden><i style={{ width: `${(g.progress / def.target) * 100}%` }} /></span>
            </span>
            {g.claimed ? <span className="muted small">✓</span> : done ? (
              <button className="chip primary" onClick={() => onClaim(g.id)}>Claim +{GOAL_XP}</button>
            ) : <span className="muted small">{g.progress}/{def.target}</span>}
          </div>
        );
      })}
      <p className="muted tiny">{p.swept ? 'All done — new goals tomorrow.' : `Finish all three for +${SWEEP_XP} XP more. First full day unlocks the Pongal kolam board; three full days unlock Deepavali lights.`}</p>
      {season && settings.boardTheme !== season && (
        <button className="list-row festive-cta" onClick={() => { sfx.click(); updateSettings({ boardTheme: season }); }}>
          <span aria-hidden>{season === 'deepavali' ? '🪔' : '🍚'}</span>
          <span className="grow small"><b>{season === 'deepavali' ? 'Happy Deepavali!' : 'Pongal-o Pongal!'}</b> The {THEMES[season].label} board is free this festival.</span>
          <span className="chip">Use it</span>
        </button>
      )}
      {msg && <div className="goal-toast" role="status">{msg}</div>}
    </section>
  );
}
