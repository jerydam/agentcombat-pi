'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { useAuth } from './Auth';

const TABS = [
  { href: '/', label: 'Home', icon: '⌂' },
  { href: '/fight', label: 'Fight', icon: '⚔' },
  { href: '/agents', label: 'Agents', icon: '◉' },
  { href: '/shop', label: 'Shop', icon: '◆' },
  { href: '/ranks', label: 'Ranks', icon: '▲' },
];

function SignIn() {
  const { login, devLogin, signingIn, error } = useAuth();
  const [name, setName] = useState('');
  const dev = process.env.NEXT_PUBLIC_DEV_LOGIN === 'true';
  return (
    <div className="signin">
      <div className="arena-bg" aria-hidden />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo.webp" alt="Agent Combat" className="logo-img" />
      <div className="lineup" aria-hidden>
        {['blaze', 'nova', 'ironclad', 'volt', 'warlord'].map((a, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={a} src={`/avatars/${a}.svg`} alt="" style={{ animationDelay: `${i * 0.12}s` }} />
        ))}
      </div>
      <p className="muted">Train an AI fighter. Time your blocks. Parry, punish, climb the ranks.</p>
      <button className="btn primary big" onClick={login} disabled={signingIn}>
        {signingIn ? 'Connecting…' : 'Sign in with Pi'}
      </button>
      {error && <p className="error">{error}</p>}
      {dev && (
        <div className="dev">
          <input placeholder="dev username" value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn" onClick={() => devLogin(name || 'tester')} disabled={signingIn}>
            Dev sign-in
          </button>
        </div>
      )}
      <Link href="/privacy" className="muted small">
        Privacy policy
      </Link>
    </div>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  const { user, checking } = useAuth();
  const path = usePathname();
  const open = path === '/privacy';

  if (!open && !user) {
    // Only the very first session check shows "Loading"; a sign-in in
    // progress keeps the sign-in screen (and any error) visible.
    return checking ? <div className="center muted">Loading…</div> : <SignIn />;
  }
  const fighting = path === '/fight';
  return (
    <>
      <main className={fighting ? 'main fight-main' : 'main'}>{children}</main>
      {user && (
        <nav className="tabs">
          {TABS.map((t) => (
            <Link key={t.href} href={t.href} className={path === t.href ? 'tab on' : 'tab'}>
              <span>{t.icon}</span>
              {t.label}
            </Link>
          ))}
        </nav>
      )}
    </>
  );
}
