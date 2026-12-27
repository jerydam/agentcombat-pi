'use client';

// ---------------------------------------------------------------- types

export type Effect = 'armor' | 'riposte' | 'poison' | 'rage' | 'shadow'
  | 'ambush' | 'slow' | 'hex' | 'heal';

export interface FighterSnap {
  hp: number;
  max_hp: number;
  stamina: number;
  phase: 'idle' | 'windup' | 'cooldown';
  phase_ends_at: number;
  attack_kind: 'light' | 'heavy' | 'super' | 'skill';
  blocking: boolean;
  exhausted_until: number;
  staggered_until: number;
  /** 0-100; at 100 the special is available */
  super_meter: number;
  super_ready: boolean;
  /** place in the arena, 0-1000; you are always on the left */
  x: number;
  move: -1 | 0 | 1;
  /** match time the current jump began, -1 on the ground */
  jump_started: number;
  /** match times a block and a jump are possible again; missing on older servers */
  block_ready_at?: number;
  jump_ready_at?: number;
  /** match time the signature move is ready again; null = this fighter has none */
  skill_ready_at: number | null;
  /** its full cooldown, ms */
  skill_cd: number;
  /** running effects -> match time they end */
  fx: Partial<Record<Effect, number>>;
  score: {
    damage: number; hits: number; attacks: number;
    defends: number; parries: number; supers: number;
  };
}

export interface StateMsg {
  kind: 'state';
  t: number;
  over: boolean;
  winner: number | null;
  fighters: [FighterSnap, FighterSnap];
  events: any[];
  /** training only: the coach has stopped the clock */
  paused?: boolean;
}

/** Who is in a corner. */
export interface Card {
  name: string;
  username: string;
  skin: string;
  level: number;
  /** nobody is playing it: the house, or an agent on its own */
  is_ai: boolean;
}

export type Highlight = 'jump' | 'atk' | 'atk-hold' | 'def' | 'super' | 'skill' | null;

/** The tutorial's coach. The server runs it, because it can stop the clock. */
export interface CoachMsg {
  kind: 'coach';
  index: number;
  total: number;
  done: boolean;
  title: string | null;
  text: string | null;
  highlight: Highlight;
}

export interface ResultMsg {
  kind: 'result';
  won: boolean;
  reason: 'ko' | 'score' | 'hp' | 'tiebreak' | 'forfeit';
  scores: [number, number];
  super_finish: boolean;
  reward?: { points: number; xp: number; level_up: boolean; evolved: boolean; level: number; rating_change?: number };
  /** what your agent took from it; null = too little happened to learn from */
  lesson?: { fights: number; full_at: number } | null;
}

export type Mode = 'bot' | 'rival' | 'pvp' | 'spar' | 'watch' | 'train';

export type ServerMsg =
  | { kind: 'matched'; mode: Mode; duration_ms: number; me: Card; opponent: Card }
  | { kind: 'countdown'; n: number }
  | { kind: 'fight' | 'queue' | 'no_opponent' | 'opponent_left' }
  | { kind: 'error'; message: string }
  | CoachMsg
  | StateMsg
  | ResultMsg;

// ------------------------------------------------------------- settings

export type ControlId = 'atk' | 'def';
/** Centre of each control as a share of the stage (0..1), and its size in px. */
export type ControlLayout = Record<ControlId, { x: number; y: number; size: number }>;

export const DEFAULT_LAYOUT: ControlLayout = {
  atk: { x: 0.9, y: 0.76, size: 112 },
  def: { x: 0.1, y: 0.76, size: 100 },
};

export interface CombatSettings {
  layout: ControlLayout;
  buttonOpacity: number; // 0..1
  masterVolume: number; // 0..1
  sfx: boolean;
  haptics: boolean;
  screenShake: boolean;
  damageNumbers: boolean;
}

export const DEFAULT_SETTINGS: CombatSettings = {
  layout: DEFAULT_LAYOUT,
  buttonOpacity: 0.85,
  masterVolume: 0.7,
  sfx: true,
  haptics: true,
  screenShake: true,
  damageNumbers: true,
};

const KEY = 'ac_fight_settings';

export function loadSettings(): CombatSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(s: CombatSettings): void {
  localStorage.setItem(KEY, JSON.stringify(s));
}

// ----------------------------------------------------------------- sfx

let ctx: AudioContext | null = null;

function ac(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(
  freq: number,
  durMs: number,
  type: OscillatorType,
  vol: number,
  slideTo?: number,
) {
  const a = ac();
  if (!a) return;
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, a.currentTime);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, a.currentTime + durMs / 1000);
  gain.gain.setValueAtTime(vol, a.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, a.currentTime + durMs / 1000);
  osc.connect(gain).connect(a.destination);
  osc.start();
  osc.stop(a.currentTime + durMs / 1000);
}

export const sfx = {
  hit: (v: number) => { tone(180, 90, 'square', 0.25 * v, 90); },
  heavy: (v: number) => { tone(110, 160, 'sawtooth', 0.3 * v, 55); },
  crit: (v: number) => { tone(320, 120, 'square', 0.3 * v, 150); tone(640, 80, 'square', 0.15 * v); },
  block: (v: number) => { tone(520, 60, 'triangle', 0.2 * v, 420); },
  parry: (v: number) => { tone(880, 130, 'sine', 0.3 * v, 1320); },
  whiff: (v: number) => { tone(420, 90, 'sine', 0.12 * v, 180); },
  jump: (v: number) => { tone(220, 130, 'triangle', 0.16 * v, 480); },
  skill: (v: number) => { tone(260, 220, 'sawtooth', 0.2 * v, 1040); tone(780, 160, 'triangle', 0.14 * v, 390); },
  windup: (v: number) => { tone(70, 120, 'sine', 0.12 * v, 140); },
  exhausted: (v: number) => { tone(200, 350, 'sawtooth', 0.18 * v, 60); },
  ko: (v: number) => { tone(400, 700, 'sawtooth', 0.35 * v, 40); },
  count: (v: number) => { tone(660, 110, 'sine', 0.22 * v); },
  fight: (v: number) => { tone(660, 90, 'square', 0.25 * v); tone(990, 220, 'square', 0.25 * v); },
};

export function haptic(pattern: number | number[]) {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    navigator.vibrate(pattern);
  }
}
