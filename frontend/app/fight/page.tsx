'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/components/Auth';
import { Arena, type ArenaHandle } from '@/components/Arena';
import { LayoutEditor, type Box } from '@/components/fight-controls';
import { LearnedBar } from '@/components/Mind';
import { api, session, wsUrl, type Agent, type Rival, type User } from '@/lib/api';
import { AVATARS, fighterDef } from '@/lib/avatars';
import { loadSettings, saveSettings, sfx, type Card, type CoachMsg, type CombatSettings, type Mode, type ResultMsg, type ServerMsg } from '@/lib/combat-client';
import { useLandscapeGameMode } from '@/lib/game-mode';

type Phase = 'lobby' | 'connecting' | 'queue' | 'countdown' | 'fight' | 'result' | 'error';
type Start = { mode: Mode; opponent?: string; rival?: number };

const REASON: Record<ResultMsg['reason'], string> = {
  ko: 'Knockout',
  score: 'On points: damage, blocks and parries',
  hp: 'Scores were level, so more health wins',
  tiebreak: 'Dead even, so the faster agent wins',
  forfeit: 'Forfeit',
};

export default function FightPage() {
  const { user, setUser } = useAuth();
  const [phase, setPhase] = useState<Phase>('lobby');
  const [last, setLast] = useState<Start>({ mode: 'bot' });
  const [cards, setCards] = useState<{ me: Card; opponent: Card } | null>(null);
  const [duration, setDuration] = useState(90_000);
  const [count, setCount] = useState(3);
  const [coach, setCoach] = useState<CoachMsg | null>(null);
  const [result, setResult] = useState<ResultMsg | null>(null);
  const [note, setNote] = useState('');
  const [settings, setSettings] = useState<CombatSettings>(loadSettings);
  const [editing, setEditing] = useState(false);
  const [stage, setStage] = useState<Box>({ w: 0, h: 0 });

  const ws = useRef<WebSocket | null>(null);
  const arena = useRef<ArenaHandle>(null);
  const root = useRef<HTMLDivElement>(null);
  const resultTimer = useRef<ReturnType<typeof setTimeout>>();
  const volume = settings.sfx ? settings.masterVolume : 0;
  const vol = useRef(volume);
  vol.current = volume;

  const live = phase === 'countdown' || phase === 'fight';
  const { rotated, containerStyle, activate } = useLandscapeGameMode(
    editing || phase === 'connecting' || phase === 'queue' || live, editing || live);

  useEffect(() => {
    if (!root.current) return;
    const el = root.current;
    const measure = () => setStage({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [live, editing]);

  const update = (patch: Partial<CombatSettings>) =>
    setSettings((s) => { const next = { ...s, ...patch }; saveSettings(next); return next; });

  const send = useCallback((a: string) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify({ a }));
  }, []);

  const start = useCallback((what: Start) => {
    ws.current?.close();
    clearTimeout(resultTimer.current);
    setLast(what);
    setPhase('connecting');
    setCards(null);
    setCoach(null);
    setResult(null);
    setNote('');
    const q = new URLSearchParams({ mode: what.mode });
    if (session.get()) q.set('token', session.get()!);
    if (what.opponent) q.set('opponent', what.opponent);
    if (what.rival) q.set('rival', String(what.rival));
    const sock = new WebSocket(wsUrl(`/ws/fight?${q}`));
    ws.current = sock;
    let ended = false, trained = false;
    sock.onmessage = (ev) => {
      if (ws.current !== sock) return;
      const msg: ServerMsg = JSON.parse(ev.data);
      switch (msg.kind) {
        case 'queue': setPhase('queue'); break;
        case 'no_opponent': setNote('Nobody was online, so you are fighting an AI.'); break;
        case 'opponent_left': setNote('Your opponent left. Their agent fights on.'); break;
        case 'matched':
          setCards({ me: msg.me, opponent: msg.opponent });
          setDuration(msg.duration_ms);
          setPhase('countdown');
          break;
        case 'countdown': setCount(msg.n); sfx.count(vol.current); break;
        case 'fight': setPhase('fight'); sfx.fight(vol.current); break;
        case 'state': arena.current?.state(msg); break;
        case 'coach': trained = msg.done; setCoach(msg); break;
        case 'result':
          ended = true;
          // left halfway through something that doesn't count
          if (msg.reason === 'forfeit' && ((what.mode === 'train' && !trained) || what.mode === 'watch' || what.mode === 'spar')) {
            setPhase('lobby');
            break;
          }
          setResult(msg);
          // let the last blow and the fall play out first
          resultTimer.current = setTimeout(() => setPhase('result'),
            msg.reason === 'forfeit' ? 0 : msg.super_finish ? 3200 : 1700);
          if (msg.reward) api<User>('/me').then(setUser).catch(() => {});
          break;
        case 'error': ended = true; setNote(msg.message); setPhase('error'); break;
      }
    };
    sock.onclose = () => {
      if (ws.current !== sock || ended) return;
      setPhase((p) => (p === 'lobby' ? p : 'error'));
    };
  }, [setUser]);

  // ?mode= from the other pages' buttons
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const mode = q.get('mode') as Mode | null;
    if (mode && ['bot', 'pvp', 'spar', 'watch', 'train', 'rival'].includes(mode)) {
      start({ mode, rival: Number(q.get('rival')) || undefined });
    }
    return () => { const s = ws.current; ws.current = null; s?.close(); clearTimeout(resultTimer.current); };
  }, [start]);

  const tap = (what: Start) => { activate(); start(what); };
  const leave = () => { ws.current?.close(); ws.current = null; setPhase('lobby'); };

  if (editing)
    return (
      <div className="fight-root" style={containerStyle} ref={root}>
        <LayoutEditor layout={settings.layout} opacity={settings.buttonOpacity} stage={stage} rotated={rotated}
          onSave={(layout, buttonOpacity) => { update({ layout, buttonOpacity }); setEditing(false); }}
          onClose={() => setEditing(false)} />
      </div>
    );

  if (live && cards)
    return (
      <div className="fight-root" style={containerStyle} ref={root}>
        <Arena ref={arena} cards={cards} duration={duration} settings={settings} volume={volume} stage={stage}
          rotated={rotated} coach={coach} watching={last.mode === 'watch'} playing={phase === 'fight' && !result} send={send} />
        {phase === 'countdown' && (
          <div className="vs-screen">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <div><img src={fighterDef(cards.me.skin).src} alt="" /><b className="blue">{cards.me.name}</b></div>
            <strong key={count}>{count}</strong>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <div><img className="flip" src={fighterDef(cards.opponent.skin).src} alt="" /><b className="orange">{cards.opponent.name}</b></div>
          </div>
        )}
        {note && <div className="fight-note">{note}</div>}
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
        <p className="muted small">If nobody joins in 25 seconds, you fight an agent another player trained.</p>
        <button className="btn" onClick={() => { send('cancel'); leave(); }}>Cancel</button>
      </div>
    );

  if (phase === 'error')
    return (
      <div className="center stack">
        <h2>{note ? 'Not yet' : 'Connection lost'}</h2>
        <p className="muted">{note || 'The fight server could not be reached.'}</p>
        {note.startsWith('Recruit')
          ? <Link href="/agents" className="btn primary">Recruit an agent</Link>
          : <button className="btn primary" onClick={() => tap(note ? { mode: 'bot' } : last)}>{note ? 'Fight the AI' : 'Try again'}</button>}
        <button className="btn" onClick={() => setPhase('lobby')}>Back</button>
      </div>
    );

  if (phase === 'result' && result && cards)
    return <Result result={result} cards={cards} mode={last.mode} guest={!user} onAgain={() => tap(last)} onBack={() => setPhase('lobby')} />;

  return <Lobby onStart={tap} onEdit={() => { activate(); setEditing(true); }} settings={settings} update={update} guest={!user} />;
}

