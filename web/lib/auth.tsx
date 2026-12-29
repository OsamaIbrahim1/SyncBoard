'use client';

import { useRouter } from 'next/navigation';
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ApiError, request } from './api';

interface User {
  id: string;
  email: string;
  name: string;
}
interface Session {
  accessToken: string;
  user: User;
}

interface AuthValue {
  ready: boolean;
  user: User | null;
  token: string | null;
  login(email: string, password: string): Promise<void>;
  register(name: string, email: string, password: string): Promise<void>;
  logout(): void;
  /** Calls the API with the current token. A 401 (expired or invalid token) signs the user out. */
  api<T>(path: string, opts?: { method?: string; body?: unknown }): Promise<T>;
}

const KEY = 'syncboard.session';
const Ctx = createContext<AuthValue | null>(null);

// The token lives in localStorage so a refresh keeps you signed in. Trade-off: any script on the page could
// read it, which is why the app renders no user HTML and ships a strict dependency list.
export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) setSession(JSON.parse(raw) as Session);
    } catch {
      localStorage.removeItem(KEY);
    }
    setReady(true);
  }, []);

  const save = useCallback((s: Session | null) => {
    setSession(s);
    try {
      if (s) localStorage.setItem(KEY, JSON.stringify(s));
      else localStorage.removeItem(KEY);
    } catch {
      /* private mode: the session simply lasts until the tab closes */
    }
  }, []);

  const value = useMemo<AuthValue>(
    () => ({
      ready,
      user: session?.user ?? null,
      token: session?.accessToken ?? null,
      login: async (email, password) => save(await request<Session>('/auth/login', { method: 'POST', body: { email, password } })),
      register: async (name, email, password) => save(await request<Session>('/auth/register', { method: 'POST', body: { name, email, password } })),
      logout: () => save(null),
      api: async (path, opts = {}) => {
        try {
          return await request(path, { ...opts, token: session?.accessToken });
        } catch (e) {
          if (e instanceof ApiError && e.status === 401) save(null);
          throw e;
        }
      },
    }),
    [ready, session, save],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth must be used inside AuthProvider');
  return v;
}

/** For pages that need a signed-in user: sends you to /login otherwise. */
export function useRequireAuth(): AuthValue {
  const auth = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (auth.ready && !auth.token) router.replace('/login');
  }, [auth.ready, auth.token, router]);
  return auth;
}
