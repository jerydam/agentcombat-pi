'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAuth } from '@/components/Auth';
import { Avatar } from '@/components/Avatar';
import { Landing } from '@/components/Landing';
import { LearnedBar } from '@/components/Mind';
import { fighterDef } from '@/lib/avatars';
import { api, PERSONALITIES, TIERS, type Agent, type User } from '@/lib/api';

type MatchRow = { id: number; mode: string; won: boolean; opponent: string; score: number; opp_score: number; reason: string };

const STAT_ROWS = [
  ['attack', 'ATK'],
  ['defense', 'DEF'],
  ['speed', 'SPD'],
  ['intelligence', 'INT'],
] as const;

export default function Home() {
  const { user } = useAuth();
  return user ? <Dashboard /> : <Landing />;
}

function Dashboard() {
  const { user, setUser } = useAuth();
  const [agents, setAgents] = useState<Agent[] | null>(null);
  const [matches, setMatches] = useState<MatchRow[]>([]);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    api<{ agents: Agent[]; user: User }>('/agents').then((r) => {
      setAgents(r.agents);
      setUser(r.user);
    });
    api<MatchRow[]>('/matches').then(setMatches).catch(() => {});
  }, [setUser]);

  if (!user) return null;
  const active = agents?.find((a) => a.active);
  const today = new Date().toISOString().slice(0, 10);
  const claimed = user.last_daily === today;

  async function daily() {
    try {
      const r = await api<{ reward: number; user: User }>('/me/daily', { method: 'POST' });
      setUser(r.user);
      setMsg(`+${r.reward} points · ${r.user.streak}-day streak`);
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  return (
    <div className="stack">
      <header className="row between">
        <div className="row">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.webp" alt="" className="mini-logo" />
          <div>
            <div className="muted small">Welcome back</div>
            <h1>@{user.username}</h1>
          </div>
        </div>
        <div className="pill">{user.points.toLocaleString()} pts</div>
      </header>

      {agents && !active && (
        <Link href="/agents" className="hero empty">
          <div className="arena-bg" aria-hidden />
          <div className="lineup" aria-hidden>
            {['av_titan', 'av_voltex', 'av_kensei'].map((a) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={a} src={`/avatars/${a}.webp`} alt="" />
            ))}
          </div>
          <b>Recruit your first agent →</b>
          <span className="muted small">Pick a fighter and a fighting style. It&apos;s free.</span>
        </Link>
      )}

      {active && (
        <div className="hero">
          <div className="arena-bg" aria-hidden />
          <div className="hero-body">
            <Avatar name={active.name} avatar={active.avatar} color={active.color} size={132} glow="ready" />
            <div className="grow">
              <div className="tier-tag">{TIERS[active.tier]}</div>
              <h2 className="hero-name">{active.name}</h2>
              <div className="muted small">
                {fighterDef(active.avatar).name} · {PERSONALITIES[active.personality].name} · Lv {active.level}
              </div>
              <div className="bar thin xp"><i style={{ width: `${active.xp_into_level}%` }} /></div>
              <LearnedBar fights={active.mind.fights} fullAt={active.mind.full_at} />
              <div className="mini-stats">
                {STAT_ROWS.map(([k, label]) => (
                  <div key={k}>
                    <span>{label}</span>
                    <div className="bar thin"><i style={{ width: `${active[k]}%` }} /></div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {active && (
        <div className="grid2">
          <Link href="/fight?mode=bot" className="mode-card bot">
            <span className="mode-icon">⚔</span>
            <b>Fight AI</b>
            <small>It learns from you</small>
          </Link>
          <Link href="/fight?mode=pvp" className="mode-card pvp">
            <span className="mode-icon">⚡</span>
            <b>Ranked PvP</b>
            <small>Climb the ladder</small>
          </Link>
        </div>
      )}

      <div className="stats3">
        <div><b>{user.rating}</b><span>Rating</span></div>
        <div><b className="win">{user.wins}</b><span>Wins</span></div>
        <div><b className="loss">{user.losses}</b><span>Losses</span></div>
      </div>

      <button className={`card daily ${claimed ? 'done' : ''}`} onClick={daily} disabled={claimed}>
        <div className="row">
          <span className="chest">{claimed ? '✓' : '🎁'}</span>
          <div>
            <b>{claimed ? 'Daily reward claimed' : 'Claim daily reward'}</b>
            <div className="muted small">
              {claimed ? 'Come back tomorrow to keep your streak' : `Streak bonus up to 7 days · current ${user.streak}`}
            </div>
          </div>
        </div>
        <div className="streak">
          {Array.from({ length: 7 }, (_, i) => (
            <i key={i} className={i < Math.min(user.streak, 7) ? 'on' : ''} />
          ))}
        </div>
      </button>
      {msg && <p className="note">{msg}</p>}

      <section>
        <h3>How to fight</h3>
        <div className="howto-grid">
          <div><b>Punch</b><span>Tap ATK. Quick and cheap</span></div>
          <div><b>Kick</b><span>Hold ATK. Slow, hits hard</span></div>
          <div><b>Block</b><span>Tap DEF before it lands</span></div>
          <div><b>Parry</b><span>Block at the last moment</span></div>
          <div><b>Jump</b><span>Swipe up, over a punch</span></div>
          <div><b>Skill</b><span>Swipe down. Every fighter has its own</span></div>
        </div>
        <Link href="/fight?mode=train" className="btn train-link">Start training</Link>
      </section>

      {matches.length > 0 && (
        <section>
          <h3>Recent fights</h3>
          <div className="list">
            {matches.map((m) => (
              <div key={m.id} className="list-row">
                <span className={`badge ${m.won ? 'w' : 'l'}`}>{m.won ? 'W' : 'L'}</span>
                <span className="grow">
                  {m.mode === 'pvp' ? 'Ranked' : m.mode === 'rival' ? 'Challenge' : 'AI'} vs {m.opponent}
                </span>
                <span className="muted small">
                  {m.score}–{m.opp_score} · {m.reason}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
