'use client';

import { useRef, useState } from 'react';
import { DEFAULT_LAYOUT, type ControlId, type ControlLayout, type Highlight } from '@/lib/combat-client';

export interface Box { w: number; h: number }

const EDGE = 8;
const MIN_SIZE = 56;
const MAX_SIZE = 190;
const SWIPE_PX = 36;

/** Where a control sits, in px. Always fully on the stage, whatever its size. */
function place(c: ControlLayout[ControlId], stage: Box): React.CSSProperties {
  const fit = (at: number, length: number) =>
    Math.max(c.size / 2 + EDGE, Math.min(length - c.size / 2 - EDGE, at * length)) - c.size / 2;
  return { left: fit(c.x, stage.w), top: fit(c.y, stage.h), width: c.size, height: c.size };
}

/** A screen-space offset in the stage's own axes (phones held upright see it rotated 90°). */
const toStage = (dx: number, dy: number, rotated: boolean) => (rotated ? { x: dy, y: -dx } : { x: dx, y: dy });

const Face = ({ id, superReady, hold }: { id: ControlId; superReady?: boolean; hold?: boolean }) => (
  <span className="fc-face">
    {hold && <em>HOLD</em>}
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" aria-hidden>
      {id === 'def' ? <path d="M12 3 20 6v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />
        : superReady ? <path d="M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-2 1-3 2-4 0 2 1 3 2 3 1-3-1-6 2-10z" />
          : <path d="M14 4h6v6L9 21l-6-6zM6 12l6 6" />}
    </svg>
    <b>{id === 'def' ? 'DEF' : superReady ? 'SUPER' : 'ATK'}</b>
    <small>{id === 'def' ? 'L' : superReady ? 'I' : 'J K'}</small>
  </span>
);

/** The whole arena, under the buttons: swipe up to jump, down for the skill. */
function SwipeArea({ rotated, onJump, onSkill }: { rotated: boolean; onJump: () => void; onSkill: () => void }) {
  const from = useRef(new Map<number, { x: number; y: number }>());
  const end = (e: React.PointerEvent) => { from.current.delete(e.pointerId); };
  return (
    <div className="fc-swipe" onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture?.(e.pointerId);
        from.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }}
      onPointerMove={(e) => {
        const s = from.current.get(e.pointerId);
        if (!s) return;
        const d = toStage(e.clientX - s.x, e.clientY - s.y, rotated);
        if (Math.abs(d.y) < SWIPE_PX || Math.abs(d.y) < Math.abs(d.x)) return;
        end(e); // one move per swipe
        if (d.y < 0) onJump(); else onSkill();
      }}
      onPointerUp={end} onPointerCancel={end} />
  );
}

export function FightControls({
  layout, opacity, stage, rotated, superReady, skillWait, highlight,
  onJump, onSkill, onAttackDown, onAttackUp, onSuper, onDefend,
}: {
  layout: ControlLayout; opacity: number; stage: Box; rotated: boolean;
  superReady: boolean; highlight: Highlight;
  /** seconds until the skill is back; null = no skill */
  skillWait: number | null;
  onJump: () => void; onSkill: () => void;
  onAttackDown: () => void; onAttackUp: () => void; onSuper: () => void; onDefend: () => void;
}) {
  const attackLit = highlight === 'atk' || highlight === 'atk-hold' || highlight === 'super';
  const release = (e: React.PointerEvent) => { e.preventDefault(); onAttackUp(); };
  const press = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    // keep the release even if the thumb slides off the button
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  return (
    <>
      <SwipeArea rotated={rotated} onJump={onJump} onSkill={onSkill} />
      <div className="fc-hints">
        <span className={highlight === 'jump' ? 'lit' : ''}>↑ JUMP</span>
        {skillWait !== null && (
          <span className={`${skillWait === 0 ? 'ready' : ''} ${highlight === 'skill' ? 'lit' : ''}`}>
            ↓ SKILL{skillWait > 0 && ` ${skillWait}`}
          </span>
        )}
      </div>
      <button aria-label="Defend" onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => { press(e); onDefend(); }}
        style={{ ...place(layout.def, stage), opacity }}
        className={`fc-btn def ${highlight === 'def' ? 'lit' : ''}`}>
        <Face id="def" />
      </button>
      <button aria-label={superReady ? 'Super' : 'Attack'} onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => { press(e); if (superReady) onSuper(); else onAttackDown(); }}
        onPointerUp={release} onPointerCancel={release}
        style={{ ...place(layout.atk, stage), opacity: superReady ? 1 : opacity }}
        className={`fc-btn atk ${superReady ? 'super' : ''} ${attackLit ? 'lit' : ''}`}>
        <Face id="atk" superReady={superReady} hold={highlight === 'atk-hold'} />
      </button>
    </>
  );
}

