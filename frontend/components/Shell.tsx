'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from './Auth';
import { SignIn } from './Landing';

/** Pages that work without an account. The rest ask you to sign in. */
const OPEN = ['/', '/fight', '/ranks', '/privacy', '/terms'];

const TABS = [
  { href: '/', label: 'Home', icon: '⌂' },
  { href: '/fight', label: 'Fight', icon: '⚔' },
  { href: '/agents', label: 'Agents', icon: '◉' },
  { href: '/shop', label: 'Shop', icon: '◆' },
  { href: '/ranks', label: 'Ranks', icon: '▲' },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const { user, checking } = useAuth();
  const path = usePathname();

  if (!user && checking && path !== '/privacy' && path !== '/terms') return <div className="center muted">Loading…</div>;
  if (!user && !OPEN.includes(path)) {
    return (
      <div className="center stack">
        <h2>Sign in to see this</h2>
        <SignIn />
        <Link href="/" className="muted small">Back to the start</Link>
      </div>
    );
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
