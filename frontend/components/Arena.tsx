'use client';

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { FightControls, type Box } from '@/components/fight-controls';
import { FighterStage, type Act, type FighterStageHandle } from '@/components/fighter-stage';
import { PixelFx, type BurstKind, type PixelFxHandle } from '@/components/pixel-fx';
import { AVATARS, fighterDef } from '@/lib/avatars';
import { haptic, sfx, type Card, type CoachMsg, type CombatSettings, type Effect, type StateMsg } from '@/lib/combat-client';

/** The fight on screen: arena, fighters, bars, effects and controls. */
export interface ArenaHandle { state(s: StateMsg): void }

type Slot = 0 | 1;
interface Float { id: number; slot: Slot; text: string; cls: string }

/** Wind-up lengths, for the warning bar over a fighter's head. */
const WINDUP_MS = { light: 500, heavy: 500, skill: 420, super: 900 };
/** Held this long, an attack is a kick. */
const HOLD_MS = 350;

/** Shown under the bars while they last. 'ambush' is Nyx's stored critical. */
const EFFECTS: Record<Effect, [string, string]> = {
  armor: ['ARMOR', '#ffa62b'], riposte: ['RIPOSTE', '#2f8dff'], poison: ['POISON', '#a3f01c'],
  rage: ['RAGE', '#ff3b2e'], shadow: ['HIDDEN', '#9cf01e'], ambush: ['CRIT READY', '#9cf01e'],
  slow: ['FROZEN', '#7cc8ff'], hex: ['HEXED', '#c05cff'], heal: ['HEALING', '#ffd24a'],
};

/** Centre of `el` in `root`'s own coordinates. Offsets, not client rects: the
 *  arena is CSS-rotated on some phones, and offsets ignore that. */
