'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, session, type User } from '@/lib/api';
import { piAuthenticate, piAvailable, type PiPayment } from '@/lib/pi';

type Ctx = {
  user: User | null;
  checking: boolean; // first load: looking for an existing session
  signingIn: boolean; // a sign-in button was pressed and is in progress
  error: string;
  login(): Promise<void>;
  devLogin(name: string): Promise<void>;
  setUser(u: User): void;
  logout(): void;
};

const AuthCtx = createContext<Ctx>(null as unknown as Ctx);
export const useAuth = () => useContext(AuthCtx);

/* Pi found a payment from an earlier session that never finished:
   hand it to the server, which completes (or cancels) it. */
function onIncomplete(p: PiPayment) {
  api('/payments/incomplete', { body: { payment: p } }).catch(() => {});
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState('');

  const login = useCallback(async () => {
    setError('');
    setSigningIn(true);
    try {
      const auth = await piAuthenticate(onIncomplete);
      const res = await api<{ token: string; user: User }>('/auth/pi', {
        body: { access_token: auth.accessToken },
      });
      session.set(res.token);
      setUser(res.user);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSigningIn(false);
    }
  }, []);

  const devLogin = useCallback(async (name: string) => {
    setError('');
    setSigningIn(true);
    try {
      const res = await api<{ token: string; user: User }>('/auth/dev-login', { body: { username: name } });
      session.set(res.token);
      setUser(res.user);
    } catch (e) {
      const msg = (e as Error).message;
      setError(
        msg === 'Not Found'
          ? 'Dev sign-in is off on the backend. Set DEV_LOGIN=true in backend/.env and restart it.'
          : msg === 'Failed to fetch'
            ? 'Cannot reach the backend. Is it running, and is NEXT_PUBLIC_API_URL correct?'
            : msg
      );
    } finally {
      setSigningIn(false);
    }
  }, []);

  const logout = useCallback(() => {
    session.clear();
    setUser(null);
  }, []);

  // On load: inside the Pi Browser, sign in with Pi straight away (this also
  // surfaces unfinished payments). Anywhere else, reuse a stored session.
  useEffect(() => {
    (async () => {
      if (piAvailable()) {
        setChecking(false);
        return login();
      }
      if (session.get()) {
        try {
          setUser(await api<User>('/me'));
        } catch {
          session.clear();
        }
      }
      setChecking(false);
    })();
  }, [login]);

  return (
    <AuthCtx.Provider value={{ user, checking, signingIn, error, login, devLogin, setUser, logout }}>
      {children}
    </AuthCtx.Provider>
  );
}
