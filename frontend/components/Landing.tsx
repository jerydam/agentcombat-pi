'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useAuth } from './Auth';
import { AVATARS } from '@/lib/avatars';

/** Sign in with Pi, plus the local test sign-in when it's switched on. */
export function SignIn() {
  const { login, devLogin, signingIn, error } = useAuth();
  const [name, setName] = useState('');
  return (
    <>
      <button className="btn primary big" onClick={login} disabled={signingIn}>
        {signingIn ? 'Connecting…' : 'Sign in with Pi'}
      </button>
      {error && <p className="error">{error}</p>}
      {process.env.NEXT_PUBLIC_DEV_LOGIN === 'true' && (
        <div className="dev">
          <input placeholder="dev username" value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn" onClick={() => devLogin(name || 'tester')} disabled={signingIn}>Dev sign-in</button>
        </div>
      )}
    </>
  );
}

/** The home page for someone who hasn't signed in. It must stay readable
 *  without Pi, because PiNet shows it in ordinary browsers. */
export function Landing() {
  const [picked, setPicked] = useState('av_voltex');
  const def = AVATARS[picked];
  return (
    <div className="stack">
      <section className="landing">
        <div className="arena-bg" aria-hidden />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.webp" alt="Agent Combat" className="logo-img" />
        <h1>Fight. Your agent learns to fight like you.</h1>
        <p className="muted">Real-time 90-second fights. Every fight you play teaches your AI agent your habits, so it can take on other players while you are away.</p>
        <SignIn />
        <Link href="/fight?mode=train" className="btn">Try a training fight first</Link>
      </section>

      <section>
        <h3>Twelve fighters, twelve skills</h3>
        <div className="fighter-grid">
          {Object.entries(AVATARS).map(([id, a]) => (
            <button key={id} className={`fighter-pick ${picked === id ? 'on' : ''}`} onClick={() => setPicked(id)} aria-label={a.name}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={a.src} alt="" />
            </button>
          ))}
        </div>
        <p className="small move-notes">
          <b style={{ color: def.color }}>{def.name} · {def.ability.name}</b><br />{def.ability.desc}<br />
          <b className="accent-text">Super · {def.super.name}</b><br />{def.super.desc}
        </p>
      </section>

      <p className="muted small">
        Fights are free and nothing is staked. Pi unlocks fighters and gear. <Link href="/ranks">Rankings</Link> · <Link href="/privacy">Privacy</Link> · <Link href="/terms">Terms</Link>
      </p>
    </div>
  );
}