function localCentre(el: HTMLElement | null, root: HTMLElement | null) {
  let x = 0, y = 0, node = el;
  while (node && node !== root) {
    x += node.offsetLeft;
    y += node.offsetTop;
    node = node.offsetParent as HTMLElement | null;
  }
  return el && node ? { x: x + el.offsetWidth / 2, y: y + el.offsetHeight / 2 } : null;
}

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const Arena = forwardRef<ArenaHandle, {
  cards: { me: Card; opponent: Card }; duration: number; settings: CombatSettings; volume: number;
  stage: Box; rotated: boolean; coach: CoachMsg | null;
  /** your agent is playing, not you */
  watching: boolean;
  /** the bell has gone and the fight isn't over */
  playing: boolean;
  send: (a: string) => void;
}>(function Arena({ cards, duration, settings, volume: vol, stage, rotated, coach, watching, playing, send }, ref) {
  const [state, setState] = useState<StateMsg | null>(null);
  const [floats, setFloats] = useState<Float[]>([]);
  const [cine, setCine] = useState<{ slot: Slot; fighter: string; finish: boolean; id: number } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const anchors = useRef<(HTMLDivElement | null)[]>([null, null]);
  const fx = useRef<PixelFxHandle>(null);
  const fighters = useRef<FighterStageHandle>(null);
  const ids = useRef(0);
  const cineTimer = useRef<ReturnType<typeof setTimeout>>();
  const lastSuper = useRef(['', '']);
  const holdStart = useRef(0);
  const jumpHeard = useRef(0);
  const [asking, setAsking] = useState(false);

  useEffect(() => () => clearTimeout(cineTimer.current), []);

  const buzz = (p: number | number[]) => { if (settings.haptics) haptic(p); };
  const float = (slot: Slot, text: string, cls: string) => {
    const id = ++ids.current;
    setFloats((f) => [...f, { id, slot, text, cls }]);
    setTimeout(() => setFloats((f) => f.filter((x) => x.id !== id)), 900);
  };
  const burst = (slot: Slot, kind: BurstKind, power = 1) => {
    const p = localCentre(anchors.current[slot], root.current);
    if (p) fx.current?.burst(kind, p.x, p.y, power);
  };
  /** Flash and shake. The Web Animations API restarts even mid-animation. */
  const impact = (strong: boolean) => {
    if (calm()) return;
    root.current?.animate([{ filter: 'brightness(1)' }, { filter: `brightness(${strong ? 2.2 : 1.6})` }, { filter: 'brightness(1)' }],
      { duration: strong ? 130 : 90 });
    if (!settings.screenShake) return;
    const d = strong ? 8 : 5;
    root.current?.animate([{ transform: 'none' }, { transform: `translate(${-d}px,2px)` }, { transform: `translate(${d}px,-3px)` }, { transform: 'none' }],
      { duration: strong ? 280 : 180 });
  };
  const showCine = (slot: Slot, fighter: string, finish: boolean) => {
    clearTimeout(cineTimer.current);
    setCine({ slot, fighter, finish, id: ++ids.current });
    if (!finish) cineTimer.current = setTimeout(() => setCine(null), 1150);
  };

  const onEvent = (e: any) => {
    // On hits `who` is the attacker; on blocks and parries, the defender; on a KO, who fell.
    const self = e.who as Slot, other = (1 - e.who) as Slot;
    switch (e.kind) {
      case 'hit': {
        const heavy = e.attack === 'heavy';
        (heavy ? sfx.heavy : e.crit ? sfx.crit : sfx.hit)(vol);
        float(other, `-${e.dmg}${e.crit ? '!' : ''}`, e.crit ? 'crit' : 'dmg');
        burst(other, e.crit ? 'crit' : 'hit', heavy ? 1.6 : 1);
        impact(heavy || !!e.crit);
        if (self === 1) buzz(heavy ? 60 : 30);
        break;
      }
      case 'blocked': sfx.block(vol); float(self, `BLOCK -${e.dmg}`, 'guard'); burst(self, 'block'); break;
      case 'parry': sfx.parry(vol); float(self, 'PARRY!', 'good'); burst(self, 'parry', 1.2); if (self === 0) buzz([20, 40, 20]); break;
      case 'whiff':
        sfx.whiff(vol);
        if (e.jumped) float(other, 'DODGED!', 'good'); else float(self, 'MISS', 'dim');
        break;
      case 'skill':
        sfx.skill(vol);
        float(self, `${(AVATARS[e.fighter]?.ability.name ?? 'Skill').toUpperCase()}!`, self === 0 ? 'guard' : 'foe');
        burst(self, 'spawn');
        break;
      case 'jump': if (self === 1 || Date.now() - jumpHeard.current > 800) sfx.jump(vol); break;
      case 'windup': if (self === 1) sfx.windup(vol); break;
      case 'exhausted': sfx.exhausted(vol); float(self, 'EXHAUSTED', 'foe'); break;
      case 'super_start':
        sfx.windup(vol);
        lastSuper.current[self] = e.fighter ?? '';
        if (AVATARS[e.fighter]) showCine(self, e.fighter, false); else float(self, 'SUPER!', 'crit');
        burst(self, 'spawn', 1.4);
        buzz([30, 30, 30]);
        break;
      case 'super_hit': sfx.ko(vol); float(other, `-${e.dmg}!!`, 'big'); burst(other, 'ko'); impact(true); buzz([70, 40, 90]); break;
      case 'super_blocked': sfx.block(vol); float(self, `GUARD -${e.dmg}`, 'guard'); burst(self, 'block', 2); impact(true); break;
      case 'super_parried': sfx.parry(vol); float(self, 'PERFECT!', 'good big'); burst(self, 'parry', 2); buzz([20, 30, 20, 30, 60]); break;
      case 'ko':
        sfx.ko(vol); burst(self, 'ko'); impact(true); buzz([80, 60, 120]);
        // `who` fell; the other one's super did it
        if (e.by === 'super' && AVATARS[lastSuper.current[other]]) showCine(other, lastSuper.current[other], true);
        break;
    }
  };
  const handler = useRef(onEvent);
  handler.current = onEvent;

  useImperativeHandle(ref, () => ({
    state(s) {
      setState(s);
      fighters.current?.state(s);
      s.events.forEach((e) => handler.current(e));
    },
  }), []);

  // ------------------------------------------------------------- inputs
  // Each tap moves your fighter at once; the server's answer follows.
  const act = (kind: Act) => { send(kind); return fighters.current?.act(kind) ?? false; };
  const attack = (heavy: boolean) => { if (act(heavy ? 'heavy' : 'light')) sfx.whiff(vol * 0.4); };
  const moves = {
    attackDown: () => { holdStart.current = Date.now(); fighters.current?.press(); },
    attackUp: () => {
      if (!holdStart.current) return;
      const heavy = Date.now() - holdStart.current >= HOLD_MS;
      holdStart.current = 0;
      attack(heavy);
      buzz(10);
    },
    defend: () => { act('defend'); buzz(10); },
    super: () => { act('super'); buzz([15, 25, 40]); },
    skill: () => { act('skill'); buzz([10, 15, 20]); },
    jump: () => { if (act('jump')) { sfx.jump(vol); jumpHeard.current = Date.now(); } buzz(8); },
  };
  const keys = useRef<Record<string, () => void>>({});
  keys.current = {
    KeyJ: () => attack(false), KeyK: () => attack(true),
    KeyL: moves.defend, KeyS: moves.defend, ArrowDown: moves.defend,
    KeyW: moves.jump, ArrowUp: moves.jump, Space: moves.jump,
    KeyI: moves.super, KeyU: moves.skill,
  };
  const canPlay = playing && !watching;
  const onKey = useCallback((e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const f = keys.current[e.code];
    if (!f) return;
    e.preventDefault();
    if (!e.repeat) f();
  }, []);
  useEffect(() => {
    if (!canPlay) return;
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canPlay, onKey]);

  // ------------------------------------------------------------- render
  const now = state?.t ?? 0;
  const left = Math.max(0, Math.ceil((duration - now) / 1000));
  const me = state?.fighters[0];
  const skillWait = !me || me.skill_ready_at === null ? null : Math.max(0, Math.ceil((me.skill_ready_at - now) / 1000));
  const cineDef = cine && fighterDef(cine.fighter);

  return (
    <div className="arena-stage" ref={root}>
      <div className="arena-bg" aria-hidden />
      <div className="fight-layer">
        <FighterStage ref={fighters} skins={[cards.me.skin, cards.opponent.skin]} anchors={anchors} />
        {([0, 1] as const).map((slot) => {
          const f = state?.fighters[slot];
          const winding = f?.phase === 'windup' && !state?.over;
          return (
            <div key={slot} ref={(el) => { anchors.current[slot] = el; }} className="anchor">
              {floats.filter((x) => x.slot === slot).map((x) => <span key={x.id} className={`float ${x.cls}`}>{x.text}</span>)}
              {winding && (
                <span className={`windup ${f!.attack_kind}`} style={{ top: -stage.h * 0.2 }}>
                  <i style={{ width: `${Math.min(1, Math.max(0, 1 - (f!.phase_ends_at - now) / WINDUP_MS[f!.attack_kind])) * 100}%` }} />
                </span>
              )}
            </div>
          );
        })}
        <PixelFx ref={fx} />
      </div>

      {state && (
        <div className="fight-hud">
          {state.fighters.map((f, i) => (
            <div key={i} className={i ? 'right' : ''}>
              <div className="names">
                <b className={i ? 'orange' : 'blue'}>{(i ? cards.opponent : cards.me).name}</b>
                <span className={f.hp / f.max_hp <= 0.25 ? 'loss' : 'muted'}>{f.hp}/{f.max_hp}</span>
              </div>
              <div className="bar hp"><i style={{ width: `${(f.hp / f.max_hp) * 100}%` }} /></div>
              <div className={`bar st ${now < f.exhausted_until ? 'out' : ''}`}><i style={{ width: `${f.stamina}%` }} /></div>
              <div className={`bar sp ${f.super_ready ? 'full' : ''}`}><i style={{ width: `${f.super_meter}%` }} /></div>
              <div className="effects">
                {(Object.keys(f.fx) as Effect[]).map((k) => EFFECTS[k] && <span key={k} style={{ color: EFFECTS[k][1] }}>{EFFECTS[k][0]}</span>)}
              </div>
            </div>
          ))}
          <div className={`fight-clock ${left <= 10 ? 'low' : ''}`}>{left}</div>
        </div>
      )}

      {cine && cineDef && (cine.finish ? (
        <div key={cine.id} className="finish">
          <b style={{ color: cineDef.color }}>{cineDef.super.name}</b>
          <span>{cineDef.name} finishes it</span>
        </div>
      ) : (
        <div key={cine.id} className={`super-card ${cine.slot ? 'right' : ''}`} style={{ borderColor: cineDef.color }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={cineDef.src} alt="" />
          <span>{cineDef.name}<b style={{ color: cineDef.color }}>{cineDef.super.name}</b></span>
        </div>
      ))}

      {canPlay && (
        <FightControls layout={settings.layout} opacity={settings.buttonOpacity} stage={stage} rotated={rotated}
          superReady={!!me?.super_ready} skillWait={skillWait} highlight={coach && !coach.done ? coach.highlight : null}
          onJump={moves.jump} onSkill={moves.skill} onAttackDown={moves.attackDown} onAttackUp={moves.attackUp}
          onSuper={moves.super} onDefend={moves.defend} />
      )}
      {coach && playing && (coach.done || coach.title) && (
        <div className={`coach ${state?.paused ? 'paused' : ''}`}>
          <div className="pips">{Array.from({ length: coach.total }, (_, i) => <i key={i} className={i < coach.index ? 'on' : ''} />)}</div>
          <b>{coach.done ? 'You know every move' : coach.title}</b>
          <p>{coach.done ? 'Finish here, or fight on.' : coach.text}</p>
          {coach.done && <button className="btn small primary" onClick={() => send('forfeit')}>Finish</button>}
        </div>
      )}
      {playing && !coach?.done && (asking ? (
        <div className="quit ask">
          <span>{coach || watching ? 'Leave?' : 'Give up? It counts as a loss.'}</span>
          <button className="btn small" onClick={() => setAsking(false)}>Stay</button>
          <button className="btn small accent" onClick={() => send('forfeit')}>Leave</button>
        </div>
      ) : <button className="quit" aria-label="Leave the fight" onClick={() => setAsking(true)}>✕</button>)}
    </div>
  );
});
