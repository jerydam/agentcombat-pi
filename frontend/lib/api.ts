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
  mind: MindInfo;
};

/** What an agent learned from its owner's fights. */
export type MindInfo = {
  fights: number;
  full_at: number;
  trained: boolean;
  held: number;
  fell: number;
  style: null | {
    attacks_per_10s: number;
    kick_share: number | null;
    answers: number | null;
    lead_ms: number | null;
    jump_share: number | null;
    super_wait_ms: number | null;
  };
};

/** Another player's trained agent. */
export type Rival = {
  id: number; name: string; owner: string; avatar: string; level: number; fights: number; held: number; fell: number;
};

export const PERSONALITIES = [
  { name: 'Aggressive', blurb: 'High attack, presses hard', icon: '🔥' },
  { name: 'Defensive', blurb: 'Tough guard, punishes mistakes', icon: '🛡️' },
  { name: 'Tactical', blurb: 'Smart, reads your rhythm', icon: '🧠' },
];

export const TIERS = ['', 'Rookie', 'Advanced', 'Elite'];