/** A - / + setting. Sliders read the thumb along the wrong axis while the page is rotated. */
function Stepper({ label, value, min, max, step, unit = '', onChange }: {
  label: string; value: number; min: number; max: number; step: number; unit?: string;
  onChange: (v: number) => void;
}) {
  const set = (v: number) => onChange(Math.max(min, Math.min(max, v)));
  return (
    <div className="stepper">
      <span>{label}</span>
      <div>
        <button aria-label={`${label}: less`} disabled={value <= min} onClick={() => set(value - step)}>−</button>
        <b>{value}{unit}</b>
        <button aria-label={`${label}: more`} disabled={value >= max} onClick={() => set(value + step)}>+</button>
      </div>
    </div>
  );
}

const NAMES: Record<ControlId, string> = { atk: 'Attack', def: 'Defend' };
const mirror = (l: ControlLayout): ControlLayout => ({
  atk: { ...l.atk, x: 1 - l.atk.x }, def: { ...l.def, x: 1 - l.def.x },
});

/** Drag the controls anywhere, resize each one, then save. */
export function LayoutEditor({ layout, opacity, stage, rotated, onSave, onClose }: {
  layout: ControlLayout; opacity: number; stage: Box; rotated: boolean;
  onSave: (layout: ControlLayout, opacity: number) => void; onClose: () => void;
}) {
  const [draft, setDraft] = useState(layout);
  const [see, setSee] = useState(opacity);
  const [picked, setPicked] = useState<ControlId>('atk');
  const drag = useRef<{ id: ControlId; pointer: number; px: number; py: number; x: number; y: number } | null>(null);
  const patch = (id: ControlId, p: Partial<ControlLayout[ControlId]>) =>
    setDraft((d) => ({ ...d, [id]: { ...d[id], ...p } }));

  const onMove = (e: React.PointerEvent) => {
    const g = drag.current;
    if (!g || g.pointer !== e.pointerId) return;
    const d = toStage(e.clientX - g.px, e.clientY - g.py, rotated);
    const half = draft[g.id].size / 2 + EDGE;
    const at = (v: number, length: number) => Math.max(half, Math.min(length - half, v)) / length;
    patch(g.id, { x: at(g.x + d.x, stage.w), y: at(g.y + d.y, stage.h) });
  };
  const drop = (e: React.PointerEvent) => { if (drag.current?.pointer === e.pointerId) drag.current = null; };

  return (
    <div className="fc-editor">
      {(['def', 'atk'] as const).map((id) => {
        const spot = place(draft[id], stage);
        return (
          <button key={id} aria-label={`${NAMES[id]}: drag to move`} aria-pressed={picked === id}
            onFocus={() => setPicked(id)}
            onPointerDown={(e) => {
              e.preventDefault();
              e.currentTarget.setPointerCapture?.(e.pointerId);
              setPicked(id);
              const half = draft[id].size / 2;
              drag.current = {
                id, pointer: e.pointerId, px: e.clientX, py: e.clientY,
                x: (spot.left as number) + half, y: (spot.top as number) + half,
              };
            }}
            onPointerMove={onMove} onPointerUp={drop} onPointerCancel={drop}
            style={{ ...spot, opacity: see }} className={`fc-btn ${id} ${picked === id ? 'lit' : ''}`}>
            <Face id={id} />
          </button>
        );
      })}
      <div className="fc-panel">
        <p className="muted small">Drag any button. Tap one to resize it.</p>
        <div className="grid2">
          <Stepper label={`${NAMES[picked]} size`} value={draft[picked].size} min={MIN_SIZE} max={MAX_SIZE} step={8}
            onChange={(size) => patch(picked, { size })} />
          <Stepper label="Visibility" value={Math.round(see * 100)} min={30} max={100} step={10} unit="%"
            onChange={(v) => setSee(v / 100)} />
        </div>
        <div className="fc-actions">
          <button className="btn small" onClick={onClose}>Cancel</button>
          <button className="btn small" onClick={() => setDraft(DEFAULT_LAYOUT)}>Reset</button>
          <button className="btn small" onClick={() => setDraft(mirror(draft))}>Swap sides</button>
          <button className="btn small primary" onClick={() => onSave(draft, see)}>Save</button>
        </div>
      </div>
    </div>
  );
}