function Result({ result, cards, mode, guest, onAgain, onBack }: {
  result: ResultMsg; cards: { me: Card; opponent: Card }; mode: Mode; guest: boolean; onAgain(): void; onBack(): void;
}) {
  const r = result.reward;
  const winner = result.won ? cards.me : cards.opponent;
  const verdict = mode === 'train' ? 'TRAINED' : mode === 'watch' ? `${winner.name.toUpperCase()} WINS` : result.won ? 'VICTORY' : 'DEFEAT';
  const good = result.won || mode === 'train';
  return (
    <div className="center stack result">
      <div className="arena-bg" aria-hidden />
      <div className={`verdict ${good ? 'win' : 'loss'}`}>{verdict}</div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="result-fighter" src={fighterDef(mode === 'train' ? cards.me.skin : winner.skin).src} alt={winner.name} />
      {mode === 'train'
        ? <p className="muted">You know the moves now. {guest ? 'Sign in with Pi to recruit your own agent.' : 'Take them into a real fight.'}</p>
        : <p className="muted">{result.scores[0]} – {result.scores[1]} · {REASON[result.reason]}</p>}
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
      {result.lesson && (
        <div className="card learned">
          <b>{cards.me.name} learned from that fight</b>
          <LearnedBar fights={result.lesson.fights} fullAt={result.lesson.full_at} />
        </div>
      )}
      <div className="grid2">
        {mode === 'train' && guest
          ? <Link href="/" className="btn primary">Sign in</Link>
          : <button className="btn primary" onClick={onAgain}>{mode === 'train' ? 'Train again' : 'Fight again'}</button>}
        <button className="btn" onClick={onBack}>Back</button>
      </div>
    </div>
  );
}

