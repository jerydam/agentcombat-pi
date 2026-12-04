'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/components/Auth';
import { Avatar, type Fx } from '@/components/Avatar';
import { api, PERSONALITIES, session, wsUrl, type User } from '@/lib/api';

type F = {
  hp: number;
  max_hp: number;
  stamina: number;
  phase: 'idle' | 'windup' | 'cooldown';
  phase_ends_at: number;
  attack_kind: 'light' | 'heavy' | 'super';
  blocking: boolean;
  exhausted_until: number;
  staggered_until: number;
  super_meter: number;
  super_ready: boolean;
  score: { damage: number; hits: number; defends: number; parries: number; supers: number };
};
type Fighter = { name: string; username: string; personality: number; level: number; is_bot: boolean; avatar?: string };
type Intro = { you: number; mode: string; duration_ms: number; fighters: Fighter[] };
type Ev = { kind: string; who?: number; dmg?: number; crit?: boolean; counter?: number };
type Result = { you: number; winner: number; reason: string; scores: number[]; rewards: null | { points: number; xp: number; level_up: boolean; evolved: boolean; level: number; rating_change?: number } };

type Phase = 'pick' | 'connecting' | 'queue' | 'countdown' | 'live' | 'result' | 'error';

const LABEL: Record<string, string> = {
  hit: 'HIT', super_hit: 'SUPER!', blocked: 'BLOCKED', super_blocked: 'SUPER BLOCKED',
  parry: 'PARRY!', super_parried: 'SUPER PARRIED!', exhausted: 'EXHAUSTED', ko: 'K.O.',
};

// which visual effect an event plays, and on whom (relative to the event's `who`)
const FX: Record<string, { kind: NonNullable<Fx>['kind']; onTarget: boolean }> = {
  hit: { kind: 'hit', onTarget: true },
  super_hit: { kind: 'super', onTarget: true },
  blocked: { kind: 'block', onTarget: false },
  super_blocked: { kind: 'block', onTarget: false },
  parry: { kind: 'parry', onTarget: false },
  super_parried: { kind: 'parry', onTarget: false },
  ko: { kind: 'ko', onTarget: false },
};

