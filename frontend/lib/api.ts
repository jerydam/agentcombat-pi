'use client';

export const API = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000').replace(/\/$/, '');
const KEY = 'ac_session';

export const session = {
  get: () => (typeof window === 'undefined' ? null : window.localStorage.getItem(KEY)),
  set: (t: string) => window.localStorage.setItem(KEY, t),
  clear: () => window.localStorage.removeItem(KEY),
};

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T = any>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = session.get();
  const res = await fetch(API + path, {
    method: init.method || (init.body ? 'POST' : 'GET'),
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = typeof data.detail === 'string' ? data.detail : 'Something went wrong';
    throw new ApiError(res.status, msg);
  }
  return data as T;
}

export function wsUrl(path: string) {
  return API.replace(/^http/, 'ws') + path;
}

export type User = {
  uid: string;
  username: string;
  points: number;
  rating: number;
  wins: number;
  losses: number;
  agent_slots: number;
  streak: number;
  last_daily: string | null;
};

export type Agent = {
  id: number;
  name: string;
  personality: number;
  color: string;
  avatar: string;
  attack: number;
  defense: number;
  speed: number;
  intelligence: number;
  xp: number;
  level: number;
  xp_into_level: number;
  tier: number;
  wins: number;
  losses: number;
  gear_key: string | null;
  active: boolean;
  train_costs: Record<string, number>;
};

export const PERSONALITIES = [
  { name: 'Aggressive', blurb: 'High attack, presses hard', icon: '🔥' },
  { name: 'Defensive', blurb: 'Tough guard, punishes mistakes', icon: '🛡️' },
  { name: 'Tactical', blurb: 'Smart, reads your rhythm', icon: '🧠' },
];

export const TIERS = ['', 'Rookie', 'Advanced', 'Elite'];

// Files in public/avatars/<key>.svg (must match AVATARS in backend/app/progress.py)
export const AVATARS = [
  'striker', 'blaze', 'volt', 'ironclad', 'berserker', 'nova', 'oracle', 'phantom',
  'specter', 'tempest', 'warlord', 'captain', 'champion', 'cyber', 'guardian', 'monk',
  'mystic', 'ronin', 'shadow', 'valkyrie',
];