function Lobby({ onStart, onEdit, settings, update, guest }: {
  onStart(s: Start): void; onEdit(): void; settings: CombatSettings; update(p: Partial<CombatSettings>): void; guest: boolean;
}) {
  const [foe, setFoe] = useState('');
  const [agent, setAgent] = useState<Agent | null>(null);
  const [rivals, setRivals] = useState<Rival[]>([]);
  useEffect(() => {
    if (guest) return;
    api<{ agents: Agent[] }>('/agents').then((r) => setAgent(r.agents.find((a) => a.active) ?? null)).catch(() => {});
    api<Rival[]>('/rivals').then(setRivals).catch(() => {});
  }, [guest]);
  const def = AVATARS[foe];

  return (
    <div className="stack">
      <h1>Fight</h1>
      {!guest && (
        <>
          <section className="card stack">
            <div>
              <b>Fight the AI</b>
              <p className="muted small">Choose who to face. {agent ? `${agent.name} learns from how you fight.` : ''}</p>
            </div>
            <div className="fighter-grid">
              <button className={`fighter-pick any ${foe === '' ? 'on' : ''}`} onClick={() => setFoe('')}>Any</button>
              {Object.entries(AVATARS).map(([id, a]) => (
                <button key={id} className={`fighter-pick ${foe === id ? 'on' : ''}`} onClick={() => setFoe(id)} aria-label={a.name}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={a.src} alt="" />
                </button>
              ))}
            </div>
            {def && (
              <p className="small move-notes">
                <b style={{ color: def.color }}>{def.name} · {def.ability.name}</b><br />{def.ability.desc}<br />
                <b className="accent-text">Super · {def.super.name}</b><br />{def.super.desc}
              </p>
            )}
            <button className="btn primary big" onClick={() => onStart({ mode: 'bot', opponent: foe || undefined })}>Fight</button>
          </section>

          <button className="mode-card pvp wide" onClick={() => onStart({ mode: 'pvp' })}>
            <span className="mode-icon">⚡</span>
            <b>Ranked, live</b>
            <small>1v1 against another player. Wins raise your rating.</small>
          </button>

          {rivals.length > 0 && (
            <section>
              <h3>Trained by other players</h3>
              <p className="muted small">These agents fight the way their owners do, even while their owners are away.</p>
              <div className="list">
                {rivals.map((r) => (
                  <div key={r.id} className="list-row">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img className="mini-fighter" src={fighterDef(r.avatar).src} alt="" />
                    <span className="grow">
                      <b>{r.name}</b> <span className="muted small">Lv {r.level} · @{r.owner}</span>
                      <span className="muted small block">Learned from {r.fights} fight{r.fights === 1 ? '' : 's'} · held {r.held}, fell {r.fell}</span>
                    </span>
                    <button className="btn small" onClick={() => onStart({ mode: 'rival', rival: r.id })}>Challenge</button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {agent?.mind.trained && (
            <div className="grid2">
              <button className="btn" onClick={() => onStart({ mode: 'spar' })}>Spar with {agent.name}</button>
              <button className="btn" onClick={() => onStart({ mode: 'watch', opponent: foe || undefined })}>Watch it fight</button>
            </div>
          )}
        </>
      )}

      <button className="mode-card bot wide" onClick={() => onStart({ mode: 'train' })}>
        <span className="mode-icon">◎</span>
        <b>Training</b>
        <small>A real fight with a coach that stops the clock and shows you each move.</small>
      </button>

      <section className="card stack">
        <b>Controls</b>
        <p className="muted small">
          Tap ATK to punch, hold it to kick. Tap DEF to block. Swipe up to jump, down for your fighter&apos;s skill.
          On a keyboard: J, K, L, W and U.
        </p>
        <div className="toggles">
          <button className="btn small" onClick={onEdit}>Arrange buttons</button>
          <button className="btn small" aria-pressed={settings.sfx} onClick={() => update({ sfx: !settings.sfx })}>Sound {settings.sfx ? 'on' : 'off'}</button>
          <button className="btn small" aria-pressed={settings.haptics} onClick={() => update({ haptics: !settings.haptics })}>Vibration {settings.haptics ? 'on' : 'off'}</button>
          <button className="btn small" aria-pressed={settings.screenShake} onClick={() => update({ screenShake: !settings.screenShake })}>Shake {settings.screenShake ? 'on' : 'off'}</button>
        </div>
      </section>
      <p className="muted small">All fights are free. Nothing is staked.</p>
    </div>
  );
}