export default function FightPage() {
  const { setUser } = useAuth();
  const [phase, setPhase] = useState<Phase>('pick');
  const [mode, setMode] = useState<'bot' | 'pvp'>('bot');
  const [intro, setIntro] = useState<Intro | null>(null);
  const [count, setCount] = useState(3);
  const [t, setT] = useState(0);
  const [fs, setFs] = useState<F[] | null>(null);
  const [pop, setPop] = useState<{ text: string; side: 'me' | 'them'; id: number } | null>(null);
  const [fx, setFx] = useState<{ me: Fx; them: Fx }>({ me: null, them: null });
  const [shake, setShake] = useState(0);
  const [banner, setBanner] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [note, setNote] = useState('');
  const ws = useRef<WebSocket | null>(null);
  const you = useRef(0);
  const live = useRef(false);

  const send = useCallback((a: string) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify({ a }));
  }, []);

  const start = useCallback((m: 'bot' | 'pvp') => {
    setMode(m);
    setPhase('connecting');
    setResult(null);
    setFs(null);
    setNote('');
    setFx({ me: null, them: null });
    live.current = false;
    const sock = new WebSocket(wsUrl(`/ws/fight?mode=${m}&token=${encodeURIComponent(session.get() || '')}`));
    ws.current = sock;
    sock.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      switch (msg.type) {
        case 'queue':
          setPhase('queue');
          break;
        case 'no_opponent':
          setNote('No challenger online right now — you’re fighting the AI instead.');
          break;
        case 'start':
          you.current = msg.you;
          setIntro(msg);
          setPhase('countdown');
          break;
        case 'countdown':
          setCount(msg.n);
          break;
        case 'state': {
          if (!live.current) {
            live.current = true;
            setBanner(true);
            setTimeout(() => setBanner(false), 700);
          }
          setPhase('live');
          setT(msg.t);
          setFs(msg.fighters);
          const evs: Ev[] = msg.events;
          for (const ev of evs) {
            const f = FX[ev.kind];
            if (!f) continue;
            const on = f.onTarget ? 1 - (ev.who ?? 0) : ev.who;
            const side = on === you.current ? 'me' : 'them';
            setFx((cur) => ({ ...cur, [side]: { kind: f.kind, id: Date.now() + Math.random() } }));
            if (side === 'me' && (f.kind === 'hit' || f.kind === 'super')) {
              setShake((n) => n + 1);
              if (navigator.vibrate) navigator.vibrate(f.kind === 'super' ? 120 : 40);
            }
          }
          // one floating label per tick: the most important event
          const ev = [...evs].reverse().find((x) => LABEL[x.kind]);
          if (ev) {
            const isHit = ev.kind === 'hit' || ev.kind === 'super_hit';
            const target = isHit ? 1 - (ev.who ?? 0) : ev.who;
            let text = ev.crit ? 'CRIT!' : LABEL[ev.kind];
            if (ev.dmg) text += ` −${ev.dmg}`;
            setPop({ text, side: target === you.current ? 'me' : 'them', id: Date.now() });
          }
          break;
        }
        case 'result':
          setResult(msg);
          setPhase('result');
          api<User>('/me').then(setUser).catch(() => {});
          break;
        case 'error':
          setNote(msg.message);
          setPhase('error');
          break;
      }
    };
    sock.onclose = () => {
      setPhase((p) => (p === 'result' || p === 'error' || p === 'pick' ? p : 'error'));
    };
  }, [setUser]);

  // ?mode=bot|pvp from the home screen buttons
  useEffect(() => {
    const m = new URLSearchParams(window.location.search).get('mode');
    if (m === 'bot' || m === 'pvp') start(m);
    return () => ws.current?.close();
  }, [start]);

  // keyboard for desktop testing: J light, K heavy, Space/L block, ; super
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const map: Record<string, string> = { j: 'light', k: 'heavy', l: 'defend', ' ': 'defend', ';': 'super' };
      const a = map[e.key.toLowerCase()];
      if (a) {
        e.preventDefault();
        send(a);
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [send]);

  function leaveQueue() {
    send('cancel');
    ws.current?.close();
    setPhase('pick');
  }

  if (phase === 'pick')
    return (
      <div className="stack">
        <h1>Fight</h1>
        <button className="mode-card bot wide" onClick={() => start('bot')}>
          <span className="mode-icon">⚔</span>
          <b>Fight the AI</b>
          <small>Practice and earn points. The opponent matches your agent’s level.</small>
        </button>
        <button className="mode-card pvp wide" onClick={() => start('pvp')}>
          <span className="mode-icon">⚡</span>
          <b>Ranked PvP</b>
          <small>Live 1v1 against another Pioneer. Wins raise your rating.</small>
        </button>
        <p className="muted small">All fights are free. Nothing is staked — only skill and rating are on the line.</p>
      </div>
    );

  if (phase === 'connecting') return <div className="center muted"><div className="spinner" />Entering the arena…</div>;

  if (phase === 'queue')
    return (
      <div className="center stack">
        <div className="radar">
          <span /><span /><span />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.webp" alt="" />
        </div>
        <h2>Finding a challenger…</h2>
        <p className="muted small">If nobody joins in 25 seconds you’ll fight the AI.</p>
        <button className="btn" onClick={leaveQueue}>Cancel</button>
      </div>
    );

  if (phase === 'error')
    return (
      <div className="center stack">
        <h2>Connection lost</h2>
        <p className="muted">{note || 'The fight server could not be reached.'}</p>
        {note.startsWith('Recruit') ? (
          <Link href="/agents" className="btn primary">Recruit an agent</Link>
        ) : (
          <button className="btn primary" onClick={() => start(mode)}>Try again</button>
        )}
      </div>
    );

  const info = intro?.fighters;
  const myInfo = info?.[you.current];
  const theirInfo = info?.[1 - you.current];

  if (phase === 'result' && result) {
    const won = result.winner === result.you;
    const r = result.rewards;
    const champ = won ? myInfo : theirInfo;
    return (
      <div className="center stack result">
        <div className="arena-bg" aria-hidden />
        <div className={`verdict ${won ? 'win' : 'loss'}`}>{won ? 'VICTORY' : 'DEFEAT'}</div>
        <Avatar name={champ?.name || '?'} avatar={champ?.avatar} size={150} color={won ? '#38bdf8' : '#f97316'} glow="ready" />
        <p className="muted">
          {champ?.name} wins · {result.scores[result.you]} – {result.scores[1 - result.you]} · {result.reason}
        </p>
        {r && (
          <div className="rewards">
            <div><b>+{r.points}</b><span>points</span></div>
            <div><b>+{r.xp}</b><span>XP</span></div>
            {r.rating_change !== undefined && (
              <div><b className={r.rating_change >= 0 ? 'win' : 'loss'}>{r.rating_change >= 0 ? '+' : ''}{r.rating_change}</b><span>rating</span></div>
            )}
          </div>
        )}
        {r?.level_up && <div className="accent-text">⬆ Level up! Now Lv {r.level}</div>}
        {r?.evolved && <div className="accent-text">✦ Your agent evolved!</div>}
        <div className="grid2">
          <button className="btn primary" onClick={() => start(mode)}>Fight again</button>
          <Link href="/agents" className="btn">Train agent</Link>
        </div>
      </div>
    );
  }

  // ---- countdown + live fight
  const me = fs?.[you.current];
  const them = fs?.[1 - you.current];
  const left = Math.max(0, Math.ceil(((intro?.duration_ms || 90000) - t) / 1000));
  const glow = (f?: F) => (!f ? null : f.phase === 'windup' ? 'windup' : f.blocking ? 'block' : null);

  return (
    <div className="arena">
      {note && <div className="note">{note}</div>}
      <div className="hud">
        <Hud f={me} name={myInfo?.name || 'You'} sub={`@${myInfo?.username || ''}`} />
        <div className={`clock ${left <= 10 ? 'low' : ''}`}>{phase === 'countdown' ? count : left}</div>
        <Hud f={them} name={theirInfo?.name || 'Opponent'} sub={theirInfo?.is_bot ? `AI · ${PERSONALITIES[theirInfo.personality].name}` : `@${theirInfo?.username}`} right />
      </div>

      {/* alternating class names restart the shake animation without re-mounting */}
      <div className={`stage ${shake ? (shake % 2 ? 'shake-a' : 'shake-b') : ''}`}>
        <div className="arena-bg" aria-hidden />
        <div className="side">
          {pop?.side === 'me' && <div key={pop.id} className="pop">{pop.text}</div>}
          <Avatar name={myInfo?.name || 'You'} avatar={myInfo?.avatar} size={132} glow={glow(me)} fx={fx.me} color="#38bdf8" />
          <div className="plate blue">{myInfo?.name}</div>
        </div>
        <div className="vs">VS</div>
        <div className="side">
          {pop?.side === 'them' && <div key={pop.id} className="pop">{pop.text}</div>}
          <Avatar name={theirInfo?.name || '?'} avatar={theirInfo?.avatar} size={132} glow={glow(them)} fx={fx.them} color="#f97316" />
          <div className="plate orange">{theirInfo?.name}</div>
          {them?.phase === 'windup' && (
            <div className="warn">{them.attack_kind === 'super' ? '⚠ SUPER INCOMING' : `⚠ ${them.attack_kind.toUpperCase()}`}</div>
          )}
        </div>
      </div>

      {phase === 'countdown' && <div className="countdown" key={count}>{count}</div>}
      {banner && <div className="countdown fight-word">FIGHT!</div>}

      <div className="controls">
        <button className="ctl block" onPointerDown={() => send('defend')}>🛡 BLOCK</button>
        <div className="atk">
          <button className="ctl light" onPointerDown={() => send('light')}>LIGHT</button>
          <button className="ctl heavy" onPointerDown={() => send('heavy')}>HEAVY</button>
          <button className={`ctl super ${me?.super_ready ? 'ready' : ''}`} disabled={!me?.super_ready} onPointerDown={() => send('super')}>
            ✦ SUPER
          </button>
        </div>
      </div>
      <button className="link muted small" onClick={() => send('forfeit')}>Forfeit</button>
    </div>
  );
}

function Hud({ f, name, sub, right }: { f?: F; name: string; sub: string; right?: boolean }) {
  const hp = f ? (f.hp / f.max_hp) * 100 : 100;
  return (
    <div className={`hud-side ${right ? 'right' : ''}`}>
      <div className="hud-name">
        {name} <span className="muted small">{sub}</span>
      </div>
      <div className="bar hp"><i style={{ width: `${hp}%` }} /></div>
      <div className="bar st"><i style={{ width: `${f?.stamina ?? 100}%` }} /></div>
      <div className={`bar sp ${f?.super_ready ? 'full' : ''}`}><i style={{ width: `${f?.super_meter ?? 0}%` }} /></div>
      <div className="muted small">{f ? `${f.hp} HP · ${f.score.parries} parries` : ''}</div>
    </div>
  );
}
